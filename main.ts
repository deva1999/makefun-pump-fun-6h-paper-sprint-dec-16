// Pump sprint bot: buy confirmed early momentum, never marry a coin.
//
// Idea, in plain words: most fresh pump.fun coins die quietly, a few catch
// fire for a few minutes. We cannot tell which at birth, so we wait until a
// coin has already proven demand (price well above its birth price, real SOL
// in the curve, several distinct buyers, buys outweighing sells), then ride
// it with a hard take-profit, a hard stop-loss, a trailing exit once it has
// run, and a strict time exit. Every position is sold by us, quickly, so
// capital recycles into the next runner instead of sitting in a corpse until
// the replay flattens it.
//
// Sizing: concentrated but capped. The harness caps one reply's buys at 1% of
// a mint's real SOL reserve, so stake = min(0.40 SOL, that cap), and we only
// enter when the cap is at least 0.06 SOL (reserve >= ~6 SOL), which keeps
// the ~0.000105 SOL round-trip tx fees negligible against the stake.

import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

const STAKE_CAP = (LAMPORTS_PER_SOL * 12n) / 100n; // 0.12 SOL max per coin: grade 1 showed churn, not size, was the killer
const MIN_CAP = (LAMPORTS_PER_SOL * 10n) / 100n; // need cap >= 0.10 SOL (reserve >= ~10 SOL): only coins with real depth
const ENTRY_MIN_GAIN = 1.55; // price at least +55% over birth price: grade 1 (+35%) bought too many false starts
const ENTRY_MAX_GAIN = 2.6; // but not already a 3x+ blow-off top
const ENTRY_MAX_AGE_SLOTS = 1200; // ~8 min after creation, momentum window
const ENTRY_MIN_BUYERS = 9; // distinct buyer wallets seen
const ENTRY_MIN_BUY_SHARE = 0.72; // buy SOL / (buy+sell SOL)
const TAKE_PROFIT = 1.55; // sell all at +65% over entry price
const STOP_LOSS = 0.78; // sell all at -26% under entry price
const TRAIL_ARM = 1.4; // trailing exit arms after +40%
const TRAIL_DROP = 0.8; // ...and fires on a 20% fall from the peak
const MAX_HOLD_SLOTS = 800; // ~7.5 min hard time exit, whatever the price
const STALE_SLOTS = 300; // ~3 min with no real progress: leave early
const STALE_GAIN = 1.08;

interface Seen {
  bornSlot: number;
  bornPrice: number;
  peakPrice: number;
  buyers: Set<string>;
  buySol: number;
  sellSol: number;
  decided: boolean; // bought, or passed for good
}

interface Held {
  entryPrice: number;
  peakPrice: number;
  entrySlot: number;
  selling: boolean;
}

const seen = new Map<string, Seen>();
let lastEntrySlot = -10_000;
const ENTRY_COOLDOWN_SLOTS = 180;
const held = new Map<string, Held>();

function priceOf(virtualQuote: bigint, virtualToken: bigint): number {
  if (virtualToken === 0n) return 0;
  return Number(virtualQuote) / Number(virtualToken);
}

await runBot({
  onBatch(state, batch) {
    const orders: OrderInput[] = [];
    const { caps } = state.hello;
    const slot = batch.slot;

    // Learn from this batch's events first: births, demand, peaks.
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        if (!seen.has(e.mint)) {
          seen.set(e.mint, {
            bornSlot: e.slot,
            bornPrice: priceOf(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves)),
            peakPrice: 0,
            buyers: new Set(),
            buySol: 0,
            sellSol: 0,
            decided: false,
          });
        }
      } else if (e.event === 'TradeEvent') {
        const s = seen.get(e.mint);
        if (s) {
          const sol = Number(BigInt(e.quote_amount)) / 1e9;
          if (e.is_buy) {
            s.buySol += sol;
            s.buyers.add(e.user);
          } else {
            s.sellSol += sol;
          }
        }
      }
    }

    // Fills tell us what we actually hold; sync the held map with reality.
    for (const f of batch.fills) {
      if (f.status !== 'filled') {
        const h = held.get(f.mint);
        if (h && f.side === 'sell') h.selling = false; // retry the exit next batch
        continue;
      }
      if (f.side === 'buy' && !held.has(f.mint)) {
        const curve = state.curves.get(f.mint);
        const p = curve ? priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves) : 0;
        held.set(f.mint, { entryPrice: p, peakPrice: p, entrySlot: slot, selling: false });
      }
      if (f.side === 'sell') held.delete(f.mint);
    }
    for (const mint of [...held.keys()]) {
      if (!state.positions.has(mint)) held.delete(mint);
    }

    // Exits first: freeing a slot and the cash matters more than new entries.
    for (const [mint, pos] of state.positions) {
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      let h = held.get(mint);
      const p = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (!h) {
        h = { entryPrice: p, peakPrice: p, entrySlot: slot, selling: false };
        held.set(mint, h);
      }
      if (p > h.peakPrice) h.peakPrice = p;
      if (h.selling || h.entryPrice <= 0 || p <= 0) continue;
      const gain = p / h.entryPrice;
      const age = slot - h.entrySlot;
      const exit =
        gain >= TAKE_PROFIT ||
        gain <= STOP_LOSS ||
        (h.peakPrice / h.entryPrice >= TRAIL_ARM && p <= h.peakPrice * TRAIL_DROP) ||
        age >= MAX_HOLD_SLOTS ||
        (age >= STALE_SLOTS && gain < STALE_GAIN);
      if (exit && orders.length < caps.max_orders_per_batch) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: pos.token_amount,
          max_slippage_bps: 10_000, // an exit that gets refused is no exit
        });
        h.selling = true;
      }
    }

    // Entries: confirmed momentum only, best gain first, slots permitting.
    let slots = caps.max_open_positions - state.committedPositionCount();
    let free = state.freeCashLamports();
    const tx = state.txFeeLamports();
    const candidates: { mint: string; gain: number; amount: bigint }[] = [];
    for (const [mint, s] of seen) {
      if (s.decided || s.bornPrice <= 0) continue;
      const age = slot - s.bornSlot;
      if (age > ENTRY_MAX_AGE_SLOTS) {
        s.decided = true; // window closed, forget it
        continue;
      }
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      const p = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (p > s.peakPrice) s.peakPrice = p;
      const gain = p / s.bornPrice;
      if (gain < ENTRY_MIN_GAIN || gain > ENTRY_MAX_GAIN) continue;
      if (s.peakPrice > 0 && p < s.peakPrice * 0.82) continue; // already rolling over
      if (s.buyers.size < ENTRY_MIN_BUYERS) continue;
      const flow = s.buySol + s.sellSol;
      if (flow <= 0 || s.buySol / flow < ENTRY_MIN_BUY_SHARE) continue;
      const cap = state.maxBuyLamports(mint);
      if (cap < MIN_CAP) continue;
      candidates.push({ mint, gain, amount: cap < STAKE_CAP ? cap : STAKE_CAP });
    }
    candidates.sort((a, b) => b.gain - a.gain);
    if (slot - lastEntrySlot < ENTRY_COOLDOWN_SLOTS) candidates.length = 0;
    for (const c of candidates) {
      if (slots <= 0 || orders.length >= caps.max_orders_per_batch) break;
      if (free < c.amount + tx) continue;
      const s = seen.get(c.mint);
      if (s) s.decided = true; // one shot per coin, win or lose
      orders.push({
        side: 'buy',
        mint: c.mint,
        quote_lamports: c.amount,
        max_slippage_bps: 1500,
      });
      free -= c.amount + tx;
      slots -= 1;
      lastEntrySlot = slot;
      break; // one entry per cooldown window, best candidate only
    }

    return orders;
  },
});

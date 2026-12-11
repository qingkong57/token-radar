// Token Radar's model, version radar-2: one sealed snapshot in, one ranked board out.
//
// A protocol is pre-token when the snapshot records no token for it at all: no market cap, no
// CoinGecko id, no symbol. The board ranks every watchlist protocol (the floor) plus every other
// rankable pre-token protocol below the floor, strongest implied value first. Live-token protocols
// are kept apart and shown with their market caps, never mixed into the ranking.
//
// Implied value is derived only from the snapshot's own figures, in four factors:
//
//   category multiple  = the median market-cap-per-TVL of the live-token protocols in the same
//                         category, shrunk toward the global median (prior weight 4) and clamped
//                         to [0.05, 1.00]; categories with no live peer use the global median.
//                         It is computed from the snapshot at build time, never hard-coded.
//   growth multiplier  = 1 + clamp(change_7d, -60, 120) / 100 * 0.5
//   maturity multiplier = 0.6 + min(age_days, 1095) / 1095 * 0.4   (age unknown: 365 days)
//   breadth multiplier  = 1 + 0.02 * min(chains - 1, 5), at most 1.10
//   implied = max(1, round(tvl_usd * category * growth * maturity * breadth))
//
// Why these four: a launch is worth what the market already pays for the same kind of business
// (the category multiple, read off live peers), scaled by whether the protocol is still growing
// (7-day TVL change), by how long it has run with no token (a launch overdue is a launch the
// market has waited for), and by how many chains it already reaches (distribution). No protocol
// name is ever special-cased: the same function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  category_prior_weight: number;
  category_multiple_floor: number;
  category_multiple_cap: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  category_prior_weight: 4,
  category_multiple_floor: 0.05,
  category_multiple_cap: 1.0,
  breadth_per_chain: 0.02,
  breadth_max_chains: 5,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** A live peer's market-cap-per-TVL, and the multiple the model derives from it. */
export interface CategoryMultiple {
  category: string;
  live_peers: number;
  peer_median: number | null;
  multiple: number;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  thesis: string;
  model: {
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  thesis: string;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  /** The watchlist's slugs, in snapshot order: the dashboard's WATCHLIST badge reads this list,
   *  never the rank, because a watchlist protocol can rank below the floor's size. */
  watchlist: string[];
  board_size: number;
  early_size: number;
  live_size: number;
  category_multiples: CategoryMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a sorted list of numbers; null when the list is empty. */
function median(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool,
 *  and not infrastructure that moves or stakes other protocols' assets. A bridge carries value
 *  between chains and a staking pool stakes a chain's own asset: neither is a token launch, so
 *  neither is ranked. The watchlist floor still holds: a watchlist slug is ranked whatever its
 *  category, and the board refuses a board that misses one. */
const NON_LAUNCH_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Staking Pool']);

export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    p.category !== 'CEX' &&
    !VERSIONED.test(p.name) &&
    !NON_LAUNCH_CATEGORIES.has(p.category ?? '')
  );
}

/**
 * The category multiples, derived from the snapshot itself: for each category, the median
 * market-cap-per-TVL of its live-token peers, shrunk toward the global median with a prior weight
 * of `category_prior_weight` and clamped to [floor, cap]. A category with no live peer, and a
 * protocol with no category, take the global median. The list is sorted by category name so the
 * output is byte-stable.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): CategoryMultiple[] {
  const live = snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.tvl_usd > 0,
  );
  const allRatios = live.map((p) => (p.mcap_usd as number) / p.tvl_usd).sort((a, b) => a - b);
  const global = median(allRatios) ?? 0.25;
  const byCategory = new Map<string, number[]>();
  for (const p of live) {
    const list = byCategory.get(p.category as string) ?? [];
    list.push((p.mcap_usd as number) / p.tvl_usd);
    byCategory.set(p.category as string, list);
  }
  const categories = new Set<string>();
  for (const p of snapshot.protocols) if (p.category !== null) categories.add(p.category);
  categories.add('Other');
  const out: CategoryMultiple[] = [];
  for (const category of [...categories].sort()) {
    const ratios = (byCategory.get(category) ?? []).sort((a, b) => a - b);
    const peerMedian = median(ratios);
    const n = ratios.length;
    const shrunk =
      peerMedian === null
        ? global
        : (n * peerMedian + model.category_prior_weight * global) / (n + model.category_prior_weight);
    const multiple = Math.min(
      model.category_multiple_cap,
      Math.max(model.category_multiple_floor, shrunk),
    );
    out.push({ category, live_peers: n, peer_median: peerMedian, multiple: round4(multiple) });
  }
  return out;
}

/** The multiple a category gets, from a multiples table built by categoryMultiples. */
function multipleFor(category: string | null, multiples: CategoryMultiple[]): number {
  const row = multiples.find((m) => m.category === (category ?? 'Other'));
  return row !== undefined ? row.multiple : 0.25;
}

/** The four multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  multiples: CategoryMultiple[],
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; catMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max_chains);
  const breadthMult = 1 + model.breadth_per_chain * extraChains;
  const catMult = multipleFor(protocol.category, multiples);
  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * catMult * growthMult * maturityMult * breadthMult),
  );
  return { implied, growthPct, growthMult, maturityMult, breadthMult, catMult, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A compact dollar figure for the thesis sentence. */
function shortUsd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

/** One sentence per row, built only from the row's own figures: why it ranks where it does. */
export function thesisFor(
  p: SnapshotProtocol,
  age: number | null,
  catMult: number,
  growthPct: number,
  implied: number,
): string {
  const ageText =
    age === null
      ? 'with no listing date on record'
      : age >= 365
        ? `after ${(age / 365).toFixed(1)} years with no token`
        : `after ${age} days with no token`;
  const growthText =
    p.change_7d === null
      ? 'no 7-day change reported'
      : `${growthPct > 0 ? '+' : ''}${growthPct.toFixed(2)}% TVL in 7 days`;
  const categoryText = p.category ?? 'an uncategorised protocol';
  return `${p.name} holds ${shortUsd(p.tvl_usd)} of TVL as ${categoryText} ${ageText}; ${growthText}, and live ${p.category ?? 'uncategorised'} peers trade at ${catMult.toFixed(2)}x TVL, so the model prices a launch at ${shortUsd(implied)}.`;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('payment')) return `Pay $${capital} through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('governance') || c.includes('incentive')) return `Deposit $${capital} into ${name} on ${chain} and vote once with the position.`;
  if (c.includes('chain')) return `Bridge $${capital} to ${name}'s chain and use one of its apps.`;
  if (c.includes('cedefi')) return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** One farm step's call, from the protocol's own figures: FARM means the step earns its cost,
 *  SKIP means it does not. The call differs per protocol because the figures differ: implied
 *  value, 7-day growth, age with no token and the capital at stake. A step with no call is a
 *  step no two protocols can tell apart. */
function farmVerdicts(
  p: SnapshotProtocol,
  age: number | null,
  implied: number,
  growthPct: number | null,
): string[] {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const growth =
    growthPct === null
      ? 'no 7-day change reported'
      : `${growthPct > 0 ? '+' : ''}${growthPct.toFixed(2)}% in 7 days`;
  const ageText = age === null ? 'no listing date on record' : `${age} days with no token`;
  const growing = growthPct !== null && growthPct > 0;
  const shrinking = growthPct !== null && growthPct < -20;
  return [
    implied >= 25_000_000
      ? `Verdict: FARM — implied value clears $25M, so a dedicated wallet is worth it.`
      : `Verdict: SKIP — implied value is under $25M, so farm it from your main wallet instead.`,
    shrinking
      ? `Verdict: SKIP — TVL ${growth}: do not add fresh capital to a shrinking protocol.`
      : implied < 10_000_000
        ? `Verdict: SKIP — implied value is under $10M, so the position is too small to chase.`
        : `Verdict: FARM — TVL ${growth} and implied value clears $10M, so the position earns its capital.`,
    growing
      ? `Verdict: FARM — TVL is growing, so weekly activity compounds.`
      : `Verdict: SKIP — TVL ${growth}, so weekly actions add little; one qualifying action a month is enough.`,
    hold > 30
      ? `Verdict: FARM — ${ageText}, so the ${hold}-day hold is what gets the position counted.`
      : `Verdict: SKIP — ${ageText}, so keep the 30-day minimum only; a longer hold adds nothing.`,
    age === null || age < 365
      ? `Verdict: FARM — ${ageText}, so the points page can still change; check it monthly.`
      : `Verdict: SKIP — ${ageText} and still no launch, so the points page rarely changes; check it quarterly.`,
    capital >= 100
      ? `Verdict: FARM — $${capital} at stake, so keep it in one wallet; splitting it invites a filter.`
      : `Verdict: SKIP — only $${capital} at stake, so splitting gains nothing anyway.`,
    (age !== null && age >= 365) || implied >= 100_000_000
      ? `Verdict: FARM — ${ageText}, so keep the log ready to exit fast when the launch lands.`
      : `Verdict: SKIP — the launch is far off, so a light log is enough for now.`,
  ];
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost, a time, and its own
 * FARM/SKIP verdict from the protocol's figures. The plan is derived from the protocol's
 * own record (category, chains, TVL, age, implied value, 7-day growth), never from a
 * hand-written list of names. The seventh step is the exit: how to leave without losing
 * the record of the position.
 */
export function farmSteps(
  p: SnapshotProtocol,
  age: number | null,
  implied: number,
  growthPct: number | null,
): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const gas = capital >= 150 ? 8 : 4;
  const verdicts = farmVerdicts(p, age, implied, growthPct);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and vary the day you do it.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Open the protocol's own points or rewards page once a month and check the position is counted; claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes a month',
    },
    {
      text: `Never split the same funds across many wallets for this protocol: one real position beats ten thin ones, and thin ones get filtered.`,
      cost: 'nothing, it is a warning',
      time: 'no time',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log, and unwind in the reverse order you entered so nothing is left locked.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
  return steps.map((s, i) => ({ ...s, text: `${s.text} ${verdicts[i]}` }));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  multiples: CategoryMultiple[],
  model: ModelConstants = MODEL,
): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable pre-token protocol below the watchlist floor, by TVL.
  // Never a replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, multiples, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    thesis: thesisFor(s.p, s.age, s.catMult, s.growthPct, s.implied),
    model: {
      category_multiple: s.catMult,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age, s.implied, s.p.change_7d === null ? null : s.growthPct).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    thesis: row.thesis,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData; multiples: CategoryMultiple[] } {
  const multiples = categoryMultiples(snapshot, model);
  const board = buildBoard(snapshot, multiples, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    watchlist: [...snapshot.watchlist],
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    category_multiples: multiples,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar, multiples };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

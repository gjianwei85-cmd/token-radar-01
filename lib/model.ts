// model.ts — the scoring core of the token launch radar.
//
// Pipeline: a sealed DefiLlama snapshot goes in; a ranked board of pre-token
// protocols comes out. Every watchlist slug is on the board (that list is the
// floor), and the board also carries rankable pre-token protocols below the
// watchlist floor, because finding those early is the radar's whole job.
//
// A protocol counts as pre-token when its snapshot record shows no token at
// all: no market cap, no CoinGecko id, no symbol. Protocols that already trade
// are never ranked; they are reported separately, at the market's own prices.
//
// The implied value of a pre-token protocol is built from snapshot figures
// only. The one price-like input, the market-cap-to-TVL multiple, is not
// picked by hand: it is measured from the snapshot's own live-token protocols,
// category by category, with a global median as the fallback:
//
//   multiple   = median(mcap / tvl) over live protocols in the same category
//                (needs at least 3 comparables, otherwise the global median),
//                clamped into [0.05, 1.5]
//   growth     = the 7-day TVL change, clamped into [-60, 120] percent
//   growthMult = 1 + (growth / 100) * 0.5
//   maturity   = 0.6 + min(ageDays, 1095) / 1095 * 0.4, where an unknown age
//                is replaced by the median known age of pre-token protocols
//   implied    = max(1, round(tvl * multiple * growthMult * maturity))
//
// Measured on this snapshot the calibration lands near 0.13x for lending,
// 0.34x for dexes and 1x for bridges, with a 0.246x global median over 119
// comparables. No protocol is ever named in the code: one function scores all.

/** One protocol record, exactly the ten fields the sealed snapshot carries. */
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

/** The snapshot document as a whole. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Tunable constants of the model; the dashboard prints them next to the board. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** Version tag shown by the dashboard and quoted in the entry's README. */
export const MODEL_VERSION = 'radar-2';

/** Cap on early (below-the-floor) rows the board adds beyond the watchlist. */
export const EARLY_ROWS = 400;

/** Cap on live-token rows kept aside for the dashboard's Live token view. */
export const LIVE_ROWS = 24;

/** A category needs at least this many live comparables to earn its own multiple. */
export const MIN_CATEGORY_COMPARABLES = 3;

/** A calibrated multiple is never allowed outside this band. */
export const MULTIPLE_FLOOR = 0.05;
export const MULTIPLE_CAP = 1.5;

/** One category's measured multiple and the number of comparables behind it. */
export interface CategoryMultiple {
  category: string;
  multiple: number;
  n: number;
}

/** Everything the snapshot's own live market teaches the model. */
export interface Calibration {
  global_multiple: number;
  global_n: number;
  unknown_age_days: number;
  categories: CategoryMultiple[];
}

/** A single farm-plan step before it is flattened to one string. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One ranked row of board.json. */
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
  model: {
    multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The compact per-row shape written into data.js for the dashboard. */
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
  multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

/** A protocol whose token already trades: shown at market value, never scored. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The full dataset the dashboard renders: board, live set, calibration, model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Raised when the snapshot document is not in the shape this model scores. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const MS_PER_DAY = 86_400_000;

function asFinite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampTo(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function medianOf(values: number[]): number {
  const ordered = values.slice().sort((x, y) => x - y);
  const half = Math.floor(ordered.length / 2);
  if (ordered.length % 2 === 1) return ordered[half]!;
  return (ordered[half - 1]! + ordered[half]!) / 2;
}

function bySlugAsc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whole days between the listing date and the snapshot date; null if unusable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const days = Math.floor((end - start) / MS_PER_DAY);
  return days < 0 ? 0 : days;
}

/** True when the record shows no token: no market cap, no Gecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// Names ending in a version marker are pools or redeploys of another protocol.
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Rankable means pre-token, not an exchange, and not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category === 'CEX') return false;
  return !VERSION_SUFFIX.test(p.name);
}

/**
 * Measure the multiples from the snapshot itself. Live-token protocols are
 * the comparables: what the market pays per dollar of TVL, per category.
 * Categories with too few comparables fall back to the global median, and
 * the unknown-age fallback is the median known age of pre-token protocols.
 */
export function computeCalibration(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const comparables = snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.category !== 'CEX' && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0,
  );
  const clampMultiple = (n: number): number => clampTo(n, MULTIPLE_FLOOR, MULTIPLE_CAP);

  let globalMultiple = model.base_multiple;
  if (comparables.length > 0) {
    globalMultiple = clampMultiple(medianOf(comparables.map((p) => p.mcap_usd! / p.tvl_usd)));
  }

  const ratiosByCategory = new Map<string, number[]>();
  for (const p of comparables) {
    const key = p.category ?? 'Other';
    const bucket = ratiosByCategory.get(key);
    if (bucket === undefined) ratiosByCategory.set(key, [p.mcap_usd! / p.tvl_usd]);
    else bucket.push(p.mcap_usd! / p.tvl_usd);
  }
  const categories: CategoryMultiple[] = [];
  for (const [category, ratios] of ratiosByCategory) {
    if (ratios.length < MIN_CATEGORY_COMPARABLES) continue;
    categories.push({ category, multiple: clampMultiple(medianOf(ratios)), n: ratios.length });
  }
  categories.sort((x, y) => y.n - x.n || bySlugAsc(x.category, y.category));

  const knownAges: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age !== null) knownAges.push(age);
  }
  const unknownAge = knownAges.length > 0 ? Math.round(medianOf(knownAges)) : model.unknown_age_days;

  return {
    global_multiple: globalMultiple,
    global_n: comparables.length,
    unknown_age_days: unknownAge,
    categories,
  };
}

/** The multiple that applies to one protocol: its category's, else the global one. */
export function multipleFor(protocol: SnapshotProtocol, calibration: Calibration): number {
  const wanted = protocol.category ?? 'Other';
  for (const entry of calibration.categories) {
    if (entry.category === wanted) return entry.multiple;
  }
  return calibration.global_multiple;
}

/** Score a single protocol: implied value plus every factor that produced it. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  calibration: Calibration,
): { implied: number; multiple: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const multiple = multipleFor(protocol, calibration);
  const growthPct = clampTo(asFinite(protocol.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const effectiveAge = clampTo(age ?? calibration.unknown_age_days, 0, model.maturity_days);
  const maturityMult = model.maturity_floor + (effectiveAge / model.maturity_days) * model.maturity_range;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, growthPct, growthMult, maturityMult, age };
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** Headline counts the entrypoint and the dashboard both quote. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/**
 * Build the ranked board. Selection first (watchlist, then early protocols by
 * TVL), scoring second, ranks last: rank is the model's claim, assigned only
 * after every row has its implied value.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const calibration = computeCalibration(snapshot, model);
  const index = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) index.set(p.slug, p);

  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const hit = index.get(slug);
    if (hit !== undefined) chosen.set(slug, hit);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((x, y) => y.tvl_usd - x.tvl_usd || bySlugAsc(x.slug, y.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  interface Scored {
    p: SnapshotProtocol;
    implied: number;
    multiple: number;
    growthPct: number;
    growthMult: number;
    maturityMult: number;
    age: number | null;
  }
  const scored: Scored[] = [];
  for (const p of chosen.values()) {
    const s = impliedValue(p, snapshot.as_of, model, calibration);
    scored.push({
      p,
      implied: s.implied,
      multiple: s.multiple,
      growthPct: s.growthPct,
      growthMult: s.growthMult,
      maturityMult: s.maturityMult,
      age: s.age,
    });
  }
  scored.sort((x, y) => y.implied - x.implied || bySlugAsc(x.p.slug, y.p.slug));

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
    model: {
      // Kept at full precision on purpose: the dashboard recomputes the row
      // from this multiple, and a rounded one would drift from the board.
      multiple: s.multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** Flatten one step to a single line: action, then cost, then time. */
export function stepText(step: FarmStep): string {
  let line = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (line.length > 600) line = `${line.slice(0, 596)}...`;
  if (line.length < 20) line = `${line} Hold the position and check the protocol's own page.`;
  return line;
}

function firstChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function positionSize(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdingDays(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's headline action, phrased so a farmer can follow it directly. */
function headlineAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('money market')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('aggregator')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('launchpad') || c.includes('farm')) return `Commit $${capital} to ${name}'s current pool on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * Seven steps per protocol, each with an action, a cost and a time. Every
 * step is derived from the protocol's own record — category, chains, TVL and
 * age — never from a hand-kept list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = firstChain(p);
  const capital = positionSize(p);
  const hold = holdingDays(age);
  const steps: FarmStep[] = [];

  steps.push({
    text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
    cost: 'under $3 of gas for the first transaction',
    time: '5 minutes',
  });
  steps.push({
    text: headlineAction(p, capital, chain),
    cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
    time: '15 minutes to set up',
  });
  if (p.chains.length > 1) {
    steps.push({
      text: `Repeat the same position on ${p.chains[1]!} with half the capital, so the activity spans two chains instead of one.`,
      cost: `$${Math.round(capital / 2)} of capital and about $3 of gas`,
      time: '15 minutes',
    });
  } else {
    steps.push({
      text: `Make a second qualifying action in the same app, such as a swap or a vote, so the wallet shows more than one action type.`,
      cost: 'about $2 of gas',
      time: '10 minutes',
    });
  }
  steps.push({
    text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
    cost: 'about $2 of gas a week',
    time: '10 minutes a week',
  });
  steps.push({
    text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
    cost: `the $${capital} stays in the position`,
    time: `${hold} days`,
  });
  if (age !== null && age < 180) {
    steps.push({
      text: `This protocol is young, so check its points or rewards page every week: new programs often open after the first months. Claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes a week',
    });
  } else {
    steps.push({
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    });
  }
  steps.push({
    text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
    cost: 'nothing but the log',
    time: '5 minutes',
  });
  return steps;
}

/** Live-token protocols by market cap, for the dashboard's separate live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.category !== 'CEX');
  live.sort((x, y) => (y.mcap_usd ?? 0) - (x.mcap_usd ?? 0) || y.tvl_usd - x.tvl_usd);
  return live.slice(0, LIVE_ROWS).map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd,
    change_7d: p.change_7d,
  }));
}

/** Shrink one board row to the compact shape data.js carries. */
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
    multiple: row.model.multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
  };
}

/** Board plus dashboard dataset, from one pass over the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const calibration = computeCalibration(snapshot, model);
  const live = liveRows(snapshot);
  let earlyCount = 0;
  for (const row of board) {
    if (!snapshot.watchlist.includes(row.slug)) earlyCount += 1;
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: { ...model, unknown_age_days: calibration.unknown_age_days },
    model_version: MODEL_VERSION,
    calibration,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: earlyCount,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Parse and validate a snapshot document; anything off-shape is refused. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (!isRecord(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  if (typeof raw.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof raw.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof raw.floor_usd !== 'number' || !Number.isSafeInteger(raw.floor_usd) || raw.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(raw.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(raw.watchlist) || raw.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols: SnapshotProtocol[] = raw.protocols.map((entry, i) => {
    if (!isRecord(entry)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    if (typeof entry.slug !== 'string' || typeof entry.name !== 'string' || typeof entry.tvl_usd !== 'number' || !Number.isFinite(entry.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    const chains: string[] = [];
    if (Array.isArray(entry.chains)) {
      for (const c of entry.chains) if (typeof c === 'string') chains.push(c);
    }
    return {
      slug: entry.slug,
      name: entry.name,
      category: stringOrNull(entry.category),
      chains,
      tvl_usd: entry.tvl_usd,
      change_7d: numberOrNull(entry.change_7d),
      mcap_usd: numberOrNull(entry.mcap_usd),
      listed_at: stringOrNull(entry.listed_at),
      gecko_id: stringOrNull(entry.gecko_id),
      symbol: stringOrNull(entry.symbol),
    };
  });
  return {
    as_of: raw.as_of,
    source: raw.source,
    floor_usd: raw.floor_usd,
    protocols,
    watchlist: raw.watchlist as string[],
  };
}

/** Null when the board is gate-shaped; otherwise the first reason it is not. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const covered = new Set<string>();
  for (const row of board) covered.add(row.slug);
  const missing = snapshot.watchlist.filter((slug) => !covered.has(slug));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  const ranks = board.map((row) => row.rank).sort((x, y) => x - y);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const row of board) {
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      if (step.length < 20 || step.length > 600) return `${row.slug} has a farm step of ${step.length} characters`;
    }
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `${row.slug} has implied value ${row.implied_value_usd}`;
    }
  }
  return null;
}

/** The dashboard's dataset as one self-contained script: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/*
 * Full-board regression test against real, captured Underdog data
 * (test/fixtures/lines-sample.json — pulled straight from the HAR, not
 * synthetic). This cannot click real buttons (no live browser available
 * here) but it exhaustively checks every game/market/player the real API
 * returned, plus randomized round-trip checks on the exact selectors
 * automation.js would build, against the raw payload.
 *
 * Run: node test/board.test.js
 */
const assert = require('node:assert');
const path = require('node:path');
const { normalizeBoard } = require('../server/board');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const raw = require(path.join(__dirname, 'fixtures', 'lines-sample.json'));

const warnings = [];
const failures = [];

function warn(msg) { warnings.push(msg); }
function fail(msg) { failures.push(msg); }

// ---- 1. Normalize and sanity-check the shape ----
const board = normalizeBoard(raw);
assert(Array.isArray(board.games), 'board.games must be an array');
console.log(`Loaded ${board.games.length} games from the real fixture.`);

const rawGameCount = Object.keys(raw.games || {}).length;
if (board.games.length === 0 && rawGameCount > 0) {
  fail(`normalizeBoard produced 0 games but raw payload has ${rawGameCount} games entries.`);
}

// ---- 2. Exhaustive pass over every game/market/row ----
let totalRows = 0;
let overOnlyRows = 0;
let underOnlyRows = 0;
let bothSidesRows = 0;
let missingPlayerName = 0;
const seenOptionIds = new Set();
const duplicateOptionIds = new Set();
const eventNameToGameIds = new Map();
const unmappedStats = new Set();

// Recompute the stat->market-title map the same way board.js does, so we can
// flag any stat key in the real data that isn't covered yet.
const KNOWN_STATS = new Set([
  'points', 'rebounds', 'assists', 'three_pointers_made', 'steals', 'blocks',
  'blocks_steals', 'pts_rebs_asts', 'pts_rebs', 'pts_asts', 'rebs_asts',
]);

for (const line of Object.values(raw.over_under_lines || {})) {
  const overUnder = line.over_under;
  if (!overUnder || !overUnder.appearance_stat) continue;
  const stat = overUnder.appearance_stat.stat;
  if (stat && !KNOWN_STATS.has(stat)) unmappedStats.add(stat);
}

for (const game of board.games) {
  if (!/^.+ @ .+$/.test(game.eventName) && !/^.+ vs .+$/.test(game.eventName)) {
    warn(`Game "${game.eventName}" (id ${game.gameId}) doesn't match the expected "TEAM @ TEAM" text pattern used for game-pill matching.`);
  }
  if (eventNameToGameIds.has(game.eventName)) {
    fail(`Duplicate eventName "${game.eventName}" shared by gameIds ${eventNameToGameIds.get(game.eventName)} and ${game.gameId} — text-based game-pill matching would be ambiguous between these two.`);
  } else {
    eventNameToGameIds.set(game.eventName, game.gameId);
  }

  for (const [marketTitle, rows] of Object.entries(game.markets)) {
    for (const row of rows) {
      totalRows += 1;
      if (!row.player) missingPlayerName += 1;

      const hasOver = !!row.over;
      const hasUnder = !!row.under;
      if (hasOver && hasUnder) bothSidesRows += 1;
      else if (hasOver) overOnlyRows += 1;
      else if (hasUnder) underOnlyRows += 1;
      else fail(`Row for ${row.player} in ${game.eventName} / ${marketTitle} has neither an over nor under option.`);

      for (const side of [row.over, row.under]) {
        if (!side) continue;
        if (!UUID_RE.test(side.optionId)) {
          fail(`optionId "${side.optionId}" for ${row.player} (${marketTitle}) is not a well-formed UUID — selector [data-testid="option-${side.optionId}"] would still technically work, but this is unexpected shape, worth a second look.`);
        }
        if (seenOptionIds.has(side.optionId)) duplicateOptionIds.add(side.optionId);
        seenOptionIds.add(side.optionId);
      }
    }
  }
}

if (missingPlayerName > 0) {
  warn(`${missingPlayerName} row(s) have no resolvable player name (selection_header missing on both options).`);
}
if (overOnlyRows > 0) {
  warn(`${overOnlyRows} row(s) are Over-only (no Under button will render) — UI already hides the missing button, automation just needs a valid option on whichever side is tapped, which it does.`);
}
if (underOnlyRows > 0) {
  warn(`${underOnlyRows} row(s) are Under-only.`);
}
if (duplicateOptionIds.size > 0) {
  fail(`${duplicateOptionIds.size} optionId(s) appear more than once across the board: ${[...duplicateOptionIds].slice(0, 5).join(', ')}${duplicateOptionIds.size > 5 ? ', ...' : ''}`);
}
if (unmappedStats.size > 0) {
  warn(`Stat key(s) present in real data but not in board.js's MARKET_TITLES map (falls back to display_stat, which may not match the real market tab's title exactly): ${[...unmappedStats].join(', ')}`);
}

console.log(`\nTotals: ${totalRows} player/market rows across ${board.games.length} games.`);
console.log(`  both-sides: ${bothSidesRows}, over-only: ${overOnlyRows}, under-only: ${underOnlyRows}`);
console.log(`  distinct option ids: ${seenOptionIds.size}`);

// ---- 3. Randomized round-trip test: build the exact selectors ----
// automation.js would use for N random picks, and verify they resolve back
// to a real, unique entry in the raw payload (catching anything that only
// "looks right" in the normalized shape but wouldn't actually match live DOM).
function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

const allRows = [];
for (const game of board.games) {
  for (const [marketTitle, rows] of Object.entries(game.markets)) {
    for (const row of rows) {
      for (const sideName of ['over', 'under']) {
        if (row[sideName]) allRows.push({ game, marketTitle, row, side: row[sideName], sideName });
      }
    }
  }
}

const SAMPLE_SIZE = Math.min(25, allRows.length);
console.log(`\nRandom round-trip check on ${SAMPLE_SIZE} picks out of ${allRows.length} possible:`);

let roundTripFailures = 0;
const sampleLog = [];
for (let i = 0; i < SAMPLE_SIZE; i++) {
  const pick = pickRandom(allRows);
  const selector = `[data-testid="option-${pick.side.optionId}"]`;
  const gamePillLocatorText = pick.game.eventName;
  const marketTabSelector = `button[data-testid="button"][title="${pick.marketTitle}"]`;

  // Round-trip: does this optionId actually exist in the raw payload under
  // an over_under_line whose appearance_stat resolves to this same game?
  let found = false;
  for (const line of Object.values(raw.over_under_lines || {})) {
    const opt = (line.options || []).find((o) => o.id === pick.side.optionId);
    if (!opt) continue;
    const matchId = line.over_under?.appearance_stat?.match_id;
    const rawGame = raw.games?.[String(matchId)];
    if (rawGame && rawGame.abbreviated_title === pick.game.eventName) {
      found = true;
      break;
    }
  }
  if (!found) {
    roundTripFailures += 1;
    fail(`Round-trip failed for ${pick.row.player} / ${pick.marketTitle} / ${pick.sideName}: optionId ${pick.side.optionId} does not map back to game "${pick.game.eventName}" in the raw payload.`);
  }

  sampleLog.push(
    `  - ${pick.row.player} | ${pick.game.eventName} | ${pick.marketTitle} | ${pick.sideName} ${pick.row.lineValue} -> ${selector} | game pill text: "${gamePillLocatorText}" | market tab: ${marketTabSelector}`
  );
}
console.log(sampleLog.join('\n'));

// ---- 4. Edge case: games with zero markets (shouldn't happen, but check) ----
const emptyMarketGames = board.games.filter((g) => Object.keys(g.markets).length === 0);
if (emptyMarketGames.length > 0) {
  warn(`${emptyMarketGames.length} game(s) resolved with zero markets: ${emptyMarketGames.map((g) => g.eventName).join(', ')}`);
}

// ---- Report ----
console.log('\n================ RESULTS ================');
console.log(`Failures: ${failures.length}`);
failures.forEach((f) => console.log(`  FAIL: ${f}`));
console.log(`Warnings: ${warnings.length}`);
warnings.forEach((w) => console.log(`  WARN: ${w}`));
console.log('===========================================');

if (failures.length > 0) {
  process.exitCode = 1;
}

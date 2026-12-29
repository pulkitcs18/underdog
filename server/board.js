// Confirmed live (2026-12-29): these endpoints return real board data with
// no auth/device headers needed when called directly (outside the browser) —
// CORS only restricts in-page `fetch`, not a server-side request, so board
// reads never need to touch the user's live Chrome tab at all. This also
// means polling can never disturb a slip the user is building by hand.
// product_experience_id / state_config_id are fixed config values captured
// from a real session; override via env vars if Underdog ever changes them
// or if this is run from a different jurisdiction.
const PRODUCT_EXPERIENCE_ID = process.env.UD_PRODUCT_EXPERIENCE_ID || '018e1234-5678-9abc-def0-123456789002';
const STATE_CONFIG_ID = process.env.UD_STATE_CONFIG_ID || '064b45e4-1d17-4a99-b421-bef3efa3b27c';

// The sport-wide call only returns a sparse "lobby preview" (a couple of
// lines per game) — confirmed live: 8 games, 20 lines, almost all Points.
// It's used here only to discover today's games/match_ids.
const SPORT_BOARD_URL =
  'https://api.underdogfantasy.com/v1/lobbies/content/lines' +
  '?include_live=true' +
  '&product=fantasy' +
  `&product_experience_id=${PRODUCT_EXPERIENCE_ID}` +
  '&show_mass_option_markets=false' +
  '&sport_id=NBA' +
  `&state_config_id=${STATE_CONFIG_ID}`;

// Scoping the same endpoint to one match_id returns the FULL market set for
// that game (Points, Rebounds, Assists, 3PM, combos) — confirmed live: one
// game alone returned as many lines as the entire sport-wide call. So full
// board coverage means one call per game, merged together.
function matchLinesUrl(matchId) {
  return (
    'https://api.underdogfantasy.com/v1/lobbies/content/lines' +
    '?include_live=true' +
    `&match_id=${matchId}` +
    '&match_type=Game' +
    '&product=fantasy' +
    `&product_experience_id=${PRODUCT_EXPERIENCE_ID}` +
    '&show_mass_option_markets=false' +
    `&state_config_id=${STATE_CONFIG_ID}`
  );
}

// Market tab titles, keyed by the API's `appearance_stat.stat` value.
// Extend this as you confirm more tab titles from the real site.
const MARKET_TITLES = {
  points: 'Points',
  rebounds: 'Rebounds',
  assists: 'Assists',
  three_pointers_made: '3-Pointers Made', // kept in case Underdog uses this key elsewhere
  three_points_made: '3-Pointers Made', // confirmed live key (2026-12-29)
  steals: 'Steals',
  blocks: 'Blocks',
  blocks_steals: 'Blocks + Steals',
  pts_rebs_asts: 'Combo Picks',
  pts_rebs: 'Combo Picks',
  pts_asts: 'Combo Picks',
  rebs_asts: 'Combo Picks',
};

async function fetchRawBoard() {
  const sportRes = await fetch(SPORT_BOARD_URL);
  if (!sportRes.ok) {
    throw new Error(`sport board fetch failed: ${sportRes.status}`);
  }
  const sportData = await sportRes.json();
  const games = sportData.games || {};
  const matchIds = [...new Set(Object.values(games).map((g) => g.id))];

  const merged = {
    games: { ...games },
    over_under_lines: {},
    players: { ...(sportData.players || {}) },
    teams: { ...(sportData.teams || {}) },
  };

  // Sequential, not parallel: today's slate is ~8-15 games, and pacing these
  // one at a time (rather than firing them all at once every poll cycle)
  // keeps this from looking like a burst-scraping pattern against Underdog's
  // own API.
  for (const matchId of matchIds) {
    try {
      const res = await fetch(matchLinesUrl(matchId));
      if (!res.ok) continue; // skip this one game for this cycle, keep the rest
      const data = await res.json();
      Object.assign(merged.over_under_lines, data.over_under_lines || {});
      Object.assign(merged.players, data.players || {});
      Object.assign(merged.teams, data.teams || {});
      if (data.games) Object.assign(merged.games, data.games);
    } catch {
      // network blip on one game — keep going, don't fail the whole poll
    }
  }

  return merged;
}

// Shapes the raw API payload into: games -> markets -> players, with every
// field the UI and the automation click-sequence need, nothing more.
function normalizeBoard(raw) {
  const { players = {}, teams = {}, games = {}, over_under_lines: overUnderLines = {} } = raw;

  const gamesOut = new Map();

  for (const line of Object.values(overUnderLines)) {
    const overUnder = line.over_under;
    if (!overUnder || !overUnder.appearance_stat) continue;

    const { appearance_id: appearanceId, stat, display_stat: displayStat, match_id: matchId } =
      overUnder.appearance_stat;

    const game = games[String(matchId)];
    if (!game) continue;

    const marketTitle = MARKET_TITLES[stat] || displayStat;

    if (!gamesOut.has(game.id)) {
      gamesOut.set(game.id, {
        gameId: game.id,
        eventName: game.abbreviated_title, // exact text shown on the game-pill button
        fullTitle: game.full_team_names_title,
        startsAt: game.match_progress || null,
        markets: new Map(),
      });
    }
    const gameEntry = gamesOut.get(game.id);

    if (!gameEntry.markets.has(marketTitle)) {
      gameEntry.markets.set(marketTitle, []);
    }

    const overOption = line.options.find((o) => o.choice_id === 'over__');
    const underOption = line.options.find((o) => o.choice_id === 'under__');
    if (!overOption && !underOption) continue;

    const playerId = overOption?.selection_header || underOption?.selection_header;

    gameEntry.markets.get(marketTitle).push({
      appearanceId,
      overUnderLineId: line.id,
      player: playerId,
      statDisplay: displayStat,
      lineValue: line.stat_value,
      over: overOption
        ? { optionId: overOption.id, multiplier: overOption.payout_multiplier, americanPrice: overOption.american_price }
        : null,
      under: underOption
        ? { optionId: underOption.id, multiplier: underOption.payout_multiplier, americanPrice: underOption.american_price }
        : null,
    });
  }

  return {
    games: [...gamesOut.values()]
      .map((g) => ({
        ...g,
        markets: Object.fromEntries(g.markets),
      }))
      .sort((a, b) => a.eventName.localeCompare(b.eventName)),
  };
}

module.exports = { fetchRawBoard, normalizeBoard };

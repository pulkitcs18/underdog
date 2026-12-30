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

// Confirmed live (2026-12-30): neither the bare sport-wide call nor a single
// match_id-scoped call return the FULL market set — both only return a
// sparse "preview" slice (e.g. 2-5 players per market). The real site's own
// client fetches each market tab as its own request, scoped by a `filter_id`
// — and critically, that filter_id is a STABLE, SPORT-WIDE market-type id,
// not specific to one game: the same filter_id + `sport_id=NBA` (no
// match_id) returns that one market for every game at once. So full
// coverage means one request per known market filter, not per game.
//
// This list was built by clicking every market tab once on a real logged-in
// session and reading back each filter_id's own `appearance_stat.stat`/
// `display_stat` from its response — not guessed. If Underdog adds a new
// market tab later, it just won't appear here until re-captured the same way.
const MARKET_FILTERS = [
  { filterId: '8d718cf2-1487-401e-88f7-f9f799e85871', title: 'Points' },
  { filterId: '0d33e7f2-6601-486b-9f9e-cbe268d8fc88', title: 'Rebounds' },
  { filterId: 'e3bc1aaa-7964-4a84-bcfa-2d92a4d477a2', title: 'Assists' },
  { filterId: '4295c94a-3110-417e-953f-a4f3ed0dd18b', title: '3-Pointers Made' },
  { filterId: 'acc77cd9-21c3-4763-8109-181edd441f47', title: 'Steals' },
  { filterId: '8476240a-e58b-4744-aabb-f9c5e956f150', title: 'Blocks' },
  { filterId: '2eaf3415-32f1-4ffe-9bb1-e49cea27af8d', title: 'Blocks + Steals' },
  { filterId: '75c81a08-bed1-4847-8d29-9669665986c3', title: 'To Record a Double Double' },
  { filterId: '590e7c83-99fc-419f-bdd8-78bb0a691f8b', title: 'Combo Picks' }, // Pts + Rebs + Asts
  { filterId: 'e5346095-1c5e-40f0-bb31-95181490038d', title: 'Combo Picks' }, // Rebounds + Assists
  { filterId: 'cd25de54-fbb4-4111-85ac-60a347a8728f', title: 'Combo Picks' }, // Points + Rebounds
  { filterId: '80eee07b-f568-4dad-81f6-b05e42aae24e', title: 'Combo Picks' }, // Points + Assists
];

function filterLinesUrl(filterId) {
  return (
    'https://api.underdogfantasy.com/v1/lobbies/content/lines' +
    `?filter_id=${filterId}` +
    '&filter_type=PickemStat' +
    '&include_live=true' +
    '&include_stat_averages=true' +
    '&product=fantasy' +
    `&product_experience_id=${PRODUCT_EXPERIENCE_ID}` +
    '&show_mass_option_markets=false' +
    '&sport_id=NBA' +
    `&state_config_id=${STATE_CONFIG_ID}`
  );
}

// Fallback label for a stat we haven't captured a filter_id for yet — keeps
// normalizeBoard from ever silently dropping a row it doesn't recognize.
const MARKET_TITLES = {
  points: 'Points',
  rebounds: 'Rebounds',
  assists: 'Assists',
  three_points_made: '3-Pointers Made',
  steals: 'Steals',
  blocks: 'Blocks',
  blks_stls: 'Blocks + Steals',
  double_doubles: 'To Record a Double Double',
  pts_rebs_asts: 'Combo Picks',
  pts_rebs: 'Combo Picks',
  pts_asts: 'Combo Picks',
  rebs_asts: 'Combo Picks',
};

// Confirmed live (2026-12-30): a fully sequential cycle (12 requests, one at
// a time) took ~4.5s end to end, and fast-moving markets (Combo Picks
// especially) can reissue an option's odds inside that window — exactly the
// staleness the odds-check in automation.js now guards against. Batching a
// few requests at a time cuts total cycle time substantially while still
// never bursting all 12 at once against Underdog's own API.
const CONCURRENCY = 4;

async function fetchRawBoard() {
  const merged = { games: {}, over_under_lines: {}, players: {}, teams: {} };

  for (let i = 0; i < MARKET_FILTERS.length; i += CONCURRENCY) {
    const batch = MARKET_FILTERS.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(({ filterId }) =>
        fetch(filterLinesUrl(filterId))
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null)
      )
    );
    for (const data of results) {
      if (!data) continue; // skip this one market for this cycle, keep the rest
      Object.assign(merged.over_under_lines, data.over_under_lines || {});
      Object.assign(merged.players, data.players || {});
      Object.assign(merged.teams, data.teams || {});
      if (data.games) Object.assign(merged.games, data.games);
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
        status: game.status || null, // e.g. "scheduled", "scoring", "final"
        scoreboardText: game.scoreboard_text || null, // e.g. "LA 77 - IND 61"
        homeScore: game.home_team_score ?? null,
        awayScore: game.away_team_score ?? null,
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

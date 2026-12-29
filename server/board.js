const BOARD_URL = 'https://api.underdogfantasy.com/v1/lobbies/content/lines';

// Market tab titles, keyed by the API's `appearance_stat.stat` value.
// Extend this as you confirm more tab titles from the real site.
const MARKET_TITLES = {
  points: 'Points',
  rebounds: 'Rebounds',
  assists: 'Assists',
  three_pointers_made: '3-Pointers Made',
  steals: 'Steals',
  blocks: 'Blocks',
  blocks_steals: 'Blocks + Steals',
  pts_rebs_asts: 'Combo Picks',
  pts_rebs: 'Combo Picks',
  pts_asts: 'Combo Picks',
  rebs_asts: 'Combo Picks',
};

async function fetchRawBoard(page) {
  const data = await page.evaluate(async (url) => {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`board fetch failed: ${res.status}`);
    }
    return res.json();
  }, BOARD_URL);
  return data;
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

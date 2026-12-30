const SPORT_TITLE = 'NBA'; // only sport this build targets; extend later if needed.

// Confirmed live (2026-12-30): the sport-tab row and game-pill row only
// exist at the top lobby view. Once the live tab is drilled into a specific
// game (e.g. after building the dummy leg there), those controls aren't in
// the DOM at all — clicking the NBA tab from there times out immediately.
// Fix: browser-history back() returns to the lobby via the SPA's own
// client-side router (no full page reload), which preserves the slip —
// confirmed the dummy leg and submit button both survive it. It just needs
// a beat to re-render before the lobby controls are queryable.
async function ensureAtLobby(page) {
  const alreadyThere = await page
    .locator(`button[data-testid="button"][title="${SPORT_TITLE}"]`)
    .count();
  if (alreadyThere > 0) return;

  await page.goBack({ waitUntil: 'load', timeout: 8000 }).catch(() => {});
  await page
    .locator(`button[data-testid="button"][title="${SPORT_TITLE}"]`)
    .first()
    .waitFor({ state: 'visible', timeout: 8000 });
}

async function clickSportTab(page) {
  await ensureAtLobby(page);
  const tab = page.locator(`button[data-testid="button"][title="${SPORT_TITLE}"]`);
  await tab.first().click({ timeout: 10000 });
}

async function clickGamePill(page, eventName) {
  // Game pills have no stable id/testid — the only reliable handle is their
  // exact visible text, which matches games[].abbreviated_title from the board API.
  const label = page.locator(`span:text-is("${eventName}")`);
  const pill = label.locator('xpath=ancestor::button[1]');
  await pill.first().click({ timeout: 10000 });
}

// Being on the right game's own match_id already (checked via the URL) means
// the sport-tab/game-pill navigation can be skipped entirely — this is the
// common case of tapping several players in the same open game in a row,
// and skipping two full navigation steps meaningfully cuts click-to-submit
// latency, which matters since every second is a chance for the odds/line
// to move under a fast-updating market like Combo Picks.
function alreadyOnGame(page, matchId) {
  if (!matchId) return false;
  return page.url().includes(`match_id=${matchId}`);
}

// Confirmed live (2026-12-30): a tab's class list contains "inactive__"
// when not selected, and "active__" (without "inactive__") when it is —
// checked for "inactive__" first since that substring also contains "active".
function isTabActive(classes) {
  return !!classes && !classes.includes('inactive__') && classes.includes('active__');
}

async function clickMarketTab(page, marketTitle) {
  const tab = page.locator(`button[data-testid="button"][title="${marketTitle}"]`).first();
  const classes = await tab.getAttribute('class').catch(() => null);
  if (isTabActive(classes)) return; // already on this market tab — skip the click
  await tab.click({ timeout: 10000 });
}

// A line's VALUE changing (e.g. 19.5 -> 24.5) issues a brand-new option id,
// so a stale tap just fails to find the button at all — safe by construction.
// But the odds/multiplier on an EXISTING option id can apparently still
// update in place (confirmed live: a bet went through after odds had moved).
// So before clicking, read what the button actually displays right now and
// compare it to what the board showed when the user tapped — if it
// changed, abort instead of submitting at a different price than seen.
async function clickOption(page, optionId, expectedMultiplier) {
  const button = page.locator(`[data-testid="option-${optionId}"]`);
  // Playwright's default actionability timeout here is 30s, not 10s — a
  // stale/removed option (very common on fast-moving combo lines) would
  // otherwise take 30s to fail instead of failing fast so the user can retap.
  await button.first().scrollIntoViewIfNeeded({ timeout: 8000 });

  if (expectedMultiplier) {
    const text = (await button.first().textContent()) || '';
    const match = text.match(/(\d+(?:\.\d+)?)x/i);
    const currentMultiplier = match ? match[1] : null;
    if (currentMultiplier && currentMultiplier !== String(expectedMultiplier)) {
      throw new Error(
        `Odds changed before the click landed (was ${expectedMultiplier}x, now ${currentMultiplier}x) — bet not placed, please retap.`
      );
    }
  }

  await button.first().click({ timeout: 10000 });
}

async function clickSubmit(page) {
  const button = page.locator('[data-testid="submit-entry-button"]');
  await button.first().click({ timeout: 10000 });
}

/**
 * Full tap-to-bet sequence: navigate to the right game/market if needed,
 * click the exact Over/Under option, then immediately submit the slip.
 * The caller supplies optionId straight from the board data polled moments
 * earlier, so there is no text/fuzzy matching on the bet itself.
 */
async function placeBet(page, { eventName, marketTitle, optionId, expectedMultiplier, matchId }) {
  if (!alreadyOnGame(page, matchId)) {
    await clickSportTab(page);
    await clickGamePill(page, eventName);
  }
  await clickMarketTab(page, marketTitle);
  await clickOption(page, optionId, expectedMultiplier);
  await clickSubmit(page);
}

module.exports = {
  placeBet,
  clickSportTab,
  clickGamePill,
  clickMarketTab,
  clickOption,
  clickSubmit,
  isTabActive,
  alreadyOnGame,
};

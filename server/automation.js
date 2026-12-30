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

async function clickMarketTab(page, marketTitle) {
  const tab = page.locator(`button[data-testid="button"][title="${marketTitle}"]`);
  await tab.first().click({ timeout: 10000 });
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
  await button.first().scrollIntoViewIfNeeded();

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
async function placeBet(page, { eventName, marketTitle, optionId, expectedMultiplier }) {
  await clickSportTab(page);
  await clickGamePill(page, eventName);
  await clickMarketTab(page, marketTitle);
  await clickOption(page, optionId, expectedMultiplier);
  await clickSubmit(page);
}

module.exports = { placeBet, clickSportTab, clickGamePill, clickMarketTab, clickOption, clickSubmit };

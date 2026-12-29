const SPORT_TITLE = 'NBA'; // only sport this build targets; extend later if needed.

async function clickSportTab(page) {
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

async function clickOption(page, optionId) {
  const button = page.locator(`[data-testid="option-${optionId}"]`);
  await button.first().scrollIntoViewIfNeeded();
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
async function placeBet(page, { eventName, marketTitle, optionId }) {
  await clickSportTab(page);
  await clickGamePill(page, eventName);
  await clickMarketTab(page, marketTitle);
  await clickOption(page, optionId);
  await clickSubmit(page);
}

module.exports = { placeBet, clickSportTab, clickGamePill, clickMarketTab, clickOption, clickSubmit };

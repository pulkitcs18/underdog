const { chromium } = require('playwright-core');

const CDP_URL = process.env.CDP_URL || 'http://localhost:9222';

let browserPromise = null;

function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.connectOverCDP(CDP_URL).catch((err) => {
      browserPromise = null;
      throw err;
    });
  }
  return browserPromise;
}

async function getUnderdogPage() {
  const browser = await getBrowser();
  for (const ctx of browser.contexts()) {
    for (const page of ctx.pages()) {
      if (page.url().includes('underdogsports.com')) {
        return page;
      }
    }
  }
  throw new Error(
    'No open Underdog tab found on the debug Chrome window. Open https://app.underdogsports.com, log in, and build your dummy leg first.'
  );
}

module.exports = { getBrowser, getUnderdogPage };

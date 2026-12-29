const { getUnderdogPage } = require('./browser');
const { fetchRawBoard, normalizeBoard } = require('./board');

const REFRESH_INTERVAL_MS = 1500;

let cachedBoard = null;
let lastError = null;
let lastUpdatedAt = null;
let timer = null;
let refreshing = false;

async function refreshOnce() {
  if (refreshing) return; // never let two refreshes overlap
  refreshing = true;
  try {
    const page = await getUnderdogPage();
    const raw = await fetchRawBoard(page);
    cachedBoard = normalizeBoard(raw);
    lastError = null;
    lastUpdatedAt = Date.now();
  } catch (err) {
    lastError = err.message;
    // keep serving the last good board (if any) rather than wiping it out
    // on a single transient failure — a stale-but-present board is more
    // useful than a blank screen for one missed poll.
  } finally {
    refreshing = false;
  }
}

function startPolling() {
  if (timer) return;
  refreshOnce(); // fire immediately, don't wait for the first interval tick
  timer = setInterval(refreshOnce, REFRESH_INTERVAL_MS);
}

function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
}

function getBoard() {
  return { board: cachedBoard, error: lastError, updatedAt: lastUpdatedAt };
}

module.exports = { startPolling, stopPolling, getBoard, REFRESH_INTERVAL_MS };

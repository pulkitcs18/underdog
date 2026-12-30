const express = require('express');
const path = require('path');
const { getUnderdogPage } = require('./browser');
const { placeBet } = require('./automation');
const { startPolling, getBoard, REFRESH_INTERVAL_MS } = require('./boardCache');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/board', (_req, res) => {
  const { board, error, updatedAt } = getBoard();
  if (!board) {
    // Nothing fetched successfully yet (e.g. Chrome debug tab not open).
    return res.status(503).json({ error: error || 'Board not ready yet.' });
  }
  res.json({ ...board, updatedAt, stale: error ? error : null });
});

app.post('/api/bet', async (req, res) => {
  const { eventName, matchId, marketTitle, optionId, expectedMultiplier } = req.body || {};
  if (!eventName || !marketTitle || !optionId) {
    return res.status(400).json({ error: 'eventName, marketTitle and optionId are required' });
  }
  const startedAt = Date.now();
  const ts = () => new Date().toISOString();
  try {
    const page = await getUnderdogPage();
    await placeBet(page, { eventName, matchId, marketTitle, optionId, expectedMultiplier });
    const ms = Date.now() - startedAt;
    console.log(`[bet] OK ${ts()} (${ms}ms) ${eventName} | ${marketTitle} | option ${optionId}`);
    res.json({ ok: true, tookMs: ms });
  } catch (err) {
    const ms = Date.now() - startedAt;
    console.error(`[bet] FAILED ${ts()} (${ms}ms) ${eventName} | ${marketTitle} | option ${optionId}\n  ${err.message}`);
    res.status(500).json({ ok: false, error: err.message, tookMs: ms });
  }
});

const PORT = process.env.PORT || 4100;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Underdog Autoslip server listening on http://0.0.0.0:${PORT}`);
  console.log(`Connecting to Chrome debug port at ${process.env.CDP_URL || 'http://localhost:9222'}`);
  console.log(`Polling the board every ${REFRESH_INTERVAL_MS}ms once a Chrome tab is found.`);
});

startPolling();

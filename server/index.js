const express = require('express');
const path = require('path');
const { getUnderdogPage } = require('./browser');
const { fetchRawBoard, normalizeBoard } = require('./board');
const { placeBet } = require('./automation');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/board', async (_req, res) => {
  try {
    const page = await getUnderdogPage();
    const raw = await fetchRawBoard(page);
    res.json(normalizeBoard(raw));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/bet', async (req, res) => {
  const { eventName, marketTitle, optionId } = req.body || {};
  if (!eventName || !marketTitle || !optionId) {
    return res.status(400).json({ error: 'eventName, marketTitle and optionId are required' });
  }
  try {
    const page = await getUnderdogPage();
    await placeBet(page, { eventName, marketTitle, optionId });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

const PORT = process.env.PORT || 4100;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Underdog Autoslip server listening on http://0.0.0.0:${PORT}`);
  console.log(`Connecting to Chrome debug port at ${process.env.CDP_URL || 'http://localhost:9222'}`);
});

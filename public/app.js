const UI_POLL_INTERVAL_MS = 1000; // polling our own server only — cheap, local, no external risk

let board = null;
let activeGameId = null;
let activeMarket = null;
let isBetting = false; // never let a silent refresh yank the screen mid-tap

const gameScreen = document.getElementById('gameScreen');
const marketScreen = document.getElementById('marketScreen');
const gameList = document.getElementById('gameList');
const marketTabs = document.getElementById('marketTabs');
const playerList = document.getElementById('playerList');
const activeGameTitle = document.getElementById('activeGameTitle');
const toast = document.getElementById('toast');

function showToast(message, isError) {
  toast.textContent = message;
  toast.hidden = false;
  toast.classList.toggle('error', !!isError);
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, 3200);
}

async function loadBoard() {
  gameList.innerHTML = '<p>Loading board…</p>';
  await refreshBoard();
}

// Silent refresh: re-fetches from our own server and re-renders whatever
// screen is currently visible, without resetting navigation state. Safe to
// call on a timer. Never interrupts a bet in flight.
async function refreshBoard() {
  if (isBetting) return;
  try {
    const res = await fetch('/api/board');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'board load failed');
    board = data;

    if (!marketScreen.hidden && activeGameId) {
      const game = board.games.find((g) => g.gameId === activeGameId);
      if (game) {
        renderMarketTabs(game, Object.keys(game.markets));
        renderPlayers(game);
      } else {
        // the game disappeared from the board entirely (e.g. started/closed) — bounce back
        marketScreen.hidden = true;
        gameScreen.hidden = false;
        renderGames();
      }
    } else {
      renderGames();
    }
  } catch (err) {
    if (!board) {
      gameList.innerHTML = `<p style="color:#E8847B">${err.message}</p>`;
    }
    // if we already have a board on screen, a single missed poll just
    // leaves the last good data showing rather than blanking the UI.
  }
}

function renderGames() {
  gameList.innerHTML = '';
  for (const game of board.games) {
    const btn = document.createElement('button');
    btn.className = 'game-pill-btn';
    const subtitle = game.status === 'scheduled' ? (game.startsAt || '') : (game.scoreboardText || game.startsAt || '');
    btn.innerHTML = `<span>${game.eventName}</span><span class="time">${subtitle}</span>`;
    btn.addEventListener('click', () => openGame(game.gameId));
    gameList.appendChild(btn);
  }
}

function openGame(gameId) {
  activeGameId = gameId;
  const game = board.games.find((g) => g.gameId === gameId);
  activeGameTitle.innerHTML = `${game.eventName}` +
    (game.scoreboardText ? `<span class="live-score">${game.scoreboardText}${game.status === 'scoring' ? ' · LIVE' : ''}</span>` : '');
  const marketNames = Object.keys(game.markets);
  activeMarket = marketNames[0] || null;
  gameScreen.hidden = true;
  marketScreen.hidden = false;
  renderMarketTabs(game, marketNames);
  renderPlayers(game);
}

function renderMarketTabs(game, marketNames) {
  marketTabs.innerHTML = '';
  for (const name of marketNames) {
    const btn = document.createElement('button');
    btn.className = 'market-tab-btn' + (name === activeMarket ? ' active' : '');
    btn.textContent = name;
    btn.addEventListener('click', () => {
      activeMarket = name;
      renderMarketTabs(game, marketNames);
      renderPlayers(game);
    });
    marketTabs.appendChild(btn);
  }
}

function renderPlayers(game) {
  playerList.innerHTML = '';
  const rows = game.markets[activeMarket] || [];
  for (const row of rows) {
    if (!row.over) continue; // Over-only board: skip any row with no Over side at all

    const card = document.createElement('div');
    card.className = 'player-card';
    const odds = row.over.americanPrice || (row.over.multiplier ? `${row.over.multiplier}x` : '');
    card.innerHTML = `
      <div class="player-info">
        <div class="player-name">${row.player || 'Unknown player'}</div>
        <div class="player-line">${row.statDisplay} ${row.lineValue}</div>
      </div>
      <button class="pick-btn" data-side="over">
        <span class="pick-label">Over</span>
        ${odds ? `<span class="pick-odds">${odds}</span>` : ''}
      </button>
    `;
    const overBtn = card.querySelector('[data-side="over"]');
    overBtn.addEventListener('click', () => fireBet(game, row, row.over, [overBtn]));
    playerList.appendChild(card);
  }
}

async function fireBet(game, row, option, buttonsToDisable) {
  buttonsToDisable.forEach((b) => b && (b.disabled = true));
  isBetting = true;
  try {
    const res = await fetch('/api/bet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventName: game.eventName,
        matchId: game.gameId,
        marketTitle: activeMarket,
        optionId: option.optionId,
        expectedMultiplier: option.multiplier,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'bet failed');
    const secs = data.tookMs ? ` (${(data.tookMs / 1000).toFixed(1)}s)` : '';
    showToast(`Submitted: ${row.player} ${row.statDisplay} ${row.lineValue}${secs}`, false);
  } catch (err) {
    showToast(`Failed: ${err.message}`, true);
  } finally {
    buttonsToDisable.forEach((b) => b && (b.disabled = false));
    isBetting = false;
  }
}

document.querySelectorAll('[data-back="games"]').forEach((btn) => {
  btn.addEventListener('click', () => {
    marketScreen.hidden = true;
    gameScreen.hidden = false;
  });
});

document.getElementById('refreshBtn').addEventListener('click', loadBoard);

loadBoard();
setInterval(refreshBoard, UI_POLL_INTERVAL_MS);

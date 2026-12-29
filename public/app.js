let board = null;
let activeGameId = null;
let activeMarket = null;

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
  try {
    const res = await fetch('/api/board');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'board load failed');
    board = data;
    renderGames();
  } catch (err) {
    gameList.innerHTML = `<p style="color:#E8847B">${err.message}</p>`;
  }
}

function renderGames() {
  gameList.innerHTML = '';
  for (const game of board.games) {
    const btn = document.createElement('button');
    btn.className = 'game-pill-btn';
    btn.innerHTML = `<span>${game.eventName}</span><span class="time">${game.startsAt || ''}</span>`;
    btn.addEventListener('click', () => openGame(game.gameId));
    gameList.appendChild(btn);
  }
}

function openGame(gameId) {
  activeGameId = gameId;
  const game = board.games.find((g) => g.gameId === gameId);
  activeGameTitle.textContent = game.eventName;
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
    const card = document.createElement('div');
    card.className = 'player-card';
    card.innerHTML = `
      <div class="player-info">
        <div class="player-name">${row.player || 'Unknown player'}</div>
        <div class="player-line">${row.statDisplay} ${row.lineValue}</div>
      </div>
      <button class="pick-btn under" data-side="under">Under</button>
      <button class="pick-btn" data-side="over">Over</button>
    `;
    const underBtn = card.querySelector('[data-side="under"]');
    const overBtn = card.querySelector('[data-side="over"]');
    if (!row.under) underBtn.remove();
    else underBtn.addEventListener('click', () => fireBet(game, row, row.under, [underBtn, overBtn]));
    if (!row.over) overBtn.remove();
    else overBtn.addEventListener('click', () => fireBet(game, row, row.over, [underBtn, overBtn]));
    playerList.appendChild(card);
  }
}

async function fireBet(game, row, option, buttonsToDisable) {
  buttonsToDisable.forEach((b) => b && (b.disabled = true));
  try {
    const res = await fetch('/api/bet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventName: game.eventName,
        marketTitle: activeMarket,
        optionId: option.optionId,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'bet failed');
    showToast(`Submitted: ${row.player} ${row.statDisplay} ${row.lineValue}`, false);
  } catch (err) {
    showToast(`Failed: ${err.message}`, true);
  } finally {
    buttonsToDisable.forEach((b) => b && (b.disabled = false));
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

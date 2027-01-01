// Shared test setup: minimal DOM, mocks for browser APIs used by Streampal scripts.

function createMinimalDOM() {
  document.body.innerHTML = `
    <div id="hero-banner">
      <div class="hero-title"></div>
      <div class="hero-overview"></div>
      <button class="btn-play"></button>
      <button class="btn-mylist"></button>
    </div>
    <div id="loading-spinner" class="hidden"></div>
    <div id="toast" class="toast"></div>
    <section data-page="home"><div id="carousel-trending"><div class="carousel-track"></div></div></section>
    <section data-page="movies"><div id="movies-grid"></div><button id="movies-load-more"></button></section>
    <section data-page="shows"><div id="shows-grid"></div><button id="shows-load-more"></button></section>
    <section data-page="detail">
      <div id="detail-backdrop"></div>
      <img id="detail-poster">
      <div id="detail-title"></div>
      <div id="detail-overview"></div>
      <div id="detail-meta"></div>
      <div id="detail-genres"></div>
      <div id="detail-additional"></div>
      <button id="detail-play-btn"></button>
      <button id="detail-bookmark-btn"></button>
      <button id="detail-report-btn"></button>
      <button id="detail-share-btn"></button>
      <div id="detail-cast"><div class="cast-track"></div></div>
      <div id="detail-trailers"><div class="trailer-track"></div></div>
      <div id="detail-recommendations"><div class="carousel-track"></div></div>
    </section>
    <section data-page="watch">
      <div id="player-slot-box"></div>
      <iframe id="video-player"></iframe>
      <div id="p2p-player" class="hidden"><video id="p2p-video"></video><div id="p2p-overlay"></div><div id="p2p-info" class="hidden"></div><div id="p2p-provider-actions" class="hidden"></div><div id="p2p-status-text"></div></div>
      <div id="server-selector"></div>
      <div id="season-selector"></div>
      <div id="episode-selector"></div>
      <div id="watch-recommendations"><div class="carousel-track"></div></div>
      <div id="watch-party-panel"></div>
      <div id="wp-chat-container" class="hidden"><div id="wp-chat-messages"></div><input id="wp-chat-input"><button id="wp-chat-send"></button><button id="wp-chat-toggle"></button><span id="wp-chat-peers"></span></div>
      <div id="autoplay-overlay" class="hidden"><span id="autoplay-countdown"></span></div>
      <div id="speed-menu" class="hidden"></div>
      <span id="speed-display"></span>
      <div id="subtitle-menu" class="hidden"></div>
      <span id="subtitle-label"></span>
      <span id="p2p-transfer-rate"></span>
      <span id="p2p-peer-id"></span>
      <span id="p2p-bitrate"></span>
      <span id="p2p-buffer"></span>
      <span id="p2p-packets"></span>
      <span id="p2p-connection-type"></span>
      <div id="stream-health"></div>
      <button id="download-btn"></button>
      <div id="download-progress" class="hidden"></div>
      <div id="rating-prompt" class="hidden"></div>
    </section>
    <section data-page="mylist"><div class="page-header"></div><div id="mylist-grid"></div><div id="mylist-empty" class="hidden"></div></section>
    <section data-page="history"><div class="page-header"></div><div id="history-grid"></div><div id="history-empty" class="hidden"></div><button id="clear-history-btn"></button></section>
    <section data-page="dblockbuster">
      <span id="db-status-dot"></span><span id="db-status-text"></span><button id="db-connect-btn"></button><span id="db-ice-mode"></span>
      <div id="db-network-stats" class="hidden"><span id="db-providers-count"></span><span id="db-content-count"></span><span id="db-viewers-count"></span></div>
      <div id="network-dashboard"><span id="nd-total-data"></span><span id="nd-today-data"></span><span id="nd-providers-rated"></span><span id="nd-positive-rate"></span><span id="nd-blocked-count"></span><div id="nd-usage-chart"></div></div>
      <div id="viewing-stats"><span id="vs-total-watched"></span><span id="vs-movies"></span><span id="vs-tv"></span><span id="vs-bandwidth"></span><span id="vs-rated"></span><span id="vs-week"></span><div id="vs-day-chart"></div></div>
      <div id="recent-providers-list"></div>
      <div id="blocked-providers-list"></div>
      <ul id="db-gateway-list"></ul>
      <form id="db-gateway-form"><input id="db-gateway-input"><span id="db-gateway-msg"></span></form>
      <div id="ls-gateway-state"></div><span id="ls-uptime"></span><span id="ls-nodes"></span><span id="ls-streams"></span><span id="ls-providers"></span><span id="ls-viewers"></span>
      <div id="ls-security-status"></div><span id="ls-audit-entries"></span><div id="ls-connection-log"></div>
      <span id="bw-total"></span><span id="bw-today"></span><span id="bw-session"></span>
    </section>
    <section data-page="faq"></section>
    <section data-page="moderation"><div id="moderation-body"></div></section>
    <div id="search-overlay"><input id="search-input"><button id="search-close"></button><div id="search-results"></div></div>
    <button id="search-btn"></button>
    <button id="settings-btn"></button>
    <div id="settings-dropdown"></div>
    <div id="report-modal"><select id="report-reason"><option value="">Select</option><option value="broken">Broken</option></select><textarea id="report-details"></textarea><input id="report-block-provider" type="checkbox"><button id="report-submit"></button><button id="report-cancel"></button><div id="report-provider-section" class="hidden"></div></div>
    <div id="player-host" class="hidden"><span id="mini-title"></span><button id="mini-expand"></button><button id="mini-close"></button></div>
    <div id="continue-watching-bar" class="hidden"><span id="cw-title"></span><span id="cw-subtitle"></span><button id="cw-resume-btn"></button><button id="cw-dismiss-btn"></button></div>
    <a id="nav-watch" class="nav-link hidden" data-page="watch"></a>
    <a class="nav-link" data-page="home"></a>
    <a id="logo"></a>
    <select id="movie-genre-filter"></select>
    <select id="movie-year-filter"></select>
    <select id="movie-sort-filter"></select>
    <select id="show-genre-filter"></select>
    <select id="show-year-filter"></select>
    <select id="show-sort-filter"></select>
    <input type="radio" name="server-select" value="0">
    <input type="radio" name="server-select" value="1">
    <input id="auto-continue-toggle" type="checkbox">
    <button id="theater-mode-btn"></button>
    <button id="mini-player-btn"></button>
    <button id="pip-btn"></button>
    <button id="speed-btn"></button>
    <button id="subtitle-btn"></button>
    <button id="mobile-nav-btn"></button>
    <button id="p2p-report-btn"></button>
    <button id="p2p-block-btn"></button>
    <button id="rating-up"></button>
    <button id="rating-down"></button>
    <button id="rating-dismiss"></button>
    <button id="autoplay-cancel"></button>
    <button id="autoplay-now"></button>
    <button id="cw-resume-btn"></button>
    <button id="cw-dismiss-btn"></button>
    <button id="watch-share-btn"></button>
    <div id="p2p-search-results" class="hidden"></div>
    <input id="p2p-search-input">
    <div id="carousel-recommended" class="hidden"><h2></h2><div class="carousel-track"></div></div>
  `;
}

// Mock localStorage
const store = {};
const localStorageMock = {
  getItem: jest.fn(key => store[key] !== undefined ? store[key] : null),
  setItem: jest.fn((key, val) => { store[key] = String(val); }),
  removeItem: jest.fn(key => { delete store[key]; }),
  clear: jest.fn(() => { for (const k in store) delete store[k]; }),
};
Object.defineProperty(window, 'localStorage', { value: localStorageMock, writable: true });

// Mock sessionStorage
const sessionStore = {};
Object.defineProperty(window, 'sessionStorage', {
  value: {
    getItem: jest.fn(key => sessionStore[key] !== undefined ? sessionStore[key] : null),
    setItem: jest.fn((key, val) => { sessionStore[key] = String(val); }),
    removeItem: jest.fn(key => { delete sessionStore[key]; }),
    clear: jest.fn(() => { for (const k in sessionStore) delete sessionStore[k]; }),
  },
  writable: true,
});

// Mock fetch
global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }));

// Mock WebSocket
class MockWebSocket {
  constructor(url) { this.url = url; this.readyState = 1; this.send = jest.fn(); this.close = jest.fn(); }
}
MockWebSocket.OPEN = 1;
global.WebSocket = MockWebSocket;

// Mock RTCPeerConnection
global.RTCPeerConnection = class {
  constructor() { this.localDescription = { sdp: 'mock' }; }
  createDataChannel() { return { send: jest.fn(), close: jest.fn(), readyState: 'open', onmessage: null, onclose: null, onopen: null, binaryType: '' }; }
  createOffer() { return Promise.resolve({ type: 'offer', sdp: 'mock' }); }
  setLocalDescription() { return Promise.resolve(); }
  setRemoteDescription() { return Promise.resolve(); }
  addIceCandidate() { return Promise.resolve(); }
  getStats() { return Promise.resolve(new Map()); }
  close() {}
};

// Mock crypto.subtle
Object.defineProperty(global, 'crypto', {
  value: {
    getRandomValues: (arr) => { for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256); return arr; },
    subtle: { digest: () => Promise.resolve(new ArrayBuffer(20)) },
  },
  writable: true,
});

// Mock URL.createObjectURL / revokeObjectURL
global.URL.createObjectURL = jest.fn(() => 'blob:mock');
global.URL.revokeObjectURL = jest.fn();

// Mock navigator.clipboard
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: jest.fn(() => Promise.resolve()) },
  writable: true,
});

// Mock navigator.serviceWorker
Object.defineProperty(navigator, 'serviceWorker', {
  value: {
    register: jest.fn(() => Promise.resolve()),
    ready: Promise.resolve({ active: { postMessage: jest.fn() } }),
    controller: { postMessage: jest.fn() },
    addEventListener: jest.fn(),
    startMessages: jest.fn(),
  },
  writable: true,
});

// Mock document.cookie
let cookieStore = '';
Object.defineProperty(document, 'cookie', {
  get: () => cookieStore,
  set: (val) => {
    const parts = val.split(';');
    const [nameVal] = parts;
    const [name] = nameVal.split('=');
    const existing = cookieStore.split('; ').filter(c => !c.startsWith(name.trim() + '='));
    existing.push(nameVal.trim());
    cookieStore = existing.filter(Boolean).join('; ');
  },
});

// Helpers to reset state between tests
function clearAllMocks() {
  localStorageMock.clear();
  for (const k in store) delete store[k];
  for (const k in sessionStore) delete sessionStore[k];
  cookieStore = '';
  jest.clearAllMocks();
}

module.exports = { createMinimalDOM, clearAllMocks };

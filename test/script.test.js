/**
 * @jest-environment jsdom
 */
const { createMinimalDOM, clearAllMocks } = require('./setup');
const fs = require('fs');
const path = require('path');

const scriptSrc = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');

function loadScript() {
  createMinimalDOM();
  // Prevent DOMContentLoaded listeners from firing during eval
  const origAdd = document.addEventListener;
  const dclListeners = [];
  document.addEventListener = function (type, fn, opts) {
    if (type === 'DOMContentLoaded') dclListeners.push(fn);
    else origAdd.call(document, type, fn, opts);
  };
  (0, eval)(scriptSrc + '\nwindow.SERVERS = SERVERS; window.MOVIE_GENRES = MOVIE_GENRES; window.TV_GENRES = TV_GENRES; window.DBLOCKBUSTER_CONFIG = DBLOCKBUSTER_CONFIG;');
  document.addEventListener = origAdd;
  // Store DCL listeners so tests can fire them selectively
  window._dclListeners = dclListeners;
}

beforeEach(() => {
  clearAllMocks();
  loadScript();
});

// ===== escapeHtml =====

describe('escapeHtml', () => {
  test('escapes HTML special characters', () => {
    expect(escapeHtml('<b>"hello" & \'world\'</b>')).toBe('&lt;b&gt;&quot;hello&quot; &amp; \'world\'&lt;/b&gt;');
  });

  test('returns empty string for falsy input', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml('')).toBe('');
  });
});

// ===== getTimeAgo =====

describe('getTimeAgo', () => {
  test('returns "Just now" for recent timestamps', () => {
    expect(getTimeAgo(Date.now())).toBe('Just now');
  });

  test('returns minutes for <60 min ago', () => {
    expect(getTimeAgo(Date.now() - 5 * 60000)).toBe('5m ago');
  });

  test('returns hours for <24h ago', () => {
    expect(getTimeAgo(Date.now() - 3 * 3600000)).toBe('3h ago');
  });

  test('returns days for <30d ago', () => {
    expect(getTimeAgo(Date.now() - 7 * 86400000)).toBe('7d ago');
  });

  test('returns date for >30d ago', () => {
    const result = getTimeAgo(Date.now() - 60 * 86400000);
    expect(result).toMatch(/\d/);
    expect(result).not.toContain('ago');
  });
});

// ===== formatTimestamp =====

describe('formatTimestamp', () => {
  test('formats seconds into m:ss', () => {
    expect(formatTimestamp(65)).toBe('1:05');
  });

  test('formats hours', () => {
    expect(formatTimestamp(3661)).toBe('1:01:01');
  });

  test('returns empty for 0 or negative', () => {
    expect(formatTimestamp(0)).toBe('');
    expect(formatTimestamp(-10)).toBe('');
  });
});

// ===== formatBytes =====

describe('formatBytes', () => {
  test('formats bytes', () => {
    expect(formatBytes(500)).toBe('500 B');
  });

  test('formats KB', () => {
    expect(formatBytes(2048)).toBe('2 KB');
  });

  test('formats MB', () => {
    expect(formatBytes(5 * 1048576)).toBe('5.0 MB');
  });

  test('formats GB', () => {
    expect(formatBytes(2 * 1073741824)).toBe('2.00 GB');
  });
});

// ===== formatUptime =====

describe('formatUptime', () => {
  test('formats minutes', () => {
    expect(formatUptime(300)).toBe('5m');
  });

  test('formats hours and minutes', () => {
    expect(formatUptime(3900)).toBe('1h 5m');
  });

  test('formats days and hours', () => {
    expect(formatUptime(90000)).toBe('1d 1h');
  });

  test('returns dash for non-number', () => {
    expect(formatUptime(null)).toBe('—');
  });
});

// ===== Bookmarks =====

describe('Bookmarks', () => {
  test('getBookmarks returns empty array by default', () => {
    expect(getBookmarks()).toEqual([]);
  });

  test('toggleBookmark adds and removes', () => {
    toggleBookmark(123, 'movie', 'Test Movie', '/poster.jpg');
    const bookmarks = getBookmarks();
    expect(bookmarks).toHaveLength(1);
    expect(bookmarks[0].id).toBe(123);
    expect(bookmarks[0].type).toBe('movie');
    expect(bookmarks[0].title).toBe('Test Movie');

    toggleBookmark(123, 'movie', 'Test Movie', '/poster.jpg');
    expect(getBookmarks()).toHaveLength(0);
  });

  test('saveBookmarks persists to localStorage', () => {
    saveBookmarks([{ id: 1, type: 'movie', title: 'A' }]);
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'streampal-bookmarks',
      expect.any(String)
    );
  });
});

// ===== Watch History =====

describe('Watch History', () => {
  test('addToHistory adds items and deduplicates', () => {
    addToHistory(1, 'movie', 'Movie A', '/a.jpg');
    addToHistory(2, 'tv', 'Show B', '/b.jpg');
    addToHistory(1, 'movie', 'Movie A', '/a.jpg');

    const history = JSON.parse(localStorage.getItem('streampal-history'));
    expect(history).toHaveLength(2);
    expect(history[0].id).toBe(1);
  });

  test('addToHistory limits to 50 items', () => {
    for (let i = 0; i < 60; i++) {
      addToHistory(i, 'movie', 'Movie ' + i, '');
    }
    const history = JSON.parse(localStorage.getItem('streampal-history'));
    expect(history.length).toBeLessThanOrEqual(50);
  });
});

// ===== Watch State Persistence =====

describe('Watch State', () => {
  test('saveWatchState and getWatchState round-trip', () => {
    saveWatchState(42, 'movie', { server: 0, timestamp: 120 });
    const state = getWatchState(42, 'movie');
    expect(state.server).toBe(0);
    expect(state.timestamp).toBe(120);
    expect(state.updatedAt).toBeDefined();
  });

  test('limits to 100 entries', () => {
    for (let i = 0; i < 110; i++) {
      saveWatchState(i, 'movie', { timestamp: i });
    }
    const states = getWatchStates();
    expect(Object.keys(states).length).toBeLessThanOrEqual(100);
  });

  test('getWatchState returns null when missing', () => {
    expect(getWatchState(999, 'movie')).toBeNull();
  });
});

// ===== Auto-Continue =====

describe('Auto-Continue', () => {
  test('isAutoContinueEnabled defaults to true', () => {
    expect(isAutoContinueEnabled()).toBe(true);
  });

  test('setAutoContinue toggles the setting', () => {
    setAutoContinue(false);
    expect(isAutoContinueEnabled()).toBe(false);
    setAutoContinue(true);
    expect(isAutoContinueEnabled()).toBe(true);
  });
});

// ===== Provider Blocking =====

describe('Provider Blocking', () => {
  test('blockProvider and isProviderBlocked', () => {
    expect(isProviderBlocked('provider-1')).toBe(false);
    blockProvider('provider-1', 'spam');
    expect(isProviderBlocked('provider-1')).toBe(true);
  });

  test('unblockProvider removes the block', () => {
    blockProvider('provider-2', 'bad');
    expect(isProviderBlocked('provider-2')).toBe(true);
    unblockProvider('provider-2');
    expect(isProviderBlocked('provider-2')).toBe(false);
  });

  test('getBlockedProviders returns all blocked', () => {
    blockProvider('a', 'x');
    blockProvider('b', 'y');
    const blocked = getBlockedProviders();
    expect(Object.keys(blocked)).toHaveLength(2);
    expect(blocked.a.reason).toBe('x');
  });
});

// ===== Provider Ratings =====

describe('Provider Ratings', () => {
  test('rateProvider saves a rating', () => {
    rateProvider('p1', true);
    const ratings = getProviderRatings();
    expect(ratings.p1).toBeDefined();
    expect(ratings.p1.positive).toBe(true);
  });

  test('negative rating', () => {
    rateProvider('p2', false);
    const ratings = getProviderRatings();
    expect(ratings.p2.positive).toBe(false);
  });
});

// ===== Bandwidth Tracking =====

describe('Bandwidth', () => {
  test('trackBandwidthUsage accumulates', () => {
    trackBandwidthUsage(1000);
    trackBandwidthUsage(2000);
    const stats = getBandwidthStats();
    expect(stats.total).toBe(3000);
    expect(stats.sessionBytes).toBe(3000);
  });

  test('resetSessionBandwidth clears session only', () => {
    trackBandwidthUsage(5000);
    resetSessionBandwidth();
    const stats = getBandwidthStats();
    expect(stats.sessionBytes).toBe(0);
    expect(stats.total).toBe(5000);
  });

  test('daily usage keeps last 30 days', () => {
    trackBandwidthUsage(100);
    const stats = getBandwidthStats();
    const today = new Date().toISOString().split('T')[0];
    expect(stats.daily[today]).toBe(100);
  });
});

// ===== Report Logging =====

describe('Report Logging', () => {
  test('logLocalReport stores entries', () => {
    logLocalReport({ id: 1, type: 'movie', reason: 'broken' });
    logLocalReport({ id: 2, type: 'tv', reason: 'spam' });
    const log = JSON.parse(localStorage.getItem('streampal-report-log'));
    expect(log).toHaveLength(2);
    expect(log[0].reason).toBe('spam');
    expect(log[0].at).toBeDefined();
  });

  test('limits to 200 entries', () => {
    for (let i = 0; i < 210; i++) {
      logLocalReport({ id: i, reason: 'test' });
    }
    const log = JSON.parse(localStorage.getItem('streampal-report-log'));
    expect(log.length).toBeLessThanOrEqual(200);
  });
});

// ===== Cookies =====

describe('Cookies', () => {
  test('setCookie and getCookie round-trip', () => {
    setCookie('test', 'value');
    expect(getCookie('test')).toBe('value');
  });

  test('getCookie returns empty string for missing cookie', () => {
    expect(getCookie('nonexistent')).toBe('');
  });
});

// ===== Last Watch =====

describe('Last Watch', () => {
  test('setLastWatch and getLastWatch round-trip', () => {
    setLastWatch(42, 'movie');
    const last = getLastWatch();
    expect(last.id).toBe(42);
    expect(last.type).toBe('movie');
  });

  test('TV show includes season and episode', () => {
    setLastWatch(10, 'tv', 2, 5);
    const last = getLastWatch();
    expect(last.id).toBe(10);
    expect(last.season).toBe(2);
    expect(last.episode).toBe(5);
  });
});

// ===== isSameWatch =====

describe('isSameWatch', () => {
  test('returns false when no active watch', () => {
    expect(isSameWatch({ id: 1, type: 'movie' })).toBe(false);
  });
});

// ===== Hash Routing =====

describe('parseHash', () => {
  test('parses detail route', () => {
    location.hash = '#/detail/movie/550';
    const route = parseHash();
    expect(route.page).toBe('detail');
    expect(route.data.type).toBe('movie');
    expect(route.data.id).toBe(550);
  });

  test('parses watch route with season/episode', () => {
    location.hash = '#/watch/tv/100/2/5';
    const route = parseHash();
    expect(route.page).toBe('watch');
    expect(route.data.id).toBe(100);
    expect(route.data.season).toBe(2);
    expect(route.data.episode).toBe(5);
  });

  test('parses simple page routes', () => {
    location.hash = '#/movies';
    expect(parseHash().page).toBe('movies');

    location.hash = '#/mylist';
    expect(parseHash().page).toBe('mylist');
  });

  test('returns null for empty hash', () => {
    location.hash = '';
    expect(parseHash()).toBeNull();
  });

  test('returns null for unknown page', () => {
    location.hash = '#/unknown';
    expect(parseHash()).toBeNull();
  });
});

// ===== SERVERS configuration =====

describe('SERVERS', () => {
  test('has at least 6 servers defined', () => {
    expect(SERVERS.length).toBeGreaterThanOrEqual(6);
  });

  test('VidSrc has no sandbox', () => {
    const vidsrc = SERVERS.find(s => s.name === 'VidSrc');
    expect(vidsrc.sandbox).toBeNull();
  });

  test('DBlockbuster P2P marked as p2p', () => {
    const p2p = SERVERS.find(s => s.name === 'DBlockbuster P2P');
    expect(p2p.p2p).toBe(true);
  });

  test('movie and tv URL builders work', () => {
    const server = SERVERS[0];
    expect(server.movieUrl(550)).toContain('550');
    expect(server.tvUrl(100, 1, 2)).toContain('100');
  });
});

// ===== Genre Maps =====

describe('Genre Maps', () => {
  test('MOVIE_GENRES has standard genres', () => {
    expect(MOVIE_GENRES[28]).toBe('Action');
    expect(MOVIE_GENRES[35]).toBe('Comedy');
    expect(MOVIE_GENRES[27]).toBe('Horror');
  });

  test('TV_GENRES has standard genres', () => {
    expect(TV_GENRES[18]).toBe('Drama');
    expect(TV_GENRES[35]).toBe('Comedy');
  });
});

// ===== createCard =====

describe('createCard', () => {
  test('creates a card element with title and poster', () => {
    const item = { id: 1, title: 'Test Movie', poster_path: '/test.jpg', vote_average: 8.5, release_date: '2023-01-01' };
    const card = createCard(item, 'movie');
    expect(card.className).toBe('card');
    expect(card.querySelector('.card-title').textContent).toBe('Test Movie');
    expect(card.querySelector('.card-rating').textContent).toBe('8.5');
    expect(card.querySelector('.card-meta').textContent).toContain('2023');
  });

  test('uses TV show name and marks as TV', () => {
    const item = { id: 2, name: 'Test Show', first_air_date: '2022-05-01' };
    const card = createCard(item, 'tv');
    expect(card.querySelector('.card-title').textContent).toBe('Test Show');
    expect(card.querySelector('.card-meta').textContent).toContain('TV');
  });

  test('uses fallback poster when none provided', () => {
    const item = { id: 3, title: 'No Poster' };
    const card = createCard(item, 'movie');
    expect(card.querySelector('img').src).toContain('TabLogo.png');
  });
});

// ===== showToast =====

describe('showToast', () => {
  test('shows a toast message', () => {
    showToast('Hello World');
    const toast = document.getElementById('toast');
    expect(toast.textContent).toBe('Hello World');
    expect(toast.classList.contains('show')).toBe(true);
  });
});

// ===== showLoading =====

describe('showLoading', () => {
  test('toggles the loading spinner', () => {
    showLoading(true);
    expect(document.getElementById('loading-spinner').classList.contains('hidden')).toBe(false);
    showLoading(false);
    expect(document.getElementById('loading-spinner').classList.contains('hidden')).toBe(true);
  });
});

// ===== DBLOCKBUSTER_CONFIG =====

describe('DBLOCKBUSTER_CONFIG', () => {
  test('does not require a hardcoded central gateway URL', () => {
    expect(DBLOCKBUSTER_CONFIG.gatewayUrl).toBe('');
  });

  test('has STUN servers', () => {
    expect(DBLOCKBUSTER_CONFIG.stunServers.length).toBeGreaterThan(0);
  });

  test('relies on discovered volunteer TURN servers by default', () => {
    expect(Array.isArray(DBLOCKBUSTER_CONFIG.turnServers)).toBe(true);
  });
});

// ===== Watch Party =====

describe('Watch Party', () => {
  test('generateRoomId returns a 6-char uppercase code', () => {
    const code = generateRoomId();
    expect(code.length).toBe(6);
    expect(code).toBe(code.toUpperCase());
  });
});

// ===== Recently Used Providers =====

describe('Recent Providers', () => {
  test('trackProvider adds and deduplicates', () => {
    trackProvider('prov-a');
    trackProvider('prov-b');
    trackProvider('prov-a');
    const recent = getRecentProviders();
    expect(recent).toHaveLength(2);
    expect(recent[0].id).toBe('prov-a');
  });

  test('limits to 20', () => {
    for (let i = 0; i < 25; i++) trackProvider('p-' + i);
    expect(getRecentProviders().length).toBeLessThanOrEqual(20);
  });
});

// ===== Viewing Stats =====

describe('Viewing Stats', () => {
  test('getViewingStats returns counts from history', () => {
    addToHistory(1, 'movie', 'A', '');
    addToHistory(2, 'tv', 'B', '');
    addToHistory(3, 'movie', 'C', '');
    const stats = getViewingStats();
    expect(stats.totalWatched).toBe(3);
    expect(stats.movies).toBe(2);
    expect(stats.tvShows).toBe(1);
  });
});

// ===== Gateway List =====

describe('Gateway List', () => {
  test('getStoredGateways returns empty array by default', () => {
    expect(getStoredGateways()).toEqual([]);
  });

  test('saveGateways persists', () => {
    saveGateways(['wss://test.example:8443']);
    expect(getStoredGateways()).toEqual(['wss://test.example:8443']);
  });
});

// ===== Watch Party Chat Nickname =====

describe('WP Chat Nickname', () => {
  test('getWPNickname generates and persists', () => {
    const nick = getWPNickname();
    expect(nick).toBeTruthy();
    expect(nick.startsWith('Viewer')).toBe(true);
    expect(getWPNickname()).toBe(nick);
  });
});

// ===== Content Availability =====

describe('Content Availability', () => {
  test('isContentAvailableP2P defaults to false', () => {
    expect(isContentAvailableP2P(999, 'movie')).toBe(false);
  });
});

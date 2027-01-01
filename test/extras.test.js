/**
 * @jest-environment jsdom
 */
const { createMinimalDOM, clearAllMocks } = require('./setup');
const fs = require('fs');
const path = require('path');

const scriptSrc = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
const extrasSrc = fs.readFileSync(path.join(__dirname, '..', 'extras.js'), 'utf8');

function loadAll() {
  createMinimalDOM();
  const origAdd = document.addEventListener;
  const dclListeners = [];
  document.addEventListener = function (type, fn, opts) {
    if (type === 'DOMContentLoaded') dclListeners.push(fn);
    else origAdd.call(document, type, fn, opts);
  };
  (0, eval)(scriptSrc);
  (0, eval)(extrasSrc);
  document.addEventListener = origAdd;
  window._dclListeners = dclListeners;
}

beforeEach(() => {
  clearAllMocks();
  loadAll();
});

// ===== snapshotNative =====
describe('snapshotNative', () => {
  test('returns streampal format with all keys', () => {
    const snap = window.__streampalLists.snapshotNative();
    expect(snap.app).toBe('streampal');
    expect(snap.kind).toBe('lists');
    expect(snap.version).toBe(1);
    expect(snap).toHaveProperty('bookmarks');
    expect(snap).toHaveProperty('history');
    expect(snap).toHaveProperty('watchStates');
    expect(snap).toHaveProperty('moderation');
    expect(snap).toHaveProperty('exportedAt');
  });

  test('includes current bookmarks', () => {
    window.saveBookmarks([{ id: 42, type: 'movie', title: 'Test', poster_path: '/p.jpg', added: 100 }]);
    const snap = window.__streampalLists.snapshotNative();
    expect(snap.bookmarks).toHaveLength(1);
    expect(snap.bookmarks[0].id).toBe(42);
  });
});

// ===== toCinejoy =====
describe('toCinejoy', () => {
  test('returns cinejoy-compatible format', () => {
    const out = window.__streampalLists.toCinejoy();
    expect(out.source).toBe('cinejoy-compatible');
    expect(out.version).toBe(1);
    expect(out).toHaveProperty('watchlist');
    expect(out).toHaveProperty('history');
  });

  test('maps bookmarks to watchlist with tmdbId', () => {
    window.saveBookmarks([{ id: 550, type: 'movie', title: 'Fight Club', poster_path: '/fc.jpg', added: 999 }]);
    const out = window.__streampalLists.toCinejoy();
    expect(out.watchlist).toHaveLength(1);
    expect(out.watchlist[0].tmdbId).toBe(550);
    expect(out.watchlist[0].mediaType).toBe('movie');
    expect(out.watchlist[0].title).toBe('Fight Club');
  });
});

// ===== parseAny =====
describe('parseAny', () => {
  test('parses streampal native format', () => {
    const input = {
      app: 'streampal',
      bookmarks: [{ id: 1, type: 'movie', title: 'A' }],
      history: [{ id: 2, type: 'tv', title: 'B', timestamp: 500 }],
      watchStates: { 'tv:2': { season: 1, episode: 3 } },
    };
    const out = window.__streampalLists.parseAny(input);
    expect(out.format).toBe('streampal');
    expect(out.bookmarks).toHaveLength(1);
    expect(out.history).toHaveLength(1);
    expect(out.watchStates['tv:2'].season).toBe(1);
  });

  test('parses cinejoy-style format', () => {
    const input = {
      source: 'cinejoy-compatible',
      watchlist: [{ tmdbId: 603, mediaType: 'movie', title: 'The Matrix' }],
      history: [{ tmdbId: 100, mediaType: 'tv', title: 'Show', watchedAt: '2024-01-01T00:00:00Z' }],
    };
    const out = window.__streampalLists.parseAny(input);
    expect(out.format).toBe('cinejoy');
    expect(out.bookmarks).toHaveLength(1);
    expect(out.bookmarks[0].id).toBe(603);
    expect(out.history).toHaveLength(1);
    expect(out.history[0].id).toBe(100);
  });

  test('parses bare array as items list', () => {
    const input = [
      { tmdbId: 50, mediaType: 'movie', title: 'Item' },
    ];
    const out = window.__streampalLists.parseAny(input);
    expect(out.bookmarks).toHaveLength(1);
    expect(out.bookmarks[0].id).toBe(50);
  });

  test('handles Trakt-style wrapped entries', () => {
    const input = {
      watchlist: [{ movie: { title: 'Wrapped', ids: { tmdb: 777 } } }],
    };
    const out = window.__streampalLists.parseAny(input);
    expect(out.bookmarks).toHaveLength(1);
    expect(out.bookmarks[0].id).toBe(777);
    expect(out.bookmarks[0].type).toBe('movie');
  });

  test('deduplicates entries by type+id', () => {
    const input = {
      watchlist: [
        { tmdbId: 1, mediaType: 'movie', title: 'A' },
        { tmdbId: 1, mediaType: 'movie', title: 'A duplicate' },
      ],
    };
    const out = window.__streampalLists.parseAny(input);
    expect(out.bookmarks).toHaveLength(1);
  });

  test('extracts watchStates from history with progress', () => {
    const input = {
      history: [{ tmdbId: 10, mediaType: 'tv', title: 'S', season: 2, episode: 5, progress: 300, duration: 2400 }],
    };
    const out = window.__streampalLists.parseAny(input);
    expect(out.watchStates['tv:10']).toBeDefined();
    expect(out.watchStates['tv:10'].season).toBe(2);
    expect(out.watchStates['tv:10'].episode).toBe(5);
    expect(out.watchStates['tv:10'].timestamp).toBe(300);
  });

  test('returns empty on null input', () => {
    const out = window.__streampalLists.parseAny(null);
    expect(out.bookmarks).toHaveLength(0);
    expect(out.history).toHaveLength(0);
  });

  test('normalises media type aliases', () => {
    const input = {
      watchlist: [
        { tmdbId: 1, mediaType: 'film', title: 'A' },
        { tmdbId: 2, mediaType: 'series', title: 'B' },
        { tmdbId: 3, mediaType: 'shows', title: 'C' },
      ],
    };
    const out = window.__streampalLists.parseAny(input);
    expect(out.bookmarks[0].type).toBe('movie');
    expect(out.bookmarks[1].type).toBe('tv');
    expect(out.bookmarks[2].type).toBe('tv');
  });
});

// ===== mergeImport =====
describe('mergeImport', () => {
  test('adds new bookmarks without duplicating existing', () => {
    window.saveBookmarks([{ id: 1, type: 'movie', title: 'Existing' }]);
    const parsed = {
      bookmarks: [
        { id: 1, type: 'movie', title: 'Existing', at: 100 },
        { id: 2, type: 'tv', title: 'New', at: 200 },
      ],
      history: [],
      watchStates: {},
      moderation: null,
    };
    const added = window.__streampalLists.mergeImport(parsed);
    expect(added.bookmarks).toBe(1);
    expect(window.getBookmarks()).toHaveLength(2);
  });

  test('adds new history entries', () => {
    const parsed = {
      bookmarks: [],
      history: [{ id: 5, type: 'movie', title: 'New', poster_path: '', at: 999 }],
      watchStates: {},
      moderation: null,
    };
    const added = window.__streampalLists.mergeImport(parsed);
    expect(added.history).toBe(1);
  });

  test('merges watch states preferring newer', () => {
    window.saveWatchStates({ 'movie:1': { updatedAt: 100, timestamp: 50 } });
    const parsed = {
      bookmarks: [],
      history: [],
      watchStates: { 'movie:1': { updatedAt: 200, timestamp: 120 } },
      moderation: null,
    };
    const added = window.__streampalLists.mergeImport(parsed);
    expect(added.states).toBe(1);
    const states = window.getWatchStates();
    expect(states['movie:1'].timestamp).toBe(120);
  });
});

// ===== round-trip: snapshot -> parse -> merge =====
describe('round-trip', () => {
  test('native export can be reimported', () => {
    window.saveBookmarks([{ id: 10, type: 'movie', title: 'RT', poster_path: '/rt.jpg', added: 500 }]);
    const snap = window.__streampalLists.snapshotNative();
    clearAllMocks();
    loadAll();
    const parsed = window.__streampalLists.parseAny(snap);
    const added = window.__streampalLists.mergeImport(parsed);
    expect(added.bookmarks).toBe(1);
    expect(window.getBookmarks()[0].title).toBe('RT');
  });

  test('cinejoy export can be reimported', () => {
    window.saveBookmarks([{ id: 20, type: 'tv', title: 'CJ', poster_path: '', added: 600 }]);
    const cj = window.__streampalLists.toCinejoy();
    clearAllMocks();
    loadAll();
    const parsed = window.__streampalLists.parseAny(cj);
    const added = window.__streampalLists.mergeImport(parsed);
    expect(added.bookmarks).toBe(1);
    expect(window.getBookmarks()[0].id).toBe(20);
  });
});

// ===== moderation: hideTitle / isHidden =====
describe('moderation helpers', () => {
  test('hideTitle marks a title hidden', () => {
    window.hideTitle(550, 'movie', 'Fight Club');
    const hidden = JSON.parse(localStorage.getItem('streampal-hidden-titles'));
    expect(hidden['movie:550']).toBeDefined();
    expect(hidden['movie:550'].title).toBe('Fight Club');
  });

  test('renderModeration populates moderation-body', () => {
    window.renderModeration();
    const body = document.getElementById('moderation-body');
    expect(body.innerHTML).toContain('Blocked providers');
    expect(body.innerHTML).toContain('Hidden titles');
    expect(body.innerHTML).toContain('Report history');
  });
});

// ===== createCard wrapping (hides hidden titles) =====
describe('createCard wrapping', () => {
  test('cards for hidden titles get display:none', () => {
    window.hideTitle(99, 'movie', 'Hidden');
    const card = window.createCard({ id: 99, title: 'Hidden', overview: 'x' }, 'movie');
    expect(card.style.display).toBe('none');
  });

  test('cards for visible titles are shown', () => {
    const card = window.createCard({ id: 100, title: 'Visible', overview: 'x' }, 'movie');
    expect(card.style.display).not.toBe('none');
  });
});

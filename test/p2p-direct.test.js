/**
 * @jest-environment jsdom
 */
const { createMinimalDOM, clearAllMocks } = require('./setup');
const fs = require('fs');
const path = require('path');

const scriptSrc = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
const hubSrc = fs.readFileSync(path.join(__dirname, '..', 'dblockbuster-hub.js'), 'utf8');
const p2pSrc = fs.readFileSync(path.join(__dirname, '..', 'p2p-network.js'), 'utf8');

function loadAll() {
  createMinimalDOM();
  const origAdd = document.addEventListener;
  const dclListeners = [];
  document.addEventListener = function (type, fn, opts) {
    if (type === 'DOMContentLoaded') dclListeners.push(fn);
    else origAdd.call(document, type, fn, opts);
  };
  (0, eval)(scriptSrc);
  (0, eval)(hubSrc);
  (0, eval)(p2pSrc);
  document.addEventListener = origAdd;
  window._dclListeners = dclListeners;
}

beforeEach(() => {
  clearAllMocks();
  loadAll();
});

// ===== Direct P2P connection API =====
describe('DBBNetwork direct peer API', () => {
  test('exposes connectDirectToPeer', () => {
    expect(typeof window.DBBNetwork.connectDirectToPeer).toBe('function');
  });

  test('exposes requestContentFromPeer', () => {
    expect(typeof window.DBBNetwork.requestContentFromPeer).toBe('function');
  });

  test('exposes disconnectPeer', () => {
    expect(typeof window.DBBNetwork.disconnectPeer).toBe('function');
  });

  test('exposes disconnectAllPeers', () => {
    expect(typeof window.DBBNetwork.disconnectAllPeers).toBe('function');
  });

  test('exposes getConnectionMetrics', () => {
    expect(typeof window.DBBNetwork.getConnectionMetrics).toBe('function');
  });

  test('exposes getAllConnectionMetrics', () => {
    expect(typeof window.DBBNetwork.getAllConnectionMetrics).toBe('function');
  });

  test('exposes getConnectionType', () => {
    expect(typeof window.DBBNetwork.getConnectionType).toBe('function');
  });
});

// ===== Connection metrics =====
describe('connection metrics', () => {
  test('getConnectionMetrics returns null for unknown peer', () => {
    expect(window.DBBNetwork.getConnectionMetrics('unknown-peer')).toBeNull();
  });

  test('getAllConnectionMetrics returns empty array when no connections', () => {
    const metrics = window.DBBNetwork.getAllConnectionMetrics();
    expect(Array.isArray(metrics)).toBe(true);
    expect(metrics).toHaveLength(0);
  });

  test('getConnectionType returns none when no session', () => {
    expect(window.DBBNetwork.getConnectionType()).toBe('none');
  });
});

// ===== DBlockbusterHub discovery methods =====
describe('DBlockbusterHub discovery', () => {
  test('has discoverNodes method', () => {
    const hub = new window.DBlockbusterHub({ seeds: ['wss://test.example'] });
    expect(typeof hub.discoverNodes).toBe('function');
  });

  test('has findProvidersForContent method', () => {
    const hub = new window.DBlockbusterHub({ seeds: ['wss://test.example'] });
    expect(typeof hub.findProvidersForContent).toBe('function');
  });

  test('discoverNodes returns empty array with no gateways', async () => {
    const hub = new window.DBlockbusterHub({ seeds: [] });
    const nodes = await hub.discoverNodes('stun');
    expect(nodes).toEqual([]);
  });

  test('findProvidersForContent returns empty array with no gateways', async () => {
    const hub = new window.DBlockbusterHub({ seeds: [] });
    const providers = await hub.findProvidersForContent('movie:603');
    expect(providers).toEqual([]);
  });
});

// ===== Error handling =====
describe('direct connection error handling', () => {
  test('connectDirectToPeer rejects when hub not initialized', async () => {
    await expect(window.DBBNetwork.connectDirectToPeer('some-peer'))
      .rejects.toThrow('Hub not initialized');
  });

  test('requestContentFromPeer rejects for unknown peer', async () => {
    await expect(window.DBBNetwork.requestContentFromPeer('unknown', '603', 'movie'))
      .rejects.toThrow('Not connected to peer');
  });

  test('disconnectPeer does not throw for unknown peer', () => {
    expect(() => window.DBBNetwork.disconnectPeer('unknown')).not.toThrow();
  });

  test('disconnectAllPeers does not throw when empty', () => {
    expect(() => window.DBBNetwork.disconnectAllPeers()).not.toThrow();
  });
});

// ===== Active connections rendering =====
describe('renderActiveConnections', () => {
  test('renders empty state when no connections', () => {
    const el = document.createElement('div');
    el.id = 'db-active-connections';
    document.body.appendChild(el);
    if (typeof window.renderActiveConnections === 'function') {
      window.renderActiveConnections();
    }
    expect(el.innerHTML).toContain('No active peer connections');
  });
});

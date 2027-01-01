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

// ===== DBBNetwork exposed =====
describe('DBBNetwork', () => {
  test('is exposed on window', () => {
    expect(window.DBBNetwork).toBeDefined();
  });

  test('has expected methods', () => {
    expect(typeof window.DBBNetwork.start).toBe('function');
    expect(typeof window.DBBNetwork.stop).toBe('function');
    expect(typeof window.DBBNetwork.bindGatewayForm).toBe('function');
    expect(typeof window.DBBNetwork.contentKey).toBe('function');
    expect(typeof window.DBBNetwork.validGateway).toBe('function');
  });
});

// ===== contentKey =====
describe('contentKey', () => {
  test('movie key format', () => {
    expect(window.DBBNetwork.contentKey('movie', 603)).toBe('movie:603');
  });

  test('tv key format with season and episode', () => {
    expect(window.DBBNetwork.contentKey('tv', 100, 2, 5)).toBe('tv:100:2:5');
  });

  test('tv key with season 1 episode 1', () => {
    expect(window.DBBNetwork.contentKey('tv', 1, 1, 1)).toBe('tv:1:1:1');
  });
});

// ===== validGateway =====
describe('validGateway', () => {
  test('accepts wss:// URLs', () => {
    expect(window.DBBNetwork.validGateway('wss://gateway.example.com:8443')).toBe(true);
    expect(window.DBBNetwork.validGateway('wss://gateway.example.com')).toBe(true);
    expect(window.DBBNetwork.validGateway('wss://gateway.example.com/path')).toBe(true);
  });

  test('accepts ws:// only for localhost', () => {
    expect(window.DBBNetwork.validGateway('ws://localhost:8080')).toBe(true);
    expect(window.DBBNetwork.validGateway('ws://127.0.0.1:8080')).toBe(true);
    expect(window.DBBNetwork.validGateway('ws://localhost')).toBe(true);
    expect(window.DBBNetwork.validGateway('ws://localhost/path')).toBe(true);
  });

  test('rejects ws:// for non-localhost', () => {
    expect(window.DBBNetwork.validGateway('ws://gateway.example.com:8443')).toBe(false);
    expect(window.DBBNetwork.validGateway('ws://192.168.1.1:8080')).toBe(false);
  });

  test('rejects non-websocket URLs', () => {
    expect(window.DBBNetwork.validGateway('http://example.com')).toBe(false);
    expect(window.DBBNetwork.validGateway('https://example.com')).toBe(false);
    expect(window.DBBNetwork.validGateway('')).toBe(false);
    expect(window.DBBNetwork.validGateway('not-a-url')).toBe(false);
  });
});

// ===== probeStun (internal, exposed as _probeStun) =====
describe('probeStun', () => {
  test('resolves to boolean', async () => {
    const result = await window.DBBNetwork._probeStun('stun:stun.l.google.com:19302');
    expect(typeof result).toBe('boolean');
  });
});

// ===== mergeIce =====
describe('mergeIce', () => {
  test('deduplicates servers by urls', () => {
    const a = [{ urls: 'stun:a.example:3478' }, { urls: 'stun:b.example:3478' }];
    const b = [{ urls: 'stun:b.example:3478' }, { urls: 'stun:c.example:3478' }];
    const merged = window.DBBNetwork._mergeIce(a, b);
    expect(merged).toHaveLength(3);
  });

  test('preserves order (primary first)', () => {
    const a = [{ urls: 'stun:primary:3478' }];
    const b = [{ urls: 'stun:fallback:3478' }];
    const merged = window.DBBNetwork._mergeIce(a, b);
    expect(merged[0].urls).toBe('stun:primary:3478');
    expect(merged[1].urls).toBe('stun:fallback:3478');
  });

  test('handles empty arrays', () => {
    expect(window.DBBNetwork._mergeIce([], [])).toEqual([]);
    expect(window.DBBNetwork._mergeIce([{ urls: 'a' }], [])).toEqual([{ urls: 'a' }]);
  });
});

// ===== gateway list persistence =====
describe('gateway list', () => {
  test('works with zero default central gateways (decentralized discovery)', () => {
    window.DBBNetwork.bindGatewayForm();
    const list = document.getElementById('db-gateway-list');
    expect(list.innerHTML).toContain('decentralized discovery');
  });

  test('adding a gateway persists it', () => {
    window.DBBNetwork.bindGatewayForm();
    const input = document.getElementById('db-gateway-input');
    input.value = 'wss://new-gateway.example.com:8443';
    const form = document.getElementById('db-gateway-form');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const saved = JSON.parse(localStorage.getItem('streampal-gateways'));
    expect(saved).toContain('wss://new-gateway.example.com:8443');
  });

  test('invalid gateway shows error message', () => {
    window.DBBNetwork.bindGatewayForm();
    const input = document.getElementById('db-gateway-input');
    input.value = 'http://not-a-websocket.com';
    const form = document.getElementById('db-gateway-form');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const msg = document.getElementById('db-gateway-msg');
    expect(msg.textContent).toContain('wss://');
  });
});

// ===== stop =====
describe('stop', () => {
  test('does not throw when nothing is running', () => {
    expect(() => window.DBBNetwork.stop()).not.toThrow();
  });
});

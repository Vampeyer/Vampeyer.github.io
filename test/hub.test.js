/**
 * @jest-environment jsdom
 */
const { createMinimalDOM, clearAllMocks } = require('./setup');
const fs = require('fs');
const path = require('path');

const hubSrc = fs.readFileSync(path.join(__dirname, '..', 'dblockbuster-hub.js'), 'utf8');

function loadHub() {
  createMinimalDOM();
  (0, eval)(hubSrc);
}

beforeEach(() => {
  clearAllMocks();
  loadHub();
});

// ===== DBlockbusterHub constructor =====
describe('DBlockbusterHub constructor', () => {
  test('is exposed on window', () => {
    expect(window.DBlockbusterHub).toBeDefined();
  });

  test('accepts seeds option', () => {
    const hub = new window.DBlockbusterHub({ seeds: ['wss://a.example'] });
    expect(hub.seeds).toEqual(['wss://a.example']);
  });

  test('defaults to empty seeds', () => {
    const hub = new window.DBlockbusterHub();
    expect(hub.seeds).toEqual([]);
  });

  test('defaults relayOnly to false', () => {
    const hub = new window.DBlockbusterHub();
    expect(hub.relayOnly).toBe(false);
  });

  test('respects relayOnly option', () => {
    const hub = new window.DBlockbusterHub({ relayOnly: true });
    expect(hub.relayOnly).toBe(true);
  });

  test('generates a unique peerId', () => {
    const a = new window.DBlockbusterHub();
    const b = new window.DBlockbusterHub();
    expect(a.peerId).toBeTruthy();
    expect(a.peerId).not.toBe(b.peerId);
  });

  test('default timeout is 10000', () => {
    const hub = new window.DBlockbusterHub();
    expect(hub.timeout).toBe(10000);
  });

  test('custom timeout is stored', () => {
    const hub = new window.DBlockbusterHub({ timeout: 5000 });
    expect(hub.timeout).toBe(5000);
  });
});

// ===== PUBLIC_ICE =====
describe('PUBLIC_ICE', () => {
  test('is exposed as a static', () => {
    expect(window.DBlockbusterHub.PUBLIC_ICE).toBeDefined();
    expect(window.DBlockbusterHub.PUBLIC_ICE.stun).toBeInstanceOf(Array);
    expect(window.DBlockbusterHub.PUBLIC_ICE.stun.length).toBeGreaterThan(0);
  });

  test('turn defaults to empty', () => {
    expect(window.DBlockbusterHub.PUBLIC_ICE.turn).toEqual([]);
  });
});

// ===== iceServers =====
describe('iceServers', () => {
  test('returns public STUN when no nodes discovered', () => {
    const hub = new window.DBlockbusterHub();
    const servers = hub.iceServers();
    expect(servers[0].urls).toEqual(window.DBlockbusterHub.PUBLIC_ICE.stun);
  });

  test('uses extraIceServers when provided', () => {
    const custom = [{ urls: 'stun:custom.example:3478' }];
    const hub = new window.DBlockbusterHub({ iceServers: custom });
    expect(hub.iceServers()).toBe(custom);
  });

  test('includes discovered STUN/TURN nodes', () => {
    const hub = new window.DBlockbusterHub();
    hub.nodes.set('stun stun:found.example:3478', { kind: 'stun', url: 'stun:found.example:3478' });
    hub.nodes.set('turn turn:relay.example:3478', { kind: 'turn', url: 'turn:relay.example:3478', username: 'u', credential: 'c' });
    const servers = hub.iceServers();
    expect(servers.length).toBeGreaterThan(1);
    const turnEntry = servers.find(s => s.urls === 'turn:relay.example:3478');
    expect(turnEntry).toBeDefined();
    expect(turnEntry.username).toBe('u');
    expect(turnEntry.credential).toBe('c');
  });
});

// ===== close =====
describe('close', () => {
  test('clears gateways and nodes', () => {
    const hub = new window.DBlockbusterHub();
    hub.nodes.set('a', {});
    hub.gateways.set('wss://a', { close: jest.fn() });
    hub.close();
    expect(hub.gateways.size).toBe(0);
    expect(hub.nodes.size).toBe(0);
  });

  test('closes peer sessions', () => {
    const hub = new window.DBlockbusterHub();
    const mockSession = { close: jest.fn(), channel: { readyState: 'open' } };
    hub.peers.set('p1', mockSession);
    hub.close();
    expect(mockSession.close).toHaveBeenCalled();
    expect(hub.peers.size).toBe(0);
  });
});

// ===== Gateway class (accessed via internals) =====
describe('Gateway basics', () => {
  test('hub connect rejects when no seeds, trackers, or libp2p', async () => {
    const hub = new window.DBlockbusterHub({ seeds: [], trackers: [], libp2p: false });
    // Mock WebSocket to fail immediately
    const OrigWS = global.WebSocket;
    global.WebSocket = class {
      constructor() {
        setTimeout(() => { if (this.onerror) this.onerror(); }, 0);
      }
      send() {}
      close() {}
    };
    await expect(hub.connect()).rejects.toThrow(/No tracker.*could be reached/);
    global.WebSocket = OrigWS;
  });
});

// ===== Namespace and trackers =====
describe('configuration', () => {
  test('default namespace', () => {
    const hub = new window.DBlockbusterHub();
    expect(hub.namespace).toBe('dblockbuster:v1');
  });

  test('custom namespace', () => {
    const hub = new window.DBlockbusterHub({ namespace: 'custom:v2' });
    expect(hub.namespace).toBe('custom:v2');
  });

  test('default tracker URLs', () => {
    const hub = new window.DBlockbusterHub();
    expect(hub.trackerUrls).toContain('wss://tracker.openwebtorrent.com');
  });

  test('custom trackers', () => {
    const hub = new window.DBlockbusterHub({ trackers: ['wss://my.tracker'] });
    expect(hub.trackerUrls).toEqual(['wss://my.tracker']);
  });
});

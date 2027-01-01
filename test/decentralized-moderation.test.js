/**
 * @jest-environment jsdom
 */
const { createMinimalDOM, clearAllMocks } = require('./setup');
const fs = require('fs');
const path = require('path');

const scriptSrc = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
const hubSrc = fs.readFileSync(path.join(__dirname, '..', 'dblockbuster-hub.js'), 'utf8');
const p2pSrc = fs.readFileSync(path.join(__dirname, '..', 'p2p-network.js'), 'utf8');
const extrasSrc = fs.readFileSync(path.join(__dirname, '..', 'extras.js'), 'utf8');

function loadAll() {
  createMinimalDOM();
  const origAdd = document.addEventListener;
  document.addEventListener = function (type, fn, opts) {
    if (type !== 'DOMContentLoaded') origAdd.call(document, type, fn, opts);
  };
  (0, eval)(scriptSrc + '\nwindow.__DBLOCKBUSTER_CONFIG = DBLOCKBUSTER_CONFIG;');
  (0, eval)(hubSrc);
  (0, eval)(p2pSrc);
  (0, eval)(extrasSrc);
  document.addEventListener = origAdd;
}

beforeEach(() => {
  clearAllMocks();
  loadAll();
});

describe('Decentralized Streampal networking (no central gateway required)', () => {
  test('DBLOCKBUSTER_CONFIG has no hardcoded central gateway or dead TURN URL', () => {
    expect(window.__DBLOCKBUSTER_CONFIG.gatewayUrl).toBe('');
    expect(window.__DBLOCKBUSTER_CONFIG.apiBaseUrl).toBe('');
    expect(window.__DBLOCKBUSTER_CONFIG.turnServers).toEqual([]);
    expect(window.__DBLOCKBUSTER_CONFIG.stunServers.length).toBeGreaterThan(0);
  });

  test('DBlockbusterHub filters blocked nodes from ICE servers and tracks stats', () => {
    const blocked = new Set(['stun:bad.example:3478', 'turn:bad.example:3479']);
    const seenChanges = [];
    const hub = new window.DBlockbusterHub({
      seeds: [],
      blockedNodes: u => blocked.has(u),
      onNodesChanged: nodes => seenChanges.push(nodes.length)
    });
    hub._recordNode({ kind: 'stun', url: 'stun:good.example:3478' });
    hub._recordNode({ kind: 'stun', url: 'stun:bad.example:3478' });
    hub._recordNode({ kind: 'turn', url: 'turn:good.example:3479', username: 'u', credential: 'p' });
    hub._recordNode({ kind: 'turn', url: 'turn:bad.example:3479', username: 'u', credential: 'p' });

    const ice = hub.iceServers();
    const urls = ice.flatMap(s => Array.isArray(s.urls) ? s.urls : [s.urls]);
    expect(urls).toContain('stun:good.example:3478');
    expect(urls).toContain('turn:good.example:3479');
    expect(urls).not.toContain('stun:bad.example:3478');
    expect(urls).not.toContain('turn:bad.example:3479');
    expect(seenChanges.length).toBe(2);

    const stats = hub.getNetworkStats();
    expect(stats.stunNodes).toBe(1);
    expect(stats.turnNodes).toBe(1);
    expect(stats.nodes).toBe(2);
    hub.close();
  });

  test('DBlockbusterHub.sendReport delivers reports over open WebRTC peer channels without a gateway', async () => {
    const hub = new window.DBlockbusterHub({ seeds: [] });
    const received = [];
    hub.peers.set('rv-peer1', {
      channel: { readyState: 'open' },
      report: async r => { received.push(r); return { ok: true, id: 'rep-1' }; },
      close() {}
    });
    const res = await hub.sendReport({ providerId: 'bad-prov', reason: 'broken' });
    expect(res.delivered).toBe(1);
    expect(res.via).toEqual(['webrtc:rv-peer1']);
    expect(received[0].providerId).toBe('bad-prov');
    hub.close();
  });
});

describe('User-side moderation in Streampal', () => {
  test('blocking and unblocking infrastructure nodes persists in localStorage', () => {
    window.DBBNetwork.blockNode('turn:rogue.example:3479', 'slow relay');
    expect(window.DBBNetwork.isNodeBlocked('turn:rogue.example:3479')).toBe(true);
    expect(window.DBBNetwork.isNodeBlocked('stun:good.example:3478')).toBe(false);
    window.DBBNetwork.unblockNode('turn:rogue.example:3479');
    expect(window.DBBNetwork.isNodeBlocked('turn:rogue.example:3479')).toBe(false);
  });

  test('user moderation policy enforces minimum trust score and community blocks', () => {
    window.DBBNetwork.saveModerationPolicy({ minTrustScore: 70, enforceCommunityBlocks: true });
    // Default reputation score is 50 -> below 70 threshold
    expect(window.DBBNetwork.isProviderDisallowed('peer-new')).toBe(true);

    window.DBBNetwork.saveModerationPolicy({ minTrustScore: 0, enforceCommunityBlocks: true });
    expect(window.DBBNetwork.isProviderDisallowed('peer-new')).toBe(false);

    // Apply a DBlockbuster decentralized moderation record
    window.applyDecentralizedModerationRecords([
      { type: 'ban-peer', target: 'peer-flagged', reason: 'malicious', issuerFingerprint: 'abcd1234abcd1234', createdAt: Date.now() },
      { type: 'flag-node', target: 'stun:rogue.example:3478', reason: 'spoofed', issuerFingerprint: 'abcd1234abcd1234', createdAt: Date.now() }
    ]);
    expect(window.isProviderCommunityBlocked('peer-flagged')).toBe(true);
    expect(window.DBBNetwork.isProviderDisallowed('peer-flagged')).toBe(true);
    expect(window.DBBNetwork.isNodeBlocked('stun:rogue.example:3478')).toBe(true);
  });

  test('renderModeration renders policy, blocked nodes, and trusted moderators sections', () => {
    window.renderModeration();
    const html = document.getElementById('moderation-body').innerHTML;
    expect(html).toContain('User moderation policy');
    expect(html).toContain('Blocked infrastructure nodes');
    expect(html).toContain('Trusted moderators');
    expect(html).toContain('Sync moderation from P2P peers');
  });
});

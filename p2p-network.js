// Streampal viewer for the decentralized DBlockbuster network.
// Finds providers through the browser hub, lets the viewer pick one, and plays the file
// with range requests (play-while-downloading and seeking) through the service worker.
(function () {
  // No central entry gateway is required: DBlockbusterHub discovers providers and volunteer
  // STUN/TURN/gateway nodes via WebTorrent trackers, libp2p, and any user-added or cached nodes.
  var DEFAULT_SEEDS = [];
  var SEEDS_KEY = 'streampal-gateways';
  var DISCOVERED_NODES_KEY = 'streampal-discovered-nodes';
  var BLOCKED_NODES_KEY = 'streampal-blocked-nodes';
  var MOD_POLICY_KEY = 'streampal-mod-policy';
  var AUTOPICK_KEY = 'streampal-p2p-autopick';
  var hub = null;
  var hubKey = '';
  var current = { token: 0, key: null, results: [], session: null, streamId: null, port: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return typeof escapeHtml === 'function' ? escapeHtml(String(s)) : String(s).replace(/[&<>"']/g, ''); }
  function status(text) { var el = $('p2p-status-text'); if (el) el.textContent = text; }

  function getBlockedNodes() {
    try { return JSON.parse(localStorage.getItem(BLOCKED_NODES_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveBlockedNodes(map) { localStorage.setItem(BLOCKED_NODES_KEY, JSON.stringify(map)); }
  function isNodeBlocked(url) { return !!(url && getBlockedNodes()[url]); }
  function blockNode(url, reason) {
    if (!url) return;
    var map = getBlockedNodes();
    map[url] = { reason: reason || 'Blocked by user', blockedAt: Date.now() };
    saveBlockedNodes(map);
  }
  function unblockNode(url) {
    var map = getBlockedNodes();
    delete map[url];
    saveBlockedNodes(map);
  }

  function getDiscoveredNodes() {
    try { return JSON.parse(localStorage.getItem(DISCOVERED_NODES_KEY) || '[]'); } catch (e) { return []; }
  }
  function saveDiscoveredNodes(nodes) {
    if (!Array.isArray(nodes)) return;
    localStorage.setItem(DISCOVERED_NODES_KEY, JSON.stringify(nodes.slice(0, 60)));
  }

  function getModerationPolicy() {
    var defaults = { minTrustScore: 0, enforceCommunityBlocks: true, autoBlockOnReport: false };
    try {
      var saved = JSON.parse(localStorage.getItem(MOD_POLICY_KEY) || '{}');
      return Object.assign(defaults, saved && typeof saved === 'object' ? saved : {});
    } catch (e) { return defaults; }
  }
  function saveModerationPolicy(policy) {
    var merged = Object.assign(getModerationPolicy(), policy || {});
    merged.minTrustScore = Math.max(0, Math.min(100, parseInt(merged.minTrustScore, 10) || 0));
    merged.enforceCommunityBlocks = !!merged.enforceCommunityBlocks;
    merged.autoBlockOnReport = !!merged.autoBlockOnReport;
    localStorage.setItem(MOD_POLICY_KEY, JSON.stringify(merged));
    return merged;
  }

  function isProviderDisallowed(peerId) {
    if (typeof isProviderBlocked === 'function' && isProviderBlocked(peerId)) return true;
    var policy = getModerationPolicy();
    if (policy.minTrustScore > 0 && typeof ProviderReputation !== 'undefined') {
      if (ProviderReputation.getScore(peerId) < policy.minTrustScore) return true;
    }
    if (policy.enforceCommunityBlocks && typeof window.isProviderCommunityBlocked === 'function') {
      if (window.isProviderCommunityBlocked(peerId)) return true;
    }
    return false;
  }

  function getSeeds() {
    var saved = [];
    try { saved = JSON.parse(localStorage.getItem(SEEDS_KEY) || '[]'); } catch (e) {}
    var discoveredGws = getDiscoveredNodes()
      .filter(function (n) { return n && n.kind === 'gateway' && validGateway(n.url); })
      .map(function (n) { return n.url; });
    var all = saved
      .concat(discoveredGws.filter(function (u) { return saved.indexOf(u) < 0; }))
      .concat(DEFAULT_SEEDS.filter(function (u) { return saved.indexOf(u) < 0 && discoveredGws.indexOf(u) < 0; }));
    return all.filter(function (u) { return !isNodeBlocked(u); });
  }
  function saveSeeds(list) { localStorage.setItem(SEEDS_KEY, JSON.stringify(list)); }
  function validGateway(url) {
    // An https page can only open wss:// sockets (ws:// to localhost is allowed).
    return /^wss:\/\/[^\s]+$/.test(url) || /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/.test(url);
  }

  // ===== fallback ICE servers =====
  // The built-in public list is shared with the Electron app (public-ice-servers.json, mirrored
  // from DBlockbuster-Electron-App/lib/). It is used when the network has not advertised working
  // STUN/TURN nodes, or they are down. There is no dependable free public TURN, so relays come
  // from volunteers on the network.
  var sharedIce = null;
  function loadSharedIce() {
    if (!sharedIce) {
      sharedIce = fetch('./public-ice-servers.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error('missing'); return r.json(); })
        .catch(function () { return window.DBlockbusterHub.PUBLIC_ICE; })
        .then(function (list) { return { stun: list.stun || [], turn: list.turn || [] }; });
    }
    return sharedIce;
  }
  var ICE_CACHE_MS = 10 * 60 * 1000;
  var iceCache = null;

  // A STUN server is "live" if it gives us a server-reflexive candidate quickly.
  function probeStun(url) {
    return new Promise(function (resolve) {
      var pc;
      var done = false;
      function finish(ok) { if (done) return; done = true; try { pc.close(); } catch (e) {} resolve(ok); }
      try {
        pc = new RTCPeerConnection({ iceServers: [{ urls: url }] });
        pc.createDataChannel('probe');
        pc.onicecandidate = function (e) { if (e.candidate && /typ srflx/.test(e.candidate.candidate)) finish(true); };
        pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).catch(function () { finish(false); });
        setTimeout(function () { finish(false); }, 2500);
      } catch (e) { resolve(false); }
    });
  }

  function liveFallbackIce() {
    if (iceCache && Date.now() - iceCache.at < ICE_CACHE_MS) return iceCache.promise;
    var promise = loadSharedIce().then(function (list) {
      var allowedStun = list.stun.filter(function (u) { return !isNodeBlocked(u); });
      var allowedTurn = list.turn.filter(function (t) { return !isNodeBlocked(t.urls || t.url); });
      return Promise.all(allowedStun.map(function (u) { return probeStun(u).then(function (ok) { return ok ? u : null; }); }))
        .then(function (results) {
          var live = results.filter(Boolean);
          // If nothing answered (offline, or probing blocked) keep the full list rather than none.
          var stunEntry = live.length ? [{ urls: live }] : (allowedStun.length ? [{ urls: allowedStun }] : []);
          return stunEntry.concat(allowedTurn);
        });
    });
    iceCache = { at: Date.now(), promise: promise };
    return promise;
  }

  function mergeIce(primary, fallback) {
    var seen = {};
    return primary.concat(fallback).filter(function (s) {
      var key = JSON.stringify(s.urls);
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }

  function getHub(iceMode) {
    var seeds = getSeeds();
    var key = seeds.join('|') + '|' + iceMode;
    if (!hub || hubKey !== key) {
      if (hub) hub.close();
      hub = new window.DBlockbusterHub({
        seeds: seeds,
        relayOnly: iceMode === 'turn',
        timeout: 8000,
        blockedNodes: isNodeBlocked,
        onNodesChanged: function (nodes) { saveDiscoveredNodes(nodes); }
      });
      // Seed hub with cached volunteer STUN/TURN nodes so ICE works immediately on startup
      getDiscoveredNodes().forEach(function (n) {
        if (n && n.kind && n.url && !isNodeBlocked(n.url)) {
          hub.nodes.set(n.kind + ' ' + n.url, n);
        }
      });
      hubKey = key;
      hub._connected = null;
      // Network-advertised STUN/TURN first, then the health-checked public fallbacks.
      if (typeof hub.iceServers === 'function') {
        var advertised = hub.iceServers.bind(hub);
        hub.iceServers = function () { return mergeIce(advertised(), hub._fallbackIce || []); };
      }
    }
    return hub;
  }

  function ensureConnected(h) {
    if (!h._connected) {
      h._connected = h.connect().catch(function (err) { h._connected = null; throw err; });
    }
    return h._connected;
  }

  function contentKey(type, id, season, episode) {
    return type === 'tv' ? 'tv:' + id + ':' + season + ':' + episode : 'movie:' + id;
  }

  function ratingScore(peerId) {
    var ratings = {};
    try { ratings = JSON.parse(localStorage.getItem('streampal-provider-ratings') || '{}'); } catch (e) {}
    var r = ratings[peerId];
    return r ? (r.positive ? 1 : -1) : 0;
  }

  function sizeLabel(bytes) {
    if (!bytes) return '';
    return bytes > 1073741824 ? (bytes / 1073741824).toFixed(1) + ' GB' : Math.round(bytes / 1048576) + ' MB';
  }

  // ===== provider picker =====
  function ensurePicker() {
    var picker = $('p2p-picker');
    if (picker) return picker;
    picker = document.createElement('div');
    picker.id = 'p2p-picker';
    picker.className = 'p2p-picker hidden';
    var overlay = $('p2p-overlay');
    (overlay || $('p2p-player')).appendChild(picker);
    return picker;
  }

  function renderPicker() {
    var picker = ensurePicker();
    var autopick = localStorage.getItem(AUTOPICK_KEY) !== 'false';
    var rows = current.results.map(function (r, i) {
      var id = r.provider.peerId;
      var blocked = typeof isProviderBlocked === 'function' && isProviderBlocked(id);
      var name = (r.provider.meta && r.provider.meta.name) || id.substring(0, 8);
      var rate = ratingScore(id);
      var trustScore = typeof ProviderReputation !== 'undefined' ? ProviderReputation.getScore(id) : 50;
      var lowTrust = typeof ProviderReputation !== 'undefined' && ProviderReputation.isLowTrust(id);
      return '<li class="p2p-pick' + (blocked ? ' blocked' : '') + (lowTrust ? ' low-trust' : '') + '">' +
        '<span class="p2p-pick-name">' + esc(name) + '</span>' +
        '<span class="p2p-pick-meta">' + esc(sizeLabel(r.item.size)) + (r.item.format ? ' ' + esc(r.item.format) : '') +
        ' · trust: ' + trustScore +
        (rate > 0 ? ' · liked' : rate < 0 ? ' · disliked' : '') + (blocked ? ' · blocked' : '') +
        (lowTrust ? ' · <span style="color:#f59e0b">low trust</span>' : '') + '</span>' +
        '<button class="p2p-action-btn" data-pick="' + i + '"' + (blocked ? ' disabled' : '') + '>Play</button></li>';
    }).join('');
    picker.innerHTML = '<div class="p2p-picker-head"><strong>' + current.results.length + ' provider' +
      (current.results.length === 1 ? '' : 's') + ' found</strong>' +
      '<label class="p2p-autopick"><input type="checkbox" id="p2p-autopick"' + (autopick ? ' checked' : '') + '> Pick the best automatically</label></div>' +
      '<ul class="p2p-pick-list">' + rows + '</ul>';
    picker.classList.remove('hidden');
    picker.querySelectorAll('[data-pick]').forEach(function (btn) {
      btn.onclick = function () { play(current.results[Number(btn.getAttribute('data-pick'))]); };
    });
    $('p2p-autopick').onchange = function (e) { localStorage.setItem(AUTOPICK_KEY, e.target.checked ? 'true' : 'false'); };
  }

  function hidePicker() { var p = $('p2p-picker'); if (p) p.classList.add('hidden'); }

  function addChangeButton() {
    var actions = $('p2p-provider-actions');
    if (!actions || $('p2p-change-btn')) return;
    var btn = document.createElement('button');
    btn.id = 'p2p-change-btn';
    btn.className = 'p2p-action-btn';
    btn.textContent = 'Change provider';
    btn.onclick = function () { closeSession(); renderPicker(); };
    actions.insertBefore(btn, actions.firstChild);
  }

  // ===== playback through the service worker =====
  function closeSession() {
    if (current.streamId && navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'dbb-stream-end', streamId: current.streamId });
    }
    if (current.port) { try { current.port.close(); } catch (e) {} }
    if (current.session) { try { current.session.close(); } catch (e) {} }
    current.session = null; current.streamId = null; current.port = null;
    var video = $('p2p-video');
    if (video) { video.removeAttribute('src'); video.load(); }
  }

  function swReady() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(false);
    if (navigator.serviceWorker.controller) return Promise.resolve(true);
    return Promise.race([
      navigator.serviceWorker.ready.then(function () {
        return navigator.serviceWorker.controller ? true : new Promise(function (res) {
          navigator.serviceWorker.addEventListener('controllerchange', function () { res(true); }, { once: true });
          setTimeout(function () { res(false); }, 2500);
        });
      }),
      new Promise(function (res) { setTimeout(function () { res(false); }, 3000); })
    ]);
  }

  function failover(failedPeerId) {
    var usable = current.results.filter(function (r) {
      return r.provider.peerId !== failedPeerId && !isProviderDisallowed(r.provider.peerId);
    });
    if (usable.length) {
      play(usable[0]);
    } else {
      status('All providers lost. Searching again...');
      if (current.key) {
        var parts = current.key.split(':');
        start(parts[1], parts[0], parts[2], parts[3]);
      } else {
        renderPicker();
      }
    }
  }

  async function play(entry) {
    var token = ++current.token;
    closeSession();
    hidePicker();
    var peerId = entry.provider.peerId;
    var overlay = $('p2p-overlay');
    if (overlay) overlay.classList.remove('connected');
    status('Connecting to provider...');
    var session;
    try {
      hub._fallbackIce = await liveFallbackIce();
      try {
        session = await hub.open(entry.provider);
      } catch (firstErr) {
        // Direct/STUN did not work (strict NAT or a dead STUN server): retry through a TURN relay.
        if (token !== current.token) return;
        status('Direct connection failed, trying a relay...');
        var wasRelay = hub.relayOnly;
        hub.relayOnly = true;
        try { session = await hub.open(entry.provider); } finally { hub.relayOnly = wasRelay; }
      }
    } catch (err) {
      if (token !== current.token) return;
      status('Could not reach that provider: ' + err.message);
      if (typeof ProviderReputation !== 'undefined') ProviderReputation.recordFailure(peerId, 'connection_failed');
      renderPicker();
      return;
    }
    if (token !== current.token) { session.close(); return; }
    current.session = session;
    p2pStream.providerId = peerId;
    p2pStream.pc = session.pc;
    p2pStream.dataChannel = session.channel;
    p2pStream.transferStart = Date.now();
    p2pStream.transferBytes = 0;
    if (session.pc) {
      session.pc.onconnectionstatechange = function () {
        if (token !== current.token) return;
        if (session.pc.connectionState === 'failed' || session.pc.connectionState === 'disconnected') {
          status('Connection lost, trying another provider...');
          if (typeof ProviderReputation !== 'undefined') ProviderReputation.recordFailure(peerId, 'connection_lost');
          failover(peerId);
        }
      };
    }

    var video = $('p2p-video');
    var viaWorker = await swReady();
    try {
      if (viaWorker) {
        var head = await session.range(entry.item.key, 0, 1);
        var size = head.size;
        var streamId = 's' + Math.random().toString(36).slice(2);
        current.streamId = streamId;
        var channel = new MessageChannel();
        current.port = channel.port1;
        channel.port1.onmessage = function (event) { serveRange(session, entry.item.key, size, event.data, event.ports[0]); };
        navigator.serviceWorker.controller.postMessage({ type: 'dbb-stream-start', streamId: streamId, size: size }, [channel.port2]);
        video.src = './__dbb/' + streamId + '.mp4';
      } else {
        status('Downloading...');
        var whole = await session.fetch(entry.item.key, function (got, total) {
          if (token === current.token && total) status('Downloading ' + Math.round(got / total * 100) + '%');
        });
        video.src = URL.createObjectURL(whole);
      }
      if (token !== current.token) return;
      video.play().catch(function () {});
      status('Streaming');
      if (overlay) overlay.classList.add('connected');
      $('p2p-info') && $('p2p-info').classList.remove('hidden');
      $('p2p-provider-actions') && $('p2p-provider-actions').classList.remove('hidden');
      addChangeButton();
      if (typeof ProviderReputation !== 'undefined') ProviderReputation.recordSuccess(peerId, 80);
      peerConnections[peerId] = session;
      connectionMetrics[peerId] = {
        connectionType: 'direct',
        rtt: 0,
        bytesReceived: 0,
        bytesSent: 0,
        connectedAt: Date.now(),
        lastUpdated: Date.now()
      };
      if (session.pc) {
        var mt = setInterval(function () {
          if (!session.pc || session.pc.connectionState === 'closed') { clearInterval(mt); return; }
          updateMetrics(peerId, session.pc);
          var cm = $('p2p-connection-type');
          var m = connectionMetrics[peerId];
          if (cm && m) {
            cm.textContent = (m.connectionType === 'relayed' ? 'Relayed' : 'Direct P2P') +
              (m.rtt ? ' · ' + m.rtt + 'ms' : '');
          }
        }, 3000);
        session._metricsTimer = mt;
      }
      var conn = $('p2p-connection-type');
      if (conn) conn.textContent = 'Direct P2P';
      if (typeof trackProvider === 'function') trackProvider(peerId);
      if (typeof startTransferStats === 'function') startTransferStats();
    } catch (err) {
      if (token !== current.token) return;
      status('Playback failed: ' + err.message);
      if (typeof ProviderReputation !== 'undefined') ProviderReputation.recordFailure(peerId, 'playback_failed');
      renderPicker();
    }
  }

  // Answers one range request from the service worker, sending parts back as they arrive.
  var PART = 1024 * 1024;
  async function serveRange(session, key, size, req, port) {
    if (!port) return;
    var cancelled = false;
    port.onmessage = function (e) { if (e.data && e.data.cancel) cancelled = true; };
    try {
      for (var offset = req.start; offset <= req.end && !cancelled; ) {
        var length = Math.min(PART, req.end - offset + 1);
        var part = await session.range(key, offset, length);
        if (cancelled) break;
        p2pStream.transferBytes += part.data.byteLength;
        if (typeof trackBandwidthUsage === 'function') trackBandwidthUsage(part.data.byteLength);
        port.postMessage({ chunk: part.data }, [part.data]);
        offset += part.data.byteLength;
        if (!part.data.byteLength) break;
      }
      port.postMessage({ done: true });
    } catch (err) {
      port.postMessage({ error: err.message });
    }
  }

  // ===== entry points used by script.js =====
  async function connectNetwork(iceMode) {
    if (!window.DBlockbusterHub) throw new Error('The P2P network library failed to load');
    var h = getHub(iceMode || 'p2p');
    liveFallbackIce().then(function (servers) { h._fallbackIce = servers; });
    await ensureConnected(h);
    return h.getNetworkStats ? h.getNetworkStats() : { connected: true };
  }

  async function broadcastReport(reportObj) {
    if (!hub || typeof hub.sendReport !== 'function') {
      return { delivered: 0, via: [] };
    }
    try {
      return await hub.sendReport(reportObj);
    } catch (e) {
      return { delivered: 0, via: [] };
    }
  }

  async function syncModeration(since) {
    if (!hub || typeof hub.syncModeration !== 'function') return [];
    try {
      return await hub.syncModeration(since || 0);
    } catch (e) {
      return [];
    }
  }

  function getNetworkStats() {
    if (hub && typeof hub.getNetworkStats === 'function') {
      return hub.getNetworkStats();
    }
    var cached = getDiscoveredNodes();
    return {
      connected: false,
      trackers: 0,
      gateways: 0,
      libp2p: false,
      peers: 0,
      nodes: cached.length,
      stunNodes: cached.filter(function (n) { return n && n.kind === 'stun'; }).length,
      turnNodes: cached.filter(function (n) { return n && n.kind === 'turn'; }).length,
      gatewayNodes: cached.filter(function (n) { return n && n.kind === 'gateway'; }).length,
      discoveredNodes: cached
    };
  }

  async function start(id, type, season, episode, iceMode) {
    var token = ++current.token;
    closeSession();
    hidePicker();
    var overlay = $('p2p-overlay');
    if (overlay) overlay.classList.remove('connected');
    if (!window.DBlockbusterHub) { status('The P2P network library failed to load'); return; }
    status('Finding providers across decentralized network...');
    var h = getHub(iceMode || 'p2p');
    liveFallbackIce().then(function (servers) { h._fallbackIce = servers; });
    try {
      await ensureConnected(h);
    } catch (err) {
      if (token === current.token) status('Could not reach any tracker, libp2p peer, or volunteer gateway. Check your connection or add a volunteer gateway.');
      return;
    }
    if (token !== current.token) return;
    current.key = contentKey(type, id, season, episode);
    var results = [];
    try { results = await h.find(current.key); } catch (e) {}
    if (token !== current.token) return;
    current.results = results.filter(function (r) {
      return r.item && (r.item.key === current.key || r.item.key.startsWith(current.key + ':'));
    });
    if (!current.results.length) { status('No provider on the network has this title right now'); return; }
    current.results.sort(function (a, b) {
      var sa = typeof ProviderReputation !== 'undefined' ? ProviderReputation.getScore(a.provider.peerId) : 50;
      var sb = typeof ProviderReputation !== 'undefined' ? ProviderReputation.getScore(b.provider.peerId) : 50;
      if (sa !== sb) return sb - sa;
      return ratingScore(b.provider.peerId) - ratingScore(a.provider.peerId);
    });
    var usable = current.results.filter(function (r) { return !isProviderDisallowed(r.provider.peerId); });
    if (!usable.length) { status('Every provider with this title is blocked or below your trust threshold'); renderPicker(); return; }
    var autopick = localStorage.getItem(AUTOPICK_KEY) !== 'false';
    if (usable.length === 1 || autopick) play(usable[0]);
    else { status('Choose a provider'); renderPicker(); }
  }

  function stop() {
    current.token++;
    closeSession();
    hidePicker();
    disconnectAllPeers();
  }

  // ===== gateway list on the DBlockbuster page =====
  function renderGateways() {
    var list = $('db-gateway-list');
    if (!list) return;
    var saved = [];
    try { saved = JSON.parse(localStorage.getItem(SEEDS_KEY) || '[]'); } catch (e) {}
    var discovered = getDiscoveredNodes()
      .filter(function (n) { return n && n.kind === 'gateway' && validGateway(n.url); })
      .map(function (n) { return n.url; });
    var all = saved
      .concat(discovered.filter(function (u) { return saved.indexOf(u) < 0; }))
      .concat(DEFAULT_SEEDS.filter(function (u) { return saved.indexOf(u) < 0 && discovered.indexOf(u) < 0; }));
    if (!all.length) {
      list.innerHTML = '<li class="db-gw-empty"><em>No custom gateways added — using decentralized discovery (WebTorrent trackers &amp; libp2p) automatically.</em></li>';
      return;
    }
    list.innerHTML = all.map(function (u) {
      var removable = saved.indexOf(u) >= 0;
      var tag = removable ? '<button class="p2p-action-btn" data-rm="' + esc(u) + '">Remove</button>' : '<em>discovered</em>';
      return '<li><span>' + esc(u) + '</span>' + tag + '</li>';
    }).join('');
    list.querySelectorAll('[data-rm]').forEach(function (b) {
      b.onclick = function () {
        saveSeeds(saved.filter(function (u) { return u !== b.getAttribute('data-rm'); }));
        renderGateways();
      };
    });
  }

  function bindGatewayForm() {
    var form = $('db-gateway-form');
    if (!form || form._bound) { renderGateways(); return; }
    form._bound = true;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('db-gateway-input');
      var url = input.value.trim();
      var msg = $('db-gateway-msg');
      if (!validGateway(url)) { msg.textContent = 'Use a wss:// address (ws:// only works for localhost).'; return; }
      var saved = [];
      try { saved = JSON.parse(localStorage.getItem(SEEDS_KEY) || '[]'); } catch (err) {}
      if (saved.indexOf(url) < 0) saved.push(url);
      saveSeeds(saved.slice(0, 20));
      input.value = '';
      msg.textContent = 'Added. It is used the next time you play from the network.';
      renderGateways();
    });
    renderGateways();
  }

  // ===== DIRECT PEER CONNECTIONS =====

  var peerConnections = {};
  var connectionMetrics = {};

  function getConnectionMetrics(peerId) {
    return connectionMetrics[peerId] || null;
  }

  function getAllConnectionMetrics() {
    return Object.keys(connectionMetrics).map(function (id) {
      return Object.assign({ peerId: id }, connectionMetrics[id]);
    });
  }

  function updateMetrics(peerId, pc) {
    if (!pc || pc.connectionState === 'closed') return;
    var m = connectionMetrics[peerId];
    if (!m) return;
    pc.getStats().then(function (stats) {
      stats.forEach(function (report) {
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          m.rtt = report.currentRoundTripTime ? Math.round(report.currentRoundTripTime * 1000) : m.rtt;
          m.bytesReceived = report.bytesReceived || m.bytesReceived;
          m.bytesSent = report.bytesSent || m.bytesSent;
          var localCand = null;
          stats.forEach(function (s) {
            if (s.id === report.localCandidateId) localCand = s;
          });
          if (localCand) {
            m.connectionType = localCand.candidateType === 'relay' ? 'relayed' : 'direct';
          }
        }
      });
      m.lastUpdated = Date.now();
    }).catch(function () {});
  }

  function connectDirectToPeer(peerId, gatewayWs) {
    if (peerConnections[peerId] && peerConnections[peerId].channel &&
        peerConnections[peerId].channel.readyState === 'open') {
      return Promise.resolve(peerConnections[peerId]);
    }

    var h = hub;
    if (!h) return Promise.reject(new Error('Hub not initialized'));

    return new Promise(function (resolve, reject) {
      var timeout = setTimeout(function () {
        reject(new Error('Direct connection timed out'));
      }, 10000);

      h.open({ peerId: peerId, gateway: gatewayWs || (h.gateways.size ? h.gateways.keys().next().value : null) })
        .then(function (session) {
          clearTimeout(timeout);
          peerConnections[peerId] = session;
          connectionMetrics[peerId] = {
            connectionType: 'direct',
            rtt: 0,
            bytesReceived: 0,
            bytesSent: 0,
            connectedAt: Date.now(),
            lastUpdated: Date.now()
          };
          if (session.pc) {
            var metricsTimer = setInterval(function () {
              if (!session.pc || session.pc.connectionState === 'closed') {
                clearInterval(metricsTimer);
                return;
              }
              updateMetrics(peerId, session.pc);
            }, 3000);
            session._metricsTimer = metricsTimer;
          }
          resolve(session);
        })
        .catch(function (err) {
          clearTimeout(timeout);
          reject(err);
        });
    });
  }

  function requestContentFromPeer(peerId, tmdbId, type) {
    var session = peerConnections[peerId];
    if (!session || (session.channel && session.channel.readyState !== 'open')) {
      return Promise.reject(new Error('Not connected to peer ' + peerId));
    }
    var key = contentKey(type, tmdbId);
    return session.list().then(function (content) {
      return content.filter(function (item) {
        return item.key === key || item.key.startsWith(key + ':');
      });
    });
  }

  function disconnectPeer(peerId) {
    var session = peerConnections[peerId];
    if (session) {
      if (session._metricsTimer) clearInterval(session._metricsTimer);
      session.close();
      delete peerConnections[peerId];
      delete connectionMetrics[peerId];
    }
  }

  function disconnectAllPeers() {
    Object.keys(peerConnections).forEach(disconnectPeer);
  }

  function getConnectionType() {
    var activePeerId = current.session && current.session.pc ? p2pStream.providerId : null;
    if (!activePeerId) return 'none';
    var m = connectionMetrics[activePeerId];
    if (m) return m.connectionType || 'direct';
    return 'direct';
  }

  var p2pStream = typeof window !== 'undefined' ? (window.p2pStream || {}) : {};

  window.DBBNetwork = {
    _probeStun: probeStun, _mergeIce: mergeIce,
    start: start, stop: stop,
    connectNetwork: connectNetwork,
    broadcastReport: broadcastReport,
    syncModeration: syncModeration,
    getNetworkStats: getNetworkStats,
    getDiscoveredNodes: getDiscoveredNodes,
    getBlockedNodes: getBlockedNodes,
    blockNode: blockNode,
    unblockNode: unblockNode,
    isNodeBlocked: isNodeBlocked,
    getModerationPolicy: getModerationPolicy,
    saveModerationPolicy: saveModerationPolicy,
    isProviderDisallowed: isProviderDisallowed,
    bindGatewayForm: bindGatewayForm, contentKey: contentKey, validGateway: validGateway,
    connectDirectToPeer: connectDirectToPeer,
    requestContentFromPeer: requestContentFromPeer,
    disconnectPeer: disconnectPeer,
    disconnectAllPeers: disconnectAllPeers,
    getConnectionMetrics: getConnectionMetrics,
    getAllConnectionMetrics: getAllConnectionMetrics,
    getConnectionType: getConnectionType
  };
  document.addEventListener('DOMContentLoaded', bindGatewayForm);
})();

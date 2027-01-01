/* Streampal extras: moderation page + dual-format list import/export.
   Loaded after script.js; uses its globals (navigate, showToast, escapeHtml, ...). */
(function () {
  'use strict';

  // ===== helpers =====
  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJSON(key, v) { localStorage.setItem(key, JSON.stringify(v)); }
  function esc(s) { return escapeHtml(s == null ? '' : String(s)); }
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ===== hidden titles / keywords (moderation) =====
  var HIDDEN_KEY = 'streampal-hidden-titles';   // { "movie:550": {title, at} }
  var KEYWORDS_KEY = 'streampal-blocked-keywords'; // ["word", ...]

  function hiddenTitles() { return readJSON(HIDDEN_KEY, {}); }
  function keywords() { return readJSON(KEYWORDS_KEY, []); }
  function isHidden(id, type, title) {
    if (hiddenTitles()[type + ':' + id]) return true;
    var t = (title || '').toLowerCase();
    return !!t && keywords().some(function (k) { return k && t.indexOf(k.toLowerCase()) >= 0; });
  }
  window.hideTitle = function (id, type, title) {
    var h = hiddenTitles(); h[type + ':' + id] = { title: title || '', at: Date.now() }; writeJSON(HIDDEN_KEY, h);
  };

  var baseCreateCard = window.createCard;
  if (typeof baseCreateCard === 'function') {
    window.createCard = function (item, type) {
      var card = baseCreateCard(item, type);
      var t = type || item.media_type || (item.title ? 'movie' : 'tv');
      if (isHidden(item.id, t, item.title || item.name)) card.style.display = 'none';
      return card;
    };
  }

  // ===== decentralized user-side moderation helpers =====
  var TRUSTED_MODS_KEY = 'streampal-trusted-moderators'; // { fingerprint: { name, addedAt } }
  var COMMUNITY_BLOCKS_KEY = 'streampal-community-blocks'; // { peerId: { reason, issuer, at } }

  function trustedModerators() { return readJSON(TRUSTED_MODS_KEY, {}); }
  function communityBlocks() { return readJSON(COMMUNITY_BLOCKS_KEY, {}); }

  function applyDecentralizedRecords(records) {
    if (!Array.isArray(records) || !records.length) return 0;
    var trusted = trustedModerators();
    var trustedCount = Object.keys(trusted).length;
    var blocks = communityBlocks();
    var added = 0;
    records.forEach(function (rec) {
      if (!rec || !rec.type || !rec.target) return;
      // If user configured trusted moderators, only accept records from them
      if (trustedCount > 0 && rec.issuerFingerprint && !trusted[rec.issuerFingerprint]) return;
      if (rec.type === 'ban-peer') {
        blocks[rec.target] = { reason: rec.reason || 'Flagged by moderator', issuer: rec.issuerFingerprint || 'network', at: rec.createdAt || Date.now() };
        added++;
      } else if (rec.type === 'unban-peer') {
        delete blocks[rec.target];
      } else if (rec.type === 'block-content') {
        var parts = String(rec.target).split(':');
        if (parts.length >= 2) window.hideTitle(parts[1], parts[0], rec.reason || rec.target);
      } else if (rec.type === 'flag-node' && window.DBBNetwork && typeof window.DBBNetwork.blockNode === 'function') {
        window.DBBNetwork.blockNode(rec.target, rec.reason || 'Flagged by moderator');
      }
    });
    writeJSON(COMMUNITY_BLOCKS_KEY, blocks);
    return added;
  }

  window.isProviderCommunityBlocked = function (peerId) {
    return !!(peerId && communityBlocks()[peerId]);
  };
  window.applyDecentralizedModerationRecords = applyDecentralizedRecords;

  // ===== moderation page =====
  function row(main, sub, btns) {
    return '<div class="mod-row"><div class="grow">' + main + (sub ? '<small>' + sub + '</small>' : '') + '</div>' + (btns || '') + '</div>';
  }

  window.renderModeration = function () {
    var root = document.getElementById('moderation-body');
    if (!root) return;
    var blocked = getBlockedProviders();
    var bIds = Object.keys(blocked);
    var ratings = getProviderRatings();
    var rIds = Object.keys(ratings);
    var reports = readJSON('streampal-report-log', []);
    var hidden = hiddenTitles();
    var hKeys = Object.keys(hidden);
    var kws = keywords();
    var policy = window.DBBNetwork && typeof window.DBBNetwork.getModerationPolicy === 'function'
      ? window.DBBNetwork.getModerationPolicy()
      : { minTrustScore: 0, enforceCommunityBlocks: true, autoBlockOnReport: false };
    var blockedNodes = window.DBBNetwork && typeof window.DBBNetwork.getBlockedNodes === 'function'
      ? window.DBBNetwork.getBlockedNodes()
      : {};
    var bnUrls = Object.keys(blockedNodes);
    var mods = trustedModerators();
    var modFps = Object.keys(mods);
    var commBlocks = communityBlocks();
    var commCount = Object.keys(commBlocks).length;

    var html = '';
    html += '<div class="mod-card"><h2>User moderation policy</h2>' +
      '<p class="mod-empty">Streampal is independent of DBlockbuster and gives you full client-side control over which providers, content, and STUN/TURN/gateway nodes your browser uses.</p>' +
      '<form class="mod-form" data-form="policy" style="flex-wrap:wrap;gap:10px;align-items:center;">' +
      '<label style="display:flex;align-items:center;gap:6px;">Min trust score (0-100): <input name="minTrustScore" type="number" min="0" max="100" value="' + esc(policy.minTrustScore) + '" style="width:72px;"></label>' +
      '<label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" name="enforceCommunityBlocks"' + (policy.enforceCommunityBlocks ? ' checked' : '') + '> Enforce synced community blocks (' + commCount + ')</label>' +
      '<label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" name="autoBlockOnReport"' + (policy.autoBlockOnReport ? ' checked' : '') + '> Auto-block provider when reported</label>' +
      '<button class="mod-btn" type="submit">Save policy</button></form></div>';

    html += '<div class="mod-card"><h2>Blocked providers (' + bIds.length + ')</h2>' +
      (bIds.length ? bIds.map(function (id) {
        return row('<code>' + esc(id) + '</code>', esc(blocked[id].reason || '') + ' &middot; ' + new Date(blocked[id].blockedAt).toLocaleString(),
          '<button class="mod-btn" data-act="unblock" data-id="' + esc(id) + '">Unblock</button>');
      }).join('') : '<div class="mod-empty">No blocked providers.</div>') +
      '<form class="mod-form" data-form="block"><input name="id" placeholder="Provider ID to block" required><input name="reason" placeholder="Reason (optional)"><button class="mod-btn" type="submit">Block</button></form></div>';

    html += '<div class="mod-card"><h2>Blocked infrastructure nodes (' + bnUrls.length + ')</h2>' +
      '<p class="mod-empty">Block specific volunteer gateway, STUN, or TURN server URLs on this device.</p>' +
      (bnUrls.length ? bnUrls.map(function (url) {
        return row('<code>' + esc(url) + '</code>', esc(blockedNodes[url].reason || '') + ' &middot; ' + new Date(blockedNodes[url].blockedAt).toLocaleString(),
          '<button class="mod-btn" data-act="unblock-node" data-id="' + esc(url) + '">Unblock</button>');
      }).join('') : '<div class="mod-empty">No blocked gateways, STUN, or TURN nodes.</div>') +
      '<form class="mod-form" data-form="block-node"><input name="url" placeholder="wss://, stun:, or turn: URL to block" required><input name="reason" placeholder="Reason (optional)"><button class="mod-btn" type="submit">Block node</button></form></div>';

    html += '<div class="mod-card"><h2>Trusted moderators &amp; P2P sync (' + modFps.length + ')</h2>' +
      '<p class="mod-empty">Optionally subscribe to trusted moderator fingerprints (from DBlockbuster nodes) and sync signed moderation lists peer-to-peer.</p>' +
      (modFps.length ? modFps.map(function (fp) {
        return row('<code>' + esc(fp) + '</code> &middot; ' + esc(mods[fp].name || 'Moderator'), new Date(mods[fp].addedAt).toLocaleString(),
          '<button class="mod-btn" data-act="rm-mod" data-id="' + esc(fp) + '">Remove</button>');
      }).join('') : '<div class="mod-empty">No specific moderators pinned (synced community blocks apply when enabled).</div>') +
      '<form class="mod-form" data-form="add-mod"><input name="fingerprint" placeholder="Moderator fingerprint (16-char hex)" required><input name="name" placeholder="Label (optional)"><button class="mod-btn" type="submit">Trust moderator</button></form>' +
      '<div class="mod-form"><button class="mod-btn" data-act="sync-p2p-mod">Sync moderation from P2P peers</button>' +
      (commCount ? '<button class="mod-btn danger" data-act="clear-comm-blocks">Clear synced blocks (' + commCount + ')</button>' : '') + '</div></div>';

    html += '<div class="mod-card"><h2>Provider feedback (' + rIds.length + ')</h2>' +
      (rIds.length ? rIds.map(function (id) {
        var r = ratings[id];
        return row('<code>' + esc(id) + '</code>', (r.positive ? '&#128077; Good' : '&#128078; Bad') + ' &middot; ' + new Date(r.ratedAt).toLocaleString(),
          (!r.positive && !blocked[id] ? '<button class="mod-btn" data-act="block-bad" data-id="' + esc(id) + '">Block</button>' : '') +
          '<button class="mod-btn" data-act="clear-rating" data-id="' + esc(id) + '">Forget</button>');
      }).join('') : '<div class="mod-empty">You haven\'t rated any providers yet.</div>') + '</div>';

    html += '<div class="mod-card"><h2>Hidden titles &amp; keywords</h2>' +
      '<p class="mod-empty">Hidden titles and any title containing a blocked keyword are removed from browse rows, search and grids on this device.</p>' +
      (hKeys.length ? hKeys.map(function (k) {
        return row(esc(hidden[k].title || k), esc(k), '<button class="mod-btn" data-act="unhide" data-id="' + esc(k) + '">Unhide</button>');
      }).join('') : '') +
      '<form class="mod-form" data-form="hide"><select name="type" class="mod-btn"><option value="movie">Movie</option><option value="tv">TV</option></select><input name="id" type="number" placeholder="TMDB ID" required><button class="mod-btn" type="submit">Hide title</button></form>' +
      (kws.length ? kws.map(function (k, i) { return row('Keyword: <b>' + esc(k) + '</b>', '', '<button class="mod-btn" data-act="rm-keyword" data-id="' + i + '">Remove</button>'); }).join('') : '') +
      '<form class="mod-form" data-form="keyword"><input name="word" placeholder="Blocked keyword" required><button class="mod-btn" type="submit">Add keyword</button></form></div>';

    html += '<div class="mod-card"><h2>Report history (' + reports.length + ')</h2>' +
      (reports.length ? reports.slice(0, 50).map(function (r) {
        return row(esc(r.reason) + (r.providerId ? ' &middot; provider <code>' + esc(String(r.providerId).slice(0, 12)) + '</code>' : '') + (r.id ? ' &middot; ' + esc(r.type) + ' #' + esc(r.id) : ''),
          new Date(r.at).toLocaleString() + (r.sentToNetwork ? ' &middot; shared with P2P network' : ' &middot; local only') + (r.details ? ' &middot; ' + esc(r.details) : ''));
      }).join('') + '<div class="mod-form"><button class="mod-btn danger" data-act="clear-reports">Clear report history</button></div>' : '<div class="mod-empty">No reports yet. Reports you send from the player or a title page are logged here.</div>') + '</div>';

    html += '<div class="mod-card"><h2>Moderation data</h2><div class="mod-form">' +
      '<button class="mod-btn" data-act="export-mod">Export moderation settings</button>' +
      '<label class="mod-btn">Import (Streampal or DBlockbuster policy)<input type="file" accept="application/json,.json" data-act="import-mod" hidden></label></div></div>';

    root.innerHTML = html;
  };

  function modExport() {
    return { app: 'streampal', kind: 'moderation', version: 2, exportedAt: new Date().toISOString(),
      blockedProviders: getBlockedProviders(), providerRatings: getProviderRatings(), hiddenTitles: hiddenTitles(), blockedKeywords: keywords(), reportLog: readJSON('streampal-report-log', []),
      blockedNodes: window.DBBNetwork && window.DBBNetwork.getBlockedNodes ? window.DBBNetwork.getBlockedNodes() : {},
      trustedModerators: trustedModerators(), communityBlocks: communityBlocks(),
      policy: window.DBBNetwork && window.DBBNetwork.getModerationPolicy ? window.DBBNetwork.getModerationPolicy() : null };
  }
  function modImport(o) {
    if (!o || typeof o !== 'object') return false;
    // Support importing a DBlockbuster decentralized moderation policy directly
    if (o.app === 'dblockbuster' && o.kind === 'decentralized-moderation-policy' && Array.isArray(o.records)) {
      applyDecentralizedRecords(o.records);
      return true;
    }
    var m = o.moderation || o;
    if (m.blockedProviders) saveBlockedProviders(Object.assign({}, getBlockedProviders(), m.blockedProviders));
    if (m.providerRatings) writeJSON('streampal-provider-ratings', Object.assign({}, getProviderRatings(), m.providerRatings));
    if (m.hiddenTitles) writeJSON(HIDDEN_KEY, Object.assign({}, hiddenTitles(), m.hiddenTitles));
    if (m.blockedKeywords) writeJSON(KEYWORDS_KEY, Array.from(new Set(keywords().concat(m.blockedKeywords))));
    if (m.reportLog) writeJSON('streampal-report-log', (m.reportLog.concat(readJSON('streampal-report-log', []))).slice(0, 200));
    if (m.blockedNodes && window.DBBNetwork && window.DBBNetwork.blockNode) {
      Object.keys(m.blockedNodes).forEach(function (u) { window.DBBNetwork.blockNode(u, m.blockedNodes[u].reason); });
    }
    if (m.trustedModerators) writeJSON(TRUSTED_MODS_KEY, Object.assign({}, trustedModerators(), m.trustedModerators));
    if (m.communityBlocks) writeJSON(COMMUNITY_BLOCKS_KEY, Object.assign({}, communityBlocks(), m.communityBlocks));
    if (m.policy && window.DBBNetwork && window.DBBNetwork.saveModerationPolicy) window.DBBNetwork.saveModerationPolicy(m.policy);
    return true;
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#moderation-body [data-act]');
    if (!b || b.tagName === 'INPUT') return;
    var act = b.dataset.act, id = b.dataset.id;
    if (act === 'unblock') unblockProvider(id);
    else if (act === 'block-bad') blockProvider(id, 'Rated bad');
    else if (act === 'unblock-node') { if (window.DBBNetwork && window.DBBNetwork.unblockNode) window.DBBNetwork.unblockNode(id); }
    else if (act === 'rm-mod') { var tm = trustedModerators(); delete tm[id]; writeJSON(TRUSTED_MODS_KEY, tm); }
    else if (act === 'clear-comm-blocks') localStorage.removeItem(COMMUNITY_BLOCKS_KEY);
    else if (act === 'sync-p2p-mod') {
      if (window.DBBNetwork && typeof window.DBBNetwork.syncModeration === 'function') {
        window.DBBNetwork.syncModeration(0).then(function (recs) {
          var n = applyDecentralizedRecords(recs);
          showToast('Synced ' + recs.length + ' P2P moderation record(s) (' + n + ' applied)');
          window.renderModeration();
        });
      }
      return;
    }
    else if (act === 'clear-rating') { var r = getProviderRatings(); delete r[id]; writeJSON('streampal-provider-ratings', r); }
    else if (act === 'unhide') { var h = hiddenTitles(); delete h[id]; writeJSON(HIDDEN_KEY, h); }
    else if (act === 'rm-keyword') { var k = keywords(); k.splice(parseInt(id, 10), 1); writeJSON(KEYWORDS_KEY, k); }
    else if (act === 'clear-reports') localStorage.removeItem('streampal-report-log');
    else if (act === 'export-mod') { download('streampal-moderation.json', JSON.stringify(modExport(), null, 2)); return; }
    window.renderModeration(); updateBlockedList();
  });
  document.addEventListener('change', function (e) {
    if (!(e.target.matches && e.target.matches('[data-act="import-mod"]'))) return;
    readFile(e.target.files[0], function (o) { showToast(modImport(o) ? 'Moderation settings imported' : 'Not a moderation file'); window.renderModeration(); updateBlockedList(); });
    e.target.value = '';
  });
  document.addEventListener('submit', function (e) {
    var f = e.target.closest && e.target.closest('#moderation-body [data-form]');
    if (!f) return;
    e.preventDefault();
    var d = new FormData(f), kind = f.dataset.form;
    if (kind === 'policy' && window.DBBNetwork && window.DBBNetwork.saveModerationPolicy) {
      window.DBBNetwork.saveModerationPolicy({
        minTrustScore: parseInt(d.get('minTrustScore'), 10) || 0,
        enforceCommunityBlocks: !!f.querySelector('[name="enforceCommunityBlocks"]').checked,
        autoBlockOnReport: !!f.querySelector('[name="autoBlockOnReport"]').checked
      });
      showToast('Moderation policy saved');
    }
    if (kind === 'block') blockProvider(String(d.get('id')).trim(), String(d.get('reason') || '').trim() || 'Blocked manually');
    if (kind === 'block-node' && window.DBBNetwork && window.DBBNetwork.blockNode) {
      window.DBBNetwork.blockNode(String(d.get('url')).trim(), String(d.get('reason') || '').trim() || 'Blocked manually');
    }
    if (kind === 'add-mod') {
      var fp = String(d.get('fingerprint')).trim();
      var tm = trustedModerators();
      tm[fp] = { name: String(d.get('name') || '').trim() || 'Trusted Moderator', addedAt: Date.now() };
      writeJSON(TRUSTED_MODS_KEY, tm);
    }
    if (kind === 'hide') hideTitle(parseInt(d.get('id'), 10), d.get('type'), '');
    if (kind === 'keyword') { var k = keywords(); k.push(String(d.get('word')).trim()); writeJSON(KEYWORDS_KEY, k); }
    window.renderModeration(); updateBlockedList();
  });

  // "Hide title" on the detail page, next to Report.
  document.addEventListener('DOMContentLoaded', function () {
    var rep = document.getElementById('detail-report-btn');
    if (!rep) return;
    var btn = el('<button id="detail-hide-btn" class="btn-outline">Hide</button>');
    rep.parentNode.insertBefore(btn, rep.nextSibling);
    btn.addEventListener('click', function () {
      var d = window._currentDetail;
      if (!d) return;
      hideTitle(d.id, d.type, (d.details && (d.details.title || d.details.name)) || '');
      showToast('Title hidden. Manage it on the Moderation page.');
    });
  });

  // ===== list import / export (Streampal native + Cinejoy-style, side by side) =====
  // Streampal's own lists (bookmarks, watch history, resume points) stay canonical in
  // localStorage. Export can write either dialect; import auto-detects either and merges.

  function snapshotNative() {
    return {
      app: 'streampal', kind: 'lists', version: 1, exportedAt: new Date().toISOString(),
      bookmarks: getBookmarks(),
      history: readJSON('streampal-history', []),
      watchStates: getWatchStates(),
      moderation: modExport()
    };
  }

  // NOTE: cinejoy.pk publishes no import/export spec we could find (the site is a client-side
  // app; its bundle exposes `tmdbId` / `mediaType` field names and Trakt/Simkl connections, but
  // no file format). This dialect is therefore a best-effort, clearly-labelled guess built on
  // those field names. The importer below is deliberately tolerant so a real Cinejoy file in
  // any of the common shapes still loads.
  function toCinejoy() {
    var states = getWatchStates();
    return {
      source: 'cinejoy-compatible', version: 1, exportedAt: new Date().toISOString(),
      watchlist: getBookmarks().map(function (b) {
        return { tmdbId: Number(b.id), mediaType: b.type, title: b.title || '', posterPath: b.poster_path || '', addedAt: b.added || null };
      }),
      history: readJSON('streampal-history', []).map(function (h) {
        var s = states[h.type + ':' + h.id] || {};
        var o = { tmdbId: Number(h.id), mediaType: h.type, title: h.title || '', posterPath: h.poster_path || '', watchedAt: h.timestamp || null };
        if (s.season) o.season = s.season;
        if (s.episode) o.episode = s.episode;
        if (s.timestamp) o.progress = s.timestamp;
        if (s.duration) o.duration = s.duration;
        return o;
      })
    };
  }

  function normType(t) {
    t = String(t || '').toLowerCase();
    if (t === 'tv' || t === 'series' || t === 'show' || t === 'shows' || t === 'tvshow' || t === 'episode' || t === 'season') return 'tv';
    if (t === 'movie' || t === 'movies' || t === 'film') return 'movie';
    return null;
  }
  function pick(o, keys) { for (var i = 0; i < keys.length; i++) if (o[keys[i]] != null && o[keys[i]] !== '') return o[keys[i]]; return undefined; }

  // Normalise one foreign entry to {id,type,title,poster_path,at,season,episode,progress,duration}
  function normEntry(x, hintType) {
    if (!x || typeof x !== 'object') return null;
    var inner = x.movie || x.show || x.media || x.item || x.content || null;   // Trakt-ish / wrapped
    var base = inner && typeof inner === 'object' ? Object.assign({}, x, inner) : x;
    var ids = base.ids || {};
    var id = pick(base, ['tmdbId', 'tmdb_id', 'tmdbID', 'tmdb']) || ids.tmdb || (pick(base, ['id', 'mediaId', 'media_id']));
    id = parseInt(id, 10);
    var type = normType(pick(base, ['mediaType', 'media_type', 'type', 'kind'])) || (x.movie ? 'movie' : x.show ? 'tv' : null) || normType(hintType);
    if (!id || !type) return null;
    var poster = pick(base, ['posterPath', 'poster_path', 'poster']) || '';
    if (/^https?:\/\//.test(poster)) { var m = poster.match(/\/t\/p\/[^/]+(\/.+)$/); poster = m ? m[1] : ''; }
    var at = pick(base, ['watchedAt', 'watched_at', 'addedAt', 'added_at', 'added', 'updatedAt', 'updated_at', 'timestamp', 'createdAt']);
    var atMs = typeof at === 'number' ? (at < 1e11 ? at * 1000 : at) : (at ? Date.parse(at) : NaN);
    return {
      id: id, type: type, title: String(pick(base, ['title', 'name']) || ''), poster_path: poster, at: isFinite(atMs) ? atMs : Date.now(),
      season: parseInt(pick(base, ['season', 'seasonNumber', 'season_number']), 10) || undefined,
      episode: parseInt(pick(base, ['episode', 'episodeNumber', 'episode_number']), 10) || undefined,
      progress: Number(pick(base, ['progress', 'position', 'currentTime', 'resumeTime'])) || undefined,
      duration: Number(pick(base, ['duration', 'runtime'])) || undefined
    };
  }

  var LIST_KEYS = ['watchlist', 'bookmarks', 'favorites', 'favourites', 'list', 'items', 'myList', 'my_list', 'saved', 'movies', 'shows', 'series'];
  var HIST_KEYS = ['history', 'watchHistory', 'watch_history', 'watched', 'continueWatching', 'continue_watching', 'progress'];

  function parseAny(o) {
    var out = { bookmarks: [], history: [], watchStates: {}, moderation: null, format: 'unknown' };
    if (Array.isArray(o)) { o = { items: o }; }
    if (!o || typeof o !== 'object') return out;
    if (o.app === 'streampal') {
      out.format = 'streampal';
      out.bookmarks = (o.bookmarks || []).map(function (b) { return { id: parseInt(b.id, 10), type: b.type, title: b.title || '', poster_path: b.poster_path || '', at: b.added || Date.now() }; });
      out.history = (o.history || []).map(function (h) { return { id: parseInt(h.id, 10), type: h.type, title: h.title || '', poster_path: h.poster_path || '', at: h.timestamp || Date.now() }; });
      out.watchStates = o.watchStates || {};
      out.moderation = o.moderation || (o.kind === 'moderation' ? o : null);
      return out;
    }
    out.format = (o.source && /cinejoy/i.test(o.source)) ? 'cinejoy' : 'generic/cinejoy-style';
    var seen = {};
    Object.keys(o).forEach(function (k) {
      var v = o[k], isH = HIST_KEYS.indexOf(k) >= 0, isL = LIST_KEYS.indexOf(k) >= 0;
      if (k === 'lists' && Array.isArray(v)) {           // named custom lists: flatten into My List
        v.forEach(function (l) { (l.items || l.entries || []).forEach(function (x) { push(out.bookmarks, normEntry(x)); }); });
      } else if (Array.isArray(v) && (isH || isL)) {
        v.forEach(function (x) { var n = normEntry(x, k === 'movies' ? 'movie' : (k === 'shows' || k === 'series') ? 'tv' : null); if (isH) pushH(out, n); else push(out.bookmarks, n); });
      }
    });
    function push(arr, n) { if (n && !seen['b' + n.type + n.id]) { seen['b' + n.type + n.id] = 1; arr.push(n); } }
    return out;
  }
  function pushH(out, n) {
    if (!n) return;
    out.history.push(n);
    if (n.progress || n.season) {
      var key = n.type + ':' + n.id, s = { updatedAt: n.at };
      if (n.type === 'tv') { s.season = n.season || 1; s.episode = n.episode || 1; }
      if (n.progress) s.timestamp = Math.floor(n.progress);
      if (n.duration) s.duration = Math.floor(n.duration);
      out.watchStates[key] = Object.assign(out.watchStates[key] || {}, s);
    }
  }

  function mergeImport(p) {
    var added = { bookmarks: 0, history: 0, states: 0 };
    var bm = getBookmarks();
    p.bookmarks.forEach(function (n) {
      if (!bm.some(function (b) { return b.id == n.id && b.type === n.type; })) { bm.push({ id: n.id, type: n.type, title: n.title, poster_path: n.poster_path, added: n.at }); added.bookmarks++; }
    });
    saveBookmarks(bm);
    var hist = readJSON('streampal-history', []);
    p.history.forEach(function (n) {
      var i = hist.findIndex(function (h) { return h.id == n.id && h.type === n.type; });
      if (i < 0) { hist.push({ id: n.id, type: n.type, title: n.title, poster_path: n.poster_path, timestamp: n.at }); added.history++; }
      else if (n.at > (hist[i].timestamp || 0)) hist[i].timestamp = n.at;
    });
    hist.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
    writeJSON('streampal-history', hist.slice(0, 200));
    var st = getWatchStates();
    Object.keys(p.watchStates).forEach(function (k) {
      var inc = p.watchStates[k];
      if (!st[k] || (inc.updatedAt || 0) > (st[k].updatedAt || 0)) { st[k] = Object.assign({}, st[k] || {}, inc); added.states++; }
    });
    saveWatchStates(st);
    if (p.moderation) modImport(p.moderation);
    return added;
  }

  function readFile(file, cb) {
    if (!file) return;
    var r = new FileReader();
    r.onload = function () { try { cb(JSON.parse(r.result)); } catch (e) { showToast('That file is not valid JSON'); } };
    r.readAsText(file);
  }

  window.renderListTools = function (page) {
    var section = document.querySelector('section[data-page="' + page + '"]');
    if (!section) return;
    var tools = section.querySelector('.list-tools');
    if (tools) return;
    tools = el('<div class="list-tools"><span>Backup &amp; transfer:</span>' +
      '<select class="lt-format" aria-label="Export format"><option value="streampal">Streampal format (everything)</option><option value="cinejoy">Cinejoy-style format (best-effort)</option></select>' +
      '<button class="mod-btn lt-export">Export</button>' +
      '<label class="mod-btn">Import<input class="lt-import" type="file" accept="application/json,.json" hidden></label>' +
      '<small>Import auto-detects either format and merges without removing anything.</small></div>');
    var header = section.querySelector('.page-header');
    header.parentNode.insertBefore(tools, header.nextSibling);
    tools.querySelector('.lt-export').addEventListener('click', function () {
      var fmt = tools.querySelector('.lt-format').value;
      var data = fmt === 'cinejoy' ? toCinejoy() : snapshotNative();
      download('streampal-' + (fmt === 'cinejoy' ? 'cinejoy-style' : 'lists') + '.json', JSON.stringify(data, null, 2));
      showToast('Exported ' + (fmt === 'cinejoy' ? 'Cinejoy-style' : 'Streampal') + ' lists');
    });
    tools.querySelector('.lt-import').addEventListener('change', function (e) {
      readFile(e.target.files[0], function (o) {
        var p = parseAny(o);
        var n = mergeImport(p);
        showToast('Imported (' + p.format + '): ' + n.bookmarks + ' My List, ' + n.history + ' history, ' + n.states + ' resume points');
        if (page === 'mylist') loadMyList(); else loadHistory();
      });
      e.target.value = '';
    });
  };

  // exposed for tests
  window.__streampalLists = { parseAny: parseAny, mergeImport: mergeImport, toCinejoy: toCinejoy, snapshotNative: snapshotNative };
})();

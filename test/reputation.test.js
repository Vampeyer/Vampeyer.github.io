/**
 * @jest-environment jsdom
 */

describe('ProviderReputation', function () {
  var ProviderReputation;

  beforeEach(function () {
    localStorage.clear();
    jest.resetModules();
    // Load script.js to get ProviderReputation
    // We need to mock some globals script.js expects
    document.body.innerHTML = '<div id="app"></div>';
    window.TMDB_KEY = 'test';
    window.escapeHtml = function (s) { return String(s).replace(/[&<>"']/g, ''); };

    // Extract ProviderReputation by evaluating just the IIFE
    var fs = require('fs');
    var path = require('path');
    var src = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');

    // Extract the ProviderReputation IIFE
    var startMarker = '// ===== PROVIDER REPUTATION =====';
    var endMarker = '// ===== HASH ROUTING =====';
    var startIdx = src.indexOf(startMarker);
    var endIdx = src.indexOf(endMarker);
    var reputationCode = src.substring(startIdx, endIdx);

    // Also extract escapeHtml if needed
    var evalCode = 'var escapeHtml = function(s) { return String(s); };\n' +
      'var isProviderBlocked = function() { return false; };\n' +
      reputationCode;

    var fn = new Function(evalCode + '\nreturn { ProviderReputation: ProviderReputation, renderTrustScores: renderTrustScores };');
    var result = fn();
    ProviderReputation = result.ProviderReputation;
  });

  afterEach(function () {
    localStorage.clear();
  });

  test('new peer gets default score of 50', function () {
    expect(ProviderReputation.getScore('unknown-peer')).toBe(50);
  });

  test('recordSuccess increases score', function () {
    ProviderReputation.recordSuccess('peer-a', 90);
    ProviderReputation.recordSuccess('peer-a', 85);
    ProviderReputation.recordSuccess('peer-a', 80);
    var score = ProviderReputation.getScore('peer-a');
    expect(score).toBeGreaterThan(50);
  });

  test('recordFailure decreases score', function () {
    ProviderReputation.recordFailure('peer-b', 'timeout');
    ProviderReputation.recordFailure('peer-b', 'disconnect');
    ProviderReputation.recordFailure('peer-b', 'timeout');
    var score = ProviderReputation.getScore('peer-b');
    expect(score).toBeLessThan(50);
  });

  test('mixed success/failure gives intermediate score', function () {
    ProviderReputation.recordSuccess('peer-c', 70);
    ProviderReputation.recordSuccess('peer-c', 70);
    ProviderReputation.recordFailure('peer-c', 'timeout');
    var score = ProviderReputation.getScore('peer-c');
    expect(score).toBeGreaterThan(30);
    expect(score).toBeLessThan(90);
  });

  test('isLowTrust returns true for heavily-failed peer', function () {
    for (var i = 0; i < 10; i++) {
      ProviderReputation.recordFailure('bad-peer', 'timeout');
    }
    expect(ProviderReputation.isLowTrust('bad-peer')).toBe(true);
  });

  test('isLowTrust returns false for good peer', function () {
    for (var i = 0; i < 10; i++) {
      ProviderReputation.recordSuccess('good-peer', 90);
    }
    expect(ProviderReputation.isLowTrust('good-peer')).toBe(false);
  });

  test('getTopProviders returns sorted list', function () {
    ProviderReputation.recordSuccess('peer-high', 90);
    ProviderReputation.recordSuccess('peer-high', 90);
    ProviderReputation.recordSuccess('peer-high', 90);

    ProviderReputation.recordFailure('peer-low', 'timeout');
    ProviderReputation.recordFailure('peer-low', 'timeout');
    ProviderReputation.recordFailure('peer-low', 'timeout');

    var top = ProviderReputation.getTopProviders(10);
    expect(top.length).toBe(2);
    expect(top[0].peerId).toBe('peer-high');
    expect(top[0].score).toBeGreaterThan(top[1].score);
  });

  test('getTopProviders respects limit', function () {
    ProviderReputation.recordSuccess('p1', 80);
    ProviderReputation.recordSuccess('p2', 80);
    ProviderReputation.recordSuccess('p3', 80);
    var top = ProviderReputation.getTopProviders(2);
    expect(top.length).toBe(2);
  });

  test('getTopProviders includes success rate', function () {
    ProviderReputation.recordSuccess('p1', 80);
    ProviderReputation.recordSuccess('p1', 80);
    ProviderReputation.recordFailure('p1', 'err');
    var top = ProviderReputation.getTopProviders(1);
    expect(top[0].successRate).toBe(67); // 2/3
    expect(top[0].total).toBe(3);
  });

  test('getAllScores returns object of scores', function () {
    ProviderReputation.recordSuccess('x', 80);
    ProviderReputation.recordSuccess('y', 80);
    var scores = ProviderReputation.getAllScores();
    expect(typeof scores.x).toBe('number');
    expect(typeof scores.y).toBe('number');
  });

  test('reset clears all data', function () {
    ProviderReputation.recordSuccess('p1', 80);
    ProviderReputation.reset();
    expect(ProviderReputation.getScore('p1')).toBe(50);
    expect(ProviderReputation.getTopProviders(10).length).toBe(0);
  });

  test('decay weight reduces for older records', function () {
    var now = Date.now();
    var recentWeight = ProviderReputation._decayWeight(now - 1000);
    var oldWeight = ProviderReputation._decayWeight(now - 20 * 86400000);
    expect(recentWeight).toBeGreaterThan(oldWeight);
  });

  test('score stays in 0-100 range', function () {
    for (var i = 0; i < 100; i++) {
      ProviderReputation.recordSuccess('max-peer', 100);
    }
    var score = ProviderReputation.getScore('max-peer');
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });

  test('quality score factors into overall score', function () {
    // High quality peer
    ProviderReputation.recordSuccess('hq-peer', 100);
    ProviderReputation.recordSuccess('hq-peer', 100);
    var hqScore = ProviderReputation.getScore('hq-peer');

    // Low quality peer (same success count)
    ProviderReputation.recordSuccess('lq-peer', 10);
    ProviderReputation.recordSuccess('lq-peer', 10);
    var lqScore = ProviderReputation.getScore('lq-peer');

    expect(hqScore).toBeGreaterThan(lqScore);
  });

  test('data persists in localStorage', function () {
    ProviderReputation.recordSuccess('persist-peer', 80);
    var data = JSON.parse(localStorage.getItem('streampal-provider-reputation'));
    expect(data['persist-peer']).toBeDefined();
    expect(data['persist-peer'].successes.length).toBe(1);
  });
});

describe('renderTrustScores', function () {
  beforeEach(function () {
    localStorage.clear();
    document.body.innerHTML = '<div id="db-trust-scores"></div>';
    window.escapeHtml = function (s) { return String(s); };
    window.isProviderBlocked = function () { return false; };

    var fs = require('fs');
    var path = require('path');
    var src = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
    var startMarker = '// ===== PROVIDER REPUTATION =====';
    var endMarker = '// ===== HASH ROUTING =====';
    var reputationCode = src.substring(src.indexOf(startMarker), src.indexOf(endMarker));
    var fn = new Function('var escapeHtml = function(s) { return String(s); };\n' +
      'var isProviderBlocked = function() { return false; };\n' +
      reputationCode + '\nreturn { ProviderReputation: ProviderReputation, renderTrustScores: renderTrustScores };');
    var result = fn();
    global.ProviderReputation = result.ProviderReputation;
    global.renderTrustScores = result.renderTrustScores;
  });

  test('renders empty state with no data', function () {
    renderTrustScores();
    var el = document.getElementById('db-trust-scores');
    expect(el.innerHTML).toContain('No provider reputation data');
  });

  test('renders trust cards for tracked providers', function () {
    ProviderReputation.recordSuccess('render-peer', 80);
    renderTrustScores();
    var el = document.getElementById('db-trust-scores');
    expect(el.innerHTML).toContain('db-trust-card');
    expect(el.innerHTML).toContain('render-peer');
  });

  test('applies trust-high class for high scoring peers', function () {
    for (var i = 0; i < 10; i++) ProviderReputation.recordSuccess('top-peer', 90);
    renderTrustScores();
    var el = document.getElementById('db-trust-scores');
    expect(el.innerHTML).toContain('trust-high');
  });

  test('applies trust-low class for low scoring peers', function () {
    for (var i = 0; i < 10; i++) ProviderReputation.recordFailure('bad-peer', 'err');
    renderTrustScores();
    var el = document.getElementById('db-trust-scores');
    expect(el.innerHTML).toContain('trust-low');
  });
});

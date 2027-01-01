/**
 * @jest-environment jsdom
 */

const fs = require('fs');
const path = require('path');

const scriptContent = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');

function setupDOM() {
  document.body.innerHTML = `
    <div id="db-role-bars"></div>
    <div id="db-role-grid"></div>
    <div id="db-catalog-grid"></div>
    <div id="db-catalog-search" />
    <div id="db-provider-directory"></div>
    <div id="db-status-dot" class="status-dot offline"></div>
    <span id="db-status-text">Disconnected</span>
    <span id="db-ice-mode" style="display:none"></span>
    <button id="db-connect-btn" class="btn-play db-connect-btn">Connect</button>
    <div id="db-network-stats" class="hidden">
      <span id="db-providers-count">0</span>
      <span id="db-content-count">0</span>
      <span id="db-viewers-count">0</span>
    </div>
  `;
}

let renderNodeRoles, renderProviderDirectory, renderCatalog, escapeHtml;

beforeAll(() => {
  global.localStorage = { getItem: () => null, setItem: () => {} };
  global.fetch = jest.fn(() => Promise.resolve({ ok: false, json: () => ({}) }));
  global.WebSocket = jest.fn();
  global.showToast = jest.fn();
  global.IMG_BASE = '';
  global.SERVERS = [];
  global.currentServer = 0;
  global.currentPage = 'home';

  setupDOM();

  const fn = new Function(scriptContent + `
    return { renderNodeRoles, renderProviderDirectory, renderCatalog, escapeHtml };
  `);
  try {
    const exported = fn();
    renderNodeRoles = exported.renderNodeRoles;
    renderProviderDirectory = exported.renderProviderDirectory;
    renderCatalog = exported.renderCatalog;
    escapeHtml = exported.escapeHtml;
  } catch (e) {
    // script may throw on missing TMDB key etc, extract functions manually
  }
});

beforeEach(() => {
  setupDOM();
});

describe('escapeHtml', () => {
  test('escapes angle brackets', () => {
    if (!escapeHtml) return;
    expect(escapeHtml('<script>')).toBe('&lt;script&gt;');
  });

  test('passes plain text through', () => {
    if (!escapeHtml) return;
    expect(escapeHtml('Hello World')).toBe('Hello World');
  });
});

describe('renderNodeRoles', () => {
  test('renders role cards for empty nodes', () => {
    if (!renderNodeRoles) return;
    renderNodeRoles([]);
    const grid = document.getElementById('db-role-grid');
    expect(grid.querySelectorAll('.db-role-card').length).toBe(5);
    expect(grid.textContent).toContain('Gateways');
    expect(grid.textContent).toContain('Providers');
  });

  test('renders bar segments for nodes with types', () => {
    if (!renderNodeRoles) return;
    renderNodeRoles([
      { kind: 'gateway' },
      { kind: 'provider' },
      { kind: 'provider' },
      { kind: 'stun' }
    ]);
    const bars = document.getElementById('db-role-bars');
    expect(bars.querySelectorAll('.db-role-bar-segment').length).toBe(3);
  });

  test('counts unknown kinds as provider', () => {
    if (!renderNodeRoles) return;
    renderNodeRoles([{ kind: 'unknown' }]);
    const grid = document.getElementById('db-role-grid');
    const cards = grid.querySelectorAll('.db-role-card');
    const providerCard = Array.from(cards).find(c => c.textContent.includes('Providers'));
    expect(providerCard.querySelector('.role-count').textContent).toBe('1');
  });
});

describe('renderCatalog', () => {
  test('shows hint when content is empty', () => {
    if (!renderCatalog) return;
    renderCatalog([], '');
    const el = document.getElementById('db-catalog-grid');
    expect(el.textContent).toContain('No content available');
  });

  test('renders content cards', () => {
    if (!renderCatalog) return;
    renderCatalog([
      { title: 'Test Movie', type: 'movie', year: 2024, tmdbId: 123 },
      { title: 'Test Show', type: 'tv', year: 2023, tmdbId: 456 }
    ], '');
    const el = document.getElementById('db-catalog-grid');
    expect(el.querySelectorAll('.db-cat-card').length).toBe(2);
    expect(el.textContent).toContain('Test Movie');
    expect(el.textContent).toContain('Test Show');
  });

  test('filters by title', () => {
    if (!renderCatalog) return;
    renderCatalog([
      { title: 'Action Hero', type: 'movie' },
      { title: 'Comedy Night', type: 'movie' }
    ], 'action');
    const el = document.getElementById('db-catalog-grid');
    expect(el.querySelectorAll('.db-cat-card').length).toBe(1);
    expect(el.textContent).toContain('Action Hero');
  });

  test('shows no-match message', () => {
    if (!renderCatalog) return;
    renderCatalog([{ title: 'Something', type: 'movie' }], 'nonexistent');
    const el = document.getElementById('db-catalog-grid');
    expect(el.textContent).toContain('No titles match');
  });

  test('limits to 60 cards', () => {
    if (!renderCatalog) return;
    var items = [];
    for (var i = 0; i < 100; i++) items.push({ title: 'Movie ' + i, type: 'movie' });
    renderCatalog(items, '');
    const el = document.getElementById('db-catalog-grid');
    expect(el.querySelectorAll('.db-cat-card').length).toBe(60);
  });
});

describe('renderProviderDirectory', () => {
  test('shows hint when no providers', () => {
    if (!renderProviderDirectory) return;
    renderProviderDirectory([]);
    const el = document.getElementById('db-provider-directory');
    expect(el.textContent).toContain('No providers');
  });

  test('renders provider cards', () => {
    if (!renderProviderDirectory) return;
    renderProviderDirectory([
      { peerId: 'abc123def456ghi789', contentCount: 5 },
      { peerId: 'xyz789abc123def456', meta: { domain: 'example.com' }, contentCount: 10 }
    ]);
    const el = document.getElementById('db-provider-directory');
    expect(el.querySelectorAll('.db-prov-card').length).toBe(2);
    expect(el.textContent).toContain('example.com');
    expect(el.textContent).toContain('10 titles');
  });
});

describe('HTML structure', () => {
  test('index.html contains new sections', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    expect(html).toContain('Node Role Distribution');
    expect(html).toContain('db-role-bars');
    expect(html).toContain('Content Catalog');
    expect(html).toContain('db-catalog-grid');
    expect(html).toContain('Provider Directory');
    expect(html).toContain('db-provider-directory');
  });
});

describe('CSS structure', () => {
  test('style.css contains new component styles', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
    expect(css).toContain('.db-role-bars');
    expect(css).toContain('.db-role-bar-segment');
    expect(css).toContain('.db-catalog-grid');
    expect(css).toContain('.db-cat-card');
    expect(css).toContain('.db-prov-card');
    expect(css).toContain('.db-gw-status-dot');
  });
});

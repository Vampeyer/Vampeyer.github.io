/**
 * @jest-environment jsdom
 */
const { createMinimalDOM, clearAllMocks } = require('./setup');
const fs = require('fs');
const path = require('path');

const scriptSrc = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');

function loadScript() {
  createMinimalDOM();
  // Add settings page elements
  const settingsSection = document.createElement('section');
  settingsSection.setAttribute('data-page', 'settings');
  settingsSection.innerHTML = `
    <select id="pref-quality"><option value="auto">Auto</option><option value="720p">720p</option><option value="1080p">1080p</option><option value="4k">4K</option></select>
    <select id="pref-server"></select>
    <input type="checkbox" id="pref-autoplay" checked>
    <input type="checkbox" id="pref-auto-continue" checked>
    <select id="pref-subtitle-lang"><option value="en">English</option><option value="es">Spanish</option><option value="off">Off</option></select>
    <input type="checkbox" id="pref-theme">
    <input type="checkbox" id="pref-notifications" checked>
    <button id="pref-reset"></button>
    <button id="pref-export"></button>
    <button id="pref-import"></button>
  `;
  document.body.appendChild(settingsSection);

  // Add PWA install banner
  const banner = document.createElement('div');
  banner.id = 'pwa-install-banner';
  banner.className = 'pwa-install-banner';
  banner.innerHTML = '<button id="pwa-install-btn"></button><button id="pwa-install-dismiss"></button>';
  document.body.prepend(banner);

  const origAdd = document.addEventListener;
  const dclListeners = [];
  document.addEventListener = function (type, fn, opts) {
    if (type === 'DOMContentLoaded') dclListeners.push(fn);
    else origAdd.call(document, type, fn, opts);
  };
  (0, eval)(scriptSrc + '\nwindow.UserPreferences = UserPreferences; window.applyPreferences = applyPreferences; window.initSettingsPage = initSettingsPage; window.initPWAInstallPrompt = initPWAInstallPrompt; window.showInstallBanner = showInstallBanner; window.hideInstallBanner = hideInstallBanner; window.dismissInstallBanner = dismissInstallBanner; window.SERVERS = SERVERS;');
  document.addEventListener = origAdd;
  window._dclListeners = dclListeners;
}

beforeEach(() => {
  clearAllMocks();
  localStorage.clear();
  loadScript();
});

// ===== UserPreferences =====

describe('UserPreferences', () => {
  test('get returns default for unset keys', () => {
    expect(window.UserPreferences.get('preferredQuality')).toBe('auto');
    expect(window.UserPreferences.get('autoplay')).toBe(true);
    expect(window.UserPreferences.get('theme')).toBe('dark');
  });

  test('set and get round-trip', () => {
    window.UserPreferences.set('preferredQuality', '1080p');
    expect(window.UserPreferences.get('preferredQuality')).toBe('1080p');
  });

  test('getAll returns all preferences', () => {
    var all = window.UserPreferences.getAll();
    expect(all.preferredQuality).toBe('auto');
    expect(all.autoplay).toBe(true);
    expect(all.theme).toBe('dark');
    expect(all.subtitleLanguage).toBe('en');
  });

  test('reset clears to defaults', () => {
    window.UserPreferences.set('preferredQuality', '4k');
    window.UserPreferences.set('theme', 'light');
    window.UserPreferences.reset();
    expect(window.UserPreferences.get('preferredQuality')).toBe('auto');
    expect(window.UserPreferences.get('theme')).toBe('dark');
  });

  test('exportJSON returns valid JSON string', () => {
    window.UserPreferences.set('subtitleLanguage', 'fr');
    var json = window.UserPreferences.exportJSON();
    var parsed = JSON.parse(json);
    expect(parsed.subtitleLanguage).toBe('fr');
    expect(parsed.preferredQuality).toBe('auto');
  });

  test('importJSON applies valid settings', () => {
    var json = JSON.stringify({ preferredQuality: '720p', theme: 'light', subtitleLanguage: 'ja' });
    var result = window.UserPreferences.importJSON(json);
    expect(result).toBe(true);
    expect(window.UserPreferences.get('preferredQuality')).toBe('720p');
    expect(window.UserPreferences.get('theme')).toBe('light');
    expect(window.UserPreferences.get('subtitleLanguage')).toBe('ja');
  });

  test('importJSON rejects invalid JSON', () => {
    expect(window.UserPreferences.importJSON('not json')).toBe(false);
    expect(window.UserPreferences.importJSON('"string"')).toBe(false);
  });

  test('importJSON ignores unknown keys', () => {
    var json = JSON.stringify({ unknownKey: 'value', preferredQuality: '4k' });
    window.UserPreferences.importJSON(json);
    expect(window.UserPreferences.get('preferredQuality')).toBe('4k');
    expect(window.UserPreferences.get('unknownKey')).toBeUndefined();
  });

  test('get with fallback returns fallback for unknown key', () => {
    expect(window.UserPreferences.get('nonexistent', 'fallback')).toBe('fallback');
  });

  test('preferences persist across loadScript calls', () => {
    window.UserPreferences.set('preferredQuality', '1080p');
    // Reload script without clearing localStorage
    loadScript();
    expect(window.UserPreferences.get('preferredQuality')).toBe('1080p');
  });
});

// ===== applyPreferences =====

describe('applyPreferences', () => {
  test('applies light theme class', () => {
    window.UserPreferences.set('theme', 'light');
    window.applyPreferences();
    expect(document.body.classList.contains('light-theme')).toBe(true);
  });

  test('removes light theme class for dark theme', () => {
    document.body.classList.add('light-theme');
    window.UserPreferences.set('theme', 'dark');
    window.applyPreferences();
    expect(document.body.classList.contains('light-theme')).toBe(false);
  });
});

// ===== initSettingsPage =====

describe('initSettingsPage', () => {
  test('populates server dropdown from SERVERS', () => {
    window.initSettingsPage();
    var serverSelect = document.getElementById('pref-server');
    expect(serverSelect.options.length).toBe(window.SERVERS.length);
  });

  test('reflects current quality preference', () => {
    window.UserPreferences.set('preferredQuality', '720p');
    window.initSettingsPage();
    expect(document.getElementById('pref-quality').value).toBe('720p');
  });

  test('quality change updates preference', () => {
    window.initSettingsPage();
    var select = document.getElementById('pref-quality');
    select.value = '4k';
    select.dispatchEvent(new Event('change'));
    expect(window.UserPreferences.get('preferredQuality')).toBe('4k');
  });

  test('theme toggle updates body class', () => {
    window.initSettingsPage();
    var toggle = document.getElementById('pref-theme');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    expect(document.body.classList.contains('light-theme')).toBe(true);
    expect(window.UserPreferences.get('theme')).toBe('light');
  });
});

// ===== PWA Install Banner =====

describe('PWA Install Banner', () => {
  test('showInstallBanner adds visible class', () => {
    window.showInstallBanner();
    expect(document.getElementById('pwa-install-banner').classList.contains('visible')).toBe(true);
  });

  test('hideInstallBanner removes visible class', () => {
    var banner = document.getElementById('pwa-install-banner');
    banner.classList.add('visible');
    window.hideInstallBanner();
    expect(banner.classList.contains('visible')).toBe(false);
  });

  test('dismissInstallBanner sets localStorage timestamp', () => {
    window.dismissInstallBanner();
    var dismissed = localStorage.getItem('streampal-install-dismissed');
    expect(dismissed).toBeTruthy();
    var ts = parseInt(dismissed);
    expect(ts).toBeGreaterThan(Date.now() - 5000);
  });
});

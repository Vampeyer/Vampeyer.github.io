const TMDB_TOKEN = 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJkYTljY2JkNDViNmY1MTJjN2E0YWZmMzA5MjIxZDgyOCIsInN1YiI6IjYzZDBhM2M3NjZhZTRkMDA5ZTlkZjY4MSIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.N5j1M7YnwmMTjIWMdYQbdh5suW2hCDucbqlDgMku_UA';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const IMG_BASE = 'https://image.tmdb.org/t/p';


// Custom Trending by ID on line
 // 291 in PICKS var





// Per-provider iframe policy.
// sandbox: null  -> NO sandbox attribute. VidSrc and Viduki actively detect a sandboxed
//                   frame (frameElement.hasAttribute('sandbox') / document.domain throws)
//                   and redirect to a "sandbox blocked" page, so they cannot be sandboxed.
// sandbox: string -> sandbox tokens for providers verified not to detect it. allow-top-navigation
//                   is intentionally NOT granted so an embed cannot redirect Streampal itself.
// referrer       -> Referrer-Policy sent to the embed ('origin' gives the embed our origin only).
const SANDBOX_RELAXED = 'allow-forms allow-modals allow-pointer-lock allow-same-origin allow-scripts allow-presentation';
const IFRAME_ALLOW = 'autoplay; fullscreen; encrypted-media; picture-in-picture; clipboard-write';

const SERVERS = [
  { name: 'VidSrc', movieUrl: (id) => `https://vidsrc.sh/embed/movie/${id}`, tvUrl: (id, s, e) => `https://vidsrc.sh/embed/tv/${id}/${s}/${e}`, sandbox: null, referrer: 'origin' },
  { name: 'EmbedWave', movieUrl: (id) => `https://embedwave.cc/embed/movie/${id}`, tvUrl: (id, s, e) => `https://embedwave.cc/embed/tv/${id}/${s}/${e}`, sandbox: SANDBOX_RELAXED, referrer: 'origin' },
  { name: 'VidCore', movieUrl: (id) => `https://vidcore.org/embed/movie/${id}`, tvUrl: (id, s, e) => `https://vidcore.org/embed/tv/${id}/${s}/${e}`, sandbox: SANDBOX_RELAXED, referrer: 'origin' },
  { name: 'AutoEmbed', movieUrl: (id) => `https://autoembed.me/movie/tmdb/${id}`, tvUrl: (id, s, e) => `https://autoembed.me/tv/tmdb/${id}-${s}-${e}`, sandbox: SANDBOX_RELAXED, referrer: 'origin' },
  { name: 'Viduki', movieUrl: (id) => `https://www.viduki.net/1/movie/${id}`, tvUrl: (id, s, e) => `https://www.viduki.net/1/tv/${id}/${s}/${e}`, sandbox: null, referrer: 'origin' },
  { name: 'CineSrc', movieUrl: (id) => `https://cinesrc.st/embed/movie/${id}`, tvUrl: (id, s, e) => `https://cinesrc.st/embed/tv/${id}?s=${s}&e=${e}`, sandbox: SANDBOX_RELAXED, referrer: 'origin' },
  { name: 'DBlockbuster P2P', movieUrl: (id) => `about:blank`, tvUrl: (id, s, e) => `about:blank`, p2p: true },
  { name: 'DBlockbuster STUN', movieUrl: (id) => `about:blank`, tvUrl: (id, s, e) => `about:blank`, p2p: true, mode: 'stun' },
  { name: 'DBlockbuster TURN', movieUrl: (id) => `about:blank`, tvUrl: (id, s, e) => `about:blank`, p2p: true, mode: 'turn' }
];

const MOVIE_GENRES = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime',
  99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History',
  27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance',
  878: 'Sci-Fi', 53: 'Thriller', 10752: 'War', 37: 'Western'
};

const TV_GENRES = {
  10759: 'Action & Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime',
  99: 'Documentary', 18: 'Drama', 10751: 'Family', 10762: 'Kids', 9648: 'Mystery',
  10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10768: 'War & Politics', 37: 'Western'
};

let currentServer = 0;
let currentPage = 'home';
let moviePage = 1;
let showPage = 1;
let searchTimeout = null;

const DBLOCKBUSTER_CONFIG = {
  gatewayUrl: '',
  apiBaseUrl: '',
  reconnectInterval: 5000,
  stunServers: [
    'stun:stun.l.google.com:19302',
    'stun:stun1.l.google.com:19302',
    'stun:stun.cloudflare.com:3478'
  ],
  turnServers: []
};

let dblockbusterState = {
  ws: null,
  connected: false,
  reconnectTimer: null,
  heartbeatTimer: null,
  providers: 0,
  content: 0,
  viewers: 0,
  iceMode: 'p2p',
  iceConfig: null
};

window.open = function() { return null; };
window.alert = function() { return true; };

// ===== TMDB API =====

async function tmdbFetch(endpoint, params) {
  const url = new URL(TMDB_BASE + endpoint);
  url.searchParams.set('language', 'en-US');
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
  }
  var attempts = 0;
  while (true) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json', authorization: TMDB_TOKEN } });
      if (!res.ok) throw new Error('TMDB ' + res.status);
      return res.json();
    } catch (err) {
      attempts++;
      if (attempts >= 2) {
        if (typeof showToast === 'function') showToast('Could not reach TMDB. Check your connection.');
        throw err;
      }
      await new Promise(function(r) { setTimeout(r, 2000); });
    }
  }
}

// ===== USER PREFERENCES =====

var UserPreferences = (function() {
  var STORAGE_KEY = 'streampal-preferences';
  var defaults = {
    preferredQuality: 'auto',
    preferredServer: 0,
    autoplay: true,
    autoContinue: true,
    subtitleLanguage: 'en',
    theme: 'dark',
    defaultGateways: [],
    notifications: true
  };

  function loadAll() {
    try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')); }
    catch (e) { return Object.assign({}, defaults); }
  }

  function saveAll(prefs) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  return {
    get: function(key, fallback) {
      var prefs = loadAll();
      return prefs[key] !== undefined ? prefs[key] : (fallback !== undefined ? fallback : defaults[key]);
    },
    set: function(key, value) {
      var prefs = loadAll();
      prefs[key] = value;
      saveAll(prefs);
    },
    getAll: function() { return loadAll(); },
    reset: function() {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    },
    exportJSON: function() {
      return JSON.stringify(loadAll(), null, 2);
    },
    importJSON: function(json) {
      try {
        var imported = JSON.parse(json);
        if (typeof imported !== 'object' || imported === null) return false;
        var merged = Object.assign({}, defaults);
        Object.keys(defaults).forEach(function(k) {
          if (imported[k] !== undefined) merged[k] = imported[k];
        });
        saveAll(merged);
        return true;
      } catch (e) { return false; }
    },
    defaults: defaults
  };
})();

function applyPreferences() {
  var prefs = UserPreferences.getAll();
  if (prefs.preferredServer >= 0 && prefs.preferredServer < SERVERS.length) {
    currentServer = prefs.preferredServer;
  }
  if (prefs.theme === 'light') {
    document.body.classList.add('light-theme');
  } else {
    document.body.classList.remove('light-theme');
  }
}

// ===== PWA INSTALL PROMPT =====

var _deferredInstallPrompt = null;
var _pwaInstalled = false;

function initPWAInstallPrompt() {
  window.addEventListener('beforeinstallprompt', function(e) {
    e.preventDefault();
    var dismissed = localStorage.getItem('streampal-install-dismissed');
    if (dismissed) {
      var dismissedAt = parseInt(dismissed);
      if (Date.now() - dismissedAt < 7 * 24 * 60 * 60 * 1000) return;
    }
    _deferredInstallPrompt = e;
    showInstallBanner();
  });

  window.addEventListener('appinstalled', function() {
    _pwaInstalled = true;
    _deferredInstallPrompt = null;
    hideInstallBanner();
  });
}

function showInstallBanner() {
  var banner = document.getElementById('pwa-install-banner');
  if (banner) banner.classList.add('visible');
}

function hideInstallBanner() {
  var banner = document.getElementById('pwa-install-banner');
  if (banner) banner.classList.remove('visible');
}

function triggerPWAInstall() {
  if (!_deferredInstallPrompt) return;
  _deferredInstallPrompt.prompt();
  _deferredInstallPrompt.userChoice.then(function(result) {
    if (result.outcome === 'dismissed') {
      localStorage.setItem('streampal-install-dismissed', String(Date.now()));
    }
    _deferredInstallPrompt = null;
    hideInstallBanner();
  });
}

function dismissInstallBanner() {
  localStorage.setItem('streampal-install-dismissed', String(Date.now()));
  _deferredInstallPrompt = null;
  hideInstallBanner();
}

// ===== SPA ROUTER =====

function navigate(page, data) {
  if (page === 'watch' && !data) data = getResumeData();
  if (page === 'watch' && !data) { showToast('Nothing to watch yet'); page = 'home'; }
  document.querySelectorAll('section[data-page]').forEach(function(el) { el.classList.remove('active'); });
  var target = document.querySelector('section[data-page="' + page + '"]');
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-link').forEach(function(link) {
    link.classList.toggle('active', link.dataset.page === page);
  });

  // Leaving the Watch page does NOT stop anything: the player lives in #player-host and
  // simply becomes a floating mini player (see syncPlayerHost).
  if (currentPage === 'dblockbuster' && page !== 'dblockbuster') stopLiveStatus();
  currentPage = page;
  window.scrollTo(0, 0);
  var sameWatch = page === 'watch' && isSameWatch(data);
  if (sameWatch && data.type === 'tv') { data.season = _activeWatch.season; data.episode = _activeWatch.episode; }

  // Push hash route
  var hash = '#/' + page;
  if (page === 'detail' && data) hash = '#/detail/' + data.type + '/' + data.id;
  if (page === 'watch' && data) {
    hash = '#/watch/' + data.type + '/' + data.id;
    if (data.type === 'tv' && data.season) hash += '/' + data.season + '/' + (data.episode || 1);
  }
  if (location.hash !== hash) history.pushState(null, '', hash);

  if (page === 'home' && !target.dataset.loaded) loadHome();
  if (page === 'movies' && !target.dataset.loaded) loadMovies();
  if (page === 'shows' && !target.dataset.loaded) loadShows();
  if (page === 'mylist') loadMyList();
  if (page === 'history') loadHistory();
  if (page === 'faq') initFaq();
  if (page === 'dblockbuster') { initDBlockbuster(); updateNetworkDashboard(); updateBandwidthDisplay(); renderRecentProviders(); renderViewingStats(); fetchNodeRoles(); initCatalogSearch(); }
  if (page === 'detail') loadDetail(data.id, data.type);
  if (page === 'watch' && !sameWatch) loadWatch(data.id, data.type, data.season, data.episode, data.resumeTimestamp, data.resume);
  if (page === 'settings') initSettingsPage();
  if (page === 'moderation' && window.renderModeration) window.renderModeration();
  if ((page === 'mylist' || page === 'history') && window.renderListTools) window.renderListTools(page);

  syncPlayerHost();
  updateContinueWatching();
}

// ===== HOME PAGE =====



// Custom Search Helper 
// Builds a row from your own TMDB IDs. type is 'movie' or 'tv'.
//
async function pickList(type, ids) {
  var loaded = await Promise.all(ids.map(function(id) {
    return tmdbFetch('/' + type + '/' + id).catch(function() {
      return null;   // skip a wrong ID
    });
  }));
  
  return { results: loaded.filter(Boolean) };
}
// block of code , adds the  [333,555] , second number value in the array , as an ID




async function loadHome() {
  var page = document.querySelector('section[data-page="home"]');
  page.dataset.loaded = 'true';
  showLoading(true);

  try {
    
    // Custom Trending Options , 
    // We will tell you whats trending. 
    // var trending = await tmdbFetch('/trending/all/week');


    // ------- Added  

  var picks = [
  
      ['movie', 603]  ,   // The Matrix
      ['movie', 604]  ,   // The Matrix Reloaded
          ['movie', 274]  ,   // The Silence of the Lambs
          ['movie', 101]  ,   // The Professional
        ['movie', 850]  ,   // A Christmas Story
      ['tv', 1399],     // Game of Thrones
      ['movie', 13]     // Forrest Gump
    ];




    var loaded = await Promise.all(picks.map(function(pick) {
      return tmdbFetch('/' + pick[0] + '/' + pick[1]).catch(function() {
        return null;   // a wrong ID is skipped instead of breaking the home page
      });
    }));

    var trending = { results: loaded.filter(Boolean) };

    // Was added by Vampeyer / Claude 





    if (trending.results.length) {
      var hero = trending.results[Math.floor(Math.random() * Math.min(5, trending.results.length))];
      setHeroBanner(hero);
    }
    populateCarousel('carousel-trending', trending.results);
    loadContinueWatching();


// Custom

      var results = await Promise.all([
      pickList('movie',[ 1576 , 429 ,550, 680, 120, 155 , 938 , 693 , 106722]),      // Popular Movies
      pickList('tv', [ 44217, 2190 ,60625, 456, 1396, 66732 , 12971 , 1434 , 4068 ]),         // Popular TV Shows
      pickList('movie', [  27205, 157336, 603 , 11943 , 640028 , 1878 , 9325, 11224 , 11360 , 100318 ]),     // Top Rated Movies
      tmdbFetch('/tv/top_rated'),                  // Top Rated TV Shows (automatic)
      tmdbFetch('/movie/upcoming')                 // Upcoming Movies (automatic)
    ]);
    populateCarousel('carousel-popular-movies', results[0].results, 'movie'); 



    
    populateCarousel('carousel-popular-tv', results[1].results, 'tv');
    populateCarousel('carousel-top-rated', results[2].results, 'movie');
    populateCarousel('carousel-top-rated-tv', results[3].results, 'tv');
    populateCarousel('carousel-upcoming', results[4].results, 'movie');

    initScrollButtons();
    loadPersonalizedRecommendations();
  } catch (err) {
    console.error('Failed to load home:', err);
  }

  showLoading(false);
}

function loadContinueWatching() {
  var section = document.getElementById('carousel-continue');
  var track = section ? section.querySelector('.carousel-track') : null;
  if (!track) return;
  var history = [];
  try { history = JSON.parse(localStorage.getItem('streampal-history') || '[]'); } catch (e) {}
  var states = getWatchStates();
  var items = history.filter(function(h) {
    var key = (h.type || 'movie') + ':' + h.id;
    var state = states[key];
    return state && state.timestamp > 30 && !state.finished;
  }).slice(0, 20);
  if (items.length === 0) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  track.innerHTML = '';
  items.forEach(function(h) {
    var card = document.createElement('div');
    card.className = 'card continue-card';
    var poster = h.poster_path ? IMG_BASE + '/w342' + h.poster_path : 'assets/logos/TabLogo.png';
    var key = (h.type || 'movie') + ':' + h.id;
    var state = states[key];
    var progress = state.duration ? Math.min(100, Math.round((state.timestamp / state.duration) * 100)) : 0;
    var label = h.type === 'tv' && state.season ? 'S' + state.season + ' E' + state.episode : '';
    card.innerHTML =
      '<div class="continue-poster-wrap">' +
        '<img src="' + poster + '" alt="' + escapeHtml(h.title) + '" loading="lazy">' +
        '<div class="continue-progress"><div class="continue-bar" style="width:' + progress + '%"></div></div>' +
      '</div>' +
      '<div class="card-info">' +
        '<div class="card-title">' + escapeHtml(h.title) + '</div>' +
        (label ? '<div class="card-meta">' + label + '</div>' : '') +
      '</div>';
    card.onclick = function() {
      var data = { id: h.id, type: h.type, resume: true };
      if (h.type === 'tv' && state.season) { data.season = state.season; data.episode = state.episode; }
      if (state.timestamp > 30 && !state.finished) data.resumeTimestamp = state.timestamp;
      navigate('watch', data);
    };
    track.appendChild(card);
  });
  initScrollButtons();
}

function setHeroBanner(item) {
  var banner = document.getElementById('hero-banner');
  var type = item.media_type || (item.title ? 'movie' : 'tv');
  var title = item.title || item.name;
  if (item.backdrop_path) {
    banner.style.backgroundImage = 'url(' + IMG_BASE + '/original' + item.backdrop_path + ')';
  }
  banner.querySelector('.hero-title').textContent = title;
  banner.querySelector('.hero-overview').textContent = item.overview || '';
  banner.querySelector('.btn-play').onclick = function() { navigate('watch', { id: item.id, type: type }); };
  banner.querySelector('.btn-mylist').onclick = function() {
    toggleBookmark(item.id, type, title, item.poster_path);
  };
}

// ===== CAROUSELS =====

function populateCarousel(containerId, items, defaultType) {
  var track = document.querySelector('#' + containerId + ' .carousel-track');
  if (!track) return;
  track.innerHTML = '';
  items.forEach(function(item) {
    var type = defaultType || item.media_type || (item.title ? 'movie' : 'tv');
    track.appendChild(createCard(item, type));
  });
}

function createCard(item, type) {
  var card = document.createElement('div');
  card.className = 'card';
  var title = item.title || item.name || '';
  var year = (item.release_date || item.first_air_date || '').substring(0, 4);
  var rating = item.vote_average ? item.vote_average.toFixed(1) : '';
  var poster = item.poster_path ? IMG_BASE + '/w342' + item.poster_path : 'assets/logos/TabLogo.png';

  var html = '';
  if (rating && parseFloat(rating) > 0) html += '<span class="card-rating">' + rating + '</span>';
  html += '<img src="' + poster + '" alt="' + escapeHtml(title) + '" loading="lazy">';
  html += '<div class="card-info">';
  html += '<div class="card-title">' + escapeHtml(title) + '</div>';
  html += '<div class="card-meta">' + year + (type === 'tv' ? ' · TV' : '') + '</div>';
  html += '</div>';
  card.innerHTML = html;

  card.onclick = function() { navigate('detail', { id: item.id, type: type }); };
  return card;
}

function initScrollButtons() {
  document.querySelectorAll('.carousel-wrapper').forEach(function(wrapper) {
    var track = wrapper.querySelector('.carousel-track');
    var left = wrapper.querySelector('.scroll-left');
    var right = wrapper.querySelector('.scroll-right');
    if (left) left.onclick = function() { track.scrollBy({ left: -track.clientWidth * 0.8, behavior: 'smooth' }); };
    if (right) right.onclick = function() { track.scrollBy({ left: track.clientWidth * 0.8, behavior: 'smooth' }); };
  });
}

// ===== MOVIES PAGE =====




async function loadMovies(reset) {
  var page = document.querySelector('section[data-page="movies"]');
  if (reset) {
    moviePage = 1;
    document.getElementById('movies-grid').innerHTML = '';
  }
  page.dataset.loaded = 'true';
  showLoading(true);

  try {
    var genre = document.getElementById('movie-genre-filter').value;
    var year = document.getElementById('movie-year-filter').value;
    var sort = document.getElementById('movie-sort-filter').value || 'popularity.desc';

    var params = { page: moviePage, sort_by: sort, 'vote_count.gte': sort === 'vote_average.desc' ? 200 : undefined };
    if (genre) params.with_genres = genre;
    if (year) params.primary_release_year = year;

    var data = await tmdbFetch('/discover/movie', params);
    var grid = document.getElementById('movies-grid');
    data.results.forEach(function(item) { grid.appendChild(createCard(item, 'movie')); });
    moviePage++;
    document.getElementById('movies-load-more').classList.toggle('hidden', moviePage > data.total_pages);
  } catch (err) {
    console.error('Failed to load movies:', err);
  }

  showLoading(false);
}

// ===== SHOWS PAGE =====

async function loadShows(reset) {
  var page = document.querySelector('section[data-page="shows"]');
  if (reset) {
    showPage = 1;
    document.getElementById('shows-grid').innerHTML = '';
  }
  page.dataset.loaded = 'true';
  showLoading(true);

  try {
    var genre = document.getElementById('show-genre-filter').value;
    var year = document.getElementById('show-year-filter').value;
    var sort = document.getElementById('show-sort-filter').value || 'popularity.desc';

    var params = { page: showPage, sort_by: sort, 'vote_count.gte': sort === 'vote_average.desc' ? 100 : undefined };
    if (genre) params.with_genres = genre;
    if (year) params.first_air_date_year = year;

    var data = await tmdbFetch('/discover/tv', params);
    var grid = document.getElementById('shows-grid');
    data.results.forEach(function(item) { grid.appendChild(createCard(item, 'tv')); });
    showPage++;
    document.getElementById('shows-load-more').classList.toggle('hidden', showPage > data.total_pages);
  } catch (err) {
    console.error('Failed to load shows:', err);
  }

  showLoading(false);
}

// ===== SEARCH =====

function openSearch() {
  document.getElementById('search-overlay').classList.add('active');
  document.getElementById('search-input').value = '';
  document.getElementById('search-input').focus();
  document.getElementById('search-results').innerHTML = '';
}

function closeSearch() {
  document.getElementById('search-overlay').classList.remove('active');
}

async function handleSearch(query) {
  if (!query || query.length < 2) {
    document.getElementById('search-results').innerHTML = '';
    return;
  }
  try {
    var data = await tmdbFetch('/search/multi', { query: query });
    var container = document.getElementById('search-results');
    container.innerHTML = '';
    data.results
   

// *-*

    // Using this filter script , to try and return valid movies only.
   .filter(isSearchResultAllowed)
    //  .filter(function(r) { return r.media_type === 'movie' || r.media_type === 'tv'; })

      .forEach(function(item) {
        var card = createCard(item, item.media_type);
        card.onclick = function() {
          closeSearch();
          navigate('detail', { id: item.id, type: item.media_type });
        };
        container.appendChild(card);
      });
  } catch (err) {
    console.error('Search failed:', err);
  }
}

// ===== DETAIL PAGE =====

async function loadDetail(id, type) {
  showLoading(true);

  try {
    var results = await Promise.all([
      tmdbFetch('/' + type + '/' + id),
      tmdbFetch('/' + type + '/' + id + '/credits'),
      tmdbFetch('/' + type + '/' + id + '/videos'),
      tmdbFetch('/' + type + '/' + id + '/recommendations')
    ]);

    var details = results[0];
    var credits = results[1];
    var videos = results[2];
    var recommendations = results[3];

    // Backdrop
    var backdrop = document.getElementById('detail-backdrop');
    backdrop.style.backgroundImage = details.backdrop_path
      ? 'url(' + IMG_BASE + '/original' + details.backdrop_path + ')' : 'none';

    // Poster
    document.getElementById('detail-poster').src = details.poster_path
      ? IMG_BASE + '/w500' + details.poster_path : 'assets/logos/TabLogo.png';

    // Info
    document.getElementById('detail-title').textContent = details.title || details.name;
    document.getElementById('detail-overview').textContent = details.overview || '';

    // Meta
    var year = (details.release_date || details.first_air_date || '').substring(0, 4);
    var rating = details.vote_average ? '⭐ ' + details.vote_average.toFixed(1) : '';
    var runtime = details.runtime ? details.runtime + ' min' : '';
    var seasons = details.number_of_seasons ? details.number_of_seasons + ' Season' + (details.number_of_seasons > 1 ? 's' : '') : '';
    var metaParts = [year, rating, runtime || seasons].filter(Boolean);
    document.getElementById('detail-meta').innerHTML = metaParts.map(function(t) { return '<span>' + t + '</span>'; }).join('');

    // Genres
    var genresEl = document.getElementById('detail-genres');
    genresEl.innerHTML = (details.genres || []).map(function(g) { return '<span class="genre-tag">' + g.name + '</span>'; }).join('');

    // Additional
    var director = credits.crew ? credits.crew.find(function(c) { return c.job === 'Director'; }) : null;
    var additional = document.getElementById('detail-additional');
    var addHtml = '';
    if (director) addHtml += '<p><strong>Director:</strong> ' + escapeHtml(director.name) + '</p>';
    if (details.spoken_languages && details.spoken_languages.length) {
      addHtml += '<p><strong>Language:</strong> ' + details.spoken_languages.map(function(l) { return l.english_name; }).join(', ') + '</p>';
    }
    if (details.production_companies && details.production_companies.length) {
      addHtml += '<p><strong>Production:</strong> ' + details.production_companies.map(function(c) { return escapeHtml(c.name); }).join(', ') + '</p>';
    }
    additional.innerHTML = addHtml;

    // Play button
    document.getElementById('detail-play-btn').onclick = function() { navigate('watch', { id: id, type: type }); };

    // Bookmark button
    var bookmarkBtn = document.getElementById('detail-bookmark-btn');
    var isBookmarked = getBookmarks().some(function(b) { return b.id == id && b.type === type; });
    bookmarkBtn.textContent = isBookmarked ? '✓ In My List' : '+ My List';
    bookmarkBtn.onclick = function() {
      toggleBookmark(id, type, details.title || details.name, details.poster_path);
      var now = getBookmarks().some(function(b) { return b.id == id && b.type === type; });
      bookmarkBtn.textContent = now ? '✓ In My List' : '+ My List';
    };

    // Report button
    document.getElementById('detail-report-btn').onclick = function() { openReport(id, type); };

    // Cast
    var castTrack = document.querySelector('#detail-cast .cast-track');
    castTrack.innerHTML = '';
    (credits.cast || []).slice(0, 20).forEach(function(actor) {
      var castCard = document.createElement('div');
      castCard.className = 'cast-card';
      castCard.innerHTML =
        '<img src="' + (actor.profile_path ? IMG_BASE + '/w185' + actor.profile_path : 'assets/logos/TabLogo.png') + '" alt="' + escapeHtml(actor.name) + '">' +
        '<div class="cast-name">' + escapeHtml(actor.name) + '</div>' +
        '<div class="cast-character">' + escapeHtml(actor.character || '') + '</div>';
      castTrack.appendChild(castCard);
    });

    // Trailers
    var trailerContainer = document.querySelector('#detail-trailers .trailer-track');
    trailerContainer.innerHTML = '';
    var trailers = (videos.results || []).filter(function(v) {
      return v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser');
    }).slice(0, 4);
    trailers.forEach(function(v) {
      var el = document.createElement('div');
      el.className = 'trailer-card';
      el.innerHTML = '<iframe src="https://www.youtube.com/embed/' + v.key + '" frameborder="0" allowfullscreen loading="lazy"></iframe>' +
        '<p>' + escapeHtml(v.name) + '</p>';
      trailerContainer.appendChild(el);
    });
    document.getElementById('detail-trailers').classList.toggle('hidden', trailers.length === 0);

    // Recommendations
    if (recommendations.results && recommendations.results.length) {
      populateCarousel('detail-recommendations', recommendations.results, type);
      initScrollButtons();
    }

    window._currentDetail = { id: id, type: type, details: details };
  } catch (err) {
    console.error('Failed to load detail:', err);
  }

  showLoading(false);
}

// ===== WATCH PAGE =====

var _watchLoadToken = 0;

async function loadWatch(id, type, season, episode, resumeTimestamp, useSavedServer) {
  var token = ++_watchLoadToken;
  var savedState = getWatchState(id, type);

  if (type === 'tv' && savedState && !season) {
    season = savedState.season || 1;
    episode = savedState.episode || 1;
  }
  season = season || 1;
  episode = episode || 1;

  if (useSavedServer && savedState && savedState.server !== undefined && savedState.server !== currentServer) {
    currentServer = savedState.server;
    localStorage.setItem('preferred-server', currentServer);
    updateSettingsRadio();
  }

  if (resumeTimestamp === undefined && savedState && savedState.timestamp > 0 && isAutoContinueEnabled()) {
    resumeTimestamp = savedState.timestamp;
  }

  showLoading(true);
  stopTimestampTracking();

  // This is now the one active playback session. Everything else (audio, connections) is
  // torn down by updatePlayerSrc before the new embed/stream attaches.
  _activeWatch = { id: id, type: type, season: type === 'tv' ? parseInt(season) : undefined, episode: type === 'tv' ? parseInt(episode) : undefined, title: (window._currentDetail && window._currentDetail.id == id && window._currentDetail.details) ? (window._currentDetail.details.title || window._currentDetail.details.name || '') : '' };
  setLastWatch(id, type, season, episode);
  syncPlayerHost();

  try {
    var player = document.getElementById('video-player');
    updatePlayerSrc(player, id, type, season, episode);
    if (resumeTimestamp > 0 && isAutoContinueEnabled() && !(SERVERS[currentServer] && SERVERS[currentServer].p2p)) {
      showToast('Resuming around ' + formatTimestamp(resumeTimestamp) + ' (embedded players cannot be seeked automatically)');
    }

    if (resumeTimestamp > 0 && isAutoContinueEnabled()) {
      var p2pVideo = document.getElementById('p2p-video');
      if (p2pVideo && SERVERS[currentServer] && SERVERS[currentServer].p2p) {
        p2pVideo.addEventListener('loadedmetadata', function onMeta() {
          p2pVideo.removeEventListener('loadedmetadata', onMeta);
          p2pVideo.currentTime = resumeTimestamp;
        });
      }
    }

    // Server buttons
    var serverContainer = document.getElementById('server-selector');
    serverContainer.innerHTML = '<h3>Servers</h3><div class="server-buttons"></div>';
    var btnContainer = serverContainer.querySelector('.server-buttons');
    SERVERS.forEach(function(s, i) {
      var btn = document.createElement('button');
      btn.className = 'server-btn' + (i === currentServer ? ' active' : '');
      btn.textContent = s.name;
      btn.onclick = function() {
        currentServer = i;
        localStorage.setItem('preferred-server', i);
        saveWatchState(id, type, { server: i, serverName: s.name });
        serverContainer.querySelectorAll('.server-btn').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        updatePlayerSrc(player, id, type, season, episode);
        updateSettingsRadio();
        startTimestampTracking(id, type);
      };
      btnContainer.appendChild(btn);
    });

    // TV season/episode selectors
    var seasonContainer = document.getElementById('season-selector');
    var episodeContainer = document.getElementById('episode-selector');

    if (type === 'tv') {
      seasonContainer.classList.remove('hidden');
      episodeContainer.classList.remove('hidden');

      var details = (window._currentDetail && window._currentDetail.details && window._currentDetail.id == id)
        ? window._currentDetail.details
        : await tmdbFetch('/tv/' + id);
      if (token !== _watchLoadToken) return;

      seasonContainer.innerHTML = '<h3>Seasons</h3><div class="season-buttons"></div>';
      var seasonBtns = seasonContainer.querySelector('.season-buttons');
      var numSeasons = details.number_of_seasons || 1;
      for (var s = 1; s <= numSeasons; s++) {
        (function(sNum) {
          var btn = document.createElement('button');
          btn.className = 'season-btn' + (sNum === parseInt(season) ? ' active' : '');
          btn.textContent = 'Season ' + sNum;
          btn.onclick = function() {
            seasonBtns.querySelectorAll('.season-btn').forEach(function(b) { b.classList.remove('active'); });
            btn.classList.add('active');
            saveWatchState(id, type, { season: sNum, episode: 1, timestamp: 0 });
            loadEpisodes(id, sNum, episodeContainer, player);
          };
          seasonBtns.appendChild(btn);
        })(s);
      }

      await loadEpisodes(id, season, episodeContainer, player);
      if (token !== _watchLoadToken) return;
    } else {
      seasonContainer.classList.add('hidden');
      episodeContainer.classList.add('hidden');
    }

    // Watch history
    var title = '';
    var posterPath = '';
    if (window._currentDetail && window._currentDetail.details && window._currentDetail.id == id) {
      title = window._currentDetail.details.title || window._currentDetail.details.name || '';
      posterPath = window._currentDetail.details.poster_path || '';
    }
    if (!title) {
      // Resume / deep links have no detail loaded: fetch it so history is never saved untitled.
      try {
        var meta = await tmdbFetch('/' + type + '/' + id);
        title = meta.title || meta.name || '';
        posterPath = meta.poster_path || '';
      } catch (e) {}
      if (token !== _watchLoadToken) return;
    }
    if (_activeWatch && _activeWatch.id == id) { _activeWatch.title = title; syncPlayerHost(); }
    addToHistory(id, type, title, posterPath);

    saveWatchState(id, type, {
      server: currentServer,
      serverName: SERVERS[currentServer].name,
      season: type === 'tv' ? parseInt(season) : undefined,
      episode: type === 'tv' ? parseInt(episode) : undefined
    });

    startTimestampTracking(id, type);

    // Recommendations
    try {
      var recs = await tmdbFetch('/' + type + '/' + id + '/recommendations');
      if (recs.results && recs.results.length) {
        populateCarousel('watch-recommendations', recs.results, type);
        initScrollButtons();
      }
    } catch (e) {}

  } catch (err) {
    console.error('Failed to load watch:', err);
  }

  if (token === _watchLoadToken) showLoading(false);
}

async function loadEpisodes(id, season, container, player) {
  try {
    var seasonData = await tmdbFetch('/tv/' + id + '/season/' + season);
    container.innerHTML = '<h3>Episodes</h3><div class="episode-buttons"></div>';
    var btnContainer = container.querySelector('.episode-buttons');
    (seasonData.episodes || []).forEach(function(ep) {
      var btn = document.createElement('button');
      btn.className = 'episode-btn';
      var epName = ep.name || ('Episode ' + ep.episode_number);
      btn.textContent = ep.episode_number + '. ' + epName;
      btn.onclick = function() {
        btnContainer.querySelectorAll('.episode-btn').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        updatePlayerSrc(player, id, 'tv', season, ep.episode_number);
        saveWatchState(id, 'tv', { season: parseInt(season), episode: ep.episode_number, timestamp: 0 });
        startTimestampTracking(id, 'tv');
        setLastWatch(id, 'tv', season, ep.episode_number);
      };
      btnContainer.appendChild(btn);
    });
  } catch (err) {
    console.error('Failed to load episodes:', err);
  }
}

function updatePlayerSrc(player, id, type, season, episode) {
  var server = SERVERS[currentServer];
  var p2pPlayer = document.getElementById('p2p-player');

  // Always fully tear down the previous source first so old audio/connections never overlap
  // with the new one (the iframe element itself is replaced, which kills its media).
  stopP2PStream();
  setEmbed('about:blank', server);

  if (server.p2p) {
    document.getElementById('video-player').style.display = 'none';
    p2pPlayer.classList.remove('hidden');
    startP2PStream(id, type, season, episode, server.mode || 'p2p');
  } else {
    if (p2pPlayer) p2pPlayer.classList.add('hidden');
    document.getElementById('video-player').style.display = '';
    setEmbed(type === 'movie' ? server.movieUrl(id) : server.tvUrl(id, season, episode), server);
  }
  _embedProgress = null;
}

// Replace the iframe with a fresh element carrying the provider's iframe policy.
function setEmbed(url, server) {
  var old = document.getElementById('video-player');
  var f = document.createElement('iframe');
  f.id = 'video-player';
  f.title = 'Video player';
  f.setAttribute('allowfullscreen', '');
  f.setAttribute('allow', IFRAME_ALLOW);
  f.setAttribute('referrerpolicy', (server && server.referrer) || 'origin');
  if (server && server.sandbox) f.setAttribute('sandbox', server.sandbox);
  f.src = url;
  if (old && old.parentNode) old.parentNode.replaceChild(f, old);
  return f;
}

// ===== PERSISTENT PLAYER HOST / MINI PLAYER =====

var _activeWatch = null;
var _embedProgress = null;

function isSameWatch(data) {
  if (!_activeWatch || !data) return false;
  if (_activeWatch.id != data.id || _activeWatch.type !== data.type) return false;
  if (data.type === 'tv' && data.season && (data.season != _activeWatch.season || (data.episode || 1) != _activeWatch.episode)) return false;
  return true;
}

function getLastWatch() {
  try {
    var v = JSON.parse(localStorage.getItem('streampal-last-watch') || 'null');
    if (v && v.id && v.type) return v;
  } catch (e) {}
  var id = getCookie('watchId');
  if (!id) return null;
  return { id: parseInt(id), type: getCookie('watchType'), season: parseInt(getCookie('season')) || undefined, episode: parseInt(getCookie('episode')) || undefined };
}

function setLastWatch(id, type, season, episode) {
  var v = { id: parseInt(id), type: type, updatedAt: Date.now() };
  if (type === 'tv') { v.season = parseInt(season) || 1; v.episode = parseInt(episode) || 1; }
  try { localStorage.setItem('streampal-last-watch', JSON.stringify(v)); } catch (e) {}
  setCookie('watchId', id); setCookie('watchType', type);
  if (type === 'tv') { setCookie('season', v.season); setCookie('episode', v.episode); }
  if (_activeWatch && _activeWatch.id == id && _activeWatch.type === type && type === 'tv') {
    _activeWatch.season = v.season; _activeWatch.episode = v.episode;
  }
  updateWatchNav();
}

// Data used when opening the Watch tab with no explicit target: the live session first,
// otherwise the last thing watched (with its saved server/timestamp).
function getResumeData() {
  if (_activeWatch) {
    var d = { id: _activeWatch.id, type: _activeWatch.type };
    if (d.type === 'tv') { d.season = _activeWatch.season; d.episode = _activeWatch.episode; }
    return d;
  }
  var last = getLastWatch();
  if (!last) return null;
  var state = getWatchState(last.id, last.type);
  var data = { id: parseInt(last.id), type: last.type, resume: true };
  if (last.type === 'tv') {
    data.season = (state && state.season) || last.season || 1;
    data.episode = (state && state.episode) || last.episode || 1;
  }
  data.resumeTimestamp = (state && !state.finished && state.timestamp) || 0;
  return data;
}

function updateWatchNav() {
  var link = document.getElementById('nav-watch');
  if (link) link.classList.toggle('hidden', !(_activeWatch || getLastWatch()));
}

function syncPlayerHost() {
  var host = document.getElementById('player-host');
  if (!host) return;
  updateWatchNav();
  if (!_activeWatch) {
    host.classList.add('hidden');
    document.body.classList.remove('has-mini-player');
    return;
  }
  host.classList.remove('hidden');
  var docked = currentPage === 'watch';
  host.classList.toggle('docked', docked);
  host.classList.toggle('mini', !docked);
  document.body.classList.toggle('has-mini-player', !docked);
  var t = document.getElementById('mini-title');
  if (t) {
    var label = _activeWatch.title || (_activeWatch.type === 'tv' ? 'TV show' : 'Movie');
    if (_activeWatch.type === 'tv') label += ' · S' + _activeWatch.season + ' E' + _activeWatch.episode;
    t.textContent = label;
  }
  layoutPlayerHost();
}

function layoutPlayerHost() {
  var host = document.getElementById('player-host');
  var box = document.getElementById('player-slot-box');
  if (!host || !box) return;
  if (!host.classList.contains('docked')) {
    host.style.top = host.style.left = host.style.width = host.style.height = '';
    return;
  }
  var r = box.getBoundingClientRect();
  host.style.top = (r.top + window.pageYOffset) + 'px';
  host.style.left = (r.left + window.pageXOffset) + 'px';
  host.style.width = r.width + 'px';
  host.style.height = r.height + 'px';
}

function closePlayerSession() {
  stopTimestampTracking();
  stopP2PStream();
  setEmbed('about:blank', null);
  _activeWatch = null;
  _embedProgress = null;
  if (currentPage === 'watch') navigate('home');
  syncPlayerHost();
  updateContinueWatching();
}

function initPlayerHost() {
  var box = document.getElementById('player-slot-box');
  if (window.ResizeObserver && box) new ResizeObserver(layoutPlayerHost).observe(box);
  window.addEventListener('resize', layoutPlayerHost);
  var expand = document.getElementById('mini-expand');
  if (expand) expand.addEventListener('click', function() { navigate('watch'); });
  var close = document.getElementById('mini-close');
  if (close) close.addEventListener('click', closePlayerSession);
  // Providers that report playback position via postMessage (shapes vary by provider).
  window.addEventListener('message', function(e) {
    var f = document.getElementById('video-player');
    if (!f || e.source !== f.contentWindow) return;
    var d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (err) { return; } }
    if (!d || typeof d !== 'object') return;
    var inner = (d.data && typeof d.data === 'object') ? d.data : d;
    var t = [inner.currentTime, inner.time, inner.timestamp, inner.progress && inner.progress.watched].find(function(v) { return typeof v === 'number' && isFinite(v); });
    var dur = [inner.duration, inner.progress && inner.progress.duration].find(function(v) { return typeof v === 'number' && isFinite(v) && v > 0; });
    if (t !== undefined) _embedProgress = { t: t, dur: dur || 0, at: Date.now() };
  });
}

// ===== P2P STREAMING ENGINE =====

var p2pStream = {
  pc: null,
  dataChannel: null,
  mediaSource: null,
  sourceBuffer: null,
  chunks: [],
  active: false,
  contentId: null,
  providerId: null,
  transferBytes: 0,
  transferStart: 0,
  statsTimer: null
};

// ===== LOCAL PROVIDER BLOCK/BAN =====

function getBlockedProviders() {
  try { return JSON.parse(localStorage.getItem('streampal-blocked-providers') || '{}'); } catch (e) { return {}; }
}

function saveBlockedProviders(blocked) {
  localStorage.setItem('streampal-blocked-providers', JSON.stringify(blocked));
}

function blockProvider(providerId, reason) {
  var blocked = getBlockedProviders();
  blocked[providerId] = { reason: reason || 'Blocked by user', blockedAt: Date.now() };
  saveBlockedProviders(blocked);
  showToast('Provider blocked locally');
}

function unblockProvider(providerId) {
  var blocked = getBlockedProviders();
  delete blocked[providerId];
  saveBlockedProviders(blocked);
}

function isProviderBlocked(providerId) {
  return !!getBlockedProviders()[providerId];
}

function startP2PStream(id, type, season, episode, iceMode) {
  stopP2PStream();
  p2pStream.active = true;
  p2pStream.contentId = type + ':' + id + (type === 'tv' ? ':' + season + ':' + episode : '');
  p2pStream.transferBytes = 0;
  p2pStream.transferStart = Date.now();

  var overlay = document.getElementById('p2p-overlay');
  var p2pInfo = document.getElementById('p2p-info');
  var providerActions = document.getElementById('p2p-provider-actions');
  if (overlay) overlay.classList.remove('connected');
  if (p2pInfo) p2pInfo.classList.add('hidden');
  if (providerActions) providerActions.classList.add('hidden');

  // Discovery, provider choice and playback live in p2p-network.js (browser hub + range streaming).
  DBBNetwork.start(id, type, season, episode, iceMode);
}

function startTransferStats() {
  stopTransferStats();
  resetFallbackAttempts();
  startRatingTimer();
  startWatchPartySync();
  p2pStream.statsTimer = setInterval(function() {
    updateQualityMetrics();
    updateStreamHealth();
    var rateEl = document.getElementById('p2p-transfer-rate');
    var peerEl = document.getElementById('p2p-peer-id');
    if (rateEl) {
      var elapsed = (Date.now() - p2pStream.transferStart) / 1000;
      var rate = elapsed > 0 ? p2pStream.transferBytes / elapsed : 0;
      if (rate > 1048576) {
        rateEl.textContent = (rate / 1048576).toFixed(1) + ' MB/s';
      } else if (rate > 1024) {
        rateEl.textContent = (rate / 1024).toFixed(0) + ' KB/s';
      } else {
        rateEl.textContent = rate.toFixed(0) + ' B/s';
      }
    }
    if (peerEl && p2pStream.pc) {
      p2pStream.pc.getStats().then(function(stats) {
        stats.forEach(function(report) {
          if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            peerEl.textContent = report.remoteCandidateId ? 'Peer connected' : '';
          }
        });
      }).catch(function() {});
    }
  }, 2000);
}

function stopTransferStats() {
  if (p2pStream.statsTimer) {
    clearInterval(p2pStream.statsTimer);
    p2pStream.statsTimer = null;
  }
  stopRatingTimer();
  stopWatchPartySync();
}

function stopP2PStream() {
  p2pStream.active = false;
  if (window.DBBNetwork) DBBNetwork.stop();
  stopTransferStats();
  if (p2pStream.dataChannel) {
    try { p2pStream.dataChannel.close(); } catch (e) {}
    p2pStream.dataChannel = null;
  }
  if (p2pStream.pc) {
    try { p2pStream.pc.close(); } catch (e) {}
    p2pStream.pc = null;
  }
  if (p2pStream.mediaSource) {
    try {
      if (p2pStream.mediaSource.readyState === 'open') p2pStream.mediaSource.endOfStream();
    } catch (e) {}
    p2pStream.mediaSource = null;
    p2pStream.sourceBuffer = null;
  }
  p2pStream.chunks = [];
  p2pStream.providerId = null;
  var video = document.getElementById('p2p-video');
  if (video) {
    video.src = '';
    video.load();
  }
  var providerActions = document.getElementById('p2p-provider-actions');
  if (providerActions) providerActions.classList.add('hidden');
}

// ===== MY LIST (BOOKMARKS) =====

function getBookmarks() {
  try { return JSON.parse(localStorage.getItem('streampal-bookmarks') || '[]'); }
  catch (e) { return []; }
}

function saveBookmarks(bookmarks) {
  localStorage.setItem('streampal-bookmarks', JSON.stringify(bookmarks));
}

function toggleBookmark(id, type, title, posterPath) {
  var bookmarks = getBookmarks();
  var idx = bookmarks.findIndex(function(b) { return b.id == id && b.type === type; });
  if (idx >= 0) {
    bookmarks.splice(idx, 1);
    showToast('Removed "' + title + '" from My List');
  } else {
    bookmarks.push({ id: id, type: type, title: title, poster_path: posterPath, added: Date.now() });
    showToast('Added "' + title + '" to My List');
  }
  saveBookmarks(bookmarks);
}

function loadMyList() {
  var bookmarks = getBookmarks();
  var grid = document.getElementById('mylist-grid');
  var empty = document.getElementById('mylist-empty');
  grid.innerHTML = '';

  if (bookmarks.length === 0) {
    empty.classList.remove('hidden');
    grid.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  grid.classList.remove('hidden');
  bookmarks.forEach(function(b) {
    var card = document.createElement('div');
    card.className = 'card';
    var poster = b.poster_path ? IMG_BASE + '/w342' + b.poster_path : 'assets/logos/TabLogo.png';
    card.innerHTML =
      '<img src="' + poster + '" alt="' + escapeHtml(b.title) + '" loading="lazy">' +
      '<div class="card-info">' +
      '<div class="card-title">' + escapeHtml(b.title) + '</div>' +
      '<div class="card-meta">' + (b.type === 'tv' ? 'TV Show' : 'Movie') + '</div>' +
      '</div>';
    card.onclick = function() { navigate('detail', { id: b.id, type: b.type }); };
    grid.appendChild(card);
  });
}

function migrateOldBookmarks() {
  var old = localStorage.getItem('bookmarks');
  if (!old) return;
  try {
    var oldData = JSON.parse(old);
    if (Array.isArray(oldData)) {
      var existing = getBookmarks();
      oldData.forEach(function(item) {
        if (!existing.some(function(b) { return b.id == item.id; })) {
          existing.push({
            id: item.id,
            type: item.type || (item.watchType || 'movie'),
            title: item.name || item.title || '',
            poster_path: item.poster_path || item.posterPath || '',
            added: Date.now()
          });
        }
      });
      saveBookmarks(existing);
      localStorage.removeItem('bookmarks');
    }
  } catch (e) {}
}

// ===== WATCH HISTORY =====

function addToHistory(id, type, title, posterPath) {
  var history = [];
  try { history = JSON.parse(localStorage.getItem('streampal-history') || '[]'); } catch (e) {}
  history = history.filter(function(h) { return !(h.id == id && h.type === type); });
  history.unshift({ id: id, type: type, title: title, poster_path: posterPath || '', timestamp: Date.now() });
  if (history.length > 50) history = history.slice(0, 50);
  localStorage.setItem('streampal-history', JSON.stringify(history));
}

function loadHistory() {
  var history = [];
  try { history = JSON.parse(localStorage.getItem('streampal-history') || '[]'); } catch (e) {}
  var grid = document.getElementById('history-grid');
  var empty = document.getElementById('history-empty');
  var clearBtn = document.getElementById('clear-history-btn');
  grid.innerHTML = '';

  if (history.length === 0) {
    empty.classList.remove('hidden');
    grid.classList.add('hidden');
    clearBtn.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  grid.classList.remove('hidden');
  clearBtn.classList.remove('hidden');
  history.forEach(function(h) {
    var card = document.createElement('div');
    card.className = 'card';
    var poster = h.poster_path ? IMG_BASE + '/w342' + h.poster_path : 'assets/logos/TabLogo.png';
    var timeAgo = getTimeAgo(h.timestamp);
    card.innerHTML =
      '<img src="' + poster + '" alt="' + escapeHtml(h.title) + '" loading="lazy">' +
      '<div class="card-info">' +
      '<div class="card-title">' + escapeHtml(h.title) + '</div>' +
      '<div class="card-meta">' + timeAgo + '</div>' +
      '</div>';
    card.onclick = function() { navigate('detail', { id: h.id, type: h.type }); };
    grid.appendChild(card);
  });
}

function clearHistory() {
  localStorage.removeItem('streampal-history');
  loadHistory();
  showToast('Watch history cleared');
}

function getTimeAgo(timestamp) {
  var diff = Date.now() - timestamp;
  var mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return mins + 'm ago';
  var hours = Math.floor(mins / 60);
  if (hours < 24) return hours + 'h ago';
  var days = Math.floor(hours / 24);
  if (days < 30) return days + 'd ago';
  return new Date(timestamp).toLocaleDateString();
}

// ===== REPORT MODAL =====

var reportTarget = {};

function openReport(id, type, providerId) {
  reportTarget = { id: id, type: type, providerId: providerId || null };
  var modal = document.getElementById('report-modal');
  var providerSection = document.getElementById('report-provider-section');
  if (providerSection) providerSection.classList.toggle('hidden', !providerId);
  modal.classList.add('active');
}

function closeReport() {
  document.getElementById('report-modal').classList.remove('active');
  document.getElementById('report-reason').value = '';
  document.getElementById('report-details').value = '';
  var blockCheck = document.getElementById('report-block-provider');
  if (blockCheck) blockCheck.checked = false;
}

function submitReport() {
  var reason = document.getElementById('report-reason').value;
  if (!reason) { showToast('Please select a reason'); return; }
  var details = document.getElementById('report-details').value;
  var blockCheck = document.getElementById('report-block-provider');
  var policy = window.DBBNetwork && typeof window.DBBNetwork.getModerationPolicy === 'function'
    ? window.DBBNetwork.getModerationPolicy()
    : { autoBlockOnReport: false };

  if (reportTarget.providerId && ((blockCheck && blockCheck.checked) || policy.autoBlockOnReport)) {
    blockProvider(reportTarget.providerId, reason);
    updateBlockedList();
  }

  var payload = {
    providerId: reportTarget.providerId || null,
    reason: reason,
    details: details,
    contentId: reportTarget.id ? String(reportTarget.id) : null,
    contentType: reportTarget.type || null,
    contentKey: reportTarget.type && reportTarget.id ? (reportTarget.type + ':' + reportTarget.id) : null
  };

  var sentViaGateway = false;
  if (reportTarget.providerId && dblockbusterState.connected && DBLOCKBUSTER_CONFIG.apiBaseUrl) {
    sentViaGateway = true;
    fetch(DBLOCKBUSTER_CONFIG.apiBaseUrl + '/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).catch(function() {});
  }

  if (window.DBBNetwork && typeof window.DBBNetwork.broadcastReport === 'function') {
    window.DBBNetwork.broadcastReport(payload).then(function(res) {
      if (res && res.delivered > 0) {
        var log = [];
        try { log = JSON.parse(localStorage.getItem('streampal-report-log') || '[]'); } catch (e) {}
        if (log[0] && log[0].reason === reason) {
          log[0].sentToNetwork = true;
          log[0].deliveredTo = res.delivered;
          localStorage.setItem('streampal-report-log', JSON.stringify(log));
        }
      }
    }).catch(function() {});
  }

  logLocalReport({
    id: reportTarget.id,
    type: reportTarget.type,
    providerId: reportTarget.providerId,
    reason: reason,
    details: details,
    sentToNetwork: sentViaGateway || !!(window.DBBNetwork && window.DBBNetwork.getNetworkStats().connected)
  });
  showToast('Report recorded and shared with P2P network.');
  closeReport();
}

function logLocalReport(entry) {
  var log = [];
  try { log = JSON.parse(localStorage.getItem('streampal-report-log') || '[]'); } catch (e) {}
  entry.at = Date.now();
  log.unshift(entry);
  localStorage.setItem('streampal-report-log', JSON.stringify(log.slice(0, 200)));
}

function reportCurrentProvider() {
  if (!p2pStream.providerId) {
    showToast('No provider connected');
    return;
  }
  var watchId = getCookie('watchId');
  var watchType = getCookie('watchType');
  openReport(watchId, watchType, p2pStream.providerId);
}

function blockCurrentProvider() {
  if (!p2pStream.providerId) {
    showToast('No provider connected');
    return;
  }
  blockProvider(p2pStream.providerId, 'Blocked from watch page');
  updateBlockedList();
  stopP2PStream();
  var statusText = document.getElementById('p2p-status-text');
  if (statusText) statusText.textContent = 'Provider blocked. Searching for another...';
  var watchId = getCookie('watchId');
  var watchType = getCookie('watchType');
  var season = getCookie('season');
  var episode = getCookie('episode');
  var iceMode = dblockbusterState.iceMode || 'stun';
  setTimeout(function() {
    startP2PStream(watchId, watchType, season, episode, iceMode);
  }, 1000);
}

function updateBlockedList() {
  var list = document.getElementById('blocked-providers-list');
  if (!list) return;
  var blocked = getBlockedProviders();
  var keys = Object.keys(blocked);
  if (keys.length === 0) {
    list.innerHTML = '<div class="blocked-empty">No blocked providers</div>';
    return;
  }
  list.innerHTML = keys.map(function(id) {
    var entry = blocked[id];
    var date = new Date(entry.blockedAt).toLocaleDateString();
    return '<div class="blocked-item">' +
      '<div class="blocked-info"><span class="blocked-id">' + escapeHtml(id.slice(0, 12)) + '...</span>' +
      '<span class="blocked-reason">' + escapeHtml(entry.reason || '') + ' &middot; ' + date + '</span></div>' +
      '<button class="blocked-unblock" data-provider="' + escapeHtml(id) + '">Unblock</button></div>';
  }).join('');
  list.querySelectorAll('.blocked-unblock').forEach(function(btn) {
    btn.addEventListener('click', function() {
      unblockProvider(this.dataset.provider);
      updateBlockedList();
      showToast('Provider unblocked');
    });
  });
}

// ===== KEYBOARD SHORTCUTS =====

function handleKeyboardShortcuts(e) {
  if (currentPage !== 'watch') return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;

  var p2pVideo = document.getElementById('p2p-video');
  var isP2P = p2pVideo && !document.getElementById('p2p-player').classList.contains('hidden');
  if (!isP2P) return;

  if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
    e.preventDefault();
    toggleShortcutHelp();
    return;
  }
  if (e.key === 'Escape') {
    var helpModal = document.getElementById('shortcut-help-modal');
    if (helpModal && !helpModal.classList.contains('hidden')) {
      helpModal.classList.add('hidden');
      return;
    }
  }

  switch (e.key) {
    case ' ':
    case 'k':
      e.preventDefault();
      if (p2pVideo.paused) p2pVideo.play(); else p2pVideo.pause();
      break;
    case 'ArrowLeft':
      e.preventDefault();
      p2pVideo.currentTime = Math.max(0, p2pVideo.currentTime - 10);
      break;
    case 'ArrowRight':
      e.preventDefault();
      p2pVideo.currentTime = Math.min(p2pVideo.duration || Infinity, p2pVideo.currentTime + 10);
      break;
    case 'ArrowUp':
      e.preventDefault();
      p2pVideo.volume = Math.min(1, p2pVideo.volume + 0.1);
      break;
    case 'ArrowDown':
      e.preventDefault();
      p2pVideo.volume = Math.max(0, p2pVideo.volume - 0.1);
      break;
    case 'f':
      e.preventDefault();
      if (document.fullscreenElement) document.exitFullscreen();
      else p2pVideo.requestFullscreen().catch(function() {});
      break;
    case 'm':
      e.preventDefault();
      p2pVideo.muted = !p2pVideo.muted;
      break;
    case 'n':
      e.preventDefault();
      playNextEpisode();
      break;
    case 'p':
      e.preventDefault();
      togglePictureInPicture();
      break;
    case 's':
      e.preventDefault();
      cyclePlaybackSpeed();
      break;
    case 't':
      e.preventDefault();
      toggleTheaterMode();
      break;
    case 'i':
      e.preventDefault();
      toggleMiniPlayer();
      break;
  }
}

function toggleShortcutHelp() {
  var modal = document.getElementById('shortcut-help-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'shortcut-help-modal';
    modal.className = 'shortcut-help-modal';
    modal.innerHTML =
      '<div class="shortcut-help-backdrop"></div>' +
      '<div class="shortcut-help-content">' +
        '<div class="shortcut-help-header"><h3>Keyboard Shortcuts</h3>' +
        '<button class="shortcut-help-close" aria-label="Close">&times;</button></div>' +
        '<div class="shortcut-help-grid">' +
          '<div class="shortcut-row"><kbd>Space</kbd> / <kbd>K</kbd><span>Play / Pause</span></div>' +
          '<div class="shortcut-row"><kbd>&larr;</kbd><span>Rewind 10s</span></div>' +
          '<div class="shortcut-row"><kbd>&rarr;</kbd><span>Forward 10s</span></div>' +
          '<div class="shortcut-row"><kbd>&uarr;</kbd><span>Volume up</span></div>' +
          '<div class="shortcut-row"><kbd>&darr;</kbd><span>Volume down</span></div>' +
          '<div class="shortcut-row"><kbd>F</kbd><span>Fullscreen</span></div>' +
          '<div class="shortcut-row"><kbd>M</kbd><span>Mute / Unmute</span></div>' +
          '<div class="shortcut-row"><kbd>N</kbd><span>Next episode</span></div>' +
          '<div class="shortcut-row"><kbd>P</kbd><span>Picture-in-Picture</span></div>' +
          '<div class="shortcut-row"><kbd>S</kbd><span>Cycle speed</span></div>' +
          '<div class="shortcut-row"><kbd>T</kbd><span>Theater mode</span></div>' +
          '<div class="shortcut-row"><kbd>I</kbd><span>Mini player</span></div>' +
          '<div class="shortcut-row"><kbd>?</kbd><span>This help</span></div>' +
          '<div class="shortcut-row"><kbd>Esc</kbd><span>Close</span></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    modal.querySelector('.shortcut-help-backdrop').addEventListener('click', function() {
      modal.classList.add('hidden');
    });
    modal.querySelector('.shortcut-help-close').addEventListener('click', function() {
      modal.classList.add('hidden');
    });
  } else {
    modal.classList.toggle('hidden');
  }
}

// ===== OFFLINE INDICATOR =====

var _offlineBanner = null;

function initOfflineIndicator() {
  window.addEventListener('offline', function() {
    showOfflineBanner(true);
  });
  window.addEventListener('online', function() {
    showOfflineBanner(false);
    showToast('Back online');
  });
  if (!navigator.onLine) showOfflineBanner(true);
}

function showOfflineBanner(offline) {
  if (offline) {
    if (!_offlineBanner) {
      _offlineBanner = document.createElement('div');
      _offlineBanner.id = 'offline-banner';
      _offlineBanner.className = 'offline-banner';
      _offlineBanner.textContent = 'You are offline. Some features may be unavailable.';
      document.body.prepend(_offlineBanner);
    }
    _offlineBanner.classList.remove('hidden');
  } else {
    if (_offlineBanner) _offlineBanner.classList.add('hidden');
  }
}

// ===== AUTO-PLAY NEXT EPISODE =====

var _autoPlayTimer = null;
var _autoPlayCountdown = 10;

function setupAutoPlayNext() {
  var p2pVideo = document.getElementById('p2p-video');
  if (!p2pVideo) return;

  p2pVideo.addEventListener('ended', function() {
    var watchType = getCookie('watchType');
    if (watchType !== 'tv') return;
    startAutoPlayCountdown();
  });
}

function startAutoPlayCountdown() {
  cancelAutoPlay();
  _autoPlayCountdown = 10;
  var overlay = document.getElementById('autoplay-overlay');
  if (!overlay) return;
  overlay.classList.remove('hidden');
  updateAutoPlayDisplay();

  _autoPlayTimer = setInterval(function() {
    _autoPlayCountdown--;
    updateAutoPlayDisplay();
    if (_autoPlayCountdown <= 0) {
      cancelAutoPlay();
      playNextEpisode();
    }
  }, 1000);
}

function updateAutoPlayDisplay() {
  var countEl = document.getElementById('autoplay-countdown');
  if (countEl) countEl.textContent = _autoPlayCountdown;
}

function cancelAutoPlay() {
  if (_autoPlayTimer) {
    clearInterval(_autoPlayTimer);
    _autoPlayTimer = null;
  }
  var overlay = document.getElementById('autoplay-overlay');
  if (overlay) overlay.classList.add('hidden');
}

function playNextEpisode() {
  var watchId = getCookie('watchId');
  var watchType = getCookie('watchType');
  if (watchType !== 'tv') return;

  var currentEp = parseInt(getCookie('episode') || '1');
  var currentSeason = parseInt(getCookie('season') || '1');
  var nextEp = currentEp + 1;

  var epBtns = document.querySelectorAll('.episode-btn');
  var hasNext = false;
  epBtns.forEach(function(btn) {
    if (btn.textContent.match(new RegExp('^' + nextEp + '\\.'))) {
      hasNext = true;
    }
  });

  if (hasNext) {
    saveWatchState(watchId, 'tv', { season: currentSeason, episode: nextEp, timestamp: 0 });
    var player = document.getElementById('video-player');
    updatePlayerSrc(player, watchId, 'tv', currentSeason, nextEp);
    setLastWatch(watchId, 'tv', currentSeason, nextEp);
    startTimestampTracking(watchId, 'tv');

    epBtns.forEach(function(btn) {
      btn.classList.remove('active');
      if (btn.textContent.match(new RegExp('^' + nextEp + '\\.'))) {
        btn.classList.add('active');
      }
    });
    showToast('Playing episode ' + nextEp);
  } else {
    showToast('No more episodes in this season');
  }
}

// ===== P2P QUALITY METRICS =====

function updateQualityMetrics() {
  if (!p2pStream.pc || !p2pStream.active) return;

  p2pStream.pc.getStats().then(function(stats) {
    var bitrateEl = document.getElementById('p2p-bitrate');
    var bufferEl = document.getElementById('p2p-buffer');
    var packetsEl = document.getElementById('p2p-packets');

    stats.forEach(function(report) {
      if (report.type === 'inbound-rtp' && report.kind === 'video') {
        if (bitrateEl && report.bytesReceived !== undefined) {
          var bitrate = (report.bytesReceived * 8) / ((Date.now() - p2pStream.transferStart) / 1000);
          if (bitrate > 1000000) bitrateEl.textContent = (bitrate / 1000000).toFixed(1) + ' Mbps';
          else bitrateEl.textContent = (bitrate / 1000).toFixed(0) + ' Kbps';
        }
        if (packetsEl && report.packetsLost !== undefined) {
          var total = (report.packetsReceived || 0) + (report.packetsLost || 0);
          var lossRate = total > 0 ? ((report.packetsLost / total) * 100).toFixed(1) : '0.0';
          packetsEl.textContent = lossRate + '% loss';
        }
      }
    });

    var p2pVideo = document.getElementById('p2p-video');
    if (bufferEl && p2pVideo && p2pVideo.buffered.length > 0) {
      var buffered = p2pVideo.buffered.end(p2pVideo.buffered.length - 1) - p2pVideo.currentTime;
      bufferEl.textContent = Math.max(0, buffered).toFixed(0) + 's buffer';
      bufferEl.classList.toggle('buffer-low', buffered < 5);
    }
  }).catch(function() {});
}

// ===== PROVIDER RATING =====

var _ratingTimer = null;
var _ratingStartTime = 0;

function startRatingTimer() {
  _ratingStartTime = Date.now();
  clearTimeout(_ratingTimer);
  _ratingTimer = setTimeout(function() {
    if (p2pStream.active && p2pStream.providerId) {
      showRatingPrompt();
    }
  }, 300000);
}

function stopRatingTimer() {
  clearTimeout(_ratingTimer);
  _ratingTimer = null;
}

function getProviderRatings() {
  try { return JSON.parse(localStorage.getItem('streampal-provider-ratings') || '{}'); } catch (e) { return {}; }
}

function rateProvider(providerId, positive) {
  var ratings = getProviderRatings();
  ratings[providerId] = { positive: positive, ratedAt: Date.now() };
  localStorage.setItem('streampal-provider-ratings', JSON.stringify(ratings));
  // SECURITY: mesh mode has no fixed gateway socket; keep ratings local-only.
  showToast(positive ? 'Thanks for the feedback!' : 'Thanks — we\'ll note that');
}

function showRatingPrompt() {
  if (!p2pStream.providerId) return;
  var existing = getProviderRatings()[p2pStream.providerId];
  if (existing && (Date.now() - existing.ratedAt) < 86400000) return;

  var prompt = document.getElementById('rating-prompt');
  if (prompt) {
    prompt.classList.remove('hidden');
    prompt.dataset.providerId = p2pStream.providerId;
  }
}

function dismissRating() {
  var prompt = document.getElementById('rating-prompt');
  if (prompt) prompt.classList.add('hidden');
}

// ===== PROVIDER FALLBACK CHAIN =====

var _fallbackAttempts = 0;
var _maxFallbackAttempts = 3;
var _fallbackTimer = null;

function handleProviderFallback() {
  if (!p2pStream.active || _fallbackAttempts >= _maxFallbackAttempts) {
    _fallbackAttempts = 0;
    var statusText = document.getElementById('p2p-status-text');
    if (statusText) statusText.textContent = 'No providers available';
    return;
  }

  _fallbackAttempts++;
  var statusText = document.getElementById('p2p-status-text');
  if (statusText) statusText.textContent = 'Trying another provider (' + _fallbackAttempts + '/' + _maxFallbackAttempts + ')...';

  var watchId = getCookie('watchId');
  var watchType = getCookie('watchType');
  var season = getCookie('season');
  var episode = getCookie('episode');
  var iceMode = dblockbusterState.iceMode || 'stun';

  _fallbackTimer = setTimeout(function() {
    if (p2pStream.active) {
      stopP2PStream();
      startP2PStream(watchId, watchType, season, episode, iceMode);
    }
  }, 2000);
}

function resetFallbackAttempts() {
  _fallbackAttempts = 0;
  clearTimeout(_fallbackTimer);
}

// ===== PERSONALIZED RECOMMENDATIONS =====

async function loadPersonalizedRecommendations() {
  var container = document.getElementById('carousel-recommended');
  if (!container) return;
  var track = container.querySelector('.carousel-track');
  if (!track) return;

  var history = [];
  try { history = JSON.parse(localStorage.getItem('streampal-history') || '[]'); } catch (e) {}
  if (history.length === 0) {
    container.classList.add('hidden');
    return;
  }

  var recent = history.slice(0, 5);
  var seen = {};
  var allRecs = [];

  try {
    var promises = recent.map(function(item) {
      return tmdbFetch('/' + item.type + '/' + item.id + '/recommendations').catch(function() { return { results: [] }; });
    });
    var results = await Promise.all(promises);

    results.forEach(function(res) {
      (res.results || []).forEach(function(r) {
        if (!seen[r.id] && r.poster_path) {
          seen[r.id] = true;
          allRecs.push(r);
        }
      });
    });

    history.forEach(function(h) { delete seen[h.id]; });
    allRecs = allRecs.filter(function(r) {
      return !history.some(function(h) { return h.id == r.id; });
    });

    if (allRecs.length === 0) {
      container.classList.add('hidden');
      return;
    }

    container.classList.remove('hidden');
    var label = container.querySelector('h2');
    if (label && recent[0]) {
      label.textContent = 'Because You Watched ' + escapeHtml(recent[0].title);
    }

    populateCarousel('carousel-recommended', allRecs.slice(0, 20));
    initScrollButtons();
  } catch (e) {
    container.classList.add('hidden');
  }
}

// ===== CONTENT AVAILABILITY INDICATOR =====

var _availableContent = {};

function requestAvailableContent() {
  // Mesh mode has no fixed gateway content-list API; availability is discovered per title.
  if (!dblockbusterState.connected) return;
}

function handleContentList(msg) {
  if (msg.type !== 'content-list-response') return;
  _availableContent = {};
  (msg.content || []).forEach(function(item) {
    _availableContent[item.contentId || (item.type + ':' + item.tmdbId)] = true;
  });
  updateAvailabilityBadges();
}

function isContentAvailableP2P(id, type) {
  return !!_availableContent[type + ':' + id] || dblockbusterState.content > 0;
}

function updateAvailabilityBadges() {
  document.querySelectorAll('.card[data-id]').forEach(function(card) {
    var existing = card.querySelector('.p2p-badge');
    if (existing) existing.remove();
    var id = card.dataset.id;
    var type = card.dataset.type;
    if (id && type && isContentAvailableP2P(id, type)) {
      var badge = document.createElement('span');
      badge.className = 'p2p-badge';
      badge.textContent = 'P2P';
      badge.title = 'Available on DBlockbuster P2P';
      card.appendChild(badge);
    }
  });
}

// ===== WATCH PARTY SYNC =====

var watchParty = {
  active: false,
  roomId: null,
  isHost: false,
  peers: 0
};

function generateRoomId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function createWatchParty() {
  // Legacy watch-party signaling depended on a fixed gateway WebSocket removed in mesh mode.
  // SECURITY: fail closed (no implicit external signaling channel) until mesh signaling exists.
  showToast('Watch party is not available in decentralized mesh mode yet.');
}

function joinWatchParty(code) {
  // Same limitation as createWatchParty; do not imply a working party.
  showToast('Watch party is not available in decentralized mesh mode yet.');
}

function leaveWatchParty() {
  if (!watchParty.active) return;
  watchParty.active = false;
  watchParty.roomId = null;
  watchParty.isHost = false;
  watchParty.peers = 0;
  updateWatchPartyUI();
  hideWPChat();
  showToast('Left watch party');
}

function syncPlaybackState() {
  // No-op: watch-party sync requires a mesh signaling channel.
}

function handleWatchPartyMessage(msg) {
  if (msg.type === 'watch-party-sync' && !watchParty.isHost) {
    var video = document.getElementById('p2p-video');
    if (!video || !msg.state) return;
    if (Math.abs(video.currentTime - msg.state.currentTime) > 2) {
      video.currentTime = msg.state.currentTime;
    }
    if (msg.state.paused && !video.paused) video.pause();
    if (!msg.state.paused && video.paused) video.play().catch(function() {});
  }
  if (msg.type === 'watch-party-peers') {
    watchParty.peers = msg.count || 0;
    updateWatchPartyUI();
    var peersEl = document.getElementById('wp-chat-peers');
    if (peersEl) peersEl.textContent = (watchParty.peers + 1) + ' watching';
  }
  if (msg.type === 'watch-party-joined') {
    watchParty.active = true;
    updateWatchPartyUI();
    showWPChat();
    appendWPSystemMessage('Joined party ' + watchParty.roomId);
    showToast('Joined party ' + watchParty.roomId);
  }
  if (msg.type === 'watch-party-chat') {
    appendWPChatMessage(msg.nickname || 'Anonymous', msg.message || '');
  }
  if (msg.type === 'watch-party-user-joined') {
    appendWPSystemMessage((msg.nickname || 'Someone') + ' joined the party');
  }
  if (msg.type === 'watch-party-user-left') {
    appendWPSystemMessage((msg.nickname || 'Someone') + ' left the party');
  }
}

function updateWatchPartyUI() {
  var panel = document.getElementById('watch-party-panel');
  if (!panel) return;

  if (!watchParty.active) {
    panel.innerHTML =
      '<button id="wp-create" class="btn-play wp-btn">Create Party</button>' +
      '<div class="wp-join-row">' +
        '<input type="text" id="wp-code-input" class="wp-input" placeholder="Enter code" maxlength="6">' +
        '<button id="wp-join" class="btn-outline wp-btn">Join</button>' +
      '</div>';
    var createBtn = document.getElementById('wp-create');
    if (createBtn) createBtn.addEventListener('click', createWatchParty);
    var joinBtn = document.getElementById('wp-join');
    if (joinBtn) joinBtn.addEventListener('click', function() {
      var input = document.getElementById('wp-code-input');
      if (input) joinWatchParty(input.value);
    });
  } else {
    panel.innerHTML =
      '<div class="wp-active">' +
        '<span class="wp-code">Party: <strong>' + escapeHtml(watchParty.roomId) + '</strong></span>' +
        '<span class="wp-peers">' + (watchParty.peers + 1) + ' watching</span>' +
        (watchParty.isHost ? '<span class="wp-host-badge">Host</span>' : '') +
        '<button id="wp-leave" class="btn-outline wp-btn wp-leave">Leave</button>' +
      '</div>';
    var leaveBtn = document.getElementById('wp-leave');
    if (leaveBtn) leaveBtn.addEventListener('click', leaveWatchParty);
  }
}

var _watchPartySyncTimer = null;

function startWatchPartySync() {
  stopWatchPartySync();
  if (watchParty.active && watchParty.isHost) {
    _watchPartySyncTimer = setInterval(syncPlaybackState, 1000);
  }
}

function stopWatchPartySync() {
  if (_watchPartySyncTimer) {
    clearInterval(_watchPartySyncTimer);
    _watchPartySyncTimer = null;
  }
}

// ===== BANDWIDTH USAGE TRACKER =====

function getBandwidthStats() {
  try { return JSON.parse(localStorage.getItem('streampal-bandwidth') || '{}'); } catch (e) { return {}; }
}

function saveBandwidthStats(stats) {
  localStorage.setItem('streampal-bandwidth', JSON.stringify(stats));
}

function trackBandwidthUsage(bytes) {
  var stats = getBandwidthStats();
  var today = new Date().toISOString().split('T')[0];
  if (!stats.daily) stats.daily = {};
  stats.daily[today] = (stats.daily[today] || 0) + bytes;
  stats.total = (stats.total || 0) + bytes;
  stats.sessionBytes = (stats.sessionBytes || 0) + bytes;

  var keys = Object.keys(stats.daily).sort();
  while (keys.length > 30) {
    delete stats.daily[keys.shift()];
  }

  saveBandwidthStats(stats);
}

function formatBytes(bytes) {
  if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return bytes + ' B';
}

function updateBandwidthDisplay() {
  var stats = getBandwidthStats();
  var today = new Date().toISOString().split('T')[0];

  var totalEl = document.getElementById('bw-total');
  var todayEl = document.getElementById('bw-today');
  var sessionEl = document.getElementById('bw-session');

  if (totalEl) totalEl.textContent = formatBytes(stats.total || 0);
  if (todayEl) todayEl.textContent = formatBytes(stats.daily && stats.daily[today] || 0);
  if (sessionEl) sessionEl.textContent = formatBytes(stats.sessionBytes || 0);
}

function resetSessionBandwidth() {
  var stats = getBandwidthStats();
  stats.sessionBytes = 0;
  saveBandwidthStats(stats);
}

// ===== NETWORK STATS DASHBOARD =====

function updateNetworkDashboard() {
  var container = document.getElementById('network-dashboard');
  if (!container) return;

  var stats = getBandwidthStats();
  var today = new Date().toISOString().split('T')[0];

  var providerRatings = {};
  try { providerRatings = JSON.parse(localStorage.getItem('streampal-provider-ratings') || '{}'); } catch (e) {}

  var totalRated = Object.keys(providerRatings).length;
  var positiveCount = 0;
  for (var pid in providerRatings) {
    if (providerRatings[pid].positive) positiveCount++;
  }

  var blocked = getBlockedProviders();
  var blockedCount = Object.keys(blocked).length;

  document.getElementById('nd-total-data').textContent = formatBytes(stats.total || 0);
  document.getElementById('nd-today-data').textContent = formatBytes(stats.daily && stats.daily[today] || 0);
  document.getElementById('nd-providers-rated').textContent = totalRated;
  document.getElementById('nd-positive-rate').textContent = totalRated > 0 ? Math.round(positiveCount / totalRated * 100) + '%' : 'N/A';
  document.getElementById('nd-blocked-count').textContent = blockedCount;

  var chartContainer = document.getElementById('nd-usage-chart');
  if (chartContainer && stats.daily) {
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      days.push(d.toISOString().split('T')[0]);
    }
    var values = days.map(function(day) { return stats.daily[day] || 0; });
    var max = Math.max.apply(null, values) || 1;

    chartContainer.innerHTML = days.map(function(day, idx) {
      var pct = Math.round(values[idx] / max * 100);
      var label = day.split('-').slice(1).join('/');
      return '<div class="nd-bar-col">' +
        '<div class="nd-bar" style="height:' + Math.max(pct, 2) + '%"></div>' +
        '<span class="nd-bar-label">' + label + '</span>' +
      '</div>';
    }).join('');
  }
}

// ===== PICTURE-IN-PICTURE =====

function togglePictureInPicture() {
  var video = document.getElementById('p2p-video');
  if (!video) return;

  if (document.pictureInPictureElement) {
    document.exitPictureInPicture().catch(function() {});
  } else if (document.pictureInPictureEnabled) {
    video.requestPictureInPicture().catch(function() {
      showToast('Picture-in-picture not supported');
    });
  } else {
    showToast('Picture-in-picture not supported in this browser');
  }
}

// ===== PLAYBACK SPEED CONTROL =====

var _playbackSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
var _currentSpeedIndex = 2;

function cyclePlaybackSpeed() {
  var video = document.getElementById('p2p-video');
  if (!video) return;

  _currentSpeedIndex = (_currentSpeedIndex + 1) % _playbackSpeeds.length;
  var speed = _playbackSpeeds[_currentSpeedIndex];
  video.playbackRate = speed;
  updateSpeedDisplay(speed);
  showToast('Playback speed: ' + speed + 'x');
}

function setPlaybackSpeed(speed) {
  var video = document.getElementById('p2p-video');
  if (!video) return;

  video.playbackRate = speed;
  _currentSpeedIndex = _playbackSpeeds.indexOf(speed);
  if (_currentSpeedIndex === -1) _currentSpeedIndex = 2;
  updateSpeedDisplay(speed);
}

function updateSpeedDisplay(speed) {
  var el = document.getElementById('speed-display');
  if (el) el.textContent = speed + 'x';
  document.querySelectorAll('.speed-option').forEach(function(opt) {
    opt.classList.toggle('active', parseFloat(opt.dataset.speed) === speed);
  });
}

// ===== MINI PLAYER =====
// The player is always persistent; the mini button just leaves the Watch page so the
// player floats while you browse (use the expand button on the mini player to return).

function toggleMiniPlayer() {
  if (!_activeWatch) return;
  if (currentPage === 'watch') {
    navigate('detail', { id: _activeWatch.id, type: _activeWatch.type });
    showToast('Mini player: browse while watching');
  } else {
    navigate('watch');
  }
}

// ===== THEATER MODE =====

var _theaterMode = false;

function toggleTheaterMode() {
  _theaterMode = !_theaterMode;
  var watchSection = document.querySelector('section[data-page="watch"]');
  if (watchSection) watchSection.classList.toggle('theater-mode', _theaterMode);

  var btn = document.getElementById('theater-mode-btn');
  if (btn) btn.classList.toggle('active', _theaterMode);

  showToast(_theaterMode ? 'Theater mode on' : 'Theater mode off');
}

// ===== STREAM HEALTH INDICATOR =====

var _streamHealth = 'good';

function updateStreamHealth() {
  var pc = p2pStream.pc;
  if (!pc) return;

  pc.getStats().then(function(stats) {
    var packetLoss = 0;
    var jitter = 0;
    var roundTrip = 0;

    stats.forEach(function(report) {
      if (report.type === 'inbound-rtp' && report.kind === 'video') {
        if (report.packetsLost && report.packetsReceived) {
          packetLoss = report.packetsLost / (report.packetsReceived + report.packetsLost) * 100;
        }
        if (report.jitter) jitter = report.jitter * 1000;
      }
      if (report.type === 'candidate-pair' && report.state === 'succeeded') {
        if (report.currentRoundTripTime) roundTrip = report.currentRoundTripTime * 1000;
      }
    });

    var health;
    if (packetLoss > 5 || jitter > 100 || roundTrip > 500) {
      health = 'poor';
    } else if (packetLoss > 1 || jitter > 50 || roundTrip > 200) {
      health = 'fair';
    } else {
      health = 'good';
    }

    if (health !== _streamHealth) {
      _streamHealth = health;
      updateHealthDisplay(health);
    }
  }).catch(function() {});
}

function updateHealthDisplay(health) {
  var el = document.getElementById('stream-health');
  if (!el) return;

  var labels = { good: 'Excellent', fair: 'Fair', poor: 'Poor' };
  el.className = 'stream-health health-' + health;
  el.textContent = labels[health] || health;

  if (health === 'poor') {
    showToast('Stream quality is poor — consider switching servers');
  }
}

// ===== SUBTITLE / CAPTION TRACKS =====

var _subtitleTracks = [];

function loadSubtitles(tmdbId, type, season, episode) {
  var video = document.getElementById('p2p-video');
  if (!video) return;

  var existing = video.querySelectorAll('track');
  existing.forEach(function(t) { t.remove(); });
  _subtitleTracks = [];

  var endpoint = type === 'tv'
    ? '/tv/' + tmdbId + '/season/' + season + '/episode/' + episode
    : '/' + type + '/' + tmdbId;

  tmdbFetch(endpoint, { append_to_response: 'translations' }).then(function(data) {
    if (!data.translations || !data.translations.translations) return;
    var langs = data.translations.translations.slice(0, 10);
    _subtitleTracks = langs.map(function(t) {
      return { iso: t.iso_639_1, name: t.english_name || t.name || t.iso_639_1 };
    });
    updateSubtitleMenu();
  }).catch(function() {});
}

function updateSubtitleMenu() {
  var menu = document.getElementById('subtitle-menu');
  if (!menu) return;

  menu.innerHTML = '<button class="subtitle-option active" data-lang="off">Off</button>';
  _subtitleTracks.forEach(function(track) {
    menu.innerHTML += '<button class="subtitle-option" data-lang="' + escapeHtml(track.iso) + '">' + escapeHtml(track.name) + '</button>';
  });

  menu.querySelectorAll('.subtitle-option').forEach(function(opt) {
    opt.addEventListener('click', function() {
      menu.querySelectorAll('.subtitle-option').forEach(function(o) { o.classList.remove('active'); });
      this.classList.add('active');
      setActiveSubtitle(this.dataset.lang);
      menu.classList.add('hidden');
    });
  });
}

function setActiveSubtitle(lang) {
  var video = document.getElementById('p2p-video');
  if (!video) return;

  for (var i = 0; i < video.textTracks.length; i++) {
    video.textTracks[i].mode = video.textTracks[i].language === lang ? 'showing' : 'hidden';
  }

  var label = document.getElementById('subtitle-label');
  if (label) label.textContent = lang === 'off' ? 'CC' : lang.toUpperCase();
}

// ===== DOWNLOAD PROGRESS INDICATOR =====

var _downloadState = {
  active: false,
  chunks: [],
  totalBytes: 0,
  contentId: null
};

function startDownload() {
  if (!p2pStream.active) {
    showToast('Start a P2P stream first');
    return;
  }

  _downloadState.active = true;
  _downloadState.chunks = [];
  _downloadState.totalBytes = 0;
  _downloadState.contentId = p2pStream.contentId;

  var btn = document.getElementById('download-btn');
  if (btn) btn.classList.add('active');

  showToast('Recording stream for download...');
  updateDownloadProgress();
}

function stopDownload() {
  if (!_downloadState.active) return;
  _downloadState.active = false;

  var btn = document.getElementById('download-btn');
  if (btn) btn.classList.remove('active');

  if (_downloadState.chunks.length > 0) {
    var blob = new Blob(_downloadState.chunks, { type: 'video/webm' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (_downloadState.contentId || 'video') + '.webm';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Download complete: ' + formatBytes(_downloadState.totalBytes));
  } else {
    showToast('No data recorded');
  }

  _downloadState.chunks = [];
  _downloadState.totalBytes = 0;
  updateDownloadProgress();
}

function captureStreamChunk(data) {
  if (!_downloadState.active) return;
  var chunk = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  _downloadState.chunks.push(chunk);
  _downloadState.totalBytes += chunk.byteLength || chunk.length || 0;
  updateDownloadProgress();
}

function updateDownloadProgress() {
  var el = document.getElementById('download-progress');
  if (!el) return;
  if (_downloadState.active) {
    el.textContent = formatBytes(_downloadState.totalBytes);
    el.classList.remove('hidden');
  } else {
    el.classList.add('hidden');
  }
}

// ===== RECENTLY USED PROVIDERS =====

function getRecentProviders() {
  try { return JSON.parse(localStorage.getItem('streampal-recent-providers') || '[]'); } catch (e) { return []; }
}

function trackProvider(providerId) {
  if (!providerId) return;
  var recent = getRecentProviders();
  recent = recent.filter(function(p) { return p.id !== providerId; });
  var ratings = {};
  try { ratings = JSON.parse(localStorage.getItem('streampal-provider-ratings') || '{}'); } catch (e) {}
  var rating = ratings[providerId];

  recent.unshift({
    id: providerId,
    lastSeen: Date.now(),
    rating: rating ? (rating.positive ? 'positive' : 'negative') : null
  });
  if (recent.length > 20) recent = recent.slice(0, 20);
  localStorage.setItem('streampal-recent-providers', JSON.stringify(recent));
}

function renderRecentProviders() {
  var container = document.getElementById('recent-providers-list');
  if (!container) return;

  var recent = getRecentProviders();
  if (recent.length === 0) {
    container.innerHTML = '<div class="rp-empty">No recent providers</div>';
    return;
  }

  container.innerHTML = recent.slice(0, 10).map(function(p) {
    var timeAgo = getTimeAgo(p.lastSeen);
    var ratingIcon = p.rating === 'positive' ? '<span class="rp-rating rp-good">+</span>' :
                     p.rating === 'negative' ? '<span class="rp-rating rp-bad">-</span>' : '';
    var blocked = isProviderBlocked(p.id) ? ' <span class="rp-blocked">blocked</span>' : '';
    return '<div class="rp-item">' +
      '<span class="rp-id">' + escapeHtml(p.id.substring(0, 8)) + '...</span>' +
      ratingIcon + blocked +
      '<span class="rp-time">' + timeAgo + '</span>' +
    '</div>';
  }).join('');
}

// ===== P2P CONTENT SEARCH =====

function searchP2PContent(query) {
  if (!dblockbusterState.connected) {
    showToast('Connect to DBlockbuster first');
    return;
  }
  // Mesh mode discovers providers per title via DBBNetwork; no fixed gateway search API.
  var container = document.getElementById('p2p-search-results');
  if (container) {
    container.innerHTML = '<div class="p2p-search-empty">Search is not available in decentralized mesh mode. Open a title to discover providers.</div>';
    container.classList.remove('hidden');
  }
}

function handleP2PSearchResults(msg) {
  if (msg.type !== 'content-search-results') return;
  var container = document.getElementById('p2p-search-results');
  if (!container) return;

  var results = msg.results || [];
  if (results.length === 0) {
    container.innerHTML = '<div class="p2p-search-empty">No content found on P2P network</div>';
    container.classList.remove('hidden');
    return;
  }

  container.innerHTML = results.map(function(item) {
    return '<div class="p2p-search-item" data-id="' + escapeHtml(item.tmdbId) + '" data-type="' + escapeHtml(item.type) + '">' +
      '<span class="p2p-search-title">' + escapeHtml(item.title || item.contentId) + '</span>' +
      '<span class="p2p-search-providers">' + (item.providers || 1) + ' provider' + ((item.providers || 1) > 1 ? 's' : '') + '</span>' +
    '</div>';
  }).join('');
  container.classList.remove('hidden');

  container.querySelectorAll('.p2p-search-item').forEach(function(el) {
    el.addEventListener('click', function() {
      navigate('detail', { id: parseInt(this.dataset.id), type: this.dataset.type });
      container.classList.add('hidden');
    });
  });
}

// ===== VIEWING STATISTICS =====

function getViewingStats() {
  var history = [];
  try { history = JSON.parse(localStorage.getItem('streampal-history') || '[]'); } catch (e) {}
  var bandwidth = getBandwidthStats();
  var ratings = {};
  try { ratings = JSON.parse(localStorage.getItem('streampal-provider-ratings') || '{}'); } catch (e) {}

  var movieCount = 0;
  var tvCount = 0;
  var genreCounts = {};
  var watchByDay = {};

  history.forEach(function(item) {
    if (item.type === 'movie') movieCount++;
    else tvCount++;

    var day = new Date(item.timestamp).toLocaleDateString('en-US', { weekday: 'short' });
    watchByDay[day] = (watchByDay[day] || 0) + 1;
  });

  return {
    totalWatched: history.length,
    movies: movieCount,
    tvShows: tvCount,
    totalBandwidth: bandwidth.total || 0,
    providersRated: Object.keys(ratings).length,
    watchByDay: watchByDay,
    recentCount7d: history.filter(function(h) { return Date.now() - h.timestamp < 604800000; }).length
  };
}

function renderViewingStats() {
  var stats = getViewingStats();
  var container = document.getElementById('viewing-stats');
  if (!container) return;

  var el = function(id) { return document.getElementById(id); };

  var totalEl = el('vs-total-watched');
  if (totalEl) totalEl.textContent = stats.totalWatched;
  var moviesEl = el('vs-movies');
  if (moviesEl) moviesEl.textContent = stats.movies;
  var tvEl = el('vs-tv');
  if (tvEl) tvEl.textContent = stats.tvShows;
  var bwEl = el('vs-bandwidth');
  if (bwEl) bwEl.textContent = formatBytes(stats.totalBandwidth);
  var ratedEl = el('vs-rated');
  if (ratedEl) ratedEl.textContent = stats.providersRated;
  var weekEl = el('vs-week');
  if (weekEl) weekEl.textContent = stats.recentCount7d;

  var chartEl = el('vs-day-chart');
  if (chartEl) {
    var days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var values = days.map(function(d) { return stats.watchByDay[d] || 0; });
    var max = Math.max.apply(null, values) || 1;
    chartEl.innerHTML = days.map(function(day, i) {
      var pct = Math.round(values[i] / max * 100);
      return '<div class="vs-bar-col">' +
        '<div class="vs-bar" style="height:' + Math.max(pct, 2) + '%"></div>' +
        '<span class="vs-bar-label">' + day + '</span>' +
      '</div>';
    }).join('');
  }
}

// ===== UTILITIES =====

function showLoading(show) {
  document.getElementById('loading-spinner').classList.toggle('hidden', !show);
}

function showToast(message) {
  var toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast._timeout);
  toast._timeout = setTimeout(function() { toast.classList.remove('show'); }, 3000);
}

function setCookie(name, value, days) {
  days = days || 7;
  var d = new Date();
  d.setTime(d.getTime() + days * 86400000);
  document.cookie = name + '=' + value + '; expires=' + d.toUTCString() + '; SameSite=strict; Secure';
}

function getCookie(name) {
  var match = document.cookie.split('; ').find(function(r) { return r.startsWith(name + '='); });
  return match ? match.split('=')[1] : '';
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function updateSettingsRadio() {
  var radios = document.querySelectorAll('input[name="server-select"]');
  radios.forEach(function(radio) {
    radio.checked = parseInt(radio.value) === currentServer;
  });
}

function populateFilters() {
  var movieGenre = document.getElementById('movie-genre-filter');
  var showGenre = document.getElementById('show-genre-filter');
  if (movieGenre) {
    for (var id in MOVIE_GENRES) {
      movieGenre.innerHTML += '<option value="' + id + '">' + MOVIE_GENRES[id] + '</option>';
    }
  }
  if (showGenre) {
    for (var id2 in TV_GENRES) {
      showGenre.innerHTML += '<option value="' + id2 + '">' + TV_GENRES[id2] + '</option>';
    }
  }

  var currentYear = new Date().getFullYear();
  var yearSelects = [document.getElementById('movie-year-filter'), document.getElementById('show-year-filter')];
  yearSelects.forEach(function(el) {
    if (!el) return;
    for (var y = currentYear; y >= 1970; y--) {
      el.innerHTML += '<option value="' + y + '">' + y + '</option>';
    }
  });
}

// ===== WATCH STATE PERSISTENCE =====

function getWatchStates() {
  try { return JSON.parse(localStorage.getItem('streampal-watch-states') || '{}'); } catch (e) { return {}; }
}

function saveWatchStates(states) {
  localStorage.setItem('streampal-watch-states', JSON.stringify(states));
}

function getWatchStateKey(id, type) {
  return type + ':' + id;
}

function saveWatchState(id, type, updates) {
  var states = getWatchStates();
  var key = getWatchStateKey(id, type);
  var existing = states[key] || {};
  states[key] = Object.assign(existing, updates, { updatedAt: Date.now() });
  var keys = Object.keys(states);
  if (keys.length > 100) {
    keys.sort(function(a, b) { return (states[a].updatedAt || 0) - (states[b].updatedAt || 0); });
    keys.slice(0, keys.length - 100).forEach(function(k) { delete states[k]; });
  }
  saveWatchStates(states);
}

function getWatchState(id, type) {
  return getWatchStates()[getWatchStateKey(id, type)] || null;
}

function isAutoContinueEnabled() {
  return localStorage.getItem('streampal-auto-continue') !== 'false';
}

function setAutoContinue(enabled) {
  localStorage.setItem('streampal-auto-continue', enabled ? 'true' : 'false');
}

var _timestampTracker = { timer: null, watchId: null, watchType: null, base: 0, lastTick: 0 };

// Best available playback position, in seconds.
//  1. P2P <video>: exact.  2. Embed that posts progress events: exact.
//  3. Otherwise an estimate: seconds the session has been alive (capped per tick so a
//     sleeping laptop doesn't inflate it). Embedded players expose no position to us.
function currentPlaybackPosition() {
  var tr = _timestampTracker;
  var p2pVideo = document.getElementById('p2p-video');
  var p2pActive = SERVERS[currentServer] && SERVERS[currentServer].p2p;
  if (p2pActive && p2pVideo && p2pVideo.currentTime > 0) {
    return { t: Math.floor(p2pVideo.currentTime), dur: Math.floor(p2pVideo.duration || 0), exact: true };
  }
  if (_embedProgress && Date.now() - _embedProgress.at < 30000) {
    return { t: Math.floor(_embedProgress.t), dur: Math.floor(_embedProgress.dur || 0), exact: true };
  }
  var now = Date.now();
  tr.base += Math.min(15, (now - tr.lastTick) / 1000);
  tr.lastTick = now;
  return { t: Math.floor(tr.base), dur: 0, exact: false };
}

function persistPlayback() {
  var tr = _timestampTracker;
  if (!tr.watchId) return;
  var pos = currentPlaybackPosition();
  var upd = { timestamp: pos.t };
  if (pos.dur) {
    upd.duration = pos.dur;
    upd.finished = pos.t / pos.dur > 0.95;
    if (upd.finished) upd.timestamp = 0;
  }
  upd.exact = pos.exact;
  saveWatchState(tr.watchId, tr.watchType, upd);
}

function startTimestampTracking(id, type) {
  stopTimestampTracking();
  var state = getWatchState(id, type);
  _timestampTracker.watchId = id;
  _timestampTracker.watchType = type;
  _timestampTracker.base = (state && !state.finished && state.timestamp) || 0;
  _timestampTracker.lastTick = Date.now();
  _timestampTracker.timer = setInterval(persistPlayback, 5000);
}

function stopTimestampTracking() {
  if (_timestampTracker.timer) {
    clearInterval(_timestampTracker.timer);
    _timestampTracker.timer = null;
  }
  persistPlayback();
  _timestampTracker.watchId = null;
  _timestampTracker.watchType = null;
}

function formatTimestamp(seconds) {
  if (!seconds || seconds < 0) return '';
  var h = Math.floor(seconds / 3600);
  var m = Math.floor((seconds % 3600) / 60);
  var s = seconds % 60;
  if (h > 0) return h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

// ===== CONTINUE WATCHING =====

function updateContinueWatching() {
  var bar = document.getElementById('continue-watching-bar');
  if (!bar) return;
  var last = getLastWatch();
  // Nothing to offer while a session is live (the mini player is the resume UI) or on Watch.
  if (!last || currentPage === 'watch' || _activeWatch || sessionStorage.getItem('streampal-cw-dismissed') === last.type + ':' + last.id) {
    bar.classList.add('hidden');
    return;
  }
  var state = getWatchState(last.id, last.type);
  if (state && state.finished && last.type === 'movie') { bar.classList.add('hidden'); return; }
  var history = [];
  try { history = JSON.parse(localStorage.getItem('streampal-history') || '[]'); } catch (e) {}
  var entry = history.find(function(h) { return h.id == last.id && h.type === last.type; });
  var title = (entry && entry.title) || (last.type === 'tv' ? 'TV Show' : 'Movie');

  var subtitle = '';
  if (state) {
    if (last.type === 'tv') subtitle = 'S' + (state.season || last.season || 1) + ' E' + (state.episode || last.episode || 1);
    if (state.timestamp > 0) subtitle += (subtitle ? ' · ' : '') + formatTimestamp(state.timestamp) + (state.exact === false ? ' (approx.)' : '');
    if (state.serverName) subtitle += (subtitle ? ' · ' : '') + state.serverName;
  }
  document.getElementById('cw-title').textContent = title;
  var subtitleEl = document.getElementById('cw-subtitle');
  if (subtitleEl) subtitleEl.textContent = subtitle;
  bar.classList.remove('hidden');
}

function resumeWatching() {
  var data = getResumeData();
  if (!data) return;
  navigate('watch', data);
}

function dismissContinueWatching() {
  var last = getLastWatch();
  if (last) sessionStorage.setItem('streampal-cw-dismissed', last.type + ':' + last.id);
  document.getElementById('continue-watching-bar').classList.add('hidden');
}

// ===== FAQ =====

function initFaq() {
  document.querySelectorAll('.faq-question').forEach(function(btn) {
    if (btn._faqBound) return;
    btn._faqBound = true;
    btn.addEventListener('click', function() {
      var item = this.closest('.faq-item');
      item.classList.toggle('open');
    });
  });
}

// ===== SHARE =====

function shareContent(type, id, season, episode) {
  var hash = '#/detail/' + type + '/' + id;
  if (season !== undefined) hash = '#/watch/' + type + '/' + id + '/' + season + '/' + (episode || 1);
  var url = location.origin + location.pathname + hash;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(function() {
      showToast('Link copied to clipboard!');
    }).catch(function() {
      fallbackCopy(url);
    });
  } else {
    fallbackCopy(url);
  }
}

function fallbackCopy(text) {
  var input = document.createElement('input');
  input.value = text;
  document.body.appendChild(input);
  input.select();
  document.execCommand('copy');
  document.body.removeChild(input);
  showToast('Link copied to clipboard!');
}

// ===== LIVE NETWORK STATUS =====

var _liveStatusTimer = null;
var _liveStatusLog = [];

function startLiveStatus() {
  stopLiveStatus();
  fetchLiveStatus();
  _liveStatusTimer = setInterval(fetchLiveStatus, 15000);
}

function stopLiveStatus() {
  if (_liveStatusTimer) {
    clearInterval(_liveStatusTimer);
    _liveStatusTimer = null;
  }
}

function fetchLiveStatus() {
  var apiBase = DBLOCKBUSTER_CONFIG.apiBaseUrl;
  var p2pStats = window.DBBNetwork && typeof window.DBBNetwork.getNetworkStats === 'function'
    ? window.DBBNetwork.getNetworkStats()
    : null;

  if (p2pStats && p2pStats.connected) {
    renderLiveStatus({
      providers: p2pStats.peers,
      nodes: p2pStats.nodes,
      relays: p2pStats.turnNodes,
      activeStreams: p2pStream && p2pStream.providerId ? 1 : 0,
      viewers: 1
    }, true);
    if (typeof renderNodeRoles === 'function' && p2pStats.discoveredNodes) {
      renderNodeRoles(p2pStats.discoveredNodes);
    }
    addConnectionLogEntry('Decentralized P2P: ' + p2pStats.trackers + ' trackers, ' + p2pStats.gateways + ' volunteer gateways, ' + p2pStats.stunNodes + ' STUN, ' + p2pStats.turnNodes + ' TURN');
    return;
  }

  if (!apiBase) {
    renderLiveStatus(null, false);
    renderSecurityStatus(null);
    return;
  }

  var httpBase = apiBase.replace('/api/v1', '');

  fetch(httpBase + '/api/status', { mode: 'cors', signal: AbortSignal.timeout(8000) })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      renderLiveStatus(data, true);
      addConnectionLogEntry('Gateway polled: ' + (data.providers || 0) + ' providers, ' + (data.viewers || data.clients || 0) + ' viewers');
    })
    .catch(function() {
      renderLiveStatus(null, false);
    });

  fetch(apiBase + '/security', { mode: 'cors', signal: AbortSignal.timeout(8000) })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      renderSecurityStatus(data);
    })
    .catch(function() {
      renderSecurityStatus(null);
    });
}

function renderLiveStatus(data, online) {
  var gwEl = document.getElementById('ls-gateway-state');
  var uptimeEl = document.getElementById('ls-uptime');
  var nodesEl = document.getElementById('ls-nodes');
  var streamsEl = document.getElementById('ls-streams');
  var providersEl = document.getElementById('ls-providers');
  var viewersEl = document.getElementById('ls-viewers');

  if (!gwEl) return;

  if (!online || !data) {
    gwEl.innerHTML = '<span class="ls-dot offline"></span> Offline';
    uptimeEl.textContent = '—';
    nodesEl.textContent = '—';
    streamsEl.textContent = '—';
    providersEl.textContent = '—';
    viewersEl.textContent = '—';
    return;
  }

  gwEl.innerHTML = '<span class="ls-dot online"></span> Online';
  uptimeEl.textContent = data.uptime ? formatUptime(data.uptime) : '—';
  nodesEl.textContent = (data.nodes || data.providers || 0) + (data.relays ? ' + ' + data.relays + ' relays' : '');
  streamsEl.textContent = data.activeStreams || data.streams || 0;
  providersEl.textContent = data.providers || data.nodes || 0;
  viewersEl.textContent = data.viewers || data.clients || 0;
}

function renderSecurityStatus(data) {
  var statusEl = document.getElementById('ls-security-status');
  var entriesEl = document.getElementById('ls-audit-entries');
  if (!statusEl) return;

  if (!data) {
    statusEl.innerHTML = '<span class="ls-dot offline"></span> Unavailable';
    entriesEl.textContent = '';
    return;
  }

  if (data.package) {
    statusEl.innerHTML = '<span class="ls-dot online"></span> Active';
  } else {
    statusEl.innerHTML = '<span class="ls-dot degraded"></span> Not installed';
  }
  entriesEl.textContent = data.auditEntries != null ? data.auditEntries + ' audit entries' : '';
}

function addConnectionLogEntry(text) {
  _liveStatusLog.push({ time: new Date(), text: text });
  if (_liveStatusLog.length > 20) _liveStatusLog.shift();

  var logEl = document.getElementById('ls-connection-log');
  if (!logEl) return;

  logEl.innerHTML = _liveStatusLog.slice(-5).map(function(entry) {
    var t = entry.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return '<div>' + t + ' — ' + escapeHtml(entry.text) + '</div>';
  }).join('');
  logEl.scrollTop = logEl.scrollHeight;
}

function formatUptime(seconds) {
  if (typeof seconds !== 'number') return '—';
  var d = Math.floor(seconds / 86400);
  var h = Math.floor((seconds % 86400) / 3600);
  var m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return d + 'd ' + h + 'h';
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

// ===== GATEWAY LIST MANAGEMENT =====

function getStoredGateways() {
  try { return JSON.parse(localStorage.getItem('streampal-gateways') || '[]'); } catch (e) { return []; }
}

function saveGateways(list) {
  localStorage.setItem('streampal-gateways', JSON.stringify(list));
}

function initGatewayList() {
  renderGatewayList();

  var form = document.getElementById('db-gateway-form');
  if (form && !form._bound) {
    form._bound = true;
    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var input = document.getElementById('db-gateway-input');
      var msg = document.getElementById('db-gateway-msg');
      if (!input) return;
      var url = input.value.trim();
      if (!url) return;

      if (!/^wss?:\/\/.+/.test(url)) {
        if (msg) msg.textContent = 'Must start with wss:// or ws://';
        return;
      }

      var list = getStoredGateways();
      if (list.indexOf(url) >= 0) {
        if (msg) msg.textContent = 'Gateway already added';
        return;
      }

      list.push(url);
      saveGateways(list);
      input.value = '';
      if (msg) msg.textContent = 'Gateway added';
      setTimeout(function() { if (msg) msg.textContent = ''; }, 2000);
      renderGatewayList();
    });
  }
}

function renderGatewayList() {
  var container = document.getElementById('db-gateway-list');
  if (!container) return;

  var defaults = DBLOCKBUSTER_CONFIG.gatewayUrl ? [DBLOCKBUSTER_CONFIG.gatewayUrl] : [];
  var stored = getStoredGateways();
  var discovered = window.DBBNetwork && typeof window.DBBNetwork.getDiscoveredNodes === 'function'
    ? window.DBBNetwork.getDiscoveredNodes().filter(function(n) { return n && n.kind === 'gateway'; }).map(function(n) { return n.url; })
    : [];
  var all = defaults
    .concat(stored.filter(function(g) { return defaults.indexOf(g) < 0; }))
    .concat(discovered.filter(function(g) { return defaults.indexOf(g) < 0 && stored.indexOf(g) < 0; }));

  if (!all.length) {
    container.innerHTML = '<li class="db-gw-empty">No custom volunteer gateways configured. Decentralized discovery (WebTorrent trackers, libp2p, and public STUN) is active automatically.</li>';
    return;
  }

  container.innerHTML = all.map(function(url, i) {
    var isDefault = i < defaults.length;
    var isStored = stored.indexOf(url) >= 0;
    var safeUrl = escapeHtml(url);
    return '<li class="db-gw-item">' +
      '<span class="db-gw-status-dot" id="gw-dot-' + i + '"><span class="ls-dot offline"></span></span>' +
      '<span class="db-gw-url">' + safeUrl + '</span>' +
      '<span class="db-gw-info" id="gw-info-' + i + '"></span>' +
      (isDefault ? '<span class="db-gw-default">default</span>' : (isStored ? '<button class="db-gw-remove" data-url="' + safeUrl + '">Remove</button>' : '<span class="db-gw-default">discovered</span>')) +
    '</li>';
  }).join('');

  container.querySelectorAll('.db-gw-remove').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var url = this.dataset.url;
      var list = getStoredGateways().filter(function(g) { return g !== url; });
      saveGateways(list);
      renderGatewayList();
    });
  });

  all.forEach(function(url, i) { probeGateway(url, i); });
}

function probeGateway(wsUrl, index) {
  var httpBase = wsUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
  fetch(httpBase + '/api/status', { mode: 'cors', signal: AbortSignal.timeout(5000) })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var dotEl = document.getElementById('gw-dot-' + index);
      var infoEl = document.getElementById('gw-info-' + index);
      if (dotEl) dotEl.innerHTML = '<span class="ls-dot online"></span>';
      if (infoEl) infoEl.textContent = (data.providers || 0) + ' providers, ' + (data.viewers || data.clients || 0) + ' viewers';
    })
    .catch(function() {
      var dotEl = document.getElementById('gw-dot-' + index);
      var infoEl = document.getElementById('gw-info-' + index);
      if (dotEl) dotEl.innerHTML = '<span class="ls-dot offline"></span>';
      if (infoEl) infoEl.textContent = 'unreachable';
    });
}

// ===== NODE ROLE DISTRIBUTION =====

var _lastNodeData = [];
var _lastProviderData = [];
var _lastCatalogData = [];

function fetchNodeRoles() {
  var apiBase = DBLOCKBUSTER_CONFIG.apiBaseUrl;
  var httpBase = apiBase.replace('/api/v1', '');

  fetch(httpBase + '/api/v1/nodes', { mode: 'cors', signal: AbortSignal.timeout(8000) })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var nodes = Array.isArray(data) ? data : (data.nodes || []);
      _lastNodeData = nodes;
      renderNodeRoles(nodes);
    })
    .catch(function() {});

  fetch(httpBase + '/api/v1/providers', { mode: 'cors', signal: AbortSignal.timeout(8000) })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var providers = Array.isArray(data) ? data : (data.providers || []);
      _lastProviderData = providers;
      renderProviderDirectory(providers);
    })
    .catch(function() {});

  fetch(httpBase + '/api/v1/content', { mode: 'cors', signal: AbortSignal.timeout(8000) })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var content = Array.isArray(data) ? data : (data.content || data.catalog || []);
      _lastCatalogData = content;
      renderCatalog(content);
    })
    .catch(function() {});
}

function renderNodeRoles(nodes) {
  var counts = { gateway: 0, provider: 0, stun: 0, turn: 0, relay: 0 };
  nodes.forEach(function(n) {
    var kind = (n.kind || n.role || n.type || '').toLowerCase();
    if (kind === 'gateway' || kind === 'signaling') counts.gateway++;
    else if (kind === 'stun') counts.stun++;
    else if (kind === 'turn') counts.turn++;
    else if (kind === 'relay') counts.relay++;
    else counts.provider++;
  });

  var el = function(id) { return document.getElementById(id); };
  var gwEl = el('db-role-gateway');
  var provEl = el('db-role-provider');
  var stunEl = el('db-role-stun');
  var turnEl = el('db-role-turn');
  var relayEl = el('db-role-relay');
  if (gwEl) gwEl.textContent = counts.gateway;
  if (provEl) provEl.textContent = counts.provider;
  if (stunEl) stunEl.textContent = counts.stun;
  if (turnEl) turnEl.textContent = counts.turn;
  if (relayEl) relayEl.textContent = counts.relay;

  var barsEl = el('db-role-bars');
  if (!barsEl) return;
  var total = counts.gateway + counts.provider + counts.stun + counts.turn + counts.relay;
  if (total === 0) {
    barsEl.innerHTML = '<div class="db-role-empty">No nodes detected</div>';
    return;
  }
  var colors = { gateway: '#7c3aed', provider: '#3fb950', stun: '#58a6ff', turn: '#f0883e', relay: '#8b949e' };
  barsEl.innerHTML = Object.keys(counts).map(function(role) {
    var pct = Math.round((counts[role] / total) * 100);
    if (pct === 0) return '';
    return '<div class="db-role-bar-segment" style="width:' + pct + '%;background:' + colors[role] + '" title="' + role + ': ' + counts[role] + ' (' + pct + '%)"></div>';
  }).join('');
}

// ===== PROVIDER DIRECTORY =====

function renderProviderDirectory(providers) {
  var container = document.getElementById('db-provider-directory');
  if (!container) return;

  if (!providers || providers.length === 0) {
    container.innerHTML = '<div class="rp-empty">No providers online</div>';
    return;
  }

  container.innerHTML = providers.slice(0, 50).map(function(p) {
    var id = p.peerId || p.id || p.username || 'unknown';
    var shortId = id.length > 12 ? id.substring(0, 12) + '...' : id;
    var caps = Array.isArray(p.capabilities) ? p.capabilities.join(', ') : '';
    var domain = p.domain || '';
    var contentCount = p.contentCount || p.content_count || '';
    var blocked = isProviderBlocked(id) ? ' <span class="rp-blocked">blocked</span>' : '';

    return '<div class="db-prov-card">' +
      '<div class="db-prov-header">' +
        '<span class="db-prov-id" title="' + escapeHtml(id) + '">' + escapeHtml(shortId) + '</span>' +
        blocked +
        (domain ? '<span class="db-prov-domain">' + escapeHtml(domain) + '</span>' : '') +
      '</div>' +
      (contentCount ? '<div class="db-prov-stat">' + contentCount + ' titles</div>' : '') +
      (caps ? '<div class="db-prov-caps">' + escapeHtml(caps) + '</div>' : '') +
    '</div>';
  }).join('');
}

// ===== CONTENT CATALOG =====

function renderCatalog(content, filter) {
  var container = document.getElementById('db-catalog-grid');
  if (!container) return;

  if (!content || content.length === 0) {
    container.innerHTML = '<div class="rp-empty">No content registered on the network</div>';
    return;
  }

  var items = content;
  if (filter) {
    var q = filter.toLowerCase();
    items = content.filter(function(c) {
      var name = (c.name || c.title || c.Name || '').toLowerCase();
      var id = String(c.id || c.Id || c.tmdbId || '');
      return name.indexOf(q) >= 0 || id.indexOf(q) >= 0;
    });
  }

  if (items.length === 0) {
    container.innerHTML = '<div class="rp-empty">No matches found</div>';
    return;
  }

  container.innerHTML = items.slice(0, 100).map(function(c) {
    var name = c.name || c.Name || c.title || 'Unknown';
    var type = (c.type || c.Type || 'movie').toLowerCase();
    var id = c.id || c.Id || c.tmdbId || '';
    var quality = c.quality || c.Quality || '';
    var season = c.season || c.Season;
    var episode = c.episode || c.Episode;
    var badge = type === 'tv' ? 'TV' : 'Movie';
    var extra = type === 'tv' && season ? ' S' + season + 'E' + episode : '';

    return '<div class="db-cat-card" data-id="' + escapeHtml(String(id)) + '" data-type="' + escapeHtml(type) + '">' +
      '<div class="db-cat-badge ' + (type === 'tv' ? 'db-cat-tv' : 'db-cat-movie') + '">' + badge + '</div>' +
      '<div class="db-cat-title">' + escapeHtml(name) + extra + '</div>' +
      '<div class="db-cat-meta">' +
        'ID: ' + escapeHtml(String(id)) +
        (quality ? ' &middot; ' + escapeHtml(quality) : '') +
      '</div>' +
    '</div>';
  }).join('');

  container.querySelectorAll('.db-cat-card').forEach(function(card) {
    card.addEventListener('click', function() {
      var tmdbId = this.dataset.id;
      var type = this.dataset.type;
      if (tmdbId && window.showPage) {
        window.showPage('watch');
        if (window.fetchTMDB) window.fetchTMDB(tmdbId, type);
      }
    });
  });
}

function initCatalogSearch() {
  var input = document.getElementById('db-catalog-search');
  if (!input) return;
  input.addEventListener('input', function() {
    renderCatalog(_lastCatalogData, this.value.trim());
  });
}

// ===== WATCH PARTY CHAT =====

var _wpChatNickname = null;

function getWPNickname() {
  if (!_wpChatNickname) {
    _wpChatNickname = localStorage.getItem('streampal-wp-nick') || ('Viewer' + Math.floor(Math.random() * 9000 + 1000));
    localStorage.setItem('streampal-wp-nick', _wpChatNickname);
  }
  return _wpChatNickname;
}

function initWPChat() {
  var chatContainer = document.getElementById('wp-chat-container');
  if (!chatContainer) return;

  var sendBtn = document.getElementById('wp-chat-send');
  var chatInput = document.getElementById('wp-chat-input');
  var toggleBtn = document.getElementById('wp-chat-toggle');

  if (sendBtn && !sendBtn._wpBound) {
    sendBtn._wpBound = true;
    sendBtn.addEventListener('click', sendWPChat);
  }
  if (chatInput && !chatInput._wpBound) {
    chatInput._wpBound = true;
    chatInput.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendWPChat();
      }
    });
  }
  if (toggleBtn && !toggleBtn._wpBound) {
    toggleBtn._wpBound = true;
    toggleBtn.addEventListener('click', function() {
      chatContainer.classList.toggle('minimized');
      toggleBtn.textContent = chatContainer.classList.contains('minimized') ? '▲' : '▼';
    });
  }
}

function sendWPChat() {
  var chatInput = document.getElementById('wp-chat-input');
  if (!chatInput) return;
  var text = chatInput.value.trim();
  if (!text || !watchParty.active) return;
  // Watch-party chat used the removed fixed gateway socket; fail closed in mesh mode.
  showToast('Watch party chat is not available in decentralized mesh mode yet.');
  chatInput.value = '';
}

function appendWPChatMessage(name, text) {
  var msgs = document.getElementById('wp-chat-messages');
  if (!msgs) return;
  var div = document.createElement('div');
  div.className = 'wp-chat-msg';
  div.innerHTML = '<span class="wp-msg-name">' + escapeHtml(name) + '</span>' + escapeHtml(text);
  msgs.appendChild(div);
  if (msgs.children.length > 200) msgs.removeChild(msgs.firstChild);
  msgs.scrollTop = msgs.scrollHeight;
}

function appendWPSystemMessage(text) {
  var msgs = document.getElementById('wp-chat-messages');
  if (!msgs) return;
  var div = document.createElement('div');
  div.className = 'wp-chat-msg wp-system';
  div.textContent = text;
  msgs.appendChild(div);
  msgs.scrollTop = msgs.scrollHeight;
}

function showWPChat() {
  var el = document.getElementById('wp-chat-container');
  if (el) {
    el.classList.remove('hidden');
    el.classList.remove('minimized');
  }
  initWPChat();
}

function hideWPChat() {
  var el = document.getElementById('wp-chat-container');
  if (el) el.classList.add('hidden');
  var msgs = document.getElementById('wp-chat-messages');
  if (msgs) msgs.innerHTML = '';
}

// ===== DBLOCKBUSTER P2P =====

function initDBlockbuster() {
  var connectBtn = document.getElementById('db-connect-btn');
  if (connectBtn && !connectBtn._dbBound) {
    connectBtn._dbBound = true;
    connectBtn.addEventListener('click', function() {
      if (dblockbusterState.connected) {
        dblockbusterDisconnect();
      } else {
        dblockbusterConnect();
      }
    });
  }
  var catalogSearch = document.getElementById('db-catalog-search');
  if (catalogSearch && !catalogSearch._dbBound) {
    catalogSearch._dbBound = true;
    catalogSearch.addEventListener('input', function() {
      renderCatalog(_lastCatalogData, this.value);
    });
  }
  updateDbUI();
  startLiveStatus();
  initGatewayList();
}

function dblockbusterConnect() {
  if (dblockbusterState.ws || dblockbusterState.connected) return;

  updateDbStatus('connecting', 'Connecting to decentralized network...');

  var server = SERVERS[currentServer] || {};
  var iceMode = server.mode || 'p2p';
  dblockbusterState.iceMode = iceMode;

  if (window.DBBNetwork && typeof window.DBBNetwork.connectNetwork === 'function') {
    window.DBBNetwork.connectNetwork(iceMode).then(function (stats) {
      dblockbusterState.connected = true;
      dblockbusterState.providers = (stats && stats.peers) || 0;
      dblockbusterState.viewers = 1;
      updateDbStatus('online', 'Connected (Decentralized P2P)');
      updateDbUI();
      showToast('Connected to decentralized DBlockbuster network');
      // No fixed-gateway auto-reconnect: mesh retry happens on an explicit click.
    }).catch(function () {
      dblockbusterState.connected = false;
      dblockbusterState.providers = 0;
      updateDbStatus('offline', 'Mesh unreachable');
      updateDbUI();
      showToast('Could not reach the decentralized discovery mesh (trackers/MQTT/libp2p/gateways). Check your connection or add a volunteer gateway.');
      // SECURITY: a failed mesh must never silently open a legacy gateway socket;
      // users who want a volunteer gateway add it in Settings -> Gateways and it is
      // used by the hub for discovery/signaling only.
    });
    return;
  }

  updateDbStatus('offline', 'P2P network library unavailable');
}

function connectLegacyGateway(iceMode) {
  var gwUrl = DBLOCKBUSTER_CONFIG.gatewayUrl || (getStoredGateways()[0] || '');
  if (!gwUrl) {
    updateDbStatus('offline', 'No trackers or volunteer gateways reachable');
    return;
  }

  try {
    var ws = new WebSocket(gwUrl);
    dblockbusterState.ws = ws;

    ws.onopen = function() {
      dblockbusterState.connected = true;
      updateDbStatus('online', 'Connected');
      showToast('Connected to DBlockbuster volunteer gateway');

      var iceConfig = { iceServers: [] };
      if (iceMode === 'stun' || iceMode === 'p2p') {
        iceConfig.iceServers.push({ urls: DBLOCKBUSTER_CONFIG.stunServers });
      }
      if (iceMode === 'turn') {
        iceConfig.iceServers = DBLOCKBUSTER_CONFIG.turnServers.slice();
      }
      dblockbusterState.iceMode = iceMode;
      dblockbusterState.iceConfig = iceConfig;
      ws.send(JSON.stringify({ connectionType: 'viewer', messageType: 'register', type: 'register', client: 'streampal-web', iceMode: iceMode }));
      requestAvailableContent();

      dblockbusterState.heartbeatTimer = setInterval(function() {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'heartbeat' }));
        }
      }, 30000);
    };

    ws.onmessage = function(event) {
      try {
        var msg = JSON.parse(event.data);
        if (msg.type === 'network-status' || msg.type === 'status') {
          dblockbusterState.providers = msg.providers || msg.nodes || 0;
          dblockbusterState.content = msg.content || msg.titles || 0;
          dblockbusterState.viewers = msg.viewers || msg.clients || 0;
          updateDbUI();
        }
        if (msg.type === 'content-list-response') {
          handleContentList(msg);
        }
        if (msg.type === 'content-search-results') {
          handleP2PSearchResults(msg);
        }
        if (msg.type && msg.type.startsWith('watch-party-')) {
          handleWatchPartyMessage(msg);
        }
      } catch (e) {}
    };

    ws.onclose = function() {
      dblockbusterCleanup();
      updateDbStatus('offline', 'Disconnected');
      scheduleReconnect();
    };

    ws.onerror = function() {
      dblockbusterCleanup();
      updateDbStatus('offline', 'Connection failed');
    };

  } catch (e) {
    updateDbStatus('offline', 'Connection failed');
  }
}

function dblockbusterDisconnect() {
  clearTimeout(dblockbusterState.reconnectTimer);
  dblockbusterState.reconnectTimer = null;
  if (window.DBBNetwork && typeof window.DBBNetwork.stop === 'function') {
    window.DBBNetwork.stop();
  }
  if (dblockbusterState.ws) {
    dblockbusterState.ws.onclose = null;
    dblockbusterState.ws.close();
  }
  dblockbusterCleanup();
  updateDbStatus('offline', 'Disconnected');
  updateDbUI();
  showToast('Disconnected from DBlockbuster');
}

function dblockbusterCleanup() {
  clearInterval(dblockbusterState.heartbeatTimer);
  dblockbusterState.heartbeatTimer = null;
  dblockbusterState.ws = null;
  dblockbusterState.connected = false;
}

function scheduleReconnect() {
  // No auto-reconnect to a fixed gateway; user can click Connect to retry mesh.
}

function updateDbStatus(state, text) {
  var dot = document.getElementById('db-status-dot');
  var label = document.getElementById('db-status-text');
  var btn = document.getElementById('db-connect-btn');
  var modeLabel = document.getElementById('db-ice-mode');
  if (dot) {
    dot.className = 'status-dot ' + state;
  }
  if (label) label.textContent = text;
  if (btn) {
    btn.textContent = dblockbusterState.connected ? 'Disconnect' : 'Connect to Network';
    btn.className = dblockbusterState.connected ? 'btn-outline db-connect-btn' : 'btn-play db-connect-btn';
  }
  if (modeLabel) {
    var modeNames = { p2p: 'Direct P2P', stun: 'STUN-Assisted', turn: 'TURN Relay' };
    modeLabel.textContent = dblockbusterState.connected ? (modeNames[dblockbusterState.iceMode] || 'P2P') : '';
    modeLabel.style.display = dblockbusterState.connected ? 'inline' : 'none';
  }
}

function updateDbUI() {
  var stats = document.getElementById('db-network-stats');
  if (stats) {
    stats.classList.toggle('hidden', !dblockbusterState.connected);
  }
  var el;
  el = document.getElementById('db-providers-count');
  if (el) el.textContent = dblockbusterState.providers;
  el = document.getElementById('db-content-count');
  if (el) el.textContent = dblockbusterState.content;
  el = document.getElementById('db-viewers-count');
  if (el) el.textContent = dblockbusterState.viewers;
  if (dblockbusterState.connected) {
    fetchNodeRoles();
  }
}

// ===== NODE ROLES, CATALOG & PROVIDER DIRECTORY =====

var _lastCatalogData = [];

function fetchNodeRoles() {
  if (!dblockbusterState.connected) return;
  var base = DBLOCKBUSTER_CONFIG.apiBaseUrl;
  Promise.all([
    fetch(base + '/nodes').then(function(r) { return r.ok ? r.json() : { nodes: [] }; }).catch(function() { return { nodes: [] }; }),
    fetch(base + '/providers').then(function(r) { return r.ok ? r.json() : { providers: [] }; }).catch(function() { return { providers: [] }; }),
    fetch(base + '/content').then(function(r) { return r.ok ? r.json() : { content: [] }; }).catch(function() { return { content: [] }; })
  ]).then(function(results) {
    var nodes = results[0].nodes || [];
    var providers = results[1].providers || [];
    var content = results[2].content || [];
    renderNodeRoles(nodes);
    renderProviderDirectory(providers);
    _lastCatalogData = content;
    var filter = document.getElementById('db-catalog-search');
    renderCatalog(content, filter ? filter.value : '');
    renderActiveConnections();
    renderTrustScores();
  });
}

function renderNodeRoles(nodes) {
  var counts = { gateway: 0, provider: 0, stun: 0, turn: 0, relay: 0 };
  nodes.forEach(function(n) {
    var kind = (n.kind || n.type || 'provider').toLowerCase();
    if (counts.hasOwnProperty(kind)) counts[kind]++;
    else counts.provider++;
  });
  var total = Object.values(counts).reduce(function(a, b) { return a + b; }, 0) || 1;
  var barsEl = document.getElementById('db-role-bars');
  var gridEl = document.getElementById('db-role-grid');
  if (!barsEl || !gridEl) return;
  var keys = ['gateway', 'provider', 'stun', 'turn', 'relay'];
  var labels = { gateway: 'Gateways', provider: 'Providers', stun: 'STUN', turn: 'TURN', relay: 'Relay' };
  var barHtml = '';
  var gridHtml = '';
  keys.forEach(function(k) {
    var pct = Math.max((counts[k] / total) * 100, counts[k] > 0 ? 8 : 0);
    if (counts[k] > 0) {
      barHtml += '<div class="db-role-bar-segment ' + k + '" style="width:' + pct + '%">' + counts[k] + '</div>';
    }
    gridHtml += '<div class="db-role-card"><span class="role-count">' + counts[k] + '</span><span class="role-label">' + labels[k] + '</span></div>';
  });
  if (!barHtml) barHtml = '<div class="db-role-bar-segment provider" style="width:100%">0</div>';
  barsEl.innerHTML = barHtml;
  gridEl.innerHTML = gridHtml;
}

function renderProviderDirectory(providers) {
  var el = document.getElementById('db-provider-directory');
  if (!el) return;
  if (!providers.length) {
    el.innerHTML = '<p class="db-hint">No providers currently online.</p>';
    return;
  }
  el.innerHTML = providers.map(function(p) {
    var id = (p.peerId || p.id || 'unknown').substring(0, 12);
    var domain = p.meta && p.meta.domain ? p.meta.domain : '';
    var contentCount = p.contentCount || p.titles || 0;
    return '<div class="db-prov-card">' +
      '<div class="prov-id">' + escapeHtml(id) + '...</div>' +
      '<div class="prov-meta">' +
        (domain ? '<span>Domain: ' + escapeHtml(domain) + '</span>' : '') +
        '<span>Content: ' + contentCount + ' titles</span>' +
      '</div>' +
    '</div>';
  }).join('');
}

function renderCatalog(content, filter) {
  var el = document.getElementById('db-catalog-grid');
  if (!el) return;
  if (!content.length) {
    el.innerHTML = '<p class="db-hint">No content available. Connect to the network to browse.</p>';
    return;
  }
  var filtered = content;
  if (filter) {
    var lower = filter.toLowerCase();
    filtered = content.filter(function(c) {
      return (c.title || '').toLowerCase().indexOf(lower) >= 0;
    });
  }
  if (!filtered.length) {
    el.innerHTML = '<p class="db-hint">No titles match "' + escapeHtml(filter) + '".</p>';
    return;
  }
  el.innerHTML = filtered.slice(0, 60).map(function(c) {
    var type = (c.type || 'movie').toLowerCase();
    var badge = '<span class="db-cat-badge ' + (type === 'tv' ? 'tv' : 'movie') + '">' + (type === 'tv' ? 'TV' : 'Movie') + '</span>';
    var year = c.year ? ' (' + c.year + ')' : '';
    return '<div class="db-cat-card" data-tmdb="' + (c.tmdbId || '') + '" data-type="' + type + '">' +
      '<div class="cat-title">' + escapeHtml(c.title || 'Unknown') + '</div>' +
      '<div class="cat-meta">' + badge + year + '</div>' +
    '</div>';
  }).join('');
}

function renderActiveConnections() {
  var el = document.getElementById('db-active-connections');
  if (!el || !window.DBBNetwork) return;
  var metrics = window.DBBNetwork.getAllConnectionMetrics();
  if (!metrics || !metrics.length) {
    el.innerHTML = '<div class="rp-empty">No active peer connections</div>';
    return;
  }
  el.innerHTML = metrics.map(function(m) {
    var shortId = m.peerId.length > 12 ? m.peerId.substring(0, 12) + '...' : m.peerId;
    var typeLabel = m.connectionType === 'relayed' ? 'Relayed' : 'Direct P2P';
    var elapsed = Math.round((Date.now() - m.connectedAt) / 1000);
    var duration = elapsed > 60 ? Math.round(elapsed / 60) + 'm' : elapsed + 's';
    var rxLabel = m.bytesReceived > 1048576 ? (m.bytesReceived / 1048576).toFixed(1) + ' MB' : Math.round(m.bytesReceived / 1024) + ' KB';
    return '<div class="db-conn-card">' +
      '<div class="db-conn-header">' +
        '<span class="db-conn-id" title="' + escapeHtml(m.peerId) + '">' + escapeHtml(shortId) + '</span>' +
        '<span class="db-conn-type ' + (m.connectionType === 'relayed' ? 'relayed' : 'direct') + '">' + typeLabel + '</span>' +
      '</div>' +
      '<div class="db-conn-stats">' +
        (m.rtt ? '<span>RTT: ' + m.rtt + 'ms</span>' : '') +
        '<span>Received: ' + rxLabel + '</span>' +
        '<span>Duration: ' + duration + '</span>' +
      '</div>' +
    '</div>';
  }).join('');
}

// ===== PROVIDER REPUTATION =====

var ProviderReputation = (function() {
  var STORAGE_KEY = 'streampal-provider-reputation';
  var DECAY_DAYS = 30;

  function loadData() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function ensurePeer(data, peerId) {
    if (!data[peerId]) {
      data[peerId] = { successes: [], failures: [], qualityScores: [] };
    }
    return data[peerId];
  }

  function decayWeight(timestamp) {
    var ageMs = Date.now() - timestamp;
    var ageDays = ageMs / 86400000;
    if (ageDays <= 1) return 1.0;
    if (ageDays > DECAY_DAYS) return 0.1;
    return 1.0 - (0.9 * (ageDays / DECAY_DAYS));
  }

  function trimOldRecords(records, maxAge) {
    var cutoff = Date.now() - (maxAge || DECAY_DAYS * 2) * 86400000;
    return records.filter(function(r) { return (r.ts || r) > cutoff; });
  }

  function recordSuccess(peerId, quality) {
    var data = loadData();
    var peer = ensurePeer(data, peerId);
    peer.successes.push({ ts: Date.now() });
    if (typeof quality === 'number') peer.qualityScores.push({ ts: Date.now(), score: Math.min(100, Math.max(0, quality)) });
    peer.successes = trimOldRecords(peer.successes);
    peer.qualityScores = trimOldRecords(peer.qualityScores);
    saveData(data);
  }

  function recordFailure(peerId, reason) {
    var data = loadData();
    var peer = ensurePeer(data, peerId);
    peer.failures.push({ ts: Date.now(), reason: reason || 'unknown' });
    peer.failures = trimOldRecords(peer.failures);
    saveData(data);
  }

  function getScore(peerId) {
    var data = loadData();
    var peer = data[peerId];
    if (!peer) return 50;

    var totalSuccessWeight = 0;
    var totalFailWeight = 0;
    (peer.successes || []).forEach(function(r) { totalSuccessWeight += decayWeight(r.ts || r); });
    (peer.failures || []).forEach(function(r) { totalFailWeight += decayWeight(r.ts || r); });

    var totalWeight = totalSuccessWeight + totalFailWeight;
    if (totalWeight === 0) return 50;

    var successRatio = totalSuccessWeight / totalWeight;
    var successScore = successRatio * 100;

    var dayBuckets = {};
    (peer.successes || []).forEach(function(r) {
      var day = Math.floor((r.ts || r) / 86400000);
      dayBuckets[day] = true;
    });
    var activeDays = Object.keys(dayBuckets).length;
    var uptimeScore = Math.min(100, activeDays * 10);

    var qualityEntries = peer.qualityScores || [];
    var qualityScore = 50;
    if (qualityEntries.length > 0) {
      var totalQ = 0;
      var totalQW = 0;
      qualityEntries.forEach(function(q) {
        var w = decayWeight(q.ts);
        totalQ += q.score * w;
        totalQW += w;
      });
      qualityScore = totalQW > 0 ? totalQ / totalQW : 50;
    }

    return Math.round(successScore * 0.6 + uptimeScore * 0.2 + qualityScore * 0.2);
  }

  function getTopProviders(limit) {
    var data = loadData();
    var peers = Object.keys(data).map(function(peerId) {
      var score = getScore(peerId);
      var peer = data[peerId];
      var total = (peer.successes || []).length + (peer.failures || []).length;
      var successRate = total > 0 ? Math.round(((peer.successes || []).length / total) * 100) : 0;
      return { peerId: peerId, score: score, total: total, successRate: successRate };
    });
    peers.sort(function(a, b) { return b.score - a.score; });
    return peers.slice(0, limit || 20);
  }

  function isLowTrust(peerId) {
    return getScore(peerId) < 30;
  }

  function getAllScores() {
    var data = loadData();
    var result = {};
    Object.keys(data).forEach(function(peerId) {
      result[peerId] = getScore(peerId);
    });
    return result;
  }

  function reset() {
    localStorage.removeItem(STORAGE_KEY);
  }

  return {
    recordSuccess: recordSuccess,
    recordFailure: recordFailure,
    getScore: getScore,
    getTopProviders: getTopProviders,
    isLowTrust: isLowTrust,
    getAllScores: getAllScores,
    reset: reset,
    _loadData: loadData,
    _decayWeight: decayWeight
  };
})();

function renderTrustScores() {
  var el = document.getElementById('db-trust-scores');
  if (!el) return;
  var providers = ProviderReputation.getTopProviders(20);
  if (!providers.length) {
    el.innerHTML = '<div class="rp-empty">No provider reputation data yet. Watch content to build trust scores.</div>';
    return;
  }
  el.innerHTML = providers.map(function(p) {
    var shortId = p.peerId.length > 12 ? p.peerId.substring(0, 12) + '...' : p.peerId;
    var colorClass = p.score > 70 ? 'trust-high' : p.score >= 40 ? 'trust-medium' : 'trust-low';
    var blocked = typeof isProviderBlocked === 'function' && isProviderBlocked(p.peerId);
    var lowTrust = p.score < 30;
    return '<div class="db-trust-card ' + colorClass + (blocked ? ' blocked' : '') + '">' +
      '<div class="db-trust-header">' +
        '<span class="db-trust-id" title="' + escapeHtml(p.peerId) + '">' + escapeHtml(shortId) + '</span>' +
        '<span class="db-trust-score">' + p.score + '</span>' +
      '</div>' +
      '<div class="db-trust-bar"><div class="db-trust-fill" style="width:' + p.score + '%"></div></div>' +
      '<div class="db-trust-stats">' +
        '<span>' + p.total + ' interactions</span>' +
        '<span>' + p.successRate + '% success</span>' +
        (blocked ? '<span class="rp-blocked">blocked</span>' : '') +
        (lowTrust && !blocked ? '<span class="trust-warn">low trust</span>' : '') +
      '</div>' +
    '</div>';
  }).join('');
}

// ===== HASH ROUTING =====

function parseHash() {
  var hash = location.hash;
  if (!hash || hash.length < 3) return null;
  var parts = hash.substring(2).split('/');
  var page = parts[0];
  if (page === 'detail' && parts.length >= 3) {
    return { page: 'detail', data: { type: parts[1], id: parseInt(parts[2]) } };
  }
  if (page === 'watch' && parts.length < 3) return { page: 'watch' };
  if (page === 'watch' && parts.length >= 3) {
    var data = { type: parts[1], id: parseInt(parts[2]) };
    if (parts.length >= 4) data.season = parseInt(parts[3]);
    if (parts.length >= 5) data.episode = parseInt(parts[4]);
    return { page: 'watch', data: data };
  }
  if (['home', 'movies', 'shows', 'mylist', 'history', 'dblockbuster', 'faq', 'moderation', 'watch', 'settings'].indexOf(page) >= 0) {
    return { page: page };
  }
  return null;
}

function handleHashChange() {
  var route = parseHash();
  if (route) {
    navigate(route.page, route.data);
  }
}

// ===== SETTINGS PAGE =====

function initSettingsPage() {
  var prefs = UserPreferences.getAll();

  var qualitySelect = document.getElementById('pref-quality');
  if (qualitySelect) {
    qualitySelect.value = prefs.preferredQuality;
    qualitySelect.addEventListener('change', function() {
      UserPreferences.set('preferredQuality', this.value);
    });
  }

  var serverSelect = document.getElementById('pref-server');
  if (serverSelect) {
    serverSelect.innerHTML = SERVERS.map(function(s, i) {
      return '<option value="' + i + '"' + (i === prefs.preferredServer ? ' selected' : '') + '>' + escapeHtml(s.name) + '</option>';
    }).join('');
    serverSelect.addEventListener('change', function() {
      var idx = parseInt(this.value);
      UserPreferences.set('preferredServer', idx);
      currentServer = idx;
      localStorage.setItem('preferred-server', idx);
      updateSettingsRadio();
    });
  }

  var autoplayToggle = document.getElementById('pref-autoplay');
  if (autoplayToggle) {
    autoplayToggle.checked = prefs.autoplay;
    autoplayToggle.addEventListener('change', function() {
      UserPreferences.set('autoplay', this.checked);
    });
  }

  var autoContinueToggle = document.getElementById('pref-auto-continue');
  if (autoContinueToggle) {
    autoContinueToggle.checked = prefs.autoContinue;
    autoContinueToggle.addEventListener('change', function() {
      UserPreferences.set('autoContinue', this.checked);
      setAutoContinue(this.checked);
    });
  }

  var subtitleSelect = document.getElementById('pref-subtitle-lang');
  if (subtitleSelect) {
    subtitleSelect.value = prefs.subtitleLanguage;
    subtitleSelect.addEventListener('change', function() {
      UserPreferences.set('subtitleLanguage', this.value);
    });
  }

  var themeToggle = document.getElementById('pref-theme');
  if (themeToggle) {
    themeToggle.checked = prefs.theme === 'light';
    themeToggle.addEventListener('change', function() {
      var theme = this.checked ? 'light' : 'dark';
      UserPreferences.set('theme', theme);
      if (theme === 'light') document.body.classList.add('light-theme');
      else document.body.classList.remove('light-theme');
    });
  }

  var notifToggle = document.getElementById('pref-notifications');
  if (notifToggle) {
    notifToggle.checked = prefs.notifications;
    notifToggle.addEventListener('change', function() {
      UserPreferences.set('notifications', this.checked);
    });
  }

  var resetBtn = document.getElementById('pref-reset');
  if (resetBtn) {
    resetBtn.addEventListener('click', function() {
      UserPreferences.reset();
      applyPreferences();
      initSettingsPage();
      showToast('Preferences reset to defaults');
    });
  }

  var exportBtn = document.getElementById('pref-export');
  if (exportBtn) {
    exportBtn.addEventListener('click', function() {
      var json = UserPreferences.exportJSON();
      var blob = new Blob([json], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'streampal-settings.json';
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('Settings exported');
    });
  }

  var importBtn = document.getElementById('pref-import');
  if (importBtn) {
    importBtn.addEventListener('click', function() {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json';
      input.addEventListener('change', function() {
        if (!this.files.length) return;
        var reader = new FileReader();
        reader.onload = function(e) {
          if (UserPreferences.importJSON(e.target.result)) {
            applyPreferences();
            initSettingsPage();
            showToast('Settings imported');
          } else {
            showToast('Invalid settings file');
          }
        };
        reader.readAsText(this.files[0]);
      });
      input.click();
    });
  }
}

// ===== INIT =====

document.addEventListener('DOMContentLoaded', function() {
  // Apply saved preferences
  applyPreferences();

  // Restore server (also from preferences)
  var savedServer = localStorage.getItem('preferred-server');
  if (savedServer !== null) currentServer = parseInt(savedServer);
  updateSettingsRadio();

  // Server radio change
  document.querySelectorAll('input[name="server-select"]').forEach(function(radio) {
    radio.addEventListener('change', function() {
      currentServer = parseInt(this.value);
      localStorage.setItem('preferred-server', currentServer);
    });
  });

  // Auto-continue toggle
  var acToggle = document.getElementById('auto-continue-toggle');
  if (acToggle) {
    acToggle.checked = isAutoContinueEnabled();
    acToggle.addEventListener('change', function() {
      setAutoContinue(this.checked);
    });
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', handleKeyboardShortcuts);

  // Auto-play next episode
  setupAutoPlayNext();

  // Rating prompt buttons
  var ratingUp = document.getElementById('rating-up');
  if (ratingUp) ratingUp.addEventListener('click', function() {
    var prompt = document.getElementById('rating-prompt');
    if (prompt && prompt.dataset.providerId) rateProvider(prompt.dataset.providerId, true);
    dismissRating();
  });
  var ratingDown = document.getElementById('rating-down');
  if (ratingDown) ratingDown.addEventListener('click', function() {
    var prompt = document.getElementById('rating-prompt');
    if (prompt && prompt.dataset.providerId) rateProvider(prompt.dataset.providerId, false);
    dismissRating();
  });
  var ratingDismiss = document.getElementById('rating-dismiss');
  if (ratingDismiss) ratingDismiss.addEventListener('click', dismissRating);

  // Auto-play cancel
  var autoplayCancel = document.getElementById('autoplay-cancel');
  if (autoplayCancel) autoplayCancel.addEventListener('click', cancelAutoPlay);
  var autoplayNow = document.getElementById('autoplay-now');
  if (autoplayNow) autoplayNow.addEventListener('click', function() { cancelAutoPlay(); playNextEpisode(); });

  // Save timestamp on page unload
  window.addEventListener('beforeunload', persistPlayback);
  document.addEventListener('visibilitychange', function() {
    if (document.hidden) persistPlayback();   // flush only; tracking must keep running
  });

  // Nav links
  document.querySelectorAll('.nav-link').forEach(function(link) {
    link.addEventListener('click', function(e) {
      e.preventDefault();
      navigate(this.dataset.page);
      // Close mobile nav
      document.querySelector('.nav-links').classList.remove('mobile-open');
    });
  });

  // Logo click
  document.getElementById('logo').addEventListener('click', function() { navigate('home'); });

  // Mobile nav toggle
  var mobileBtn = document.getElementById('mobile-nav-btn');
  if (mobileBtn) {
    mobileBtn.addEventListener('click', function() {
      document.querySelector('.nav-links').classList.toggle('mobile-open');
    });
  }

  // Search
  document.getElementById('search-btn').addEventListener('click', openSearch);
  document.getElementById('search-close').addEventListener('click', closeSearch);
  document.getElementById('search-input').addEventListener('input', function(e) {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(function() { handleSearch(e.target.value); }, 400);
  });
  document.getElementById('search-input').addEventListener('keydown', function(e) {
    if (e.key === 'Escape') closeSearch();
  });

  // Settings toggle
  document.getElementById('settings-btn').addEventListener('click', function(e) {
    e.stopPropagation();
    document.getElementById('settings-dropdown').classList.toggle('active');
  });
  document.addEventListener('click', function(e) {
    if (!e.target.closest('#settings-dropdown') && !e.target.closest('#settings-btn')) {
      document.getElementById('settings-dropdown').classList.remove('active');
    }
  });

  // Filter change events
  ['movie-genre-filter', 'movie-year-filter', 'movie-sort-filter'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('change', function() { loadMovies(true); });
  });
  ['show-genre-filter', 'show-year-filter', 'show-sort-filter'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('change', function() { loadShows(true); });
  });

  // Load more
  var moviesMore = document.getElementById('movies-load-more');
  if (moviesMore) moviesMore.addEventListener('click', function() { loadMovies(); });
  var showsMore = document.getElementById('shows-load-more');
  if (showsMore) showsMore.addEventListener('click', function() { loadShows(); });

  // Report modal
  var reportSubmit = document.getElementById('report-submit');
  if (reportSubmit) reportSubmit.addEventListener('click', submitReport);
  var reportCancel = document.getElementById('report-cancel');
  if (reportCancel) reportCancel.addEventListener('click', closeReport);

  // P2P provider actions
  var p2pReportBtn = document.getElementById('p2p-report-btn');
  if (p2pReportBtn) p2pReportBtn.addEventListener('click', reportCurrentProvider);
  var p2pBlockBtn = document.getElementById('p2p-block-btn');
  if (p2pBlockBtn) p2pBlockBtn.addEventListener('click', blockCurrentProvider);

  // Initialize blocked providers list
  updateBlockedList();

  // Player controls
  var theaterBtn = document.getElementById('theater-mode-btn');
  if (theaterBtn) theaterBtn.addEventListener('click', toggleTheaterMode);
  var miniBtn = document.getElementById('mini-player-btn');
  if (miniBtn) miniBtn.addEventListener('click', toggleMiniPlayer);
  var pipBtn = document.getElementById('pip-btn');
  if (pipBtn) pipBtn.addEventListener('click', togglePictureInPicture);
  var speedBtn = document.getElementById('speed-btn');
  if (speedBtn) speedBtn.addEventListener('click', function(e) {
    e.stopPropagation();
    document.getElementById('speed-menu').classList.toggle('hidden');
  });
  document.querySelectorAll('.speed-option').forEach(function(opt) {
    opt.addEventListener('click', function() {
      setPlaybackSpeed(parseFloat(this.dataset.speed));
      document.getElementById('speed-menu').classList.add('hidden');
    });
  });

  // Download button
  var downloadBtn = document.getElementById('download-btn');
  if (downloadBtn) downloadBtn.addEventListener('click', function() {
    if (_downloadState.active) stopDownload();
    else startDownload();
  });

  // Subtitle menu
  var subtitleBtn = document.getElementById('subtitle-btn');
  if (subtitleBtn) subtitleBtn.addEventListener('click', function(e) {
    e.stopPropagation();
    document.getElementById('subtitle-menu').classList.toggle('hidden');
  });

  // P2P search
  var p2pSearchInput = document.getElementById('p2p-search-input');
  if (p2pSearchInput) {
    var p2pSearchTimer = null;
    p2pSearchInput.addEventListener('input', function(e) {
      clearTimeout(p2pSearchTimer);
      p2pSearchTimer = setTimeout(function() {
        if (e.target.value.length >= 2) searchP2PContent(e.target.value);
      }, 500);
    });
  }

  // Watch party panel
  updateWatchPartyUI();

  // Reset session bandwidth counter
  resetSessionBandwidth();

  // Clear history
  var clearHistoryBtn = document.getElementById('clear-history-btn');
  if (clearHistoryBtn) clearHistoryBtn.addEventListener('click', clearHistory);

  // Continue Watching bar
  var cwResume = document.getElementById('cw-resume-btn');
  if (cwResume) cwResume.addEventListener('click', resumeWatching);
  var cwDismiss = document.getElementById('cw-dismiss-btn');
  if (cwDismiss) cwDismiss.addEventListener('click', dismissContinueWatching);

  // Share buttons (detail page)
  var detailShareBtn = document.getElementById('detail-share-btn');
  if (detailShareBtn) {
    detailShareBtn.addEventListener('click', function() {
      if (window._currentDetail) {
        shareContent(window._currentDetail.type, window._currentDetail.id);
      }
    });
  }

  // Share button (watch page)
  var watchShareBtn = document.getElementById('watch-share-btn');
  if (watchShareBtn) {
    watchShareBtn.addEventListener('click', function() {
      var watchId = getCookie('watchId');
      var watchType = getCookie('watchType');
      if (watchId) {
        var season = watchType === 'tv' ? getCookie('season') : undefined;
        var episode = watchType === 'tv' ? getCookie('episode') : undefined;
        shareContent(watchType, watchId, season, episode);
      }
    });
  }

  // Hash change listener
  window.addEventListener('hashchange', handleHashChange);

  // Migrate old data
  migrateOldBookmarks();
  initPlayerHost();
  updateWatchNav();

  // Populate filter dropdowns
  populateFilters();

  // Parse initial hash or navigate home
  var initialRoute = parseHash();
  if (initialRoute) {
    navigate(initialRoute.page, initialRoute.data);
  } else {
    navigate('home');
  }

  // Offline indicator
  initOfflineIndicator();

  // PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('pwabuilder-sw.js').catch(function() {});
  }

  // PWA install prompt
  initPWAInstallPrompt();
  var installBtn = document.getElementById('pwa-install-btn');
  if (installBtn) installBtn.addEventListener('click', triggerPWAInstall);
  var installDismiss = document.getElementById('pwa-install-dismiss');
  if (installDismiss) installDismiss.addEventListener('click', dismissInstallBanner);
});

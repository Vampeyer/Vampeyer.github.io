// Decides which TMDB search results are shown. Plain script: load it BEFORE script.js.
// It checks TMDB's information about a title. It cannot tell whether a video server can play it.

const SEARCH_FILTER = {
  requirePoster: true,    // hide titles with no artwork
  requireOverview: true,  // hide titles with no description
  minVotes: 1,            // hide titles nobody has rated
  minDaysOld: 0,          // e.g. 45 also hides very recent releases

  // Titles you found broken. The numbers are in the address bar: #/detail/movie/550
  blocked: [
    // 'movie:550',
    'movie:1145110'
    // 'tv:1399',

  ]
};

function isSearchResultAllowed(item) {
  const type = item.media_type;
  if (type !== 'movie' && type !== 'tv') return false;
  if (SEARCH_FILTER.blocked.includes(type + ':' + item.id)) return false;
  if (SEARCH_FILTER.requirePoster && !item.poster_path) return false;
  if (SEARCH_FILTER.requireOverview && !(item.overview || '').trim()) return false;
  if ((item.vote_count || 0) < SEARCH_FILTER.minVotes) return false;

  // Hide anything with no release date, or one that hasn't arrived yet
  const released = type === 'movie' ? item.release_date : item.first_air_date;
  if (!released) return false;
  const cutoff = Date.now() - SEARCH_FILTER.minDaysOld * 86400000;
  return new Date(released + 'T00:00:00').getTime() <= cutoff;
}
# StreamPal

![CM-Badge-2](https://github.com/shatoshinakamoto/streampal/blob/main/assets/CM-Badge-2.png)

StreamPal is a free streaming search engine and Progressive Web App (PWA) that aggregates video content from multiple third-party server providers. It does not host any files directly. StreamPal uses the TMDB API for movie and TV show metadata.

## DBlockbuster P2P Network

StreamPal includes **DBlockbuster**, a decentralized peer-to-peer (P2P) movie and TV show streaming network. DBlockbuster allows volunteer content providers to serve video directly to viewers using WebRTC, with no centralized file hosting.

### How It Works

1. **Providers** run the [DBlockbuster Electron App](https://github.com/shatoshinakamoto/dblockbuster-electron-app) and may also run a gateway, STUN or TURN node
2. In the browser, `dblockbuster-hub.js` connects to your gateways (built in plus any you add on the DBlockbuster page) and learns more gateways, STUN and TURN servers from them
3. When you pick the DBlockbuster server for a title, Streampal asks every provider whether it has it
4. If several have it you choose one (or let Streampal pick the best-rated); blocked and low-trust providers are skipped
5. The file streams straight from the provider over a **WebRTC** data channel. A service worker answers the video element's range requests, so playback starts right away and seeking works. Every piece is checked against a SHA-256 hash.

The built-in public STUN/TURN list is `public-ice-servers.json`, the same file the Electron app ships (`lib/public-ice-servers.json`); keep the two identical. If the network has not advertised working STUN/TURN nodes, Streampal checks that list, keeps the servers that answer, and uses them. If a direct connection fails it retries once through a relay, which has to be a volunteer node because there is no dependable free public TURN.

Gateways must be `wss://` addresses when Streampal is served over HTTPS. Without a service worker (first visit) the file downloads fully before playing.

### Key Technical Features

- **WebRTC STUN/TURN** for NAT traversal (no port forwarding needed)
- **Direct P2P connections** with automatic fallback to gateway relay
- **RSA + JWT challenge-response** authentication
- **SHA-256 file hashing** with tamper detection
- **Merkle tree verification** for relay node integrity
- **Provider reputation and trust scores** (success ratio, uptime, quality weighted)
- **Cloudflare Tunnel** fallback for restrictive networks
- **Custom ChunkData binary protocol** (1044-byte header frames)
- **4 client types**: Requester, Provider, Broadcaster, Streamer

### DBlockbuster Repositories

| Repository | Description |
|---|---|
| [dblockbuster-electron-app](https://github.com/shatoshinakamoto/dblockbuster-electron-app) | Public Electron desktop app for content providers |
| [dblockbuster-old-private](https://github.com/shatoshinakamoto/dblockbuster-old-private) | Private legacy WebSocket gateway, API, relay nodes and admin/moderation dashboard |
| [dblockbuster-security](https://github.com/shatoshinakamoto/dblockbuster-security) | Private security library (`@dblockbuster/security`): tamper detection, Merkle verification, WebRTC/STUN/TURN hardening, content hashing, peer authentication, rate limiting, threat detection, session encryption |

### Direction: Decentralized Network

The long-term plan is a fully decentralized network. Beyond the WebSocket gateway, DBlockbuster supports WebRTC with STUN/TURN (built-in public servers are used as fallback), so no hosted servers are required for the network to work. Users can act as STUN, TURN, WebRTC or gateway nodes to help support the network. Gateways support federation, sharing their node registries and content indexes with each other for greater network resilience.

## Features

### Streaming & Playback
- 7 server providers including DBlockbuster P2P
- Persistent player: navigating away keeps playing in a floating mini player
- Continue Watching carousel on the home page
- Server selector on watch pages
- Season and episode selectors for TV shows
- Sandboxed and non-sandboxed embedded video players

### DBlockbuster Dashboard
- **Node Role Distribution**: visual breakdown of gateway, provider, STUN, TURN and relay nodes
- **Content Catalog**: browse all content registered on the network with search/filter
- **Provider Directory**: active providers with capabilities and block status
- **Active Connections**: live P2P connection quality metrics (RTT, bytes, duration)
- **Provider Trust Scores**: color-coded reputation scores based on delivery reliability
- **Gateway Management**: add/remove gateways with live status probing

### Watch Party
- Create or join real-time watch parties
- Synchronized playback across participants
- Live chat during viewing

### User Preferences
- Quality preference (auto/720p/1080p/4k)
- Preferred embed server
- Autoplay and auto-continue toggles
- Subtitle language
- Light/dark theme
- Export/import settings as JSON

### PWA & Offline
- Installable Progressive Web App with install prompt
- Versioned service worker caching (network-first API, cache-first static, stale-while-revalidate images)
- Offline indicator with connection status
- Image cache limited to 200 entries

### Content Management
- Watch History and Bookmarks with import/export (Streampal format and Cinejoy-style auto-detect)
- Netflix-style scroll layout
- Full search via TMDB API
- Keyboard shortcuts (press `?` for help)
- Single-page application (no page reloads)

### Moderation & Safety
- Built-in Moderation page (blocked providers, hidden titles/keywords, report history)
- Provider ban/report system
- Provider reputation tracking with automatic low-trust warnings
- All data stored locally

### Testing & CI
- 216 tests (Jest + jsdom) covering script.js, extras.js, dblockbuster-hub.js, p2p-network.js, pwabuilder-sw.js, preferences, reputation
- GitHub Actions CI with Node 20 + 22 matrix

## Becoming a Provider

Visit the [Provider Documentation](docs/index.html) for a complete guide on:

- Downloading and installing the DBlockbuster Electron App
- Setting up your content directory structure
- Configuring connection settings
- Understanding the network architecture
- Legal responsibilities and compliance

## Disclaimer

- StreamPal does not host, store, upload, or distribute any media content
- All content is served by third-party server providers or volunteer P2P providers
- StreamPal is not responsible for content served by any provider
- Users are solely responsible for ensuring they comply with applicable copyright laws
- This product uses the TMDB API but is not endorsed or certified by TMDB
- If you have issues with content displayed, contact the respective server provider
- For DMCA concerns, reports can be submitted through the DBlockbuster admin dashboard

## License

GPL v3

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/K3K61ROI4I)

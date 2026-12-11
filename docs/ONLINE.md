# Online 2-player mode — design

Status (2026-12-11): **PARKED** (user decision) so the current game can be released first. Built and tested locally; not deployed. `online.js` is not loaded by `index.html`. The online UI as built is snapshotted in `parked/online/` (see its README); the server, client, tests and this design are kept unchanged.

Earlier status: built and tested locally, not deployed to Azure (`PROD_SERVER_URL` in `online.js` is empty).

## Files
- `server/server.js`: Node server (`ws` package). Rooms in memory, every move validated with `solver-core.js`. `createServer(opts)` is exported for tests.
- `online.js`: screens (home, create, invite, join, invited) and the WebSocket client. The server is authoritative; the client renders through `applyOnlineState()` in `game.js`.
- `game.js`: `gameMode = 'online'`, `onlineSide` and `onlineHooks` gate clicks. Blocked cells, the lifeline and win highlighting reuse the existing rendering.
- `tools/test-online.js`: end-to-end tests with two real WebSocket clients per room, checked against an independent rule implementation. Run `node tools/test-online.js` (~3 s, must print ALL ONLINE TESTS PASSED). **Re-run after any rule or server change.**

## Goals
- Two people on different devices play one game. One creates a room and shares a link or code (e.g. WhatsApp); the other joins.
- Frontend stays on GitHub Pages. The backend only creates rooms, enforces rules and relays moves.
- Expected load: ~10 players/day, 10–15 min each. Target cost: $0.

## Architecture (final)
**Azure Container Apps, Consumption plan, scale-to-zero, max 1 replica.**

```
Phone / PC (game on GitHub Pages)
        │  wss://<app>.<id>.<region>.azurecontainerapps.io/ws
        ▼
Azure shared ingress (always on, Microsoft-run, no charge)
        │  starts the replica if stopped (cold start ~10–20 s), then routes
        ▼
Container: Node.js server (0–1 replicas) — rooms in memory, validates + relays moves
```

- **Container:** one Node process with an HTTP endpoint and a WebSocket endpoint. Rooms are held in memory, and move validation reuses `solver-core.js` (`getValidMoves`).
- **max replicas = 1:** both players always reach the same process, so no shared store and no discovery are needed.
- **Endpoint:** external ingress gives a free HTTPS/WSS hostname. No public IP or domain to buy.
- **Cold start:** the shared ingress holds the first request while the replica starts. The client sends a warm-up `GET /health` as soon as the user picks online play, so the server is usually ready before a room is created.
- **Idle shutdown:** the server closes a room after 5 min without a move (10 min for a room still waiting for its second player). With no open sockets, Container Apps scales to zero after its cooldown (~5 min).
- **Cost:** free grant per subscription per month (always-free, not a trial): 180k vCPU-s, 360k GiB-s, 2M requests. At 0.25 vCPU / 0.5 GiB and ~100 running min/day the app uses about 45k vCPU-s and 90k GiB-s (~25% of the grant). Risk: a container that never scales to zero exceeds the grant, so set a $1 budget alert.
- **Trade-off:** a restart loses live games. Acceptable.

Rejected:
- Azure Functions alone: they can't hold WebSockets, requests time out at ~230 s, and the two players' requests land on separate instances.
- Web PubSub + Functions: it works and is free, but the server wouldn't validate moves.
- Always-on App Service: about $13+/mo for idle time.
- Cloudflare Durable Objects: free and a good fit, but the user prefers their existing Azure account.

## Protocol (as built)
All messages are JSON over one WebSocket at `/ws`. HTTP: `GET /health` returns `ok`; `GET /rooms/CODE` returns `{exists, full, guestSide}` (used by the invite-link screen).

Client → server:
| msg | when |
|---|---|
| `{t:'create', side:'X'\|'O'}` | host creates a room |
| `{t:'join', code}` | guest joins (code is case-insensitive) |
| `{t:'resume', code, token}` | reconnect after the socket drops or the page reloads |
| `{t:'move', cell}` | play a cell. An adjacent cell played by O with an unspent lifeline spends it (same as the local game). |
| `{t:'rematch'}` | ask for a rematch (both must ask; sides swap) |
| `{t:'leave'}` | quit; closes the room |

Server → client:
| msg | meaning |
|---|---|
| `{t:'created', code, token, you}` | room ready, share the code |
| `{t:'joined', code, token, you}` | guest seated |
| `{t:'resumed', code, you, started}` | seat re-attached |
| `{t:'start'\|'state', code, you, state, opponent}` | full authoritative state (`start` = new game). `opponent`: `here`/`away`. |
| `{t:'opponent', status}` | `away` / `back` / `left` / `rematch` |
| `{t:'closed', reason}` | room closed: `idle`, `left`, `player gone`, `shutdown` |
| `{t:'error', code}` | `NOT_FOUND`, `FULL`, `BAD_TOKEN`, `ILLEGAL`, `NOT_YOUR_TURN`, `GAME_OVER`, `NO_GAME`, `ALREADY_IN_ROOM`, `BAD_MESSAGE` |

State: `{board[16], turn, lastMove, lifelineSpent, result:null|'X'|'O'|'draw', winLine, lastMoveLifeline, moves, rematch[]}`.

Timeouts: a started room with no move for 5 min closes. A waiting room closes after 10 min, and its host may disconnect meanwhile (e.g. while in WhatsApp). In a started game, a disconnected player's seat is kept for 2 min; then the opponent is told they left.

**Reconnect matters on mobile.** When the host switches to WhatsApp to share the link, the browser often suspends the tab and the socket drops. The token is kept in `sessionStorage` (per tab), so a reload resumes the seat. The client retries with backoff and also resumes on `visibilitychange`.

**Room codes:** 4 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L), about 800k combinations. Codes are freed when the room closes.

**Share link:** `https://nascentsoftware.com/tictactwist/?room=K7Q2`. Opening it goes straight to the join confirmation.

## UI journey
Revised 2026-12-09 after user review; implemented in `index.html` + `online.js` (the mocked prototype page was removed).

**User decisions (2026-12-09):**
- The home screen shows only two choices: **vs Computer** and **Play a Friend**.
- **Pass & Play / Local 2-Player is hidden from the UI**, because online play covers human vs human. Keep its code in `game.js` (`gameMode = 'pvp'`); just don't render the button.
- No "Random" side. The host picks **X (first)** or **O (second + lifeline)**.
- Anyone in an online game (host or guest) sees an **online-only game screen**: no Game Mode, Play As or New Game controls. A `?room=` link skips the home screen entirely.

1. **Home — "How do you want to play?"**
   - **vs Computer:** opens today's game screen. Play As (X/O) and New Game stay there; the Game Mode row is removed.
   - **Play a Friend (online):** starts the server warm-up in the background.
2. **Play a Friend:** "Create a game" or "Join with a code". A small pill shows the server status: *Waking up the server…* → *Ready*.
3. **Create → Pick your side:** "Go first (X)" or "Go second (O + lifeline)".
4. **Invite:** shows the big code, then buttons for *Share on WhatsApp* (`https://wa.me/?text=…`), *Share…* (`navigator.share`, mobile) and *Copy link*, then "Waiting for your friend…".
5. **Join with code:** a 4-box code input, then *Join*. Errors: room not found, room full, expired.
6. **Opened a link (`?room=CODE`):** goes straight to "You're invited! You'll play <the other side>", then *Join game*. The guest's side is whatever the host didn't pick; the server tells the client which.
7. **In game (online-only screen):**
   - Header chip: room code and "You are X".
   - Status line: "Your turn" or "Waiting for friend…".
   - The lifeline button appears only for O.
   - Presence banner when the opponent drops ("Friend lost connection — waiting…").
   - Leave button.
8. **Game over:** result, then *Rematch* (sides swap) or *Home*.

## Local testing (two phones, Mac as server)
1. On the Mac, from the repo root, run each of these in its own terminal:
   - `python3 -m http.server 8790`
   - `node server/server.js` (first time only: `cd server && npm install`)
2. With both phones on the same Wi-Fi as the Mac, open `http://<Mac LAN IP>:8790/` (`ipconfig getifaddr en0`). The page finds the server at `ws://<same host>:8787/ws` automatically.
3. Phone A: Play a Friend → Create → share the link. Phone B opens the link.
- `?server=ws://host:port` overrides the server address; share links carry it along.
- Production: the page is `https://` (GitHub Pages), so it needs `wss://`. Container Apps ingress provides that. Set `PROD_SERVER_URL` in `online.js` when deployed.

## Verified (2026-12-11)
- `tools/test-online.js`, 13 tests, all pass: 400 fuzzed games (5,246 moves, 2,990 illegal attempts rejected, 365 lifelines) match an independent rule implementation exactly. Also checks wins with their line, stalemate draws, turn order, lifeline once, reconnect/resume, host dropping while waiting, the grace expiry, leave, rematch side swap, idle expiry and bad input.
- Browser, two tabs on the real UI, real clicks:
  - **Rules:** blocked cells are shown and refused on both sides, the lifeline is used and then shown as spent to both players, a draw by stalemate and a win with highlighted line show on both.
  - **Rematch:** accept, then sides swap.
  - **Recovery:** reloading mid-game resumes it; a server restart shows "game ended".
  - **Entry:** joining with a typed code works, including a wrong-code error, and Leave notifies the friend.
  - **Regression:** vs Computer is unchanged.

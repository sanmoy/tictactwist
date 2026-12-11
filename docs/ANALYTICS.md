# Analytics (Google Analytics 4)

Status (2026-12-12): **published** (live on nascentsoftware.com/tictactwist/). Own GA4 property created and custom dimensions/metrics **registered** (2026-12-12). Dashboard built (2026-12-12): see below.

## Setup
- Property: **"Tic Tac Twist"** (GA account nascentsoftware 362063361, property **569255835**). Web stream "Tic Tac Twist Web" (stream 16531256233, `https://nascentsoftware.com`), measurement ID **G-48VQECMGVK**. Settings: US, Los Angeles time, USD, Games, Small.
- One property per game (decision 2026-12-12): Zen Triangle keeps its own property (497513431, G-0FL4KNG3EN); Chinese checkers should get its own too. Don't reuse another game's measurement ID. Use the plain gtag.js snippet with the G- ID, not the GTM container GA offers during stream setup.
- `index.html` loads gtag.js **only on `nascentsoftware.com`**. On localhost or a LAN IP, `gtag()` just appends to `window.dataLayer` (nothing is sent), so local testing never pollutes the reports.
- `?analytics=debug`: on any host, logs each event to the console; on the live site it also sets `debug_mode`, so the browser shows up in GA Admin → DebugView.
- Code: the ANALYTICS section at the end of `game.js` (`track`, `trackGameStart`, `trackGameEnd`, `trackAbandoned`). Keep this file in sync with it.

## Collected automatically by GA (no code)
Country/city (from IP; GA does not store the IP), device category, OS, browser, screen size, language, new vs returning user, sessions, engagement time, page views, traffic source.

## Game events (all carry `game_name: "Tic Tac Twist"`)
A game "starts" on its first move, so page loads and setting changes are not counted as games.

| Event | When | Parameters |
|---|---|---|
| `game_start` | first move of a game | mode, difficulty, player_side, theme, first_move, games_played |
| `game_end` | a win or a stalemate | mode, difficulty, player_side, theme, result, end_reason, moves, player_moves, duration_sec, lifeline, first_move, games_played |
| `game_abandoned` | New Game / settings change mid-game, or leaving the page mid-game | mode, difficulty, player_side, theme, how, moves, player_moves, duration_sec, lifeline, games_played |
| `theme_change` | 🎨 pressed | theme (the new one) |
| `rules_view` | ★ or "Rules below" tapped | source (`star` / `link`) |

Parameter values:
- `mode`: `vs_computer` / `vs_human`. `difficulty`: `easy` / `medium` / `hard` / `none` (vs Human). `player_side`: `X` / `O` / `both` (vs Human).
- `result`: vs Computer `win` / `loss` / `draw` (from the player's side); vs Human `x_win` / `o_win` / `draw`.
- `end_reason`: `four_in_row` / `stalemate`. `how`: `new_game` / `page_closed` (sent with a beacon).
- `moves`: total moves in the game; `player_moves`: the human's moves (vs Computer), = moves (vs Human). `duration_sec`: first move to end.
- `lifeline`: `none` / `player` / `ai` / `o_player` (vs Human). `first_move`: opening cell 1–16, whoever played it.
- `games_played`: games started in this browser so far (localStorage `tt-games`; stays on the device).
- Settings are frozen at `game_start`, so an abandon caused by a settings change reports the old settings.

## Registered in GA (Tic Tac Twist property → Admin → Custom definitions), 2026-12-12
Custom definitions only apply to data received **after** they are registered, so register any new parameter before publishing it.
- `game_name` is still sent but not registered (the property only holds this game).
- Event-scoped dimensions (GA name → parameter): Game Mode → `mode`, Difficulty → `difficulty`, Player Side → `player_side`, Game Result → `result`, End Reason → `end_reason`, Lifeline Use → `lifeline`, Theme → `theme`, Abandon How → `how`, First Move → `first_move`.
- Custom metrics: Game Moves → `moves` (standard), Player Moves → `player_moves` (standard), Games Played → `games_played` (standard; use Max, not Sum), Game Duration → `duration_sec` (seconds).

## Dashboard
Data Studio report **"Tic Tac Twist - Player Dashboard"** (nascentsoftware Google account): https://datastudio.google.com/reporting/bc22fcb1-07d2-4cf5-9f47-8dfe5b237ac7
- Date picker defaults to the last 28 days including today. GA data shows up there a few hours to a day after play; use GA Realtime for live checks.
- Scorecards: Active users; Games started (event count, filter `game_start`); Avg time per player = User engagement / Active users; Avg game length = Game Duration / Event count and Avg moves per game = Game Moves / Event count (both filtered to `game_end`).
- Charts: active users per day; countries; Difficulty x Game Result games table (`game_end`); started / finished / abandoned counts (event name regex `game_(start|end|abandoned)`); new vs returning players with sessions per player.
- Report filters "Games started", "Games finished", "Game lifecycle events" are reusable when adding charts.

## Demographics (age, gender)
Not collectable by the game. GA can show age/gender/interests only with **Google Signals** on (Admin → Data collection), for signed-in Google users who allow ad personalisation. It needs a privacy-policy disclosure, and GA hides these rows when counts are small (thresholding), which at ~10 players a day means mostly no data; it can also hide rows in other reports. Not enabled.

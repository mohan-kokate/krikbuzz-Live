# Architecture

Krikbuzz Live is one Node.js process that runs the match simulator, the HTTP API, the WebSocket feed and the static client. Data is stored in SQLite. Redis is optional and only relays events between processes.

```
Browser (public/)
   |  HTTP /api/*          WebSocket /ws
   v                            ^
server.js --> src/api.js        | src/hub.js (ordered replay per socket)
   |              |             |
   |              v             |
   +--> tick --> src/store.js --+--> emit --> sockets (and Redis, if set)
          |          |
    src/cricket.js   SQLite (data/match.sqlite)
                     src/ai.js --> LLM provider (optional)
```

## Parts

| File | Responsibility |
| --- | --- |
| `server.js` | HTTP server, WebSocket upgrade, simulator timer, Redis, web push |
| `src/cricket.js` | Cricket rules, delivery simulation, prediction windows |
| `src/store.js` | Atomic writes, snapshots, settlement, leaderboard |
| `src/hub.js` | Replay and live delivery in sequence order |
| `src/api.js` | Routes, authentication, validation, rate limits |
| `src/ai.js` | Commentary, recap, questions, moderation |
| `drizzle/0001_match.sql` | Database schema |

## Life of a delivery

1. A timer calls `tick`. A new ball is due every 2.6 seconds.
2. `advance` produces the next state and delivery.
3. One transaction inserts the ball, updates the match only if `seq` is unchanged, and scores predictions when the over ends. A second writer with the same `seq` changes nothing.
4. After commit, the event is sent to sockets and published to Redis.
5. Model commentary runs afterwards. It updates the stored ball and is sent as a separate `commentary` event, so a slow provider never delays the score.

## Reconnects and ordering

Every delivery has a sequence number that never resets. A client connects with `since=<last seq>`. The server replays the missing balls in pages, sends `ready` with the current state, then live events. Events arriving during replay are queued behind it. A gap is filled from the database. Slow clients are closed and reconnect with their cursor.

## Predictions

The match row holds the only open over. A prediction is inserted by a single SQL statement that checks that window, and the primary key allows one pick per fan per over. Exact range scores 10, adjacent 3, opposite 0.

## AI and its limits

| Feature | Model's job | Guard | Without a model |
| --- | --- | --- | --- |
| Commentary | One sentence from a single delivery | Rejects digits, outcome words and long text | Scripted line |
| Questions | Pick which verified fact answers | Server writes the answer and every number | Pattern matching |
| Recap | Choose three fact keys | Only server-written sentences can appear | Fixed three facts |
| Moderation | Reply ALLOW or BLOCK | Word filter runs first. An unclear reply returns 503 | Word filter only |

The provider key stays on the server.

## Security

- Passwords are salted and hashed with PBKDF2-SHA256 (600,000 iterations).
- Session tokens are random. Only their SHA-256 hash is stored, and they expire after seven days.
- Signup always creates a fan. Admin is granted by a script on the server.
- Request size, chat rate, question rate and sign-in attempts are limited.
- Static files come from an allow list and carry a content security policy.

## Trade-offs and known limits

- SQLite keeps setup small but ties the database to one host.
- The simulator needs an always-running process, so short-lived serverless functions do not suit it.
- Sign-in limits are keyed on the connecting address. Behind a hosting proxy, many users may share one limit.
- All deliveries are kept. There is no deletion policy.
- The demo has one simulated match and has not been tested at large scale.

At much larger scale: separate WebSocket servers, a replicated database, one elected simulator per match, and shared rate limiting.

## AI usage log

_To be completed before submission._

| Tool | Used for | What I checked or changed |
| --- | --- | --- |
| Claude | Drafted ARCHITECTURE.md from the code | [what you checked or edited] |
| Claude | Compared hosting options for deployment | [e.g. deployed on Railway and tested the live link] |
| [tool that helped write the code] | [e.g. server, UI, tests] | [e.g. ran the app and tests, fixed ...] |
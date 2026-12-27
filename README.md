Krikbuzz Live

A phone-first T20 match centre with a synthetic India vs Australia fixture at Wankhede. The fixture, player performances and all commentary are simulated. Match ID is always demo.

Live demo

https://krikbuzz-live-production-a735a755.up.railway.app

Test login
Email	Password
mohan01@gmail.com	12345678

This is a fan account. No admin account is published.

Feature status
Feature	Status on the live site
Live score and commentary	Working
Signup and sign in	Working
Over predictions	Picks lock. Scoring is covered by automated tests
Fan chat	Working, with the built-in word filter
Ask the match	Working in scorebook mode
LLM commentary, recap and moderation	In the code, not enabled: no model key is set
Background web push	In the code, not configured
Voice input and offline reload	Not tested on devices
Admin simulate	Covered by automated tests
Run on Windows, macOS or Linux

Install Node.js 24 and npm. Open a terminal in this folder, next to package.json.

bash
npm ci
npm start

Visit http://localhost:3000. The first visit creates the SQLite database in data/match.sqlite. The simulator advances every 2.6 seconds, including when nobody is watching. Without model settings, the first game starts with 43 simulated deliveries to make the scoreboard useful immediately. Later games start from ball one. Set WARM_BALLS=0 to start a fresh database from zero. With a provider enabled, new databases start at zero so every live delivery goes through the model pipeline.

Create an account through Sign in → New here? Create an account. Open a second browser profile to test with another fan. Pick a range and lock it. The first delivery of the selected over closes the window, including a wide. The leaderboard refreshes after the over. Try the scoreboard tabs, filters, fan chat and the question prompts. The bell enables wicket alerts.

For admin access, first create a normal account. Run this command against the same local database, substituting the registered email. Sign in again to see the admin control in the account menu.

bash
npm run admin -- fan@example.com

No default admin or secret is shipped. Public registration always assigns fan, even if the request body contains a role. The API reads the current role from the database on each request. Passwords use a unique random salt and PBKDF2-SHA256 (600,000 iterations on Node). A random 256-bit opaque token is returned once and only its SHA-256 digest is stored. Sessions expire in seven days and logout revokes the current token. The browser keeps it in session storage. Protect production traffic with HTTPS.

Model configuration

The base install is a scorebook fallback. It generates immediate lines from the simulator, looks up supported statistics and applies a basic abuse filter. These features alone do not exercise an LLM. To evaluate the model path, use either option below.

Local model using Docker
bash
docker compose -f compose.yaml -f compose.ai.yaml up --build

This starts Redis, the API and Ollama, and downloads qwen2.5:1.5b on the first run. Give the model time to load. Use a machine fast enough for the timeouts, or use a hosted model. To start only the app and Redis, run docker compose up --build. Use docker compose exec api node scripts/admin.js fan@example.com for role promotion inside Docker. The compose files use a persistent volume.

Hosted chat completions

Copy .env.example to .env. Set LLM_URL to a full OpenAI-compatible chat completions URL, LLM_MODEL to a model available to you and LLM_KEY to its server-side key. Restart the server. A local compatible endpoint can instead use LLM_LOCAL=1 with no key. Keep .env out of version control. A hosted provider receives simulated ball facts, match questions, selected statistics and chat text for moderation. A running simulator can make about 33,000 commentary calls a day, so check costs before enabling a metered provider. Use an isolated demo account and set spend limits.

When connected, the Ask panel reports “Model assisted”. It reflects the configuration, not a provider health check. Verify inference by observing a commentary event or a source: "model" line in REST history. If requests fail, time out or give an invalid answer, the immediate scorebook line stays. A moderation outage returns 503 so unreviewed chat cannot be posted with a provider configured.

Contract

Use JSON and Authorization: Bearer <token> for protected endpoints. Public match reads and questions work without a login. Over numbers and innings are one-based. The display label 7.1 is the first legal delivery of over 8. Sequence numbers count every delivery, including extras. The first sequence number is 1. A match restart increments round and never resets seq.

Method and path	Request and result
GET /api/health	Returns exactly {"status":"ok"}
POST /api/auth/signup	Send email, password of 8–128 characters, name. Returns token and user
POST /api/auth/login	Send email and password. Returns token and user
POST /api/auth/logout	Revokes this session
GET /api/auth/me	Returns the signed-in user
GET /api/matches	Returns matches with id, state, seq and next prediction window
GET /api/matches/demo/balls?since=0	Returns balls with seq greater than since, in ascending order through the request watermark
GET /api/matches/demo/snapshot	Returns the current scorecard, round deliveries, next, chat, leaderboard, highlights and the signed-in fan's picks
WS /ws?matchId=demo&since=0	Ordered ball events, then ready with the current state, then live updates
POST /api/matches/demo/predictions	Send innings, over, bucket and optional round from the current snapshot. Login required. Returns 201 or 409 on duplicate or lock
GET /api/matches/demo/predictions	Returns the signed-in fan’s picks for this round
GET /api/matches/demo/leaderboard	Returns the top 100 with points, correct and played
POST /api/matches/demo/chat	Send text, 1–300 characters. Requires login. Blocked messages return 422. The sixth accepted attempt in a rolling ten seconds returns 429
GET /api/matches/demo/chat	Latest 60 messages in chronological order
POST /api/matches/demo/ask	Send question. Returns answer and the sequence it describes
POST /api/matches/demo/simulate	Admin only. Adds one extra delivery. Anonymous callers receive 401 and fans 403
POST /api/matches/demo/alerts	Register or remove a browser subscription when VAPID is configured

Use the next object returned by the server when placing a prediction. An example for the second over of innings one is {"innings":1,"over":2,"bucket":"6-10"}. The ranges are exactly 0-5, 6-10, 11+. A fan has one row per round, innings and over. Correct, adjacent and opposite guesses receive 10, 3 and 0. Extras count. A shortened over at the end of an innings counts. A prediction for an over never played earns nothing. The leaderboard starts over with the next game. Earlier predictions and deliveries remain in storage.

Walkthrough

How does a reconnecting fan get every ball? The live match head, new immutable delivery facts and any over settlement commit in one transaction. The hub emits only after commit. Each socket is registered before the hub reads the head. It replays the interval (since, head] in ordered pages, queues new events behind the replay, and skips sequences already delivered. A gap triggers a database backfill. Slow receivers with excessive backpressure reconnect with their last cursor. Redis is only the notification channel. Persisted SQLite rows are authoritative. Chat, leaderboard, summary and commentary messages have separate types. Clients also refresh the snapshot to reconcile asynchronous updates. The client uses HTTP snapshots when the WebSocket transport cannot connect.

How do you prevent invented statistics? The simulator records batters, bowling figures, extras, dismissals, shot descriptions and legal deliveries. The server derives a dictionary of supported answers from one committed state and its deliveries. The model can return a key. The server alone supplies the response string and numbers. Unsupported questions get an explicit refusal, and prompt instructions and unsupported scopes are screened out. Natural-language intent detection can still misclassify a question. Each commentary call gets only the current delivery. The server rejects malformed output and apparent statistics and appends the actual outcome. A delayed model response goes into the original row and generates a separate patch, so the live ball never waits. Highlights are three verified sentences selected from a finite fact list. Hostile chat is checked before storage and broadcast.

What breaks first at 100,000 fans? A single Node process will encounter socket, serialization, memory and bandwidth pressure. At 3 KB per live event, 100,000 clients imply roughly 300 MB of outbound data for one ball. Reconnect storms and per-viewer snapshot reads can dominate SQL load. Benchmark with real networks and watch send-queue depth, event-loop lag, p99 commit-to-receipt and replay backlog. Use dedicated WebSocket nodes, serialize once per match, split subscribers across nodes, cache recent event pages and the shared snapshot, and isolate user-specific fields. Move durable writes to a replicated database, use an elected simulator per match, partition by match and time, add a transactional outbox and shared rate limiting, and shed slow consumers to cursor replay. Bound AI concurrency and cost. This demo does not claim 100,000-client capacity.

Test and deploy
bash
npm test
npm run load
npm run load -- https://your-websocket-host.example

The first command uses isolated databases and controlled model responses. The load tool starts an isolated local server by default, opens 50 actual WebSockets, checks six consecutive live deliveries per client, then disconnects one client for three balls and verifies its recovery through the next live ball. Remote timings require synchronized clocks. Use the remote command only on your own running server. Allow about 30 seconds for the test.

For two processes on the same Docker host use docker compose --profile scale up --build. Ports 3000 and 3001 share one local database volume and Redis. Only the first process runs the periodic simulator. To check the bridge independently, run node test/redis.js with a local Redis server listening on 6379 or REDIS_URL set in your shell. Its isolated channel and temporary database keep the real game untouched. This setup uses same-host SQLite file locks and is not a multi-host database.

For the evaluation link, deploy the Dockerfile on an always-on host supporting WebSocket upgrade at /ws, attach durable storage at /app/data, set PORT and secrets, disable response buffering at the reverse proxy and use HTTPS. Do not use ephemeral storage. Set the health path to /api/health. Keep the app running between requests. Consider backup, retention, production identity verification and spam protection before a public launch. The demo keeps every ball and has no automatic deletion policy.

Bonus features. The service worker caches the app shell. Only public match facts go into the offline snapshot. Open once online, then disconnect and reload to view the saved score. The microphone appears when the browser supports speech recognition, which may use the browser vendor’s service. Without VAPID, the bell offers local notifications while the page is open. For background Web Push, run npx web-push generate-vapid-keys and configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT. Restart and subscribe using the bell on HTTPS or localhost. The local model, Web Push, voice and offline reload depend on the runtime and device.

Code map
Location	Purpose
server.js	Node HTTP server, simulator timer, WebSocket hub, Redis and push
src/cricket.js	Cricket rules, over windows and simulation
src/store.js and drizzle/0001_match.sql	Atomic writes, snapshots and persistence
src/api.js and src/ai.js	Auth, contract routes, moderation, commentary and questions
src/hub.js	Ordered socket replay
public/	Responsive JavaScript client, service worker and icons
test/	Contract, cricket, restart, load and two-instance checks
notices/	Inter and Lucide licence notices

The stadium backdrop is generated artwork. Team names and player names identify a fictional match and do not imply endorsement.

Optional checks

After setting up a real provider in .env, run npm run test:model to exercise actual generation, moderation and answer routing. This opt-in test sends synthetic text to the configured provider and may use a paid quota. The default test suite never calls an external model.

See VERIFICATION.md for measured results and limits.

AI usage log
Tool	Used for	What I checked or changed
ChatGPT	Building the project	Tested signup, chat, predictions and match questions on the live site
Claude	Drafting ARCHITECTURE.md and parts of the README from the code, running the automated tests, deployment guidance
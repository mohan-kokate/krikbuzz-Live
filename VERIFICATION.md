# Verification · 26 December 2026

## What was measured

| Check | Result |
| --- | --- |
| Fresh Node.js 24 install with npm ci | Passed |
| Automated unit and HTTP/WebSocket contract suite | 16 passed, 0 failed |
| Local load, 50 sockets and 6 live balls | 300/300 delivered, p95 13 ms, maximum 14 ms, longest interval 2,650 ms |
| Local reconnect | Three missing balls replayed and the next live ball matched the connected reference |
| Two independent Node listeners sharing one file and Redis | Cross-node chat and delivery succeeded. A concurrent tick committed once |
| Private hosted WebSocket test with platform access | 50 sockets received all 300 expected live events in sequence, p95 268 ms, maximum 311 ms |
| Hosted reconnect | Disconnected at 67, replayed 68–74, received 75 live. Every score matched the reference. Largest delivery interval was 2,350 ms |
| Hosted HTTP | Health, score snapshot, REST replay and top-scorer question returned HTTP 200 |
| Browser inspection | Checked the local desktop preview and 320, 390 and 500 pixel phone frames. Checked the scorebook question flow |
| AI validation | Controlled model responses exercised accepted output, invented numbers, moderation, malformed responses and a delayed commentary response |

Latency is client receipt time minus the server delivery timestamp in milliseconds, including database work and network transit. The timestamps assume aligned clocks. Each load result represents one short sample. Repeat tests from the intended evaluation region. No uptime or latency guarantee is implied. The initial hosted poll implementation missed the target for 83 of 300 receipts. The optimized version wakes at the delivery deadline and reuses already committed results. The reported hosted run used sequences 58–63. A later browser-only update separated the WebSocket cursor from HTTP refreshes.

## How to demonstrate

1. Start the app, sign up, select a bucket, then lock the pick. Verify the saved over under Predictions. Check the leaderboard after its sixth legal delivery.
2. Open two browser profiles. Post a chat message and check it appears in both. Send “you idiot” to see the moderation error. Verify that the sixth accepted attempt within 10 seconds is refused.
3. Follow the feed, filter to boundaries or wickets, and compare Scorecard with Overs. Disconnect the network, reload after the service worker has cached the page, then reconnect. Confirm the score catches up.
4. Ask “Who is the top scorer?” and compare with the scorecard. In a chase the answer considers both innings unless a team is specified. Ask “Who will win tomorrow?” to see a refusal.
5. Run npm test and npm run load. For a two-instance demonstration start the scale profile and open ports 3000 and 3001 separately.

## Scope and limitations

The supplied Node.js distribution runs a continuous simulator independent of visitors. The private hosted preview uses the same cricket logic with a D1 database and an edge adapter. It advances on open streams and requests, and can pause when idle. It has an outer platform sign-in. Anonymous external grading requires a deployment of the Node distribution to an always-on host with public HTTP and WebSocket access.

No real model key was configured for the hosted preview. It uses recorded facts, deterministic descriptions and a local abuse filter. Real-provider generation, contextual moderation and model-selected highlights need the configuration in README.md. The default tests use a mock provider. Docker Compose files were parsed but the Docker and Ollama stack was not started. Redis was tested with a real local Redis 6.2 server. Microphone recognition, background Web Push and an actual offline browser reload were not device-tested. The service worker files and cache assets were verified over HTTP. No test simulated 100,000 fans.

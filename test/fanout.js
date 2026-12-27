import { WebSocket } from "ws"
import assert from "node:assert/strict"
import { start } from "../server.js"
import { setTimeout as delay } from "node:timers/promises"
const local = process.argv[2] ? null : await start({ DB_PATH: ":memory:", PORT: "0", HOST: "127.0.0.1" })
const base = (process.argv[2] || local.base).replace(/\/$/, "")
const clients = 50,
  count = 6
const sockets = []
async function until(check, limit = 25000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > limit) throw Error("Timed out waiting for pushes")
    await delay(15)
  }
}
const records = Array.from({ length: clients }, () => [])
function connect(i, since) {
  const socket = (sockets[i] = new WebSocket(base.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + since))
  socket.on("message", (raw) => {
    const at = Date.now(),
      event = JSON.parse(raw)
    if (event.type === "ball") records[i].push({ seq: event.seq, at: event.at, lag: at - event.at })
    if (event.type === "ready") socket.synced = true
  })
  socket.on("error", (e) => {
    console.error(e.message)
  })
}
try {
  const initial = await fetch(base + "/api/matches")
    .then((r) => r.json())
    .then((r) => r.matches[0].seq)
  for (let i = 0; i < clients; i++) connect(i, initial)
  await until(() => sockets.every((s) => s.synced))
  const low = Math.max(initial, ...records.map((r) => r.at(-1)?.seq || 0))
  await until(() => records.every((r) => r.at(-1)?.seq >= low + count))
  for (const arr of records)
    assert.deepEqual(
      arr.map((b) => b.seq),
      Array.from({ length: arr.length }, (_, i) => initial + i + 1),
    )
  const live = records.flatMap((arr) => arr.filter((b) => b.seq > low && b.seq <= low + count))
  const times = live.map((b) => b.lag).sort((a, b) => a - b)
  const first = live.slice(0, count),
    gaps = first.slice(1).map((b, i) => b.at - first[i].at)
  assert.equal(live.length, count * clients)
  console.log({
    clients,
    balls: count,
    received: times.length,
    minMs: times[0],
    p95Ms: times[Math.ceil(0.95 * times.length) - 1],
    maxMs: times.at(-1),
    maxIntervalMs: Math.max(...gaps),
  })
  assert(
    times.at(-1) < 1000 && times[0] >= 0,
    "Check delivery latency and server/client clock synchronization",
  )
  assert(Math.max(...gaps) <= 3000)
  sockets[0].terminate()
  const cursor = records[0].at(-1).seq
  await until(() => records[1].at(-1).seq >= cursor + 3)
  connect(0, cursor)
  await until(() => records[0].at(-1).seq >= cursor + 4)
  assert.deepEqual(
    records[0].map((b) => b.seq),
    records[1].map((b) => b.seq),
  )
  console.log("Reconnected after 3 missed balls, replay and next live ball in order.")
} finally {
  for (const ws of sockets) ws?.terminate()
  await local?.close()
}

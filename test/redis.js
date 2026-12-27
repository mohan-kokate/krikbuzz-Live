import { mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import assert from "node:assert/strict"
import WebSocket from "ws"
import { start } from "../server.js"
import { tick } from "../src/store.js"
import { setTimeout as delay } from "node:timers/promises"
const dir = mkdtempSync(join(tmpdir(), "krik-two-"))
const opts = {
  REDIS_URL: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  REDIS_CHANNEL: crypto.randomUUID(),
  DB_PATH: join(dir, "demo.sqlite"),
  HOST: "127.0.0.1",
  PORT: "0",
  SIMULATOR: "off",
  WARM_BALLS: "0",
}
const a = await start(opts),
  b = await start(opts)
const ws = new WebSocket(b.base.replace("http", "ws") + "/ws?matchId=demo&since=0")
const received = []
ws.on("message", (e) => received.push(JSON.parse(e)))
async function wait(type) {
  for (let n = 0; n < 200; n++) {
    const found = received.find((e) => e.type === type)
    if (found) return found
    await delay(10)
  }
  throw Error("missing " + type)
}
try {
  await wait("ready")
  a.ctx.emit({ type: "chat", message: { text: "Redis test" } })
  assert.equal((await wait("chat")).message.text, "Redis test")
  await Promise.all([tick(a.ctx, { force: true, forced: "6" }), tick(b.ctx, { force: true, forced: "6" })])
  assert.equal((await wait("ball")).score.runs, 6)
  await delay(500)
  assert.equal(received.filter((e) => e.type === "ball").length, 1)
  await tick(a.ctx, { force: true, forced: "4" })
  await delay(300)
  assert.deepEqual(
    received.filter((e) => e.type === "ball").map((b) => b.seq),
    [1, 2],
  )
  console.log("Two nodes, Redis pub/sub, SQL race, chat and duplicate-free ball fan-out passed.")
} finally {
  ws.terminate()
  await Promise.all([a.close(), b.close()])
  rmSync(dir, { recursive: true, force: true })
}

import { test } from "node:test"
import assert from "node:assert/strict"
import { start } from "../server.js"
import { tick, snapshot } from "../src/store.js"
test("two T20 innings, three highlights per innings and next round replay via REST", async (t) => {
  const app = await start({
    HOST: "127.0.0.1",
    PORT: "0",
    DB_PATH: ":memory:",
    WARM_BALLS: "0",
    SIMULATOR: "off",
  })
  t.after(() => app.close())
  for (let i = 0; i < 240; i++) await tick(app.ctx, { force: true, forced: "1" })
  const recap = await snapshot(app.ctx)
  assert.equal(recap.state.runs, 120)
  assert.equal(recap.state.first.runs, 120)
  assert.equal(recap.notes.length, 2)
  assert(recap.notes.every((n) => n.highlights.length === 3))
  for (let i = 0; i < 80; i++) await tick(app.ctx, { force: true, forced: "2" })
  const response = await (await fetch(app.base + "/api/matches/demo/balls?since=0")).json()
  assert.deepEqual(
    response.balls.map((b) => b.seq),
    Array.from({ length: 320 }, (_, i) => i + 1),
  )
  assert.equal(response.balls[240].round, 2)
  assert.equal(response.balls[240].score.runs, 2)
  assert.equal((await snapshot(app.ctx)).balls.length, 80)
})
test("offline shell and all listed assets are served", async (t) => {
  const app = await start({ HOST: "127.0.0.1", PORT: "0", DB_PATH: ":memory:", SIMULATOR: "off" })
  t.after(() => app.close())
  const { mime } = await import("../src/static.js")
  for (const [path, type] of Object.entries(mime)) {
    const r = await fetch(app.base + path)
    assert.equal(r.headers.get("content-type"), type)
    assert((await r.arrayBuffer()).byteLength > 0)
  }
  assert.equal((await fetch(app.base + "/.env")).status, 404)
  assert.equal((await fetch(app.base + "/server.js")).status, 404)
})

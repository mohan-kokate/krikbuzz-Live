import { test } from "node:test"
import assert from "node:assert/strict"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { mkdtempSync, rmSync } from "node:fs"
import { WebSocket } from "ws"
import { start } from "../server.js"
import { tick, current, history } from "../src/store.js"

const config = { DB_PATH: ":memory:", PORT: "0", HOST: "127.0.0.1", SIMULATOR: "off", WARM_BALLS: "0" }
const account = { name: "Fan", email: "fan@example.test", password: "Strong Pass1!", role: "admin" }
const request = (app) => async (path, body, token) => {
  const res = await fetch(
    app.base +
      "/api/" +
      (path.includes("/") || path === "health" || path === "matches" ? path : "matches/demo/" + path),
    {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: JSON.stringify(body),
    },
  )
  return { status: res.status, ...(await res.json()), http: res.status }
}
async function fixture(t) {
  const app = await start(config)
  t.after(() => app.close())
  const call = request(app),
    auth = await call("auth/signup", account)
  assert(auth.token, auth.error)
  return { app, call, token: auth.token, user: auth.user }
}
function listen(app, since = 0) {
  const ws = new WebSocket(app.base.replace("http", "ws") + "/ws?matchId=demo&since=" + since)
  const events = []
  ws.on("message", (m) => events.push(JSON.parse(m)))
  async function wait(fn) {
    for (let tries = 0; tries < 250; tries++) {
      const e = events.find(fn)
      if (e) return e
      await new Promise((r) => setTimeout(r, 10))
    }
    throw Error("Missing WebSocket event")
  }
  return { ws, events, wait }
}
test("health, roles, login, admin simulation, logout, unknown match", async (t) => {
  const { app, call, user, token } = await fixture(t)
  assert.equal(user.role, "fan")
  assert(!user.digest)
  assert.deepEqual(await (await fetch(app.base + "/api/health")).json(), { status: "ok" })
  assert.equal((await call("auth/signup", account)).http, 409)
  assert.equal((await call("auth/login", { ...account, password: "bad password" })).http, 401)
  assert.equal((await call("auth/login", account)).user.id, user.id)
  assert.equal((await call("simulate", {})).http, 401)
  assert.equal((await call("simulate", {}, token)).http, 403)
  await app.db.change("UPDATE users SET role='admin' WHERE id=?", user.id)
  assert.equal((await call("simulate", {}, token)).seq, 1)
  assert.equal((await call("auth/logout", {}, token)).http, 200)
  assert.equal((await call("simulate", {}, token)).http, 401)
  assert.equal((await call("matches/not-real/balls")).http, 404)
  assert.equal((await call("matches/demo/balls?since=-1")).http, 400)
})
test("one prediction even in parallel, first wide locks, scoring including adjacent and far bucket", async (t) => {
  const { app, call, token } = await fixture(t)
  const post = (token, bucket) => call("predictions", { innings: 1, over: 1, bucket }, token)
  const users = [
    token,
    ...(await Promise.all(
      [2, 3, 4].map(
        async (i) =>
          (await call("auth/signup", { ...account, name: "Fan " + i, email: i + account.email })).token,
      ),
    )),
  ]
  assert.equal((await post(token, "wrong")).http, 400)
  const attempts = await Promise.all(Array.from({ length: 8 }, () => post(token, "0-5")))
  assert.equal(attempts.filter((a) => a.http === 201).length, 1)
  assert.equal(attempts.filter((a) => a.http === 409).length, 7)
  await post(users[1], "6-10")
  await post(users[2], "11+")
  const stream = listen(app)
  await stream.wait((e) => e.type === "ready")
  await tick(app.ctx, { force: true, forced: "Wd" })
  assert.equal((await post(users[3], "0-5")).http, 409)
  for (let i = 0; i < 6; i++) await tick(app.ctx, { force: true, forced: "0" })
  assert.deepEqual(
    (await stream.wait((e) => e.type === "leaderboard")).leaderboard.map((r) => r.points),
    [10, 3, 0],
  )
  assert.deepEqual(
    (await call("leaderboard")).leaderboard.map((r) => r.points),
    [10, 3, 0],
  )
  assert.equal((await call("predictions", undefined, token)).predictions[0].actual, 1)
  stream.ws.terminate()
})
test("concurrent chat cap, moderation, two real sockets and history", async (t) => {
  const { app, call, token } = await fixture(t)
  const a = listen(app),
    b = listen(app)
  for (const s of [a, b]) await s.wait((e) => e.type === "ready")
  assert.equal((await call("chat", { text: "Hello!" })).http, 401)
  assert.equal((await call("chat", { text: "you idiot" }, token)).http, 422)
  const sends = await Promise.all(
    Array.from({ length: 9 }, (_, i) => call("chat", { text: "Good shot " + i }, token)),
  )
  assert.equal(sends.filter((m) => m.http === 201).length, 5)
  assert.equal(sends.filter((m) => m.http === 429).length, 4)
  for (const s of [a, b]) {
    await s.wait((e) => e.type === "chat" && e.message.id === 5)
    assert.equal(s.events.filter((e) => e.type === "chat").length, 5)
    s.ws.terminate()
  }
  assert.equal((await call("chat")).messages.length, 5)
  await app.db.change("UPDATE chat SET at=at-10001")
  assert.equal((await call("chat", { text: "Next over!" }, token)).http, 201)
})
test("REST and socket replay, no duplicates from racing writers, answers and snapshot", async (t) => {
  const { app, call } = await fixture(t)
  await Promise.all(Array.from({ length: 8 }, () => tick(app.ctx, { force: true, forced: "4" })))
  assert.equal((await current(app.db)).seq, 1)
  for (let i = 0; i < 5; i++) await tick(app.ctx, { force: true, forced: "0" })
  const stream = listen(app, 2)
  await stream.wait((e) => e.type === "ready")
  await tick(app.ctx, { force: true, forced: "2" })
  await stream.wait((e) => e.seq === 7)
  const rows = (await call("matches/demo/balls?since=2")).balls
  assert.deepEqual(
    rows.map((b) => b.seq),
    [3, 4, 5, 6, 7],
  )
  assert.deepEqual(
    stream.events.filter((b) => b.type === "ball").map((b) => b.seq),
    rows.map((b) => b.seq),
  )
  assert(rows.every((r) => r.commentary && r.score))
  assert.equal((await call("snapshot")).state.runs, 6)
  assert.equal((await call("matches")).matches[0].id, "demo")
  assert.match((await call("ask", { question: "Who is the top scorer?" })).answer, /Rohit Sharma/)
  stream.ws.terminate()
})
test("database and sequence survive a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "krikbuzz-")),
    opts = { ...config, DB_PATH: join(dir, "demo.sqlite") }
  let app = await start(opts)
  try {
    const call = request(app),
      { token } = await call("auth/signup", account)
    await call("chat", { text: "Testing persistence" }, token)
    await call("predictions", { innings: 1, over: 1, bucket: "11+" }, token)
    await tick(app.ctx, { force: true, forced: "6" })
    await app.close()
    app = await start(opts)
    const r = await request(app)("snapshot", undefined, token)
    assert.equal(r.state.runs, 6)
    assert.equal(r.picks.length, 1)
    assert.equal(r.chat[0].text, "Testing persistence")
    await tick(app.ctx, { force: true, forced: "2" })
    assert.equal((await history(app.db, 1))[0].seq, 2)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
test("slow model result arrives after score commit", async (t) => {
  const { app } = await fixture(t)
  let finish
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const out = []
  await tick(
    {
      ...app.ctx,
      env: { LLM_LOCAL: "1", LLM_MODEL: "stub", LLM_URL: "http://mock" },
      emit: (e) => out.push(e),
    },
    { force: true, forced: "4" },
  )
  assert.equal(out[0].type, "ball")
  assert.equal(out.length, 1)
  finish(Response.json({ choices: [{ message: { content: "Pierces the covers" } }] }))
  await new Promise((r) => setImmediate(r))
  assert.equal(out[1].type, "commentary")
  assert.match((await history(app.db, 0))[0].commentary, /Pierces/)
})

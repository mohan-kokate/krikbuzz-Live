import { buckets, nextWindow, teams } from "./cricket.js"
import { ask, moderate, abusive } from "./ai.js"
import { current, history, board, messages, mine, roundBalls, tick, snapshot } from "./store.js"

const utf = new TextEncoder()
const hex = (bytes) => Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join("")
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)))
const hash = async (raw) => hex(await crypto.subtle.digest("SHA-256", utf.encode(raw)))
async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", utf.encode(password), "PBKDF2", false, ["deriveBits"])
  return hex(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: utf.encode(salt), iterations, hash: "SHA-256" },
      key,
      256,
    ),
  )
}
function same(a, b) {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
const reply = (obj, status = 200) =>
  Response.json(obj, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  })
function check(cond, status, message) {
  if (!cond) throw Object.assign(Error(message), { status })
}
const clean = (x) => (typeof x === "string" ? x.trim().normalize("NFC") : "")
export function cursor(s) {
  return /^(?:0|[1-9]\d*)$/.test(s) && Number.isSafeInteger(+s) ? +s : null
}
async function limit(db, key, max, ms) {
  const now = Date.now()
  const row = await db.get(
    `INSERT INTO limits VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET
    attempts=CASE WHEN until_ms<=? THEN 1 ELSE attempts+1 END,
    until_ms=CASE WHEN until_ms<=? THEN excluded.until_ms ELSE until_ms END RETURNING attempts`,
    key,
    now + ms,
    now,
    now,
  )
  check(row.attempts <= max, 429, "Too many requests. Please wait and try again.")
}
async function identity(db, req) {
  const token = req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
  if (!token) return null
  return db.get(
    `SELECT u.id,u.name,u.role,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?`,
    await hash(token),
    Date.now(),
  )
}
async function auth(ctx, form, signup) {
  const { db } = ctx
  await limit(db, "auth:" + ctx.ip, 50, 60000)
  const email = clean(form.email).toLowerCase(),
    name = clean(form.name),
    pass = form.password
  check(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, "Enter a valid email address.")
  check(
    typeof pass === "string" && pass.length >= 8 && pass.length <= 128,
    400,
    "Use a password with 8–128 characters.",
  )
  const cost = ctx.worker ? 100000 : 600000
  if (signup) {
    check(
      name.length >= 1 && name.length <= 40 && !/[\p{Cc}<>]/u.test(name) && !abusive(name),
      400,
      "Use a valid display name (1–40 characters).",
    )
    const salt = random(),
      digest = await derive(pass, salt, cost)
    const added = await db.change(
      "INSERT OR IGNORE INTO users(id,name,email,salt,digest,cost) VALUES(?,?,?,?,?,?)",
      crypto.randomUUID(),
      name,
      email,
      salt,
      digest,
      cost,
    )
    check(added, 409, "That email already has an account. Sign in instead.")
  }
  const row = await db.get("SELECT * FROM users WHERE email=?", email)
  if (!signup) {
    const test = await derive(pass, row?.salt ?? random(), row?.cost ?? cost)
    check(row && same(test, row.digest), 401, "Incorrect email or password.")
  }
  const { id, role } = row,
    token = random()
  await db.change("INSERT INTO sessions VALUES(?,?,?)", await hash(token), id, Date.now() + 604800000)
  return reply({ token, user: { id, name: row.name, email, role } })
}
export async function api(req, ctx) {
  try {
    const { pathname: p, searchParams: q } = new URL(req.url),
      { db, emit, env } = ctx
    const get = req.method === "GET"
    check(get || req.method === "POST", 405, "Use GET or POST.")
    if (get && p === "/api/health") return reply({ status: "ok" })
    let form = {}
    if (!get) {
      check(Number(req.headers.get("content-length") || 0) <= 8192, 413, "Request is too large.")
      const body = await req.text()
      check(body.length <= 8192, 413, "Request is too large.")
      try {
        form = JSON.parse(body || "{}")
      } catch {
        check(false, 400, "Invalid JSON.")
      }
      check(form && typeof form === "object" && !Array.isArray(form), 400, "Send a JSON object.")
      if (p === "/api/auth/signup" || p === "/api/auth/login")
        return await auth(ctx, form, p.endsWith("signup"))
    }
    if (ctx.worker) await tick(ctx)
    if (get && p === "/api/matches") {
      const h = await current(db)
      return reply({
        matches: [
          {
            id: "demo",
            status: "live",
            format: "T20",
            teams: teams.map((t) => t.name),
            ...h,
            next: nextWindow(h.state),
          },
        ],
      })
    }
    const user = await identity(db, req)
    if (!get && p === "/api/auth/logout") {
      if (user)
        await db.change(
          "DELETE FROM sessions WHERE hash=?",
          await hash(req.headers.get("authorization").slice(7)),
        )
      return reply({ ok: true })
    }
    if (get && p === "/api/auth/me") {
      check(user, 401, "Sign in again.")
      return reply({ user })
    }
    const route = p.match(/^\/api\/matches\/demo\/([a-z]+)$/)?.[1]
    check(route, 404, "Match or endpoint not found.")
    if (get && route === "balls") {
      let since = cursor(q.get("since") ?? "0")
      check(since !== null, 400, "since must be a non-negative integer.")
      const { seq } = await current(db)
      return new Response(
        new ReadableStream({
          async start(out) {
            out.enqueue(utf.encode('{"balls":['))
            let first = true
            while (since < seq) {
              const rows = await history(db, since, 300, seq)
              if (!rows.length) break
              out.enqueue(utf.encode((first ? "" : ",") + JSON.stringify(rows).slice(1, -1)))
              since = rows.at(-1).seq
              first = false
            }
            out.enqueue(utf.encode("]}"))
            out.close()
          },
        }),
        { headers: { "content-type": "application/json", "cache-control": "no-store" } },
      )
    }
    if (get && route === "snapshot") return reply(await snapshot(ctx, user))
    const h = await current(db),
      round = h.state.round
    if (get && route === "chat") return reply({ messages: await messages(db) })
    if (get && route === "leaderboard") return reply({ leaderboard: await board(db, round), round })
    if (!get && route === "ask") {
      const question = clean(form.question)
      check(question && question.length <= 240, 400, "Ask a question of up to 240 characters.")
      await limit(db, "ask:" + (user?.id || ctx.ip), 20, 60000)
      return reply({ answer: await ask(env, question, h.state, await roundBalls(db, h)), seq: h.seq })
    }
    check(user, 401, "Sign in to continue.")
    if (get && route === "predictions") return reply({ predictions: await mine(db, user.id, round) })
    if (!get && route === "simulate") {
      check(user.role === "admin", 403, "Only an admin can simulate a ball.")
      const head = await tick(ctx, { force: true })
      return reply({ seq: head.seq, ball: (await history(db, head.seq - 1, 1))[0] })
    }
    if (!get && route === "predictions") {
      const { innings, over, bucket } = form
      check(
        [1, 2].includes(innings) &&
          Number.isInteger(over) &&
          over >= 1 &&
          over <= 20 &&
          buckets.includes(bucket),
        400,
        "Choose an innings, over (1–20) and a valid bucket.",
      )
      // This single SQL statement tests the live window AND the unique key at commit time.
      const added = await db.change(
        `INSERT OR IGNORE INTO predictions(match_id,round,innings,over_no,user_id,bucket)
      SELECT id,round,?,?,?,? FROM matches WHERE id='demo' AND round=? AND prediction_innings=? AND prediction_over=?`,
        innings,
        over,
        user.id,
        bucket,
        form.round ?? round,
        innings,
        over,
      )
      check(added, 409, "Prediction already placed or the over is locked. Check the next open over.")
      return reply({ innings, over, bucket, round, points: null }, 201)
    }
    if (!get && route === "chat") {
      const text = clean(form.text)
      check(
        text && text.length <= 300 && !/[\u0000-\u0008]/.test(text),
        400,
        "Enter a message of 1–300 characters.",
      )
      const now = Date.now()
      const count = await db.get(
        "SELECT count(*) AS n FROM chat WHERE user_id=? AND match_id='demo' AND at>?",
        user.id,
        now - 10000,
      )
      check(count.n < 5, 429, "Five messages in 10 seconds. Take a short break.")
      const safe = await moderate(env, text)
      check(safe !== null, 503, "Moderation unavailable. Try again shortly.")
      check(safe, 422, "Keep it friendly. That message was blocked.")
      const at = Date.now()
      const row = await db.get(
        `INSERT INTO chat(match_id,user_id,text,at) SELECT 'demo',?,?,? WHERE
        (SELECT count(*) FROM chat WHERE user_id=? AND match_id='demo' AND at>?)<5 RETURNING id`,
        user.id,
        text,
        at,
        user.id,
        at - 10000,
      )
      check(row, 429, "Five messages in 10 seconds. Take a short break.")
      const message = { id: row.id, userId: user.id, name: user.name, text, at }
      emit({ type: "chat", message })
      return reply(message, 201)
    }
    if (!get && route === "alerts" && ctx.notify) {
      const { subscription: sub, remove } = form
      let u
      try {
        u = new URL(sub?.endpoint)
      } catch {}
      check(
        u?.protocol === "https:" &&
          !u.port &&
          !u.username &&
          !u.password &&
          /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/.test(
            u.hostname,
          ),
        400,
        "Unsupported push endpoint.",
      )
      check(sub.keys?.p256dh && sub.keys?.auth, 400, "Invalid subscription.")
      if (remove) await db.change("DELETE FROM devices WHERE endpoint=?", sub.endpoint)
      else await db.change("INSERT OR REPLACE INTO devices VALUES(?,?)", sub.endpoint, JSON.stringify(sub))
      return reply({ ok: true })
    }
    return reply({ error: "Unknown endpoint." }, 404)
  } catch (e) {
    if (!e.status) console.error("Request failed:", e.message)
    return reply({ error: e.status ? e.message : "Unable to finish that request." }, e.status || 500)
  }
}

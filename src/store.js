import { initial, advance, nextWindow, bucketOf, buckets } from "./cricket.js"
import { commentary, summary, configured } from "./ai.js"

export const interval = 2600
export function database(raw) {
  const stmt = ([sql, ...args]) => (args.length ? raw.prepare(sql).bind(...args) : raw.prepare(sql))
  return {
    get: (...q) => stmt(q).first(),
    all: async (...q) => (await stmt(q).all()).results,
    change: async (...q) => (await stmt(q).run()).meta.changes,
    batch: (queries) => raw.batch(queries.map(stmt)),
  }
}
export async function current(db) {
  const row = await db.get("SELECT seq,at,state FROM matches WHERE id='demo'")
  if (!row) return null
  return { seq: row.seq, at: row.at, state: JSON.parse(row.state) }
}
export const asBall = (row) => ({
  ...JSON.parse(row.data),
  ...(row.line ? { commentary: row.line, source: "model" } : {}),
})
export const history = async (db, since, limit = 500, until = Number.MAX_SAFE_INTEGER) =>
  (
    await db.all(
      "SELECT data,line FROM balls WHERE match_id='demo' AND seq>? AND seq<=? ORDER BY seq LIMIT ?",
      since,
      until,
      limit,
    )
  ).map(asBall)
export async function roundBalls(db, s) {
  return (
    await db.all(
      "SELECT data,line FROM balls WHERE match_id='demo' AND round=? AND seq<=? ORDER BY seq",
      s.state.round,
      s.seq,
    )
  ).map(asBall)
}
export const board = (db, round) =>
  db.all(
    `SELECT u.name,u.id AS userId,sum(coalesce(p.points,0)) AS points,
   count(p.points) AS played, sum(CASE WHEN p.points=10 THEN 1 ELSE 0 END) AS correct
   FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id='demo' AND p.round=? GROUP BY u.id,u.name
   ORDER BY points DESC,correct DESC,u.name,u.id LIMIT 100`,
    round,
  )
export const mine = (db, uid, round) =>
  db.all(
    "SELECT innings,over_no AS 'over',bucket,points,actual FROM predictions WHERE user_id=? AND match_id='demo' AND round=? ORDER BY innings DESC,over_no DESC",
    uid,
    round,
  )
export const messages = (db, after = 0) =>
  db
    .all(
      `SELECT c.id,c.user_id AS userId,c.text,c.at,u.name FROM chat c JOIN users u ON u.id=c.user_id
  WHERE c.match_id='demo' AND c.id>? ORDER BY c.id DESC LIMIT 60`,
      after,
    )
    .then((rows) => rows.reverse())
export async function bootstrap(db, now = Date.now(), warm = 43) {
  const present = await current(db)
  if (present) return present
  const start = now - interval * warm
  let s = initial()
  const entries = []
  for (let i = 1; i <= warm; i++) {
    const { state, delivery } = advance(s, i, start + interval * i)
    entries.push([
      "INSERT OR IGNORE INTO balls(match_id,seq,round,innings,over_no,data) VALUES('demo',?,?,?,?,?)",
      i,
      1,
      1,
      delivery.over,
      JSON.stringify(delivery),
    ])
    s = state
  }
  const win = nextWindow(s)
  entries.push([
    "INSERT OR IGNORE INTO matches VALUES('demo',?,?,?,?,?,?)",
    warm,
    now,
    JSON.stringify(s),
    1,
    win.innings,
    win.over,
  ])
  await db.batch(entries)
  return current(db)
}
const insert = `INSERT OR IGNORE INTO balls(match_id,seq,round,innings,over_no,data)
  SELECT 'demo',?,?,?,?,? FROM matches WHERE id='demo' AND seq=?`
// The sequence CAS and settlement share the same write transaction on both adapters.
// A losing writer cannot replace either the ball or the resulting scorecard.
export async function tick(ctx, { force = false, now = Date.now(), forced } = {}) {
  const { db, emit, env, later } = ctx
  const h = (await current(db)) ?? (await bootstrap(db, now, configured(env) ? 0 : 43))
  if (!force && now - h.at < (ctx.worker ? 2200 : interval)) return h
  const seq = h.seq + 1
  const { state: s, delivery: b } = advance(h.state, seq, now, forced)
  const win = nextWindow(s)
  const queries = [
    [insert, seq, s.round, s.innings, b.over, JSON.stringify(b), h.seq],
    [
      "UPDATE matches SET seq=?,at=?,state=?,round=?,prediction_innings=?,prediction_over=? WHERE id='demo' AND seq=?",
      seq,
      now,
      JSON.stringify(s),
      s.round,
      win?.innings ?? null,
      win?.over ?? null,
      h.seq,
    ],
  ]
  if (b.overEnd) {
    const i = buckets.indexOf(bucketOf(b.overRuns))
    queries.push([
      `UPDATE predictions SET actual=?, points=CASE WHEN bucket=? THEN 10 WHEN ?=1 OR bucket='6-10' THEN 3 ELSE 0 END
      WHERE match_id='demo' AND round=? AND innings=? AND over_no=? AND points IS NULL AND EXISTS
      (SELECT 1 FROM balls WHERE match_id='demo' AND seq=? AND data=?)`,
      b.overRuns,
      buckets[i],
      i,
      s.round,
      s.innings,
      b.over,
      seq,
      JSON.stringify(b),
    ])
  }
  const result = await db.batch(queries)
  if (!result[0].meta.changes) return current(db)
  const head = { state: s, seq, at: now }
  emit({ ...b, state: s, next: win })
  if (b.wicket && ctx.notify) later(ctx.notify(b))
  if (b.overEnd)
    later(
      board(db, s.round).then((leaderboard) => emit({ type: "leaderboard", leaderboard, round: s.round })),
    )
  if (configured(env))
    later(
      commentary(env, b).then(async (line) => {
        if (!line) return
        await db.change("UPDATE balls SET line=? WHERE match_id='demo' AND seq=?", line, seq)
        emit({ type: "commentary", seq, commentary: line })
      }),
    )
  if (s.done)
    later(
      summary(env, s).then(async (value) => {
        await db.change(
          "INSERT OR IGNORE INTO summaries VALUES('demo',?,?,?)",
          s.round,
          s.innings,
          JSON.stringify(value),
        )
        emit({ type: "summary", round: s.round, innings: s.innings, ...value })
      }),
    )
  return head
}

export async function snapshot(ctx, user) {
  const h = await current(ctx.db)
  const [balls, chat, leaderboard, picks, notes] = await Promise.all([
    roundBalls(ctx.db, h),
    messages(ctx.db),
    board(ctx.db, h.state.round),
    user ? mine(ctx.db, user.id, h.state.round) : [],
    ctx.db.all("SELECT innings,body FROM summaries WHERE match_id='demo' AND round=?", h.state.round),
  ])
  return {
    ...h,
    balls,
    chat,
    leaderboard,
    picks,
    next: nextWindow(h.state),
    model: configured(ctx.env),
    notes: notes.map((n) => ({ innings: n.innings, ...JSON.parse(n.body) })),
    pushKey: ctx.notify ? ctx.env.VAPID_PUBLIC_KEY : null,
  }
}

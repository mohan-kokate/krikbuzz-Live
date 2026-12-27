import { configured } from "./src/ai.js"
import { createServer } from "node:http"
import { Readable } from "node:stream"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"
import { WebSocketServer } from "ws"
import { sqlite } from "./src/sqlite.js"
import { api, cursor } from "./src/api.js"
import { bootstrap, current, tick, history } from "./src/store.js"
import { subscriber } from "./src/hub.js"
import { asset, mime } from "./src/static.js"

export async function start(env = process.env) {
  const db = sqlite(env.DB_PATH || "data/match.sqlite")
  const initial = await bootstrap(db, Date.now(), configured(env) ? 0 : Number(env.WARM_BALLS ?? 43))
  const sockets = new Set(),
    tasks = new Set(),
    timers = []
  let pub,
    sub,
    stopped = false,
    high = initial.seq
  function later(p) {
    tasks.add(p)
    p.catch((e) => console.error("Background task:", e.message)).finally(() => tasks.delete(p))
  }
  function broadcast(event) {
    if (event.type === "ball") high = Math.max(high, event.seq)
    for (const s of sockets) s.push(event)
  }
  const channel = env.REDIS_CHANNEL || "krikbuzz:demo"
  const instance = crypto.randomUUID()
  if (env.REDIS_URL) {
    const { createClient } = await import("redis")
    pub = createClient({ url: env.REDIS_URL })
    sub = pub.duplicate()
    for (const client of [pub, sub]) client.on("error", () => console.warn("Redis connection interrupted."))
    await Promise.all([pub.connect(), sub.connect()])
    await sub.subscribe(channel, (value) => {
      const msg = JSON.parse(value)
      if (msg.instance !== instance) broadcast(msg.event)
    })
  }
  function emit(event) {
    broadcast(event)
    if (pub?.isReady) later(pub.publish(channel, JSON.stringify({ instance, event })))
  }
  const ctx = { db, env, emit, later }
  if (env.VAPID_PRIVATE_KEY && env.VAPID_PUBLIC_KEY && env.VAPID_SUBJECT) {
    const webpush = (await import("web-push")).default
    webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY)
    ctx.notify = async (b) => {
      const devices = await db.all("SELECT * FROM devices")
      for (const d of devices) {
        try {
          await webpush.sendNotification(
            JSON.parse(d.subscription),
            JSON.stringify({
              body: b.batter + " is out! " + b.team + " " + b.score.runs + "/" + b.score.wickets,
              seq: b.seq,
            }),
            { TTL: 60, timeout: 5000 },
          )
        } catch (e) {
          if ([404, 410].includes(e.statusCode))
            await db.change("DELETE FROM devices WHERE endpoint=?", d.endpoint)
        }
      }
    }
  }
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost")
      let response
      if (url.pathname.startsWith("/api/")) {
        let size = 0,
          chunks = []
        for await (const chunk of req) {
          size += chunk.length
          if (size > 8192) {
            res.writeHead(413)
            res.end()
            return
          }
          chunks.push(chunk)
        }
        const request = new Request(url, {
          method: req.method,
          headers: req.headers,
          body: size ? Buffer.concat(chunks) : undefined,
        })
        response = await api(request, { ...ctx, ip: req.socket.remoteAddress })
      } else {
        const name = url.pathname === "/" ? "/index.html" : url.pathname
        response = asset(
          name,
          Object.hasOwn(mime, name) ? readFileSync(new URL("./public" + name, import.meta.url)) : null,
        )
      }
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (response.body)
        Readable.fromWeb(response.body)
          .on("error", () => res.destroy())
          .pipe(res)
      else res.end()
    } catch (e) {
      if (!res.headersSent) res.writeHead(400)
      res.end()
    }
  })
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false })
  server.on("upgrade", (req, sock, head) => {
    let url
    try {
      url = new URL(req.url, "http://localhost")
    } catch {
      sock.destroy()
      return
    }
    const since = cursor(url.searchParams.get("since") ?? "0")
    if (url.pathname !== "/ws" || url.searchParams.get("matchId") !== "demo" || since === null) {
      sock.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n")
      return
    }
    wss.handleUpgrade(req, sock, head, (ws) => {
      ws.isAlive = true
      ws.on("pong", () => (ws.isAlive = true))
      const peer = subscriber(
        db,
        since,
        async (e) => {
          for (let i = 0; ws.bufferedAmount > 524288; i++) {
            if (i >= 200) throw Error("Slow client")
            await sleep(25)
          }
          if (ws.readyState !== 1) throw Error("Closed")
          ws.send(JSON.stringify(e))
        },
        () => ws.close(1013, "Reconnect with your cursor"),
      )
      ws.on("error", () => ws.terminate())
      ws.on("close", () => {
        peer.stop()
        sockets.delete(peer)
      })
      sockets.add(peer)
      peer.start()
    })
  })
  timers.push(
    setInterval(() => {
      for (const ws of wss.clients) {
        if (!ws.isAlive) ws.terminate()
        else {
          ws.isAlive = false
          ws.ping()
        }
      }
    }, 20000),
  )
  let busy = false
  if (env.SIMULATOR !== "off")
    timers.push(
      setInterval(async () => {
        if (busy || stopped) return
        busy = true
        try {
          await tick(ctx)
        } catch (e) {
          console.error("Tick failed:", e.message)
        } finally {
          busy = false
        }
      }, 75),
    )
  // SQL is the recovery path if Redis drops a publication.
  if (pub)
    timers.push(
      setInterval(async () => {
        const h = await current(db)
        if (h.seq > high)
          for (const b of await history(db, high, 100, h.seq))
            broadcast(b.seq === h.seq ? { ...b, state: h.state } : b)
      }, 450),
    )
  timers.push(
    setInterval(() => {
      db.change("DELETE FROM sessions WHERE expires<?", Date.now())
      db.change("DELETE FROM limits WHERE until_ms<?", Date.now())
    }, 3600000),
  )
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(Number(env.PORT || 3000), env.HOST || "0.0.0.0", resolve),
  )
  const base = "http://127.0.0.1:" + server.address().port
  return {
    db,
    ctx,
    base,
    close: async () => {
      stopped = true
      timers.forEach(clearInterval)
      for (const ws of wss.clients) ws.terminate()
      await new Promise((r) => {
        server.close(r)
        server.closeAllConnections()
      })
      await Promise.allSettled([...tasks])
      sub?.destroy()
      pub?.destroy()
      db.close()
    },
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const running = await start()
  console.log("Krikbuzz Live at", running.base)
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, async () => {
      await running.close()
      process.exit(0)
    })
}

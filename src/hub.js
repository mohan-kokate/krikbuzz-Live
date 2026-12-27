import { current, history } from "./store.js"
import { nextWindow } from "./cricket.js"

// One serialized pump per socket. Register first, then read the high-water mark.
// Live events in the middle of a page read wait behind replay. seq is the only cursor.
export function subscriber(db, since, send, close) {
  let seq = since,
    live = true,
    chain = Promise.resolve()
  function schedule(job) {
    chain = chain
      .then(async () => {
        if (live) await job()
      })
      .catch(() => {
        live = false
        close()
      })
    return chain
  }
  async function replay(to) {
    while (seq < to && live) {
      const page = await history(db, seq, 128, to)
      if (!page.length) throw Error("gap")
      for (const b of page) {
        if (!live) return
        if (b.seq !== seq + 1) throw Error("sequence")
        await send(b)
        seq = b.seq
      }
    }
  }
  return {
    start: () =>
      schedule(async () => {
        const head = await current(db)
        if (seq > head.seq) {
          await send({ type: "reset" })
          live = false
          close()
          return
        }
        await replay(head.seq)
        await send({ type: "ready", ...head, next: nextWindow(head.state) })
      }),
    push: (e) =>
      schedule(async () => {
        if (e.type === "ball") {
          if (e.seq <= seq) return
          if (e.seq > seq + 1) await replay(e.seq - 1)
          await send(e)
          seq = e.seq
        } else await send(e)
      }),
    stop: () => {
      live = false
    },
  }
}

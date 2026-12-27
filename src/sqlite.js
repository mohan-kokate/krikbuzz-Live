import { DatabaseSync } from "node:sqlite"
import { mkdirSync, readFileSync } from "node:fs"
import { dirname } from "node:path"
import { database } from "./store.js"

export function sqlite(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true })
  const raw = new DatabaseSync(path)
  raw.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
  raw.exec("BEGIN IMMEDIATE")
  try {
    if (!raw.prepare("PRAGMA user_version").get().user_version) {
      raw.exec(readFileSync(new URL("../drizzle/0001_match.sql", import.meta.url), "utf8"))
      raw.exec("PRAGMA user_version=1")
    }
    raw.exec("COMMIT")
  } catch (e) {
    raw.exec("ROLLBACK")
    throw e
  }
  function prep(sql, args = []) {
    const statement = raw.prepare(sql)
    return {
      bind: (...params) => prep(sql, params),
      first: () => statement.get(...args) || null,
      all: () => ({ results: statement.all(...args) }),
      run: () => ({ meta: statement.run(...args) }),
    }
  }
  return {
    ...database({
      prepare: prep,
      batch(stmts) {
        raw.exec("BEGIN IMMEDIATE")
        try {
          const ret = stmts.map((x) => x.run())
          raw.exec("COMMIT")
          return ret
        } catch (e) {
          raw.exec("ROLLBACK")
          throw e
        }
      },
    }),
    close: () => raw.close(),
  }
}

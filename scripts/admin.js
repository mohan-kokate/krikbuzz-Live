import { sqlite } from "../src/sqlite.js"
const email = process.argv[2]?.toLowerCase()
if (!email) throw Error("Usage: npm run admin -- your@email.example")
const db = sqlite(process.env.DB_PATH || "data/match.sqlite")
const n = await db.change("UPDATE users SET role='admin' WHERE email=?", email)
db.close()
if (!n) throw Error("Create the account first.")
console.log("Role updated. Sign in again to refresh the profile.")

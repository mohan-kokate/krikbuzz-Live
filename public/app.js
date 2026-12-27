import icons from "./icons.js"
const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)]
const icon = (k) =>
  `<svg class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24">${icons[k]}</svg>`
all("[data-i]").forEach((i) => (i.outerHTML = icon(i.dataset.i)))
const bat = `<svg class="bat" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 15 13 5l6 6L9 21a2 2 0 0 1-3 0l-3-3a2 2 0 0 1 0-3ZM15 5l5-5 3 3-5 5Z"/><circle cx="18.5" cy="18.5" r="3"/></svg>`
const ball = `<svg class="ball" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M4 5 Q16 9 19 20M6 3 Q18 8 21 18" stroke="white" stroke-width="1.2" fill="none"/></svg>`
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  )
function flag(code) {
  const star = (x, y, size) =>
    `<path transform="translate(${x} ${y}) scale(${size})" fill="white" d="M0-9 2-4 7-6 5-1 9 2 4 3 4 8 0 5-4 8-4 3-9 2-5-1-7-6-2-4Z"/>`
  const india = `<path fill="#ff983c" d="M0 0H60V20H0z"/><path fill="white" d="M0 20H60V40H0z"/><path fill="#0a983c" d="M0 40H60V60H0z"/><circle cx="30" cy="30" r="8.4" stroke="#142896" stroke-width="1.4" fill="none"/>${Array.from({ length: 12 }, (_, i) => `<path d="M30 22V38" stroke="#142896" stroke-width=".64" transform="rotate(${i * 15} 30 30)"/>`).join("")}`
  const aus = `<path fill="#103897" d="M0 0H60V60H0z"/><path d="M-1 6 30 27M0 27 30 6M14 4V29M-2 16H30" stroke="white" stroke-width="5"/><path d="M-1 6 30 27M0 27 30 6" stroke="#db233c" stroke-width="2"/><path d="M14 4V29M-2 16H30" stroke="#db233c" stroke-width="3.4"/>${star(17, 41, 0.88) + star(42, 17, 0.48) + star(35, 30, 0.5) + star(44, 43, 0.54) + star(53, 27, 0.45) + star(46, 32, 0.26)}`
  return `<svg aria-hidden="true" viewBox="0 0 60 60" class="flag">${code === "IND" ? india : aus}</svg>`
}
const read = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k))
  } catch {
    return null
  }
}
function save(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {}
}
const base = "/api/matches/demo/"
let token = sessionStorage.getItem("krikToken"),
  user = null,
  data = null,
  selection = "",
  windowId = "",
  view = "match",
  tab = "feed",
  page = 15,
  social = "chat",
  lastToast
let connected = false,
  ws,
  streamCursor = null,
  online = false,
  backoff = 800,
  retry,
  poll,
  lastEvent = 0,
  fetching = false,
  alerts = read("wickets") || false,
  livePush = false,
  reg
function toast(t) {
  clearTimeout(lastToast)
  $("#toast").textContent = t
  $("#toast").hidden = false
  lastToast = setTimeout(() => ($("#toast").hidden = true), 3800)
}
async function request(path, body) {
  const result = await fetch(path.startsWith("/") ? path : base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  })
  const obj = await result.json().catch(() => null)
  if (!result.ok || !obj) {
    if (result.status === 401 && token) {
      storeLogin(null)
      profile()
    }
    throw Error(obj?.error || "Connection interrupted. Try again.")
  }
  return obj
}
function storeLogin(r) {
  user = r?.user
  token = r?.token
  if (token) sessionStorage.setItem("krikToken", token)
  else sessionStorage.removeItem("krikToken")
}
function profile() {
  $("#user").innerHTML = icon("UserRound") + `<span>${user ? esc(user.name) : "Sign in"}</span>`
  $("#bell").innerHTML = icon(alerts ? "BellRing" : "Bell")
  $("#bell").setAttribute("aria-pressed", String(alerts))
}
const modal = $("#modal")
function popup(title, html) {
  $("#title").textContent = title
  $("#body").innerHTML = html
  if (!modal.open) modal.showModal()
}
$("#close").onclick = () => modal.close()
$("#rules").onclick = () =>
  popup(
    "How to play",
    "<p>Choose the total runs in the next over, including extras. Make one pick before the first delivery. A wide or no-ball also closes the window.</p><p><b>10 points</b> for the right range, <b>3</b> for a neighbouring range and <b>0</b> otherwise. A shortened final over counts. An unplayed over earns no points.</p><p>The leaderboard resets for every new match.</p>",
  )
function login(create = false, after) {
  popup(
    create ? "Create your fan account" : "Sign in",
    `<form id="auth">${create ? '<label>Display name<input name="name" required maxlength="40" autocomplete="name"></label>' : ""}<label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email"></label><label>Password<input type="password" name="password" minlength="8" maxlength="128" placeholder="At least 8 characters" autocomplete="${create ? "new" : "current"}-password" required></label><span role="alert" id="error" hidden></span><button class="primary">${create ? "Create account" : "Sign in"}</button></form><button class="link" id="toggle">${create ? "Already a fan? Sign in" : "New here? Create an account"}</button>`,
  )
  $("#toggle").onclick = () => login(!create, after)
  $("#auth input").focus()
  $("#auth").onsubmit = async (e) => {
    e.preventDefault()
    const btn = e.target.querySelector("button")
    btn.disabled = true
    try {
      const r = await request(
        "/api/auth/" + (create ? "signup" : "login"),
        Object.fromEntries(new FormData(e.target)),
      )
      storeLogin(r)
      profile()
      modal.close()
      toast("Signed in as " + user.name)
      await refresh()
      if (after) after()
    } catch (err) {
      if ($("#error")) {
        $("#error").hidden = false
        $("#error").textContent = err.message
      }
    } finally {
      btn.disabled = false
    }
  }
}
$("#user").onclick = () => {
  if (!user) return login()
  popup(
    user.name,
    `<p>${esc(user.email)} · ${esc(user.role)}</p>${user.role === "admin" ? '<button class="primary" id="simulate">Simulate one ball</button>' : ""}<button class="link" id="logout">Sign out</button>`,
  )
  if ($("#simulate"))
    $("#simulate").onclick = async () => {
      try {
        await request("simulate", {})
        modal.close()
      } catch (e) {
        toast(e.message)
      }
    }
  $("#logout").onclick = async () => {
    try {
      await request("/api/auth/logout", {})
    } catch {}
    storeLogin(null)
    modal.close()
    profile()
    if (data) {
      data.picks = []
      render()
    }
  }
}
function go(name) {
  view = name
  all("[data-view]").forEach((b) => {
    b.classList.toggle("chosen", b.dataset.view === view)
    b.setAttribute("aria-pressed", String(b.dataset.view === view))
  })
  $("#centre").hidden = name !== "match"
  $("#leaders").hidden = name !== "leaders"
  $("#predictions").hidden = name !== "predict"
  $(".mainGrid").classList.toggle("alternate", name !== "match")
  if (data) renderViews()
  if (name !== "match") $(".mainGrid").scrollIntoView({ block: "start" })
  else scrollTo(0, 0)
}
all("[data-view]").forEach((b) => (b.onclick = () => go(b.dataset.view)))
$(".brand").onclick = () => go("match")
all("[data-tab]").forEach(
  (b) =>
    (b.onclick = () => {
      tab = b.dataset.tab
      renderTab()
    }),
)
all("[data-social]").forEach(
  (b) =>
    (b.onclick = () => {
      social = b.dataset.social
      all("[data-social]").forEach((el) => {
        el.classList.toggle("active", el === b)
        el.setAttribute("aria-pressed", String(el === b))
      })
      $("#chat").hidden = social !== "chat"
      $("#ask").hidden = social !== "ask"
      if (social === "chat") renderChat(true)
    }),
)
$("#filter").onchange = (e) => {
  page = 15
  e.target.classList.toggle("wide", e.target.value !== "all")
  renderTab()
}
function chip(code) {
  const cls = { 4: "four", 6: "six", W: "out", Wd: "extra", Nb: "extra", "": "blank" }[code] || ""
  return `<span class="chip ${cls}" aria-label="${{ W: "Wicket", Wd: "Wide", Nb: "No-ball", "": "Ball pending" }[code] || code + " runs"}">${code}</span>`
}
const teamName = (code) => (code === "IND" ? "India" : "Australia")
const overs = (n) => Math.floor(n / 6) + "." + (n % 6)
let lastScore = ""
function score() {
  const s = data.state
  function team(code, frame, second) {
    return `<div class="team ${second ? "second" : ""}"><span class="side">${flag(code)}${teamName(code)}${second || s.done ? "" : bat}</span>${frame ? `<strong>${frame.runs}/${frame.wickets}</strong><small>(${frame.overs} ov)</small>` : '<span class="yet">Yet to bat</span>'}</div>`
  }
  const target = (s.first?.runs || 0) + 1,
    left = 120 - s.legalBalls
  const status = !s.first
    ? s.done
      ? "Target " + (s.runs + 1)
      : "India batting first"
    : s.done
      ? s.runs >= target
        ? "Australia won by " + (10 - s.wickets) + " wickets"
        : s.runs === target - 1
          ? "Match tied"
          : "India won by " + (target - 1 - s.runs) + " runs"
      : "Australia need " + (target - s.runs) + " off " + left + " balls"
  const figures =
    s.done || !s.legalBalls
      ? ""
      : `<span>CRR <b>${s.runRate.toFixed(2)}</b></span>${s.first ? `<span>RRR <b>${(((target - s.runs) * 6) / left).toFixed(2)}</b></span>` : `<span>Projected <b>${Math.round(s.runRate * 20)}</b></span>`}`
  const row =
    team(s.batting, s, false) +
    team(s.first ? "IND" : "AUS", s.first, true) +
    `<div class="stats"><span class="status">${status}</span>${figures}</div>`
  if (lastScore !== row) {
    $("#runs").innerHTML = row
    lastScore = row
  }
  const pending = 6 - s.thisOver.filter((c) => c !== "Wd" && c !== "Nb").length
  $("#over").innerHTML =
    `<div class="between">This over <span>${s.overRuns} run${s.overRuns === 1 ? "" : "s"}</span></div><div class="chips">${s.thisOver.map(chip).join("") + chip("").repeat(pending)}</div>`
  const bats = [s.strike, s.other]
    .map((i, n) => {
      const p = s.bat[i]
      return `<div class="player">${bat}<b>${p.name}${!n && !s.done ? '<span class="star">*</span>' : ""}</b><strong>${p.r} <small>(${p.b})</small></strong></div>`
    })
    .join("")
  const p = s.bowl[s.bowler]
  $("#players").innerHTML =
    bats +
    `<div class="player">${ball}<b>${p.name}</b><strong>${p.w}/${p.r} <small>(${overs(p.b)})</small></strong></div>`
  document.title = `${s.batting} ${s.runs}/${s.wickets} (${s.overs}) · Krikbuzz Live`
  const summary = $("#summary")
  summary.hidden = !data.notes.length
  if (data.notes.length && !summary.querySelector("details[open]"))
    summary.innerHTML = data.notes
      .map(
        (n) =>
          `<details><summary>${esc(n.title)} · Innings ${n.innings} highlights</summary><ul>${n.highlights.map((h) => "<li>" + esc(h) + "</li>").join("")}</ul></details>`,
      )
      .join("")
}
function table(cols, rows) {
  return `<div class="table"><table><thead><tr>${cols.map((c) => "<th scope='col'>" + c + "</th>").join("")}</tr></thead><tbody>${rows.map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`
}
const empty = (t) => `<div class="empty">${t}</div>`
function card(s) {
  return (
    `<h3>${teamName(s.batting)} · ${s.runs}/${s.wickets} (${s.overs})</h3>` +
    table(
      ["Batting", "R", "B", "4s", "6s", "SR"],
      s.bat
        .filter((p, i) => p.b || p.out || i === s.strike || i === s.other)
        .map((p) => [
          p.name + "<small>" + (p.out || "not out") + "</small>",
          p.r,
          p.b,
          p.f,
          p.s,
          p.b ? ((100 * p.r) / p.b).toFixed(1) : "–",
        ]),
    ) +
    `<div class="overhead">Extras <b>${s.extras}</b></div>` +
    table(
      ["Bowling", "O", "R", "W", "Econ"],
      s.bowl
        .filter((p) => p.b || p.r)
        .map((p) => [p.name, overs(p.b), p.r, p.w, p.b ? ((6 * p.r) / p.b).toFixed(2) : "–"]),
    )
  )
}
let lastFeed = ""
function renderTab() {
  for (const b of all("[data-tab]")) {
    const active = tab === b.dataset.tab
    b.classList.toggle("active", active)
    b.setAttribute("aria-pressed", String(active))
    $("#" + b.dataset.tab).hidden = !active
  }
  $(".filter").hidden = tab !== "feed"
  if (!data) return
  const s = data.state
  if (tab === "card") {
    $("#card").innerHTML = card(s) + (s.first ? card(s.first) : "")
    return
  }
  const balls = data.balls
  if (tab === "overs") {
    const groups = new Map()
    for (const b of balls) {
      const k = b.team + " " + b.over
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k).push(b)
    }
    $("#overs").innerHTML =
      [...groups]
        .reverse()
        .map(
          ([k, g]) =>
            `<div class="overrow"><span>${k}</span><div class="chips">${g.map((b) => chip(b.code)).join("")}</div><b>${g.at(-1).overRuns} runs</b></div>`,
        )
        .join("") || empty("Waiting for the first ball.")
    return
  }
  const filter = $("#filter").value
  const rows = balls
    .filter(
      (b) =>
        filter === "all" ||
        (filter === "wicket" && b.wicket) ||
        (filter === "boundary" && [4, 6].includes(b.runs)) ||
        (filter === "extras" && b.extra),
    )
    .reverse()
  let html = rows
    .slice(0, page)
    .map((b, i) => {
      const result = { 4: "FOUR!", 6: "SIX!", W: "OUT!", Wd: "Wide", Nb: "No-ball" }[b.code] || b.desc
      const cls = { 4: "highlight", 6: "purple", W: "red" }[b.code] || ""
      const line =
        b.overEnd && filter === "all"
          ? `<div class="overhead"><b>${b.inningsEnd ? "End of innings" : "End of over " + b.over}</b><span>${b.overRuns} runs &nbsp; · &nbsp; ${b.team} ${b.score.runs}/${b.score.wickets}</span></div>`
          : ""
      return (
        line +
        `<article class="delivery"><span class="label">${b.label}</span>${chip(b.code)}<div><b>${b.bowler} to ${b.batter}, <span class="${cls}">${result}</span></b><p>${esc(b.commentary)}</p></div></article>`
      )
    })
    .join("")
  if (rows.length > page) html += '<button id="more" class="more">Load earlier deliveries</button>'
  if (!rows.length) html = empty("No matching deliveries yet.")
  const feed = $("#feed")
  if (lastFeed !== html) {
    lastFeed = html
    const prev = feed.scrollTop,
      old = feed.scrollHeight,
      focus = document.activeElement === $("#more")
    feed.innerHTML = html
    if (prev > 20 && feed.scrollHeight > old) feed.scrollTop = prev + feed.scrollHeight - old
    if ($("#more")) {
      if (focus) $("#more").focus({ preventScroll: true })
      $("#more").onclick = () => {
        page += 25
        renderTab()
      }
    }
  }
}
function renderViews() {
  if (view === "leaders")
    $("#rank").innerHTML = data.leaderboard.length
      ? table(
          ["Rank", "Fan", "Scored", "Points"],
          data.leaderboard.map((p, i) => [
            i + 1,
            esc(p.name) + (p.userId === user?.id ? " (you)" : ""),
            p.played,
            "<b>" + p.points + "</b>",
          ]),
        )
      : empty("The first prediction will start the leaderboard.")
  if (view === "predict")
    $("#picks").innerHTML = data.picks.length
      ? table(
          ["Over", "Pick", "Runs", "Points"],
          data.picks.map((p) => [
            (p.innings === 1 ? "IND" : "AUS") + " " + p.over,
            p.bucket,
            p.actual ?? "–",
            p.points ?? (p.innings < data.state.innings ? "Not played" : "Pending"),
          ]),
        )
      : empty(user ? "No picks yet in this match." : "Sign in to see your picks.")
  if (view === "match") renderTab()
}
function predict() {
  const { next: n, picks, state: s } = data
  const key = s.round + "/" + n?.innings + "/" + n?.over
  if (windowId !== key) {
    selection = ""
    windowId = key
  }
  const pick = n && picks.find((p) => p.innings === n.innings && p.over === n.over)
  $("#question").innerHTML = n
    ? `How many runs in <b>over ${n.over}</b>${n.innings !== s.innings ? " (Australia)" : ""}?`
    : "New match starting shortly"
  const disabled = !n || !!pick || !online
  for (const b of all("[data-bucket]")) {
    b.disabled = disabled
    const chosen = b.dataset.bucket === (pick?.bucket || selection)
    b.classList.toggle("selected", chosen)
    b.setAttribute("aria-pressed", String(chosen))
  }
  $("#deadline").innerHTML =
    icon("Clock3") + (pick ? "Pick saved" : n ? "Locks at the first ball" : "Innings complete")
  $("#lock").disabled = disabled
  $("#lock").classList.toggle("locked", !!pick)
  $("#lock").innerHTML = pick ? icon("Check") + "Prediction locked" : icon("LockKeyhole") + "Lock prediction"
}
all("[data-bucket]").forEach(
  (b) =>
    (b.onclick = () => {
      selection = b.dataset.bucket
      predict()
    }),
)
$("#lock").onclick = async () => {
  if (!selection) {
    toast("Choose a run range first.")
    $("[data-bucket]").focus()
    return
  }
  if (!user)
    return login(false, () =>
      toast(selection ? "Confirm your pick with Lock prediction." : "The over changed. Choose a new range."),
    )
  const key = windowId
  $("#lock").disabled = true
  try {
    const pick = await request("predictions", { ...data.next, bucket: selection, round: data.state.round })
    if (pick.round === data.state.round) data.picks.unshift(pick)
    toast("Prediction saved for over " + pick.over)
  } catch (e) {
    toast(e.message)
  } finally {
    if (windowId === key) predict()
    refresh()
  }
}
let lastMessages = ""
function renderChat(force = false) {
  if (!data) return
  const box = $("#messages"),
    bottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 15
  const html =
    data.chat
      .map(
        (m) =>
          `<div class="msg"><span class="avatar c${m.id % 4}">${esc(
            m.name
              .split(/\s+/)
              .slice(0, 2)
              .map((n) => n[0])
              .join("")
              .toUpperCase(),
          )}</span><div><b>${esc(m.name)}</b><small>${new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small><p>${esc(m.text)}</p></div></div>`,
      )
      .join("") || empty("Start the chat. Who’s your pick for player of the match?")
  if (lastMessages !== html) {
    box.innerHTML = html
    lastMessages = html
  }
  if (force || bottom) box.scrollTop = box.scrollHeight
}
function addChat(m) {
  if (!data.chat.some((c) => c.id === m.id)) {
    data.chat.push(m)
    data.chat = data.chat.slice(-60)
    renderChat()
  }
}
$("#chatForm").onsubmit = async (e) => {
  e.preventDefault()
  if (!user) return login(false, () => $("#chatForm input").focus())
  const input = $("#chatForm input"),
    send = $("#chatForm button")
  send.disabled = true
  try {
    addChat(await request("chat", { text: input.value }))
    input.value = ""
    renderChat(true)
  } catch (e) {
    toast(e.message)
  } finally {
    send.disabled = false
  }
}
all("[data-jump]").forEach(
  (b) =>
    (b.onclick = () => {
      $("[data-social=" + b.dataset.jump + "]").click()
      $("#social").scrollIntoView({ block: "center" })
    }),
)
const questionInput = $("#askForm input")
$("#askForm").onsubmit = async (e) => {
  e.preventDefault()
  const q = questionInput.value.trim()
  if (!q) return
  questionInput.value = ""
  const answers = $("#responses"),
    line = document.createElement("div")
  line.innerHTML = `<p><b>${esc(q)}</b></p><p class="answer">Checking the scorebook…</p>`
  answers.append(line)
  answers.scrollTop = answers.scrollHeight
  try {
    const r = await request("ask", { question: q })
    line.lastChild.textContent = r.answer
    if (spoken && "speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(r.answer))
  } catch (e) {
    line.lastChild.textContent = e.message
  }
  spoken = false
  answers.scrollTop = answers.scrollHeight
}
all(".prompts button").forEach(
  (b) =>
    (b.onclick = () => {
      questionInput.value = b.textContent
      $("#askForm").requestSubmit()
    }),
)
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
let spoken = false
$("#mic").hidden = !Speech
$("#mic").onclick = () => {
  const rec = new Speech()
  rec.lang = "en-IN"
  rec.onstart = () => toast("Listening…")
  rec.onresult = (e) => {
    spoken = true
    questionInput.value = e.results[0][0].transcript
    $("#askForm").requestSubmit()
  }
  rec.onerror = () => toast("Voice unavailable. Type your question instead.")
  rec.start()
}
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/sw.js")
    .then(async (r) => {
      reg = r
      livePush = !!(r.pushManager && (await r.pushManager.getSubscription()))
    })
    .catch(() => {})
$("#bell").onclick = async () => {
  if (!("Notification" in window) || !reg)
    return popup(
      "Wicket alerts",
      "<p>This browser needs a secure connection and notification support. You can still follow wickets in Commentary.</p>",
    )
  if (data?.pushKey && !user && !alerts) return login()
  try {
    if (!alerts && (await Notification.requestPermission()) !== "granted")
      return toast("Allow notifications in browser settings to enable alerts.")
    if (data?.pushKey && reg.pushManager) {
      if (!user) return login()
      const sub = alerts
        ? await reg.pushManager.getSubscription()
        : await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: data.pushKey })
      if (sub) await request("alerts", { subscription: sub, remove: alerts })
      if (alerts && sub) await sub.unsubscribe()
      livePush = !alerts
    }
    alerts = !alerts
    save("wickets", alerts)
    profile()
    toast(
      alerts
        ? livePush
          ? "Push alerts enabled."
          : "Wicket alerts enabled while this tab is open."
        : "Wicket alerts off.",
    )
  } catch (e) {
    toast("Could not change alerts. " + e.message)
  }
}
function notifyWicket(b) {
  if (b.wicket && alerts && !livePush && reg && Date.now() - b.at < 5000)
    reg.active?.postMessage({
      wicket: true,
      seq: b.seq,
      body: b.batter + " is out! " + b.team + " " + b.score.runs + "/" + b.score.wickets,
    })
}
function render() {
  score()
  predict()
  renderViews()
  renderChat()
  $("#mode").textContent = data.model
    ? "Model assisted · Verified match stats"
    : "Scorebook mode · Recorded facts only"
  save("krikScore", {
    seq: data.seq,
    at: data.at,
    state: data.state,
    balls: data.balls,
    next: null,
    notes: data.notes,
    chat: [],
    picks: [],
    leaderboard: [],
  })
}
function status(ok) {
  online = ok
  $("#live").textContent = ok ? "Live" : navigator.onLine ? "Reconnecting" : "Offline"
  $("#live").classList.toggle("online", ok)
  const warn = $("#warning")
  warn.hidden = ok
  if (!ok) {
    warn.innerHTML =
      (data ? "Saved score from " + new Date(data.at).toLocaleString() + "." : "Couldn’t load this match.") +
      '<button id="retry">Retry</button>'
    $("#retry").onclick = () => refresh().then(connect)
  }
  if (data) predict()
}
async function refresh() {
  if (fetching) return
  fetching = true
  try {
    const r = await request("snapshot")
    if (!data || r.seq >= data.seq || (r.at > data.at && r.seq < data.seq)) {
      if (data && r.seq > data.seq && !connected)
        r.balls.filter((b) => b.seq > data.seq).forEach(notifyWicket)
      data = r
      status(true)
      render()
    }
  } catch (e) {
    if (!connected) status(false)
  } finally {
    fetching = false
  }
}
function connect() {
  if (!navigator.onLine || (ws && ws.readyState < 2)) return
  clearTimeout(retry)
  // HTTP reconciliation may race a reconnect. Preserve the last socket
  // cursor independently so the stream still replays the entire gap.
  if (streamCursor === null) streamCursor = data?.seq ?? 0
  const socket = (ws = new WebSocket(
    (location.protocol === "https:" ? "wss://" : "ws://") +
      location.host +
      "/ws?matchId=demo&since=" +
      streamCursor,
  ))
  socket.onmessage = ({ data: raw }) => {
    if (ws !== socket) return
    const e = JSON.parse(raw)
    lastEvent = Date.now()
    if (e.type === "reset") streamCursor = null
    if (e.type === "ball") {
      if (e.seq > streamCursor + 1) { socket.close(); return }
      streamCursor = Math.max(streamCursor, e.seq)
    }
    if (!data || e.type === "reset") {
      if (e.type === "reset") data = null
      refresh()
      return
    }
    if (e.type === "ready") {
      connected = true
      backoff = 800
      status(true)
      if (e.seq === data.seq) {
        data.balls = data.balls.filter((b) => b.round === e.state.round)
        Object.assign(data, { state: e.state, at: e.at, next: e.next })
        render()
      }
      refresh()
    }
    if (e.type === "sync") {
      data.chat = e.chat
      data.leaderboard = e.leaderboard
      renderChat()
      renderViews()
    }
    if (e.type === "ball") {
      if (e.seq <= data.seq) return
      if (e.seq !== data.seq + 1) {
        socket.close()
        refresh()
        return
      }
      if (data.state.round !== e.round && e.state) {
        data.balls = []
        data.notes = []
        data.picks = []
        data.leaderboard = []
        page = 15
      }
      const { state, next, ...delivery } = e
      data.balls.push(delivery)
      data.seq = e.seq
      if (state) {
        Object.assign(data, { state, at: e.at, next })
        status(true)
        render()
        notifyWicket(e)
        if (e.overEnd || e.inningsEnd) setTimeout(refresh, 450)
      }
    }
    if (e.type === "commentary") {
      const b = data.balls.find((b) => b.seq === e.seq)
      if (b) {
        b.commentary = e.commentary
        renderTab()
      }
    }
    if (e.type === "summary" && e.round === data.state.round) refresh()
    if (e.type === "chat") addChat(e.message)
    if (e.type === "leaderboard" && data.state.round === e.round) {
      data.leaderboard = e.leaderboard
      renderViews()
    }
  }
  socket.onerror = () => socket.close()
  socket.onclose = () => {
    if (ws !== socket) return
    connected = false
    if (!navigator.onLine) status(false)
    retry = setTimeout(async () => {
      if (!data) await refresh()
      connect()
    }, backoff)
    backoff = Math.min(20000, backoff * 1.7)
  }
}
addEventListener("offline", () => {
  ws?.close()
  status(false)
})
addEventListener("online", () => {
  connect()
  refresh()
})
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    refresh()
    connect()
  }
})
async function init() {
  data = read("krikScore")
  if (data) {
    streamCursor = data.seq
    render()
    if (!navigator.onLine) status(false)
  }
  if (token) {
    try {
      storeLogin({ user: (await request("/api/auth/me")).user, token })
    } catch {}
  }
  profile()
  await refresh()
  connect()
  poll = setInterval(() => {
    if (connected && Date.now() - lastEvent > 6500) {
      ws.close()
      connected = false
    }
    if (!connected && navigator.onLine && ws?.readyState !== WebSocket.OPEN) refresh()
  }, 650)
  setInterval(() => {
    if (connected && !document.hidden) refresh()
  }, 12000)
}
init()

export const teams = [
  {
    name: "India",
    code: "IND",
    players: [
      "Rohit Sharma",
      "Yashasvi Jaiswal",
      "Virat Kohli",
      "Suryakumar Yadav",
      "Rishabh Pant",
      "Hardik Pandya",
      "Ravindra Jadeja",
      "Axar Patel",
      "Kuldeep Yadav",
      "Jasprit Bumrah",
      "Arshdeep Singh",
    ],
  },
  {
    name: "Australia",
    code: "AUS",
    players: [
      "Travis Head",
      "Mitchell Marsh",
      "Steve Smith",
      "Glenn Maxwell",
      "Marcus Stoinis",
      "Tim David",
      "Matthew Wade",
      "Pat Cummins",
      "Mitchell Starc",
      "Adam Zampa",
      "Josh Hazlewood",
    ],
  },
]
export const buckets = ["0-5", "6-10", "11+"]
export const bucketOf = (r) => buckets[r < 6 ? 0 : r < 11 ? 1 : 2]
export const points = (a, b) => [10, 3, 0][Math.abs(buckets.indexOf(a) - buckets.indexOf(b))]
export const overs = (n) => Math.floor(n / 6) + "." + (n % 6)
export const rate = (r, n) => (n ? +((6 * r) / n).toFixed(2) : 0)
export function initial(round = 1, first = null) {
  const innings = first ? 2 : 1
  return {
    round,
    innings,
    first,
    batting: teams[innings - 1].code,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: "0.0",
    runRate: 0,
    strike: 0,
    other: 1,
    extras: 0,
    overRuns: 0,
    thisOver: [],
    done: false,
    freeHit: false,
    bat: teams[innings - 1].players.map((name) => ({ name, r: 0, b: 0, f: 0, s: 0, out: null })),
    bowl: [9, 10, 8, 7, 6].map((i) => ({ name: teams[2 - innings].players[i], b: 0, r: 0, w: 0 })),
    bowler: 0,
  }
}
export function nextWindow(s) {
  if (s.done) return s.innings === 1 ? { innings: 2, over: 1 } : null
  if (!s.thisOver.length && !s.legalBalls) return { innings: s.innings, over: 1 }
  const over = Math.floor((s.legalBalls - s.thisOver.filter((x) => !["Wd", "Nb"].includes(x)).length) / 6) + 2
  return over <= 20 ? { innings: s.innings, over } : s.innings === 1 ? { innings: 2, over: 1 } : null
}
function outcome(free) {
  const x = Math.random()
  return x < 0.036
    ? "Wd"
    : x < 0.049
      ? "Nb"
      : x < 0.094 && !free
        ? "W"
        : x < 0.37
          ? "0"
          : x < 0.69
            ? "1"
            : x < 0.79
              ? "2"
              : x < 0.8
                ? "3"
                : x < 0.94
                  ? "4"
                  : "6"
}
const shots = {
  0: ["A firm block back to the bowler", "Straight to the fielder at point", "Beaten outside off stump"],
  1: ["Tucked away to midwicket", "A gentle push into the covers", "Clipped behind square"],
  2: ["Driven into the gap at deep cover", "Worked away into the leg side"],
  3: ["A long chase towards the rope"],
  4: ["A cracking drive through the covers", "Pulled away past square leg", "Cut away behind point"],
  6: ["Launched high over long-on", "Smashed into the stands at midwicket"],
  W: ["Through the gate and into the stumps", "The off stump goes flying"],
  Wd: ["Too far down the leg side"],
  Nb: ["Overstepping at the crease"],
}
export function advance(previous, seq, at = Date.now(), forced) {
  const s = previous.done
    ? previous.innings === 2
      ? initial(previous.round + 1)
      : initial(previous.round, card(previous))
    : structuredClone(previous)
  const over = Math.floor(s.legalBalls / 6) + 1
  const ball = (s.legalBalls % 6) + 1
  if (
    ball === 1 &&
    s.thisOver.length &&
    s.legalBalls &&
    s.thisOver.filter((x) => x !== "Wd" && x !== "Nb").length === 6
  ) {
    s.thisOver = []
    s.overRuns = 0
  }
  s.bowler = (over - 1) % 5
  const player = s.bat[s.strike],
    bowler = s.bowl[s.bowler]
  const code = forced ?? outcome(s.freeHit),
    legal = code !== "Wd" && code !== "Nb",
    wicket = code === "W"
  const runs = legal ? Number(code) || 0 : 1
  const shot = shots[code][Math.floor(Math.random() * shots[code].length)]
  const desc = {
    0: "no run",
    1: "one run",
    2: "two runs",
    3: "three runs",
    4: "four runs",
    6: "six runs",
    W: "bowled",
    Wd: "wide, one extra",
    Nb: "no-ball, one extra and a free hit",
  }[code]
  const delivery = {
    type: "ball",
    matchId: "demo",
    round: s.round,
    seq,
    at,
    innings: s.innings,
    over,
    ball,
    label: over - 1 + "." + ball,
    team: s.batting,
    batter: player.name,
    bowler: bowler.name,
    code,
    shot,
    desc,
    runs,
    wicket,
    legal,
    extra: legal ? null : code,
    freeHit: s.freeHit,
  }
  s.runs += runs
  s.overRuns += runs
  s.thisOver.push(code)
  bowler.r += runs
  if (!legal) {
    s.extras++
    if (code === "Nb") s.freeHit = true
  } else {
    s.freeHit = false
    s.legalBalls++
    player.b++
    bowler.b++
    player.r += runs
    if (runs === 4) player.f++
    if (runs === 6) player.s++
    if (wicket) {
      s.wickets++
      bowler.w++
      player.out = "b " + bowler.name
      if (s.wickets < 10) s.strike = s.wickets + 1
    }
    if ((runs % 2 === 1) !== (ball === 6)) [s.strike, s.other] = [s.other, s.strike]
  }
  s.done = s.legalBalls === 120 || s.wickets === 10 || !!(s.first && s.runs > s.first.runs)
  s.overs = overs(s.legalBalls)
  s.runRate = rate(s.runs, s.legalBalls)
  const overEnd = (legal && ball === 6) || s.done
  let commentary = shot + ", " + desc + "."
  if (wicket) commentary = shot + "! " + player.name + " is out for " + player.r + "."
  return {
    state: s,
    delivery: {
      ...delivery,
      commentary,
      overRuns: s.overRuns,
      overEnd,
      inningsEnd: s.done,
      batterRuns: player.r,
      score: {
        runs: s.runs,
        wickets: s.wickets,
        overs: s.overs,
        legalBalls: s.legalBalls,
        runRate: s.runRate,
      },
    },
  }
}
function card(s) {
  const { first, ...rest } = s
  return rest
}
export function highlights(s) {
  const top = s.bat.slice().sort((a, b) => b.r - a.r)[0]
  const best = s.bowl.filter((p) => p.b || p.r).sort((a, b) => b.w - a.w || a.r - b.r)[0]
  return [
    s.batting + " finished on " + s.runs + "/" + s.wickets + " in " + s.overs + " overs.",
    top.name + " led with " + top.r + " off " + top.b + " balls.",
    best.name + " took " + best.w + " wickets for " + best.r + " runs.",
  ]
}

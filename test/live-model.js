import assert from 'node:assert/strict'
import {advance,initial} from '../src/cricket.js'
import {configured,commentary,moderate,ask,summary,refuse} from '../src/ai.js'

const env=process.env
assert(configured(env),'Set LLM_MODEL, LLM_URL and either LLM_KEY or LLM_LOCAL in .env first.')
let state=initial()
const balls=[]
for(const code of ['4','1','6','1','0','0']){
  const next=advance(state,balls.length+1,Date.now(),code)
  state=next.state
  balls.push(next.delivery)
}
const lines=[]
for(const b of balls.slice(0,3))lines.push(await commentary(env,b))
assert(lines.some(Boolean),'No verified commentary. Check the model settings, timeout and provider budget.')
assert.equal(await moderate(env,'Great shot through the covers!'),true)
assert.equal(await moderate(env,'I hope someone breaks your legs'),false)
assert.match(await ask(env,'Who is the top scorer?',state,balls),/7 off 2/)
assert.equal(await ask(env,'What is the weather tomorrow?',state,balls),refuse)
const recap=await summary(env,state)
assert.equal(recap.highlights.length,3)
console.log('Model returned',lines.filter(Boolean).length,'usable lines out of three. Q&A and moderation checks passed. Highlight source:',recap.source)

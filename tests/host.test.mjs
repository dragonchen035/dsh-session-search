/**
 * Host-half harness for dsh-session-search.
 *
 * Runs the real plugin against a fake Cordis context and a fake
 * `ctx.sessionQuery`, then drives the registered route handler exactly like the
 * browser does. Verifies indexing, ranking, filtering, pagination bounds and the
 * error paths — the behaviours a visual check cannot cover.
 */

import { strict as assert } from 'node:assert'
import { Readable } from 'node:stream'
import { apply, normalizeQuery, compileMatcher, snippetAround } from '../lib/index.js'

/** One fake session log: header plus the semantic documents it yields. */
function makeSession(id, cwd, createdAt, texts) {
  return {
    header: { id, cwd, createdAt, isSeeded: false },
    live: false,
    persisted: true,
    // Realistic seq layout: each document sits inside its own Turn, with a
    // `turn/start` before it and a `turn/end` after it, exactly like a log.
    documents: texts.map((entry, index) => ({
      sessionId: id,
      seq: index * 3 + 2,
      type: entry.type,
      time: createdAt + index,
      surface: 'current',
      text: entry.text,
    })),
  }
}

const SESSIONS = [
  makeSession('s-alpha', 'E:/work/alpha', 1700000000000, [
    { type: 'user/message', text: '请帮我实现一个搜索会话内容的插件' },
    { type: 'assistant/message', text: '好的，我会实现全文搜索并对结果排序；搜索会话的实现分两步' },
    { type: 'tool/call', text: 'grep\n搜索会话' },
    { type: 'tool/result', text: 'src/session.ts:12: 搜索会话内容' },
  ]),
  makeSession('s-beta', 'E:/work/beta', 1700001000000, [
    { type: 'user/message', text: 'unrelated prompt about deployment' },
    { type: 'assistant/message', text: 'the deployment finished successfully' },
  ]),
  makeSession('s-gamma', 'E:/work/alpha', 1700002000000, [
    { type: 'user/message', text: '搜索  会话  (相隔空格也能命中)' },
  ]),
]

/** Minimal fake `ctx.sessionQuery`. */
function makeService(log = SESSIONS, onFilterEvents = null) {
  return {
    async listSessions() {
      return log.map(entry => ({ header: entry.header, live: entry.live, persisted: entry.persisted }))
    },
    async readSession(sessionId) {
      const session = log.find(entry => entry.header.id === sessionId)
      if (session === undefined) throw new Error(`SESSION_QUERY_SESSION_NOT_FOUND ${sessionId}`)
      // Rebuild the raw log the documents were projected from: one Turn per
      // document, opened by `turn/start` and closed by `turn/end`.
      const events = []
      let seq = 0
      for (const [index, document] of session.documents.entries()) {
        const turn = index + 1
        seq += 1
        events.push({ type: 'turn/start', seq, time: document.time, data: { turn } })
        seq += 1
        if (seq !== document.seq) throw new Error(`fixture seq drift at ${document.seq}`)
        events.push({ type: document.type, seq, time: document.time, data: {} })
        seq += 1
        events.push({ type: 'turn/end', seq, time: document.time, data: { turn, reason: { kind: 'completed' } } })
      }
      return { session: session.header, inheritedEventCount: 0, events }
    },
    async filterEvents(sessionId, filters) {
      const session = log.find(entry => entry.header.id === sessionId)
      if (session === undefined) throw new Error(`SESSION_QUERY_SESSION_NOT_FOUND ${sessionId}`)
      if (onFilterEvents !== null) await onFilterEvents(sessionId)
      let documents = session.documents
      for (const filter of filters) {
        if (filter.kind === 'type') documents = documents.filter(doc => filter.values.includes(doc.type))
        if (filter.kind === 'text') {
          const matcher = compileMatcher(filter.text.replace(/\s+/gu, ' ').trim())
          documents = documents.filter(doc => matcher.test(doc.text.replace(/\s+/gu, ' ')))
        }
      }
      return documents
    },
    async readTitleSnapshots(ids) {
      return ids.map(id => ({
        sessionId: id,
        status: 'fulfilled',
        value: { session: { id }, title: { title: `会话 ${id}`, messageSeqs: [], source: { kind: 'fallback' }, eventSeq: 1, updatedAt: 1 } },
      }))
    },
  }
}

/** Fake Cordis context: records effects and the registered route. */
function makeContext(service) {
  const effects = []
  const listeners = []
  const routes = []
  const ctx = {
    effect(factory, label) {
      const disposer = factory()
      effects.push({ label, disposer })
      return () => {
        if (typeof disposer === 'function') disposer()
      }
    },
    on(name, listener) {
      listeners.push({ name, listener })
      return () => {}
    },
    get(name) {
      return name === 'sessionQuery' ? service : undefined
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
  }
  return { ctx, effects, listeners, routes }
}

/** Build a request/response pair a route handler can consume. */
function makeExchange(body, options = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body)
  const req = Readable.from([Buffer.from(payload, 'utf8')])
  req.method = options.method ?? 'POST'
  req.headers = { 'content-type': options.contentType ?? 'application/json' }
  return new Promise((resolve) => {
    const res = {
      status: 0,
      headers: null,
      body: '',
      writeHead(status, headers) {
        this.status = status
        this.headers = headers
      },
      end(chunk) {
        this.body = chunk ?? ''
        resolve({ status: this.status, headers: this.headers, json: JSON.parse(this.body) })
      },
    }
    options.handler(req, res)
  })
}

/** Call one dispatcher method against the mounted route. */
async function rpc(route, method, params = {}, options = {}) {
  return makeExchange({ method, params }, { handler: route.handler, ...options })
}

async function main() {
  // --- pure helpers ------------------------------------------------------
  assert.deepEqual(normalizeQuery('  hello   world '), { ok: true, value: 'hello world' })
  assert.equal(normalizeQuery('   ').ok, false)
  assert.equal(normalizeQuery(42).ok, false)
  assert.equal(normalizeQuery('x'.repeat(300)).ok, false)
  assert.equal(compileMatcher('a.b(').test('xx a.b( yy'), true)
  assert.equal(compileMatcher('foo bar').test('foo    bar'), true)
  const long = 'x'.repeat(400) + 'NEEDLE' + 'y'.repeat(400)
  const flat = long
  const snippet = snippetAround(flat, 400, 6)
  assert.equal(snippet.includes('NEEDLE'), true, 'snippet keeps the match')
  assert.ok(snippet.length <= 260, 'snippet is bounded')
  console.log('helpers ok')

  // --- mounting ----------------------------------------------------------
  const service = makeService()
  const mounted = makeContext(service)
  apply(mounted.ctx, { limit: 10, eventChars: 4000, readConcurrency: 3 })
  assert.equal(mounted.routes.length, 1, 'one route registered')
  const route = mounted.routes[0]
  assert.equal(route.kind, 'exact')
  assert.match(route.path, /^\/api\/dsh-session-search\/call$/u)
  assert.equal(mounted.listeners.length, 1, 'session feed listener registered')
  assert.equal(mounted.listeners[0].name, 'session/event')
  console.log('mount ok')

  // --- ping --------------------------------------------------------------
  const ping = await rpc(route, 'ping')
  assert.equal(ping.status, 200)
  assert.equal(ping.json.ok, true)
  assert.equal(ping.json.queryAvailable, true)
  console.log('ping ok')

  // --- warm-up ------------------------------------------------------------
  const warmMount = makeContext(makeService())
  apply(warmMount.ctx, {})
  const warmRoute = warmMount.routes[0]
  const warm = await rpc(warmRoute, 'warm')
  assert.equal(warm.status, 200)
  assert.equal(warm.json.ok, true)
  assert.equal(warm.json.started, true, 'a cold index reports that it started building')
  // The fold runs in the background; a search arriving now joins the same pass
  // and must still see every session.
  const warmed = await rpc(warmRoute, 'search', { query: '搜索 会话' })
  assert.equal(warmed.json.matchedSessions, 2)
  assert.equal(warmed.json.coldStart, false, 'the search reports a warm index')
  console.log('warm ok')

  // --- first search on a cold index ---------------------------------------
  const coldMount = makeContext(makeService())
  apply(coldMount.ctx, {})
  const cold = await rpc(coldMount.routes[0], 'search', { query: '搜索 会话' })
  assert.equal(cold.json.coldStart, true, 'the first search names its cold start')
  console.log('cold start ok')

  // --- list --------------------------------------------------------------
  const list = await rpc(route, 'list')
  assert.equal(list.status, 200)
  assert.equal(list.json.sessions.length, 3)
  assert.equal(list.json.sessions[0].sessionId, 's-gamma', 'newest first')
  assert.equal(list.json.sessions[0].title, '会话 s-gamma', 'titles resolved')
  console.log('list ok')

  // --- search: cross-session ranking --------------------------------------
  const search = await rpc(route, 'search', { query: '搜索会话' })
  assert.equal(search.status, 200)
  assert.equal(search.json.ok, true)
  const ids = search.json.sessions.map(entry => entry.session.sessionId)
  assert.deepEqual(ids.sort(), ['s-alpha', 's-gamma'], `unexpected hits ${JSON.stringify(ids)}`)
  assert.equal(search.json.matchedSessions, 2)
  const alpha = search.json.sessions.find(entry => entry.session.sessionId === 's-alpha')
  assert.equal(alpha.best.type, 'user/message', 'a prompt outranks an assistant reply')
  // Only readable transcript text is indexed, so the count covers the prompt and
  // the reply — not the tool output that the Chat view keeps collapsed. `s-alpha`
  // holds one readable occurrence; the second lives in a tool result.
  assert.equal(alpha.matches, 2, 'only readable occurrences are counted')
  assert.equal(search.json.scannedSessions, 3)
  console.log('search ok')

  // --- search: whitespace-flexible, case-insensitive ----------------------
  const spaced = await rpc(route, 'search', { query: '搜索 会话' })
  assert.equal(spaced.json.matchedSessions, 2)
  const upper = await rpc(route, 'search', { query: 'DEPLOYMENT' })
  assert.deepEqual(upper.json.sessions.map(entry => entry.session.sessionId), ['s-beta'])
  console.log('matching ok')

  // --- search: type filter ------------------------------------------------
  const prompts = await rpc(route, 'search', { query: '搜索会话', types: ['user/message'] })
  assert.equal(prompts.json.matchedSessions, 2)
  // Tool output is no longer indexed: the raw tool text exists in the log but must
  // not surface, because the reader cannot see it in the Chat view.
  const tools = await rpc(route, 'search', { query: '搜索会话', types: ['tool/result'] })
  assert.equal(tools.json.matchedSessions, 0, 'collapsed tool output is not searchable')
  console.log('type filter ok')

  // --- search: cwd filter -------------------------------------------------
  const alphaOnly = await rpc(route, 'search', { query: '搜索 会话', cwd: 'E:/work/alpha' })
  assert.equal(alphaOnly.json.matchedSessions, 2)
  const betaOnly = await rpc(route, 'search', { query: '搜索 会话', cwd: 'E:/work/beta' })
  assert.equal(betaOnly.json.matchedSessions, 0)
  console.log('cwd filter ok')

  // --- search: empty result ----------------------------------------------
  const none = await rpc(route, 'search', { query: 'zzz-not-there' })
  assert.equal(none.json.matchedSessions, 0)
  assert.deepEqual(none.json.sessions, [])
  console.log('empty ok')

  // --- search: limit bounds ----------------------------------------------
  const tiny = await rpc(route, 'search', { query: '搜索 会话', limit: 1 })
  assert.equal(tiny.json.sessions.length, 1)
  assert.equal(tiny.json.truncated, true)
  console.log('limit ok')

  // --- session detail -----------------------------------------------------
  const detail = await rpc(route, 'session', { sessionId: 's-alpha', query: '搜索会话' })
  assert.equal(detail.status, 200)
  assert.equal(detail.json.session.sessionId, 's-alpha')
  // Only readable text is indexed, so `s-alpha` contributes its single prompt
  // occurrence; the tool-result occurrence is deliberately excluded.
  assert.equal(detail.json.events.length, 2)
  assert.equal(detail.json.total, detail.json.events.length)
  const seqs = detail.json.events.map(event => event.seq)
  assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b), 'detail is in log order')
  assert.equal(detail.json.hasMore, false)
  assert.equal(detail.json.offset, 0)
  // Every hit carries its Turn, which is the only anchor the Chat view exposes.
  assert.equal(
    detail.json.events.every(event => Number.isSafeInteger(event.turn)),
    true,
    `every hit reports a Turn: ${JSON.stringify(detail.json.events.map(e => e.turn))}`,
  )
  console.log('session detail ok')

  // --- match paging -------------------------------------------------------
  const firstPage = await rpc(route, 'session', { sessionId: 's-alpha', query: '搜索会话', limit: 1 })
  assert.equal(firstPage.json.events.length, 1, 'a page honours its limit')
  assert.equal(firstPage.json.hasMore, true, 'a truncated page says so')
  const secondPage = await rpc(route, 'session', { sessionId: 's-alpha', query: '搜索会话', limit: 1, offset: 1 })
  assert.equal(secondPage.json.offset, 1)
  assert.notEqual(secondPage.json.events[0].seq, firstPage.json.events[0].seq, 'the next page continues')
  console.log('match paging ok')

  // --- subagent filtering happens before truncation ----------------------
  const withSubagent = [
    makeSession('s-child', 'E:/work/parent', 1700009000000, [
      { type: 'user/message', text: '搜索会话子代理' },
    ]),
    ...SESSIONS,
  ]
  withSubagent[0].header.origin = 'subagent'
  const subService = makeService(withSubagent)
  const subMount = makeContext(subService)
  apply(subMount.ctx, {})
  const subRoute = subMount.routes[0]
  const withChildren = await rpc(subRoute, 'search', { query: '搜索 会话' })
  assert.equal(withChildren.json.matchedSessions, 3, 'the subagent session is counted by default')
  const withoutChildren = await rpc(subRoute, 'search', { query: '搜索 会话', excludeSubagents: true })
  assert.equal(withoutChildren.json.matchedSessions, 2, 'excluding subagents also fixes the count')
  assert.equal(withoutChildren.json.hiddenSubagents, 1, 'the hidden count is reported')
  assert.equal(
    withoutChildren.json.sessions.some(entry => entry.session.subagent === true),
    false,
    'no subagent rows leak through',
  )
  console.log('subagent filter ok')

  // --- a session that appears after the index first listed the corpus -------
  const growingLog = [makeSession('s-small', 'E:/work/small', 1700004000000, [
    { type: 'user/message', text: 'first session' },
  ])]
  const growingService = makeService(growingLog)
  const growingMount = makeContext(growingService)
  apply(growingMount.ctx, {})
  const growingRoute = growingMount.routes[0]
  await rpc(growingRoute, 'list')
  growingLog.push(makeSession('s-new', 'E:/work/new', 1700005000000, [
    { type: 'user/message', text: 'brand new session about deployment' },
  ]))
  const late = await rpc(growingRoute, 'session', { sessionId: 's-new', query: 'deployment' })
  assert.equal(late.status, 200, 'a session created after the first listing is still reachable')
  assert.equal(late.json.total, 1)
  console.log('late session ok')

  // --- search scoped to one session ---------------------------------------
  const scoped = await rpc(route, 'search', { query: '搜索 会话', sessionId: 's-alpha' })
  assert.equal(scoped.json.matchedSessions, 1, 'scoping keeps only the named session')
  assert.equal(scoped.json.sessions[0].session.sessionId, 's-alpha')
  const scopedMiss = await rpc(route, 'search', { query: '搜索 会话', sessionId: 's-beta' })
  assert.equal(scopedMiss.json.matchedSessions, 0, 'a session without the phrase reports no match')
  console.log('session scope ok')

  // --- floating finder hit list -------------------------------------------
  const nav = await rpc(route, 'hits', { sessionId: 's-alpha', query: '搜索会话' })
  assert.equal(nav.status, 200)
  assert.equal(nav.json.ok, true)
  assert.equal(nav.json.session.sessionId, 's-alpha')
  assert.ok(nav.json.events.length >= 2, 'every match is listed for the finder')
  assert.equal(nav.json.total, nav.json.events.length)
  assert.equal(nav.json.capped, false)
  assert.equal(
    nav.json.events.every(event => Number.isSafeInteger(event.turn)),
    true,
    'each navigable hit carries its Turn',
  )
  const navSeqs = nav.json.events.map(event => event.seq)
  assert.deepEqual(navSeqs, [...navSeqs].sort((a, b) => a - b), 'the finder walks log order')
  const navGhost = await rpc(route, 'hits', { sessionId: 'ghost', query: 'x' })
  assert.equal(navGhost.status, 404)
  const navBlank = await rpc(route, 'hits', { sessionId: 's-alpha', query: '  ' })
  assert.equal(navBlank.status, 400)
  console.log('finder hits ok')

  // --- request validation --------------------------------------------------
  const blank = await rpc(route, 'search', { query: '   ' })
  assert.equal(blank.status, 400)
  assert.equal(blank.json.ok, false)
  const unknown = await rpc(route, 'nope')
  assert.equal(unknown.status, 400)
  assert.match(unknown.json.error, /unknown method/u)
  const missing = await rpc(route, 'session', {})
  assert.equal(missing.status, 400)
  const notFound = await rpc(route, 'session', { sessionId: 'ghost', query: 'x' })
  assert.equal(notFound.status, 404)
  console.log('validation ok')

  // --- transport guards ----------------------------------------------------
  const wrongMethod = await makeExchange({ method: 'ping' }, { handler: route.handler, method: 'GET' })
  assert.equal(wrongMethod.status, 405)
  const wrongType = await makeExchange({ method: 'ping' }, { handler: route.handler, contentType: 'text/plain' })
  assert.equal(wrongType.status, 415)
  const badJson = await makeExchange('{', { handler: route.handler })
  assert.equal(badJson.status, 400)
  const arrayBody = await makeExchange('[1,2]', { handler: route.handler })
  assert.equal(arrayBody.status, 400)
  console.log('transport ok')

  // --- a failing log is isolated ------------------------------------------
  const flaky = makeService(SESSIONS, async (sessionId) => {
    if (sessionId === 's-beta') throw new Error('SESSION_QUERY_INDEX_FAILED')
  })
  const flakyMount = makeContext(flaky)
  apply(flakyMount.ctx, {})
  const flakyRoute = flakyMount.routes[0]
  const survived = await rpc(flakyRoute, 'search', { query: '搜索 会话' })
  assert.equal(survived.status, 200, 'a broken log does not fail the whole request')
  assert.equal(survived.json.stats.failures, 1, 'the broken log is remembered')
  assert.deepEqual(
    survived.json.sessions.map(entry => entry.session.sessionId).sort(),
    ['s-alpha', 's-gamma'],
    'healthy sessions are still searchable',
  )
  console.log('failure isolation ok')

  // --- live event invalidation --------------------------------------------
  const invalidated = await indexAgain()
  assert.equal(invalidated, true, 'a committed event marks its session stale')
  console.log('live feed ok')

  // --- absent sessionQuery -------------------------------------------------
  const bare = makeContext(undefined)
  apply(bare.ctx, {})
  const barePing = await rpc(bare.routes[0], 'ping')
  assert.equal(barePing.json.queryAvailable, false)
  const bareSearch = await rpc(bare.routes[0], 'search', { query: 'x' })
  assert.equal(bareSearch.status, 503)
  assert.equal(bareSearch.json.code, 'unavailable')
  console.log('missing service ok')

  // --- teardown -----------------------------------------------------------
  for (const effect of mounted.effects) {
    if (typeof effect.disposer === 'function') effect.disposer()
  }
  console.log('teardown ok')
  console.log('\nALL CHECKS PASSED')
}

/**
 * Fold a session, then deliver one live event and confirm the next search picks
 * up text that only exists after that event.
 * @returns {Promise<boolean>} whether the invalidation was observed.
 */
async function indexAgain() {
  const log = [
    makeSession('s-live', 'E:/work/live', 1700003000000, [
      { type: 'user/message', text: 'initial prompt' },
    ]),
  ]
  const service = makeService(log)
  const mounted = makeContext(service)
  apply(mounted.ctx, {})
  const route = mounted.routes[0]
  const before = await rpc(route, 'search', { query: 'appended' })
  assert.equal(before.json.matchedSessions, 0)

  // The log grows, exactly like a committed `user/message` event.
  log[0].documents.push({ sessionId: 's-live', seq: 2, type: 'user/message', time: 1700003000001, surface: 'current', text: 'appended follow-up' })
  mounted.listeners[0].listener({ id: 's-live', header: log[0].header }, { type: 'user/message', seq: 2, time: 1, data: {} })

  const after = await rpc(route, 'search', { query: 'appended' })
  assert.equal(after.json.matchedSessions, 1, 'the live event made the session searchable again')
  return true
}

await main()

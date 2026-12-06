/**
 * dsh-session-search — host half.
 *
 * Mounts the `/api/dsh-session-search/call` dispatcher and owns the derived
 * text index the panel queries.
 *
 * Why this plugin exists: `ctx.sessionQuery.searchSessions` is the shipped
 * full-text search, but it is opt-in — the base composition mounts the SQLite
 * backend with `openAt: never`, so out of the box the sidebar only matches
 * session titles. This plugin does not flip that deployment-wide switch. It
 * keeps its own rebuildable text cache and scans it with
 * `ctx.sessionQuery.filterEvents()`, the provider-independent reader that keeps
 * working with full-text search disabled.
 *
 * The cache is a cache of the session log, never a second source of truth:
 *
 *  - text per event comes from `filterEvents`, so it is exactly the shipped
 *    semantic extraction (user and assistant text, tool names and arguments,
 *    tool results, todos, failed turn reasons);
 *  - a log that cannot be read is remembered with a cooldown, so one broken log
 *    cannot wedge the panel;
 *  - a session is folded again only after its log moved.
 */

/** Stable cordis plugin name. */
export const name = 'dsh-session-search'

/** The web carrier is the only hard dependency; everything else is soft. */
export const inject = ['webServer']

/** Route path of the JSON dispatcher. */
export const SESSION_SEARCH_API = '/api/dsh-session-search/call'

/** Longest query text accepted from the browser. */
const MAX_QUERY_CHARS = 200

/** Longest caller-facing error text returned or logged. */
const MAX_ERROR_CHARS = 200

/** Failed session logs remembered before the oldest entry is dropped. */
const FAILURE_MEMORY = 400

/** Cooldown before a failed session log is read again (ms). */
const FAILURE_COOLDOWN_MS = 60_000

/** Hard cap on rows one response may carry. */
const MAX_HITS = 50

/** Hard cap on one session's match page. */
const MAX_EVENT_HITS = 100

/** Hard cap on the ordered hit list the floating finder walks. */
const MAX_NAV_HITS = 500

/** Longest snippet, title and path one row carries. */
const MAX_SNIPPET_CHARS = 240
const MAX_TITLE_CHARS = 160
const MAX_PATH_CHARS = 200

/**
 * Event types whose text the reader can actually see in the Chat view.
 *
 * Only messages qualify: `tool/call` and `tool/result` hold the raw tool output,
 * which DSH renders inside a collapsed process group. Indexing them made the
 * finder report matches the reader could never see — searching "panic" returned
 * thirty stops that were mostly tool output such as raw `ramoops` dumps, and every
 * jump landed on empty space. A find bar should only promise what is on screen.
 */
const SEARCHABLE_TYPES = ['user/message', 'assistant/message']

/** A caller mistake the dispatcher can name with a stable code. */
class BadRequestError extends Error {
  /**
   * @param {string} message caller-facing text.
   * @param {string} code stable machine code.
   */
  constructor(message, code = 'bad-request') {
    super(message)
    this.name = 'BadRequestError'
    this.code = code
  }
}

/**
 * Truncate one string to a bounded length.
 * @param {unknown} value candidate text.
 * @param {number} limit maximum characters.
 * @returns {string} bounded text.
 */
function clip(value, limit) {
  if (typeof value !== 'string') return ''
  return value.length <= limit ? value : `${value.slice(0, Math.max(0, limit - 1))}…`
}

/**
 * Render one thrown value for a log line or a caller-facing error field.
 * @param {unknown} error thrown value.
 * @returns {string} bounded message.
 */
function describe(error) {
  if (error instanceof Error) return clip(error.message, MAX_ERROR_CHARS)
  return clip(String(error), MAX_ERROR_CHARS)
}

/**
 * Collapse whitespace so offsets and snippets share one coordinate space.
 * @param {string} text source text.
 * @returns {string} single-line text.
 */
function flatten(text) {
  return text.replace(/\s+/gu, ' ').trim()
}

/**
 * Normalize one query the way the panel's users type it.
 * @param {unknown} value raw query.
 * @returns {{ok: true, value: string} | {ok: false, reason: string}} outcome.
 */
export function normalizeQuery(value) {
  if (typeof value !== 'string') return { ok: false, reason: 'query must be a string' }
  const collapsed = flatten(value)
  if (collapsed === '') return { ok: false, reason: 'query must not be blank' }
  if (collapsed.length > MAX_QUERY_CHARS) {
    return { ok: false, reason: `query must be at most ${MAX_QUERY_CHARS} characters` }
  }
  return { ok: true, value: collapsed }
}

/** Scripts written without spaces between words; a space there is a word boundary, not a character. */
const CJK_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/u

/**
 * Build one case-insensitive matcher for a query.
 *
 * The query is literal text: every regular-expression metacharacter is escaped,
 * so a query such as `a.b(` is searched, never executed. Space-separated words
 * must appear in order. Around CJK characters the separator is optional, because
 * scripts written without spaces make `搜索会话` and `搜索 会话` the same intent.
 * @param {string} query normalized query text.
 * @returns {RegExp} matcher over whitespace-collapsed text.
 */
export function compileMatcher(query) {
  const words = query.split(' ').filter(part => part !== '')
  const pattern = words
    .map((word, index) => {
      const escaped = escapeLiteral(word)
      if (index === 0) return escaped
      const previous = words[index - 1]
      const separator = CJK_CHAR.test(previous.slice(-1)) && CJK_CHAR.test(word.slice(0, 1))
        ? '\\s*'
        : '\\s+'
      return `${separator}${escaped}`
    })
    .join('')
  return new RegExp(pattern, 'iu')
}

/**
 * Escape one literal phrase for a regular expression, allowing optional
 * whitespace between adjacent CJK characters.
 * @param {string} word literal phrase.
 * @returns {string} escaped pattern fragment.
 */
function escapeLiteral(word) {
  const chars = [...word].map(char => char.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
  let pattern = ''
  for (let index = 0; index < chars.length; index += 1) {
    if (index > 0 && CJK_CHAR.test([...word][index - 1]) && CJK_CHAR.test([...word][index])) {
      pattern += '\\s*'
    }
    pattern += chars[index]
  }
  return pattern
}

/**
 * Cut one matched context window out of a collapsed text.
 * @param {string} flat whitespace-collapsed source text.
 * @param {number} index match offset inside {@link flat}.
 * @param {number} length matched length.
 * @returns {string} bounded snippet centered on the match.
 */
export function snippetAround(flat, index, length) {
  if (flat.length <= MAX_SNIPPET_CHARS) return flat
  const half = Math.max(0, Math.floor((MAX_SNIPPET_CHARS - length) / 2))
  const start = Math.max(0, Math.min(index - half, flat.length - MAX_SNIPPET_CHARS))
  const piece = flat.slice(start, start + MAX_SNIPPET_CHARS)
  return `${start > 0 ? '…' : ''}${piece}${start + MAX_SNIPPET_CHARS < flat.length ? '…' : ''}`
}

/**
 * Rank one matched document. A prompt outranks an answer, an answer outranks a
 * tool call, and a tool result ranks lowest; a multi-word phrase outranks a
 * single token, and a shorter (denser) text wins over a longer one of its kind.
 * @param {{flat: string, type: string}} document matched document.
 * @param {RegExpExecArray} match the match itself.
 * @returns {number} comparable score.
 */
function scoreMatch(document, match) {
  // Only message types are indexed now, so the user's own words outrank the
  // assistant's reply; the tool-output tier is gone with the indexing change.
  const kind = document.type === 'user/message' ? 2 : 1
  const phrase = /\s/u.test(match[0]) ? 2 : 0
  const density = Math.min(1, match[0].length / Math.max(1, document.flat.length)) * 2
  return kind + phrase + density
}

/** Cached, searchable text of one session log. */
class SessionDocuments {
  constructor() {
    /** @type {Array<{seq: number, type: string, time: number, text: string, flat: string}>} */
    this.docs = []
  }
}

/** The session-corpus text index. */
class SessionSearchIndex {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
   * @param {() => {eventChars: number, readConcurrency: number}} options live config reader.
   */
  constructor(ctx, options) {
    this.ctx = ctx
    this.options = options
    /** @type {Map<string, SessionDocuments>} */
    this.documents = new Map()
    /** @type {Map<string, any>} logical session record by id, newest list wins. */
    this.records = new Map()
    /** Session ids whose log moved since they were last folded. */
    this.dirty = new Set()
    /** @type {Map<string, {count: number, lastError: string, at: number}>} */
    this.failures = new Map()
    /** @type {Map<string, Promise<void>>} folds in flight, so two callers share one read. */
    this.inflight = new Map()
    /** Newest-known log-backed title per session id. */
    this.titles = new Map()
    /** Session ids in corpus order (oldest first), as of the last listing. */
    this.order = []
    /** Whether the corpus has been listed at least once. */
    this.listed = false
    /** Monotone counter raised whenever the document cache changes. */
    this.generation = 0
  }

  /**
   * Note one committed event: its session needs folding again.
   * @param {any} session session that owns the event.
   * @param {any} event committed event.
   */
  observe(session, event) {
    const id = session?.id
    if (typeof id !== 'string' || id === '') return
    const header = session.header
    if (header?.origin === 'subagent') return
    if (event?.type === 'session/title') {
      const title = event.data?.title
      if (typeof title === 'string' && title.trim() !== '') {
        this.titles.set(id, clip(flatten(title), MAX_TITLE_CHARS))
      }
      return
    }
    this.dirty.add(id)
  }

  /**
   * Resolve the session query service, tolerating a composition without it.
   * @returns {any} the service, or undefined.
   */
  query() {
    const service = this.ctx.get('sessionQuery')
    return service === undefined ? null : service
  }

  /** Forget every cached document and re-list the corpus on the next request. */
  reset() {
    this.documents.clear()
    this.dirty.clear()
    this.failures.clear()
    this.titles.clear()
    this.order = []
    this.listed = false
    this.generation += 1
  }

  /**
   * Read the logical corpus and refresh the cached records and order.
   * @param {any} query live `ctx.sessionQuery` service.
   * @returns {Promise<any[]>} records, newest session first.
   */
  async list(query) {
    let records = []
    try {
      const raw = await query.listSessions()
      if (Array.isArray(raw)) records = raw
    } catch (error) {
      console.warn(`[dsh-session-search] session list failed: ${describe(error)}`)
      return [...this.records.values()]
    }
    this.remember(records)
    return this.ordered()
  }

  /**
   * The cached records in panel order (newest session first).
   * @returns {any[]} records.
   */
  ordered() {
    const records = []
    for (const id of this.order) {
      const record = this.records.get(id)
      if (record !== undefined) records.push(record)
    }
    return records
  }

  /**
   * Record the corpus, dropping cache entries whose session disappeared.
   * @param {readonly any[]} records logical session records.
   */
  remember(records) {
    const known = new Set()
    this.records = new Map()
    for (const record of records) {
      const id = record?.header?.id
      if (typeof id !== 'string' || id === '') continue
      known.add(id)
      this.records.set(id, record)
    }
    for (const id of [...this.documents.keys()]) {
      if (!known.has(id)) this.documents.delete(id)
    }
    for (const id of [...this.dirty]) {
      if (!known.has(id)) this.dirty.delete(id)
    }
    for (const id of [...this.titles.keys()]) {
      if (!known.has(id)) this.titles.delete(id)
    }
    // Newest session first: the tie-break between equally ranked hits follows
    // recency, and the panel's browse list reads this order directly.
    this.order = records
      .map(record => ({
        id: record?.header?.id,
        createdAt: Number(record?.header?.createdAt) || 0,
      }))
      .filter(entry => typeof entry.id === 'string' && entry.id !== '')
      .sort((left, right) => right.createdAt - left.createdAt)
      .map(entry => entry.id)
    this.listed = true
  }

  /**
   * Whether every known session is already folded and no fold is in flight.
   * @returns {boolean} true when a search would not need to read any log.
   */
  isWarm() {
    if (!this.listed) return false
    if (this.order.length !== this.documents.size) return false
    if (this.inflight.size > 0) return false
    for (const id of this.order) {
      if (!this.documents.has(id) && !this.failures.has(id)) return false
    }
    return true
  }

  /**
   * Fold every session that needs it, then answer the resulting generation.
   * @param {readonly string[]} scope session ids the caller cares about; empty
   *   means every session that needs folding.
   * @returns {Promise<number>} the served generation.
   */
  async refresh(scope) {
    const query = this.query()
    if (query === null) return this.generation
    if (!this.listed) {
      // Re-list the corpus first: a request may arrive after a session was
      // created or archived in another window.
      await this.list(query)
    }
    const wanted = scope.length > 0 ? scope : this.order
    const pending = []
    for (const id of wanted) {
      if (!this.records.has(id)) continue
      if (this.inCooldown(id)) continue
      if (this.documents.has(id) && !this.dirty.has(id)) continue
      pending.push(id)
    }
    if (pending.length === 0) return this.generation
    await this.fold(pending, query)
    this.generation += 1
    return this.generation
  }

  /**
   * Whether one session log failed recently enough to skip this pass.
   * @param {string} id session id.
   * @returns {boolean} true while its cooldown holds.
   */
  inCooldown(id) {
    const failure = this.failures.get(id)
    if (failure === undefined) return false
    if (Date.now() - failure.at < FAILURE_COOLDOWN_MS) return true
    this.failures.delete(id)
    return false
  }

  /**
   * Fold the given sessions with bounded concurrency.
   * @param {readonly string[]} ids sessions to fold.
   * @param {any} query live `ctx.sessionQuery` service.
   * @returns {Promise<void>} resolves after every session settled.
   */
  async fold(ids, query) {
    const { readConcurrency } = this.options()
    let cursor = 0
    const worker = async () => {
      while (cursor < ids.length) {
        const id = ids[cursor]
        cursor += 1
        await this.foldOne(id, query)
      }
    }
    const workers = []
    for (let index = 0; index < Math.max(1, Math.min(readConcurrency, ids.length)); index += 1) {
      workers.push(worker())
    }
    await Promise.all(workers)
  }

  /**
   * Fold one session log, sharing an in-flight read with concurrent callers.
   * @param {string} id session id.
   * @param {any} query live `ctx.sessionQuery` service.
   * @returns {Promise<void>} resolves after the cache entry is updated.
   */
  async foldOne(id, query) {
    const existing = this.inflight.get(id)
    if (existing !== undefined) return existing
    const run = this.readOne(id, query).finally(() => {
      this.inflight.delete(id)
    })
    this.inflight.set(id, run)
    return run
  }

  /**
   * Read one session log into text documents.
   *
   * Two reads share one replay: `filterEvents` supplies the semantic text (the
   * same extraction DSH itself indexes), and `readSession` supplies each
   * event's Turn, which the Chat view renders as `data-chat-turn`. Without that
   * number a jump can only land on the session, not on the sentence.
   * @param {string} id session id.
   * @param {any} query live `ctx.sessionQuery` service.
   * @returns {Promise<void>} resolves after the cache entry is updated.
   */
  async readOne(id, query) {
    try {
      // A `type` clause returns every searchable semantic document without
      // running the literal-text predicate, so one call yields the whole log.
      const raw = await query.filterEvents(id, [{ kind: 'type', values: SEARCHABLE_TYPES }])
      const turns = await this.turnMap(id, query)
      const { eventChars } = this.options()
      const state = new SessionDocuments()
      for (const document of raw) {
        const text = typeof document.text === 'string' ? document.text : ''
        if (text === '') continue
        const seq = Number(document.seq) || 0
        state.docs.push({
          seq,
          type: String(document.type),
          time: Number(document.time) || 0,
          turn: turns.get(seq) ?? null,
          text: clip(text, eventChars),
          flat: flatten(text).slice(0, eventChars),
        })
      }
      this.documents.set(id, state)
      this.dirty.delete(id)
      this.failures.delete(id)
    } catch (error) {
      const message = describe(error)
      const previous = this.failures.get(id)
      this.failures.set(id, { count: (previous?.count ?? 0) + 1, lastError: message, at: Date.now() })
      this.dirty.delete(id)
      if (this.failures.size > FAILURE_MEMORY) {
        const oldest = this.failures.keys().next()
        if (!oldest.done) this.failures.delete(oldest.value)
      }
      console.warn(`[dsh-session-search] session ${id} could not be indexed: ${message}`)
    }
  }

  /**
   * Map each event sequence number to the Turn that contains it.
   *
   * A turn opens at `turn/start` and every later event inherits that number, so
   * one ordered pass is enough. The map is best-effort: a session whose log
   * cannot be replayed still yields searchable text, just no jump target.
   * @param {string} id session id.
   * @param {any} query live `ctx.sessionQuery` service.
   * @returns {Promise<Map<number, number|null>>} seq to turn.
   */
  async turnMap(id, query) {
    /** @type {Map<number, number|null>} */
    const turns = new Map()
    let snapshot
    try {
      snapshot = await query.readSession(id)
    } catch {
      return turns
    }
    const events = Array.isArray(snapshot?.events) ? snapshot.events : []
    let current = null
    for (const event of events) {
      if (event === null || typeof event !== 'object') continue
      // The payload is nested under `data` for a raw log event, but a snapshot may
      // already expose the flattened fields. Reading both keeps the map usable
      // whichever shape the query service returns.
      const data = event.data ?? event
      const turn = Number(data?.turn)
      if (event.type === 'turn/start' && Number.isSafeInteger(turn)) current = turn
      if (event.type === 'turn/end') {
        turns.set(Number(event.seq), current)
        current = null
        continue
      }
      turns.set(Number(event.seq), current)
    }
    return turns
  }

  /**
   * Whether one session has a folded document cache.
   * @param {string} id session id.
   * @returns {boolean} true when the session was folded.
   */
  has(id) {
    return this.documents.has(id)
  }

  /**
   * Read one session record.
   * @param {string} id session id.
   * @returns {any} the record, or undefined.
   */
  recordOf(id) {
    return this.records.get(id)
  }

  /**
   * Search the cached documents, keeping the best match per session.
   * @param {string} query normalized query text.
   * @param {readonly string[]|null} types event types to restrict to, or null.
   * @returns {{hits: Array<object>, total: number, scannedSessions: number}} hits.
   */
  search(query, types) {
    const matcher = compileMatcher(query)
    const hits = []
    let scannedSessions = 0
    for (const id of this.order) {
      const state = this.documents.get(id)
      if (state === undefined) continue
      scannedSessions += 1
      let best = null
      for (const document of state.docs) {
        if (types !== null && !types.includes(document.type)) continue
        const match = matcher.exec(document.flat)
        if (match === null) continue
        const score = scoreMatch(document, match)
        if (best === null || score > best.score) {
          best = {
            sessionId: id,
            seq: document.seq,
            type: document.type,
            time: document.time,
            turn: document.turn ?? null,
            score,
            snippet: snippetAround(document.flat, match.index, match[0].length),
          }
        }
      }
      if (best !== null) hits.push(best)
    }
    hits.sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score
      if (right.time !== left.time) return right.time - left.time
      return left.sessionId < right.sessionId ? -1 : left.sessionId > right.sessionId ? 1 : 0
    })
    return { hits, total: hits.length, scannedSessions }
  }

  /**
   * Every match inside one session, in log order.
   * @param {string} id session id.
   * @param {string} query normalized query text.
   * @returns {{events: Array<object>, total: number}} matches.
   */
  matchesIn(id, query) {
    const state = this.documents.get(id)
    if (state === undefined) return { events: [], total: 0 }
    const matcher = compileMatcher(query)
    const events = []
    for (const document of state.docs) {
      const match = matcher.exec(document.flat)
      if (match === null) continue
      events.push({
        seq: document.seq,
        type: document.type,
        time: document.time,
        // The Turn the Chat view can scroll to; null when the log could not be
        // replayed for turn numbers.
        turn: document.turn ?? null,
        snippet: snippetAround(document.flat, match.index, match[0].length),
      })
    }
    events.sort((left, right) => left.seq - right.seq)
    return { events, total: events.length }
  }

  /**
   * Counters for the panel header.
   * @returns {{sessions: number, documents: number, failures: number, generation: number}} counters.
   */
  stats() {
    let documents = 0
    for (const state of this.documents.values()) documents += state.docs.length
    return {
      sessions: this.documents.size,
      documents,
      failures: this.failures.size,
      generation: this.generation,
    }
  }

  /**
   * Fill in missing titles from the log-backed title fold.
   * @param {any} query live `ctx.sessionQuery` service.
   * @param {readonly string[]} ids sessions to resolve.
   * @returns {Promise<void>} resolves after the attempt.
   */
  async resolveTitles(query, ids) {
    const missing = ids.filter(id => typeof id === 'string' && id !== '' && !this.titles.has(id))
    if (missing.length === 0 || typeof query.readTitleSnapshots !== 'function') return
    try {
      const observations = await query.readTitleSnapshots(missing)
      for (const observation of observations) {
        if (observation?.status !== 'fulfilled') continue
        const title = observation.value?.title?.title
        if (typeof title !== 'string' || title.trim() === '') continue
        this.titles.set(observation.sessionId, clip(flatten(title), MAX_TITLE_CHARS))
      }
    } catch {
      // Titles are decoration: the panel stays usable without them.
    }
  }

  /**
   * The compact row the panel renders for one session.
   * @param {any} record logical session record.
   * @returns {object} panel row.
   */
  row(record) {
    const header = record?.header ?? {}
    const id = String(header.id ?? '')
    return {
      sessionId: id,
      title: this.titles.get(id) ?? '',
      cwd: typeof header.cwd === 'string' ? clip(header.cwd, MAX_PATH_CHARS) : null,
      createdAt: Number(header.createdAt) || 0,
      live: record?.live === true,
      persisted: record?.persisted === true,
      subagent: header.origin === 'subagent',
      agentPreset: typeof header.agentPreset === 'string' ? header.agentPreset : null,
    }
  }
}

/**
 * Read one bounded JSON body.
 * @param {import('node:http').IncomingMessage} req request stream.
 * @param {number} limit maximum bytes.
 * @returns {Promise<{ok: true, value: any} | {ok: false, status: number, reason: string}>} outcome.
 */
async function readJsonBody(req, limit) {
  const chunks = []
  let size = 0
  try {
    for await (const chunk of req) {
      size += chunk.length
      if (size > limit) return { ok: false, status: 413, reason: 'request body is too large' }
      chunks.push(chunk)
    }
  } catch {
    return { ok: false, status: 400, reason: 'request body could not be read' }
  }
  if (size === 0) return { ok: true, value: {} }
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return { ok: false, status: 400, reason: 'request body must be valid JSON' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, status: 400, reason: 'request body must be a JSON object' }
  }
  return { ok: true, value: parsed }
}

/**
 * Write one JSON response. The body is serialized before the status line, so a
 * serialization failure cannot leave a truncated 200 behind.
 * @param {import('node:http').ServerResponse} res response.
 * @param {number} status HTTP status.
 * @param {unknown} body JSON body.
 */
function writeJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  })
  res.end(payload)
}

/**
 * Flatten the loader config. Volatile fields arrive as frozen `{ get() }`
 * references whose value changes in place, so they are unwrapped on every read.
 * @param {any} config loader-provided config.
 * @returns {{limit: number, eventChars: number, readConcurrency: number}} resolved options.
 */
function resolveOptions(config) {
  /** @type {Record<string, unknown>} */
  const flat = {}
  if (config !== null && typeof config === 'object') {
    for (const [key, value] of Object.entries(config)) {
      if (
        value !== null
        && typeof value === 'object'
        && !Array.isArray(value)
        && typeof (/** @type {any} */ (value).get) === 'function'
      ) {
        try {
          flat[key] = /** @type {any} */ (value).get()
        } catch {
          // Keep the default for a field that cannot be read.
        }
      } else {
        flat[key] = value
      }
    }
  }
  const number = (value, fallback, min, max) => {
    const parsed = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(parsed)) return fallback
    return Math.max(min, Math.min(max, Math.floor(parsed)))
  }
  return {
    limit: number(flat.limit, 40, 1, MAX_HITS),
    eventChars: number(flat.eventChars, 4000, 200, 20_000),
    readConcurrency: number(flat.readConcurrency, 5, 1, 32),
  }
}

/**
 * Plugin body.
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 * @param {any} config loader-provided config.
 */
export function apply(ctx, config) {
  const options = () => resolveOptions(config)
  const index = new SessionSearchIndex(ctx, options)

  /**
   * Resolve the query service or fail with a nameable code.
   * @returns {any} the service.
   */
  const requireQuery = () => {
    const query = index.query()
    if (query === null) {
      throw new BadRequestError('session query is not available in this profile', 'unavailable')
    }
    return query
  }

  /**
   * Answer one dispatcher call.
   * @param {string} method request method name.
   * @param {Record<string, any>} params request params.
   * @returns {Promise<object>} reply payload.
   */
  const dispatch = async (method, params) => {
    if (method === 'ping') {
      return {
        ok: true,
        version: 1,
        queryAvailable: index.query() !== null,
        stats: index.stats(),
      }
    }
    const query = requireQuery()
    const cwd = typeof params.cwd === 'string' && params.cwd !== '' ? params.cwd : null
    // Restricting to one Session is how the panel answers "search this
    // conversation"; an unknown id is a caller mistake, not an empty result.
    const onlySession = typeof params.sessionId === 'string' && params.sessionId !== ''
      ? params.sessionId
      : null

    if (method === 'list') {
      const records = await index.list(query)
      const matching = cwd === null
        ? records
        : records.filter(record => record?.header?.cwd === cwd)
      const limit = Math.max(1, Math.min(MAX_HITS, Number(params.limit) || 20))
      const page = matching.slice(0, limit)
      await index.resolveTitles(query, page.map(record => String(record?.header?.id ?? '')))
      return {
        ok: true,
        sessions: page.map(record => index.row(record)),
        total: matching.length,
        truncated: matching.length > page.length,
        stats: index.stats(),
      }
    }

    if (method === 'search') {
      const normalized = normalizeQuery(params.query)
      if (!normalized.ok) throw new BadRequestError(normalized.reason)
      const types = Array.isArray(params.types) && params.types.length > 0
        ? params.types.filter(type => SEARCHABLE_TYPES.includes(type))
        : null
      const excludeSubagents = params.excludeSubagents === true
      const cold = index.stats().sessions === 0
      await index.refresh([])
      const result = index.search(normalized.value, types)
      const limit = Math.max(1, Math.min(MAX_HITS, Number(params.limit) || options().limit))
      const rows = []
      let matched = 0
      let hiddenSubagents = 0
      for (const hit of result.hits) {
        const record = index.recordOf(hit.sessionId)
        if (record === undefined) continue
        if (cwd !== null && record.header?.cwd !== cwd) continue
        if (onlySession !== null && hit.sessionId !== onlySession) continue
        // Filters narrow the candidate set before ranking is truncated, so the
        // reported counts and the returned rows describe the same corpus.
        if (excludeSubagents && record.header?.origin === 'subagent') {
          hiddenSubagents += 1
          continue
        }
        matched += 1
        if (rows.length >= limit) continue
        rows.push({
          session: index.row(record),
          matches: index.matchesIn(hit.sessionId, normalized.value).total,
          best: {
            seq: hit.seq,
            type: hit.type,
            time: hit.time,
            turn: hit.turn ?? null,
            snippet: hit.snippet,
          },
        })
      }
      await index.resolveTitles(query, rows.map(entry => entry.session.sessionId))
      return {
        ok: true,
        query: normalized.value,
        coldStart: cold,
        scannedSessions: result.scannedSessions,
        matchedSessions: matched,
        hiddenSubagents,
        sessions: rows,
        truncated: matched > rows.length,
        stats: index.stats(),
      }
    }

    if (method === 'warm') {
      // Build the index ahead of the first keystroke so the first search answers
      // like every later one. The reply is immediate: the fold continues in the
      // background and a concurrent search joins the same in-flight pass.
      const started = !index.isWarm()
      void index.refresh([]).catch((error) => {
        console.warn(`[dsh-session-search] warm-up failed: ${describe(error)}`)
      })
      return { ok: true, started, stats: index.stats() }
    }

    if (method === 'session') {
      const sessionId = typeof params.sessionId === 'string' ? params.sessionId : ''
      if (sessionId === '') throw new BadRequestError('sessionId is required')
      const normalized = normalizeQuery(params.query)
      if (!normalized.ok) throw new BadRequestError(normalized.reason)
      if (index.recordOf(sessionId) === undefined) {
        // A session created after this index last listed the corpus is not in
        // the cache yet; re-list once rather than reporting it as missing.
        await index.list(query)
      }
      if (!index.has(sessionId)) await index.refresh([sessionId])
      const record = index.recordOf(sessionId)
      if (record === undefined) throw new BadRequestError('session not found', 'not-found')
      const matches = index.matchesIn(sessionId, normalized.value)
      await index.resolveTitles(query, [sessionId])
      // Paged on the server: a session with hundreds of matches must not ship
      // them all, and the panel needs to say how many it is not showing.
      const offset = Math.max(0, Math.floor(Number(params.offset) || 0))
      const limit = Math.max(1, Math.min(MAX_EVENT_HITS, Number(params.limit) || 20))
      const page = matches.events.slice(offset, offset + limit)
      return {
        ok: true,
        query: normalized.value,
        session: index.row(record),
        events: page,
        offset,
        limit,
        total: matches.total,
        hasMore: offset + page.length < matches.total,
      }
    }

    if (method === 'hits') {
      // The floating finder walks every match of one session in log order, so
      // it needs the whole ordered list rather than a page. The cap keeps a
      // pathological session from shipping an unbounded payload; the reply says
      // when it was applied.
      const sessionId = typeof params.sessionId === 'string' ? params.sessionId : ''
      if (sessionId === '') throw new BadRequestError('sessionId is required')
      const normalized = normalizeQuery(params.query)
      if (!normalized.ok) throw new BadRequestError(normalized.reason)
      if (index.recordOf(sessionId) === undefined) await index.list(query)
      if (!index.has(sessionId)) await index.refresh([sessionId])
      const record = index.recordOf(sessionId)
      if (record === undefined) throw new BadRequestError('session not found', 'not-found')
      const matches = index.matchesIn(sessionId, normalized.value)
      const capped = matches.total > MAX_NAV_HITS
      const events = capped ? matches.events.slice(0, MAX_NAV_HITS) : matches.events
      await index.resolveTitles(query, [sessionId])
      return {
        ok: true,
        query: normalized.value,
        session: index.row(record),
        events,
        total: matches.total,
        capped,
      }
    }

    if (method === 'reindex') {
      index.reset()
      await index.refresh([])
      return { ok: true, stats: index.stats() }
    }

    throw new BadRequestError(`unknown method "${String(method)}"`)
  }

  const route = {
    kind: 'exact',
    path: SESSION_SEARCH_API,
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: 'method not allowed', code: 'bad-request' })
        return
      }
      const contentType = String(req.headers['content-type'] ?? '')
      if (!/^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/iu.test(contentType)) {
        writeJson(res, 415, { ok: false, error: 'content-type must be application/json', code: 'bad-request' })
        return
      }
      const body = await readJsonBody(req, 256 * 1024)
      if (!body.ok) {
        writeJson(res, body.status, { ok: false, error: body.reason, code: 'bad-request' })
        return
      }
      const method = typeof body.value.method === 'string' ? body.value.method : ''
      if (method === '') {
        writeJson(res, 400, { ok: false, error: 'method is required', code: 'bad-request' })
        return
      }
      const params = body.value.params !== null
        && typeof body.value.params === 'object'
        && !Array.isArray(body.value.params)
        ? body.value.params
        : {}
      try {
        writeJson(res, 200, await dispatch(method, params))
      } catch (error) {
        if (error instanceof BadRequestError) {
          const status = error.code === 'not-found' ? 404 : error.code === 'unavailable' ? 503 : 400
          writeJson(res, status, { ok: false, error: clip(error.message, MAX_ERROR_CHARS), code: error.code })
          return
        }
        console.warn(`[dsh-session-search] ${method} failed: ${describe(error)}`)
        writeJson(res, 500, {
          ok: false,
          error: 'internal error (see the host log for details)',
          code: 'internal',
        })
      }
    },
  }

  // Live feed: one committed event marks its session stale. Observation is
  // cheap (no read, no replay), so it never delays a turn.
  ctx.effect(
    () => ctx.on('session/event', (session, event) => {
      try {
        index.observe(session, event)
      } catch {
        // Index maintenance must never disturb the turn it observes.
      }
    }),
    'dsh-session-search: session feed',
  )
  ctx.effect(() => ctx.webServer.register(route), 'dsh-session-search: route')
}

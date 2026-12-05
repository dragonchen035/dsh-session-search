/**
 * Behaviour checks for the finder's match-origin switch.
 *
 * Two origins exist: `first` (the shipped behaviour — a search lands on the
 * first match in document order) and `nearest` (a search lands on the match
 * closest to the vertical centre of the conversation viewport, the closest
 * equivalent of VS Code starting from the caret).
 *
 * These are behaviour tests, not source checks: the real Client factory is
 * mounted with React, service and DOM doubles, effects are run by hand, and
 * every assertion reads what the rendered dock actually shows — the view props
 * handed to `FinderBar`, its counter text, and the mode button's `aria-pressed`.
 *
 * The doubles lay out five matches whose boxes are 20px tall and whose tops are
 * 100/300/900/1500/2100, inside a scrollport spanning 0..800. The viewport
 * centre is therefore 400, and the match whose box is nearest to it — the one a
 * "nearest" search must land on — is the one at top 300, i.e. the second match,
 * reported as "第 2 / 5 处".
 *
 * Run: node --test tests/nearest.test.mjs
 */

import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

/** Top offsets of the five rendered matches, in document order. */
const MATCH_TOPS = [100, 300, 900, 1500, 2100]

/** Height shared by every laid-out match box. */
const MATCH_HEIGHT = 20

/** The scrollport: top 0, bottom 800, so its centre is 400. */
const VIEWPORT = { top: 0, bottom: 800, height: 800, left: 0, right: 1000, width: 1000 }

/** Compare React dependency arrays without conflating omitted and empty arrays. */
function sameDependencies(previous, next) {
  return Array.isArray(previous) && Array.isArray(next)
    && previous.length === next.length
    && previous.every((value, index) => Object.is(value, next[index]))
}

/** Find rendered host elements, including children of function components. */
function findElements(node, predicate, renderChild, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, predicate, renderChild, found)
    return found
  }
  if (typeof node.type === 'function') {
    findElements(renderChild(node), predicate, renderChild, found)
    return found
  }
  if (predicate(node)) found.push(node)
  for (const child of node.children ?? []) findElements(child, predicate, renderChild, found)
  return found
}

/** Collect the visible text of one rendered subtree. */
function textOf(node, renderChild) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(child => textOf(child, renderChild)).join('')
  if (typeof node.type === 'function') return textOf(renderChild(node), renderChild)
  return (node.children ?? []).map(child => textOf(child, renderChild)).join('')
}

function hasClass(node, name) {
  return typeof node.type === 'string'
    && String(node.props?.className ?? '').split(/\s+/u).includes(name)
}

/** One laid-out match box at a given top offset. */
function boxAt(top) {
  return {
    top,
    bottom: top + MATCH_HEIGHT,
    height: MATCH_HEIGHT,
    width: 120,
    left: 40,
    right: 160,
  }
}

/** A `Range` double whose geometry comes from the text node it addresses. */
function createRange() {
  return {
    startContainer: null,
    startOffset: 0,
    endContainer: null,
    endOffset: 0,
    setStart(node, offset) {
      this.startContainer = node
      this.startOffset = offset
    },
    setEnd(node, offset) {
      this.endContainer = node
      this.endOffset = offset
    },
    toString() {
      return String(this.startContainer?.nodeValue ?? '').slice(this.startOffset, this.endOffset)
    },
    getBoundingClientRect() {
      return this.startContainer?.rect ?? { top: 0, bottom: 0, height: 0, width: 0, left: 0, right: 0 }
    },
    getClientRects() {
      return [this.getBoundingClientRect()]
    },
  }
}

/**
 * Mount the plugin against in-memory services and a laid-out conversation.
 *
 * The conversation holds one text node per match, so `collectMatches` returns
 * exactly as many ranges as there are boxes and the finder's counter describes
 * them in document order.
 *
 * @param {{phrase?: string, tops?: number[], texts?: string[], storage?: object}} [options] fixture overrides.
 */
function mountFinder(options = {}) {
  const tops = options.tops ?? (options.texts?.map((_text, index) => MATCH_TOPS[index] ?? index * 200) ?? MATCH_TOPS)
  const phrase = options.phrase ?? 'needle'

  let active = null
  const instance = { hooks: [], cursor: 0, effects: [], dirty: true, tree: null }
  const openCalls = []
  const requestMethods = []
  const registrations = []
  const commands = []
  const disposers = []
  const dictionaries = new Map()
  const styleNodes = new Map()

  /** The callbacks below are scoped to one mounted component instance. */
  function nextHook(initializer) {
    assert.ok(active !== null, 'a hook runs while a component renders')
    const index = active.cursor++
    if (active.hooks[index] === undefined) active.hooks[index] = initializer()
    return active.hooks[index]
  }

  const React = {
    Component: class {
      constructor(props) { this.props = props ?? {}; this.state = {} }
    },
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity) }
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      // Tests explicitly render after external-store actions, as React would.
      return getSnapshot()
    },
    useState(initial) {
      const owner = active
      const cell = nextHook(() => ({ value: typeof initial === 'function' ? initial() : initial }))
      if (cell.set === undefined) {
        cell.set = (next) => {
          const value = typeof next === 'function' ? next(cell.value) : next
          if (!Object.is(cell.value, value)) {
            cell.value = value
            owner.dirty = true
          }
        }
      }
      return [cell.value, cell.set]
    },
    useRef(initial) {
      return nextHook(() => ({ current: initial }))
    },
    useMemo(factory, dependencies) {
      const cell = nextHook(() => ({ initialized: false, dependencies: undefined, value: undefined }))
      if (!cell.initialized || !sameDependencies(cell.dependencies, dependencies)) {
        cell.value = factory()
        cell.dependencies = dependencies
        cell.initialized = true
      }
      return cell.value
    },
    useCallback(callback, dependencies) {
      return React.useMemo(() => callback, dependencies)
    },
    useEffect(effect, dependencies) {
      const owner = active
      const cell = nextHook(() => ({ initialized: false, dependencies: undefined, cleanup: undefined }))
      if (!cell.initialized || !sameDependencies(cell.dependencies, dependencies)) {
        owner.effects.push({ cell, effect, dependencies })
      }
    },
  }

  const openerTarget = { focus() {}, isConnected: true }
  const inputTarget = { focus() {}, select() {}, isConnected: true }
  const panelTarget = { contains: () => true, querySelectorAll: () => [] }
  const listTarget = { querySelector: () => null }

  // --- the conversation the finder searches -------------------------------
  const conversationRoot = {
    getBoundingClientRect: () => VIEWPORT,
    // Scrollable, so `scrollRangeIntoScrollers` takes its measuring branch.
    scrollHeight: 3000,
    clientHeight: VIEWPORT.height,
    scrollTop: 0,
    clientLeft: 0,
    clientTop: 0,
    style: {},
    dataset: {},
    isConnected: true,
    hasAttribute: (name) => name === 'data-conversation-scroll',
    getAttribute: () => null,
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    dispatchEvent: () => true,
    querySelector: () => null,
    querySelectorAll: () => [],
  }

  // One text node per match, in document order, each carrying its own box.
  const textNodes = tops.map((top, index) => {
    const element = {
      parentElement: conversationRoot,
      closest: () => null,
      getAttribute: () => null,
      hasAttribute: () => false,
      isConnected: true,
      scrollHeight: 0,
      clientHeight: 0,
      scrollTop: 0,
      style: {},
      scrollIntoView() {},
      getBoundingClientRect: () => boxAt(top),
      dispatchEvent: () => true,
      addEventListener() {},
      removeEventListener() {},
    }
    return {
      nodeValue: options.texts?.[index] ?? `${phrase} ${index}`,
      parentElement: element,
      rect: boxAt(top),
      isConnected: true,
    }
  })

  const document = {
    activeElement: openerTarget,
    body: {},
    documentElement: {},
    querySelector(selector) {
      if (selector === '[data-conversation-scroll]') return conversationRoot
      return null
    },
    querySelectorAll: () => [],
    getElementById: id => styleNodes.get(id) ?? null,
    createElement(tag) {
      if (tag === 'style') return { id: '', textContent: '', remove() {} }
      return {
        className: '', id: '', textContent: '', style: {}, dataset: {}, children: [],
        appendChild() {}, remove() {},
      }
    },
    createRange,
    createTreeWalker(_column, _what, filter) {
      let cursor = 0
      return {
        nextNode() {
          while (cursor < textNodes.length) {
            const node = textNodes[cursor++]
            if (filter.acceptNode(node) === NodeFilter.FILTER_ACCEPT) return node
          }
          return null
        },
      }
    },
    head: { appendChild: (node) => { styleNodes.set(node.id, node) } },
  }

  const browser = {
    __ModuleLoader__: { load: registration => registrations.push(registration) },
    addEventListener() {},
    removeEventListener() {},
    innerHeight: VIEWPORT.height,
  }
  const workspace = {
    openSession(id) {
      openCalls.push(id)
    },
  }
  const session = {
    sessionId: 's-result', title: '搜索结果会话', cwd: 'E:/work', createdAt: 1700000000000,
  }
  const replies = {
    warm: { ok: true, started: false },
    list: {
      ok: true,
      sessions: [{ sessionId: 's-recent', title: '最近会话甲', cwd: 'E:/work', createdAt: 1700000000000 }],
    },
    search: {
      ok: true,
      sessions: [{ session, matches: 1, best: { seq: 7, turn: 2, snippet: phrase, time: 1700000000000 } }],
      matchedSessions: 1,
    },
    session: {
      ok: true, session, total: 1, offset: 0, hasMore: false,
      events: [{ seq: 7, turn: 2, type: 'assistant/message', snippet: phrase, time: 1700000000000 }],
    },
  }
  const fetch = async (_url, init) => {
    const request = JSON.parse(init.body)
    requestMethods.push(request.method)
    assert.ok(replies[request.method], `unexpected request: ${request.method}`)
    return { status: 200, json: async () => replies[request.method] }
  }
  const ctx = {
    effect(factory) {
      const dispose = factory()
      if (typeof dispose === 'function') disposers.push(dispose)
      return () => {}
    },
    get(name) {
      if (name === 'uiWorkspace') return workspace
      if (name === 'locale') {
        return {
          register(_namespace, locale, dict) {
            dictionaries.set(locale, dict)
            return () => {}
          },
          bind: () => key => dictionaries.get('zh')?.[key] ?? key,
        }
      }
      if (name === 'shortcuts') {
        return { register: command => { commands.push(command); return () => {} } }
      }
      return undefined
    },
    slots: {
      inject(owner, callback) {
        registrations.push({ owner, result: callback() })
        return () => {}
      },
      register: (slot, component) => ({ options: slot, component }),
    },
    on: () => () => {},
  }
  const NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }
  const highlights = new Map()
  class MutationObserverStub { observe() {} disconnect() {} }
  class HighlightStub { constructor(...ranges) { this.ranges = ranges } }
  class ElementStub {}
  const evaluate = new Function(
    'window', 'document', 'console', 'fetch', 'CSS', 'Highlight', 'MutationObserver',
    'getComputedStyle', 'navigator', 'Element', 'NodeFilter', 'localStorage', source,
  )
  evaluate(
    browser, document, console, fetch, { highlights }, HighlightStub, MutationObserverStub,
    () => ({ getPropertyValue: () => '' }),
    {},
    ElementStub,
    NodeFilter, options.storage,
  )
  const moduleRegistration = registrations.find(entry => entry.id === 'dsh-session-search')
  assert.ok(moduleRegistration, 'the Client factory registers')
  const plugin = moduleRegistration.factory(name => {
    assert.equal(name, 'react')
    return React
  })
  plugin.apply(ctx)

  const overlay = registrations.find(entry => entry.owner === 'shell.overlay')?.result.component
  const finderDock = registrations.find(entry => entry.owner === 'conversation.input.dock')?.result.component
  const finderEntry = registrations.find(
    entry => entry.owner === 'conversation.session.header.utilities',
  )?.result.component
  assert.equal(typeof overlay, 'function')
  assert.equal(typeof finderDock, 'function')
  assert.equal(typeof finderEntry, 'function')
  // The overlay wraps SearchPanel in an error boundary, just as the host does.
  const panelElement = overlay({}).children[0]
  assert.equal(typeof panelElement.type, 'function')

  /** Render one nested component separately so its hooks never alter the panel's. */
  const renderChild = element => {
    const previous = active
    active = { hooks: [], cursor: 0, effects: [], dirty: false }
    try { return element.type(element.props ?? {}) } finally { active = previous }
  }

  function elements(tree, predicate) {
    return findElements(tree, predicate, renderChild)
  }

  function render() {
    instance.cursor = 0
    instance.effects = []
    instance.dirty = false
    active = instance
    try { instance.tree = panelElement.type(panelElement.props ?? {}) } finally { active = null }
    // Ref targets need only the methods the real panel calls in these tests.
    for (const node of elements(instance.tree, item => item.props?.ref !== undefined)) {
      if (hasClass(node, 'ss-input')) node.props.ref.current = inputTarget
      if (hasClass(node, 'ss-panel')) node.props.ref.current = panelTarget
      if (hasClass(node, 'ss-body')) node.props.ref.current = listTarget
    }
    for (const entry of instance.effects) {
      entry.cell.cleanup?.()
      entry.cell.dependencies = entry.dependencies
      entry.cell.initialized = true
      entry.cell.cleanup = entry.effect()
    }
  }

  /** Drain state updates and the in-memory fetch/json promise chain. */
  async function flush() {
    let quiet = 0
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await Promise.resolve()
      if (instance.dirty) {
        render()
        quiet = 0
      } else if (++quiet >= 8) {
        return
      }
    }
    assert.fail('panel did not settle')
  }

  async function act(callback) {
    callback()
    // The external open store and ordinary event callbacks both cause a render.
    instance.dirty = true
    await flush()
  }

  function find(predicate, description) {
    const matches = elements(instance.tree, predicate)
    assert.equal(matches.length, 1, `${description}: found ${matches.length}`)
    return matches[0]
  }

  /**
   * Read the finder bar the session's dock renders right now.
   *
   * `FinderDock` renders `ss-findDock` around a `FinderBar` element, so the
   * child element's props are exactly the view the controller published — the
   * same values the real bar receives.
   * @param {string} sessionId session whose dock is read.
   * @returns {{view: object, countText: string, modeButton: object, input: object}|null}
   */
  function finderBar(sessionId) {
    const dock = finderDock({ sessionId })
    const child = dock?.children?.[0]
    // The dock renders `null` for every session that is not the finder's.
    if (dock === null || dock === undefined || child === undefined) return null
    const countNode = elements(dock, node => hasClass(node, 'ss-finderCount'))[0]
    // Select the origin switch by its copy: the bar also carries the matching
    // switches, which are pressed controls too.
    const pressedButtons = elements(
      dock,
      node => node.type === 'button' && node.props !== null && typeof node.props === 'object'
        && 'aria-pressed' in node.props,
    )
    const modeButton = pressedButtons.find((node) => {
      const label = String(node.props?.['aria-label'] ?? '')
      return label.includes('第一处') || label.includes('最近') || label.includes('first match')
    })
    const input = elements(dock, node => hasClass(node, 'ss-finderInput'))[0]
    return {
      view: child.props ?? {},
      countText: countNode === undefined ? '' : textOf(countNode, renderChild),
      modeButton,
      pressedButtons,
      caseButton: pressedButtons.find(node => node.props['aria-label'] === '区分大小写'),
      wordButton: pressedButtons.find(node => node.props['aria-label'] === '全词匹配'),
      input,
    }
  }

  /** Read what the session header's finder entry renders. */
  function finderEntryButton(sessionId) {
    const entry = finderEntry({ sessionId })
    return elements(entry, node => hasClass(node, 'ss-findEntry'))[0] ?? null
  }

  return {
    openCalls,
    requestMethods,
    highlights,
    act,
    open: () => act(() => commands[0].resolve({}).run()),
    input: () => find(node => hasClass(node, 'ss-input'), 'search input'),
    searchButton: () => find(node => hasClass(node, 'ss-button'), 'search button'),
    result: () => find(node => hasClass(node, 'ss-row'), 'search result'),
    // The jump target is the first match in the right column.
    hit: () => find(node => hasClass(node, 'ss-hitbutton'), 'match button'),
    finderBar,
    finderEntryButton,
    dispose() {
      for (const hook of instance.hooks) hook?.cleanup?.()
      for (const dispose of disposers) dispose()
    },
  }
}

/**
 * Open the finder the way the UI does: search, select a session, open one match.
 *
 * Selecting a row fills the right column, and opening a match there calls
 * `openSession(sessionId, submitted)`, which starts the in-page finder.
 * @param {ReturnType<typeof mountFinder>} panel mounted plugin.
 * @param {string} phrase searched phrase.
 */
async function openFinderWith(panel, phrase) {
  await panel.open()
  await panel.act(() => panel.input().props.onChange({ target: { value: phrase } }))
  await panel.act(() => panel.searchButton().props.onClick())
  assert.ok(panel.requestMethods.includes('search'), 'the panel searched before opening a row')
  await panel.act(() => panel.result().props.onClick())
  await panel.act(() => panel.hit().props.onClick())
  assert.deepEqual(panel.openCalls, ['s-result'], 'a match opens its session')
}

test('the default origin lands on the first match and counts from it', async () => {
  const panel = mountFinder()
  try {
    await openFinderWith(panel, 'needle')
    const bar = panel.finderBar('s-result')
    assert.ok(bar !== null, 'the session dock renders the finder bar')
    assert.equal(bar.view.total, 5, 'every rendered match is counted')
    assert.equal(bar.view.index, 0, 'the default origin is the first match')
    assert.equal(bar.countText, '第 1 / 5 处', 'the counter names the stop the finder stands on')
    assert.equal(
      bar.modeButton?.props['aria-pressed'],
      false,
      'the mode control is unpressed while the default origin is active',
    )
  } finally {
    panel.dispose()
  }
})

test('the nearest origin lands on the match closest to the viewport centre', async () => {
  const panel = mountFinder()
  try {
    await openFinderWith(panel, 'needle')
    assert.equal(panel.finderBar('s-result').view.index, 0, 'the finder starts on the first match')

    const bar = panel.finderBar('s-result')
    assert.ok(bar.modeButton, 'the bar offers a mode control')
    assert.equal(bar.modeButton.type, 'button', 'the mode control is a button')
    await panel.act(() => bar.modeButton.props.onClick())

    const nearest = panel.finderBar('s-result')
    // Viewport centre is 400; the boxes are centred at 110/310/910/1510/2110,
    // so the match at top 300 — the second one — is the closest.
    assert.equal(nearest.view.index, 1, 'the nearest match, not the first one, is selected')
    assert.equal(nearest.view.total, 5, 'the nearest origin does not change the match set')
    assert.equal(nearest.countText, '第 2 / 5 处', 'the counter reports the position actually held')
    assert.equal(nearest.modeButton.props['aria-pressed'], true, 'the mode control reports its state')
  } finally {
    panel.dispose()
  }
})

test('switching the origin re-lands immediately in either direction', async () => {
  const panel = mountFinder()
  try {
    await openFinderWith(panel, 'needle')
    assert.equal(panel.finderBar('s-result').countText, '第 1 / 5 处')

    await panel.act(() => panel.finderBar('s-result').modeButton.props.onClick())
    assert.equal(panel.finderBar('s-result').countText, '第 2 / 5 处', 'the toggle re-lands at once')

    // Turning the mode back off must re-land as well, not merely repaint.
    await panel.act(() => panel.finderBar('s-result').modeButton.props.onClick())
    const restored = panel.finderBar('s-result')
    assert.equal(restored.countText, '第 1 / 5 处', 'turning the mode off re-lands on the first match')
    assert.equal(restored.view.index, 0, 'the reported stop follows the re-landing')
    assert.equal(restored.modeButton.props['aria-pressed'], false, 'the mode control is unpressed again')
  } finally {
    panel.dispose()
  }
})

test('turning the mode on before typing still starts at the nearest match', async () => {
  // The reported order: open the finder, switch the origin, then type. The field is
  // a draft until Enter, so the first search has to use the new origin rather than
  // step from the old stop.
  const panel = mountFinder()
  try {
    await panel.open()
    const entry = panel.finderEntryButton('s-result')
    assert.ok(entry !== null, 'the session header renders the finder entry')
    await panel.act(() => entry.props.onClick({ currentTarget: {} }))

    const empty = panel.finderBar('s-result')
    assert.equal(empty.modeButton.props['aria-pressed'], false, 'the origin starts at the first match')
    await panel.act(() => empty.modeButton.props.onClick())
    assert.equal(
      panel.finderBar('s-result').modeButton.props['aria-pressed'],
      true,
      'the origin is now the nearest match',
    )

    // Commit the phrase through the widget's own commit path. The field holds a draft
    // that this stub resets on every render (its `useEffect` runs each time), so the
    // draft cannot be read back here — the contract under test is that a *new* phrase
    // committed after the toggle starts from the mode's origin.
    const bar = panel.finderBar('s-result')
    await panel.act(() => bar.input.props.onChange({ target: { value: 'needle' } }))
    await panel.act(() => bar.view.onEditKey('next', 'needle'))

    const landed = panel.finderBar('s-result')
    assert.equal(landed.view.total, 5, 'the phrase is searched')
    assert.equal(
      landed.view.index,
      1,
      'the first search lands on the nearest match, not on the first one',
    )
    assert.equal(landed.countText, '第 2 / 5 处', 'the counter reports the nearest stop')
  } finally {
    panel.dispose()
  }
})

test('a phrase with no match reports 无命中 without changing the origin', async () => {
  const panel = mountFinder()
  try {
    // The conversation contains "needle" only, so this phrase matches nothing.
    await openFinderWith(panel, 'absent')
    const bar = panel.finderBar('s-result')
    assert.ok(bar !== null, 'the bar still opens when nothing matches')
    assert.equal(bar.view.total, 0, 'no match is counted')
    assert.equal(bar.countText, '无命中', 'the counter says there is no match')
    assert.equal(bar.input.props.value, 'absent', 'the bar keeps the searched phrase')

    // A nearest search over an empty match set must not throw or invent a stop.
    await panel.act(() => bar.modeButton.props.onClick())
    const after = panel.finderBar('s-result')
    assert.equal(after.countText, '无命中', 'the empty result survives the mode switch')
    assert.equal(after.view.total, 0, 'still no match')
  } finally {
    panel.dispose()
  }
})

test('an empty phrase merely opens the bar', async () => {
  const panel = mountFinder()
  try {
    // The controller that answers the header entry lives in the panel, so the
    // panel has to be mounted (as it always is in the app) before the entry works.
    await panel.open()
    const entry = panel.finderEntryButton('s-result')
    assert.ok(entry !== null, 'the session header renders the finder entry')
    await panel.act(() => entry.props.onClick({ currentTarget: {} }))

    const bar = panel.finderBar('s-result')
    assert.ok(bar !== null, 'the header entry opens the bar without a phrase')
    assert.equal(bar.input.props.value, '', 'the field is empty')
    assert.equal(bar.view.total, 0)
    assert.equal(bar.countText, '无命中', 'an empty phrase reports no match rather than failing')

    // Pressing Enter on an empty phrase is a no-op, not a crash.
    await panel.act(() => bar.input.props.onKeyDown({
      key: 'Enter', shiftKey: false, nativeEvent: { isComposing: false }, preventDefault() {},
    }))
    assert.equal(panel.finderBar('s-result').countText, '无命中', 'Enter on an empty phrase changes nothing')

    // The mode switch also has to survive an empty phrase.
    await panel.act(() => panel.finderBar('s-result').modeButton.props.onClick())
    const pressed = panel.finderBar('s-result')
    assert.equal(pressed.modeButton.props['aria-pressed'], true, 'the mode itself still toggles')
    assert.equal(pressed.countText, '无命中', 'but there is still nothing to land on')
  } finally {
    panel.dispose()
  }
})

// --- the remembered origin ---------------------------------------------------
// The switch is a personal display preference: it survives a reload instead of
// resetting to the default each time the finder opens.
/**
 * Slice one function out of the bundle.
 * @param {string} name function name.
 * @returns {string} its source text.
 */
function bundleFunction(name) {
  const start = source.indexOf(`function ${name}`)
  assert.ok(start > 0, `${name} exists in the shipped file`)
  const rest = source.slice(start)
  const next = /\n    (?:async )?function \w+\(/u.exec(rest.slice(1))
  return next === null ? rest : rest.slice(0, next.index + 1)
}

// The source is read here, in this module's scope: a generated function cannot
// reach this helper, so the slices are captured first and embedded afterwards.
const originStorageSource = [
  "    const ORIGIN_STORAGE_KEY = 'dsh-session-search:finder-origin'",
  bundleFunction('readOriginMode'),
  bundleFunction('writeOriginMode'),
  '    return { readOriginMode, writeOriginMode }',
].join('\n')
const rememberedStore = new Function('localStorage', originStorageSource)

test('the chosen origin is remembered in browser storage', () => {
  const values = new Map()
  const store = rememberedStore({
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)) },
  })
  assert.equal(store.readOriginMode(), 'first', 'an unset preference defaults to the first match')
  store.writeOriginMode('nearest')
  assert.equal(store.readOriginMode(), 'nearest', 'the nearest origin is remembered')
  store.writeOriginMode('first')
  assert.equal(store.readOriginMode(), 'first', 'turning it off is remembered too')
  store.writeOriginMode('bogus')
  assert.equal(store.readOriginMode(), 'first', 'an unknown stored value falls back to the default')
})

test('storage failures leave the finder on its default', () => {
  const store = rememberedStore({
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  })
  assert.equal(store.readOriginMode(), 'first', 'a blocked read falls back to the default')
  assert.doesNotThrow(() => store.writeOriginMode('nearest'), 'a blocked write does not throw')
})

test('the finder reads the remembered origin and saves a change', () => {
  const start = source.indexOf('const startFinder = React.useCallback')
  const body = source.slice(start, source.indexOf('// A header entry belongs', start))
  assert.ok(body.includes('readOriginMode()'), 'a fresh finder uses the remembered origin')
  const toggle = source.indexOf('const setOriginMode = React.useCallback')
  const toggleBody = source.slice(toggle, toggle + 900)
  assert.ok(toggleBody.includes('writeOriginMode(next)'), 'changing the origin is saved')
})

// --- matching switches -------------------------------------------------------
// Case and word boundaries decide which text counts, so the matcher itself is
// exercised over the shipped implementation rather than pattern-matched.
const matcherSource = [
  bundleFunction('buildMatcher'),
  bundleFunction('escapeLiteral'),
].join('\n')
const buildMatcher = new Function(`${matcherSource}\n    return buildMatcher`)()

/**
 * Count the matches of one phrase in one text.
 * @param {string} text haystack.
 * @param {string} phrase needle.
 * @param {object} options match switches.
 * @returns {number} number of matches.
 */
function countMatches(text, phrase, options) {
  return [...text.matchAll(buildMatcher(phrase, options))].length
}

test('the matcher ignores case unless asked otherwise', () => {
  const text = 'Config config CONFIG'
  assert.equal(countMatches(text, 'config', {}), 3, 'case is ignored by default')
  assert.equal(countMatches(text, 'config', { matchCase: true }), 1, 'only the exact case matches')
  assert.equal(countMatches(text, 'Config', { matchCase: true }), 1, 'the capitalised form is exact')
})

test('the matcher honours word boundaries', () => {
  const text = 'design designed redesign'
  assert.equal(countMatches(text, 'design', {}), 3, 'a substring matches everywhere by default')
  assert.equal(countMatches(text, 'design', { wholeWord: true }), 1, 'only the standalone word matches')
  // A boundary counts letters, digits and underscore, so `design_x` stays one word.
  assert.equal(countMatches('design_x design', 'design', { wholeWord: true }), 1, 'underscore joins a word')
  assert.equal(countMatches('design2 2design design', 'design', { wholeWord: true }), 1, 'digits join a word')
  assert.equal(countMatches('cafe\u0301 cafe', 'cafe', { wholeWord: true }), 1, 'combining marks join a word')
  assert.equal(countMatches('a.b aXb', 'a.b', { wholeWord: true }), 1, 'regex punctuation is literal')
  assert.equal(countMatches('foo bar foo barista', 'foo bar', { wholeWord: true }), 1, 'the full phrase has outer boundaries')
})

test('the matcher still handles scripts written without spaces', () => {
  // The CJK rule inserts an optional space between adjacent characters; the new
  // options must not turn that into a required one.
  assert.equal(countMatches('搜索会话内容', '搜索 会话', {}), 1, 'a space between CJK words is optional')
  assert.equal(countMatches('搜索会话内容', '搜索会话', { wholeWord: true }), 0, 'adjacent Chinese characters belong to the same word')
  assert.equal(countMatches('搜索会话 内容', '搜索 会话', { wholeWord: true }), 1, 'optional spacing works within a whole phrase')
  assert.equal(countMatches('搜索 会话 内容', '搜索 会话', { wholeWord: true }), 1, 'a spaced whole phrase matches too')
})

test('matching switches update the rendered results independently and together', async () => {
  const panel = mountFinder({ texts: ['config', 'Config', 'configuration', 'CONFIGuration', 'CONFIG'] })
  try {
    await openFinderWith(panel, 'config')
    const check = (casePressed, wordPressed, total, matches) => {
      const bar = panel.finderBar('s-result')
      assert.ok(bar.caseButton, 'the case switch is present')
      assert.ok(bar.wordButton, 'the whole-word switch is present')
      assert.equal(bar.caseButton.props['aria-pressed'], casePressed)
      assert.equal(bar.wordButton.props['aria-pressed'], wordPressed)
      assert.equal(bar.view.total, total)
      assert.equal(bar.countText, `第 1 / ${total} 处`)
      const current = panel.highlights.get('dsh-session-search-current')?.ranges ?? []
      const others = panel.highlights.get('dsh-session-search-all')?.ranges ?? []
      assert.deepEqual([...current, ...others].map(range => range.toString()), matches)
    }

    check(false, false, 5, ['config', 'Config', 'config', 'CONFIG', 'CONFIG'])
    await panel.act(() => panel.finderBar('s-result').caseButton.props.onClick())
    check(true, false, 2, ['config', 'config'])
    await panel.act(() => panel.finderBar('s-result').wordButton.props.onClick())
    check(true, true, 1, ['config'])
    await panel.act(() => panel.finderBar('s-result').caseButton.props.onClick())
    check(false, true, 3, ['config', 'Config', 'CONFIG'])
    await panel.act(() => panel.finderBar('s-result').wordButton.props.onClick())
    check(false, false, 5, ['config', 'Config', 'config', 'CONFIG', 'CONFIG'])
  } finally {
    panel.dispose()
  }
})

test('matching switches survive closing and reopening the finder', async () => {
  const values = new Map()
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  }
  const panel = mountFinder({ texts: ['config', 'Config', 'configuration'], storage })
  try {
    await openFinderWith(panel, 'config')
    await panel.act(() => panel.finderBar('s-result').caseButton.props.onClick())
    await panel.act(() => panel.finderBar('s-result').wordButton.props.onClick())
    assert.equal(panel.finderBar('s-result').view.total, 1)
    await panel.act(() => panel.finderBar('s-result').view.onClose())
    assert.equal(panel.finderBar('s-result'), null, 'the finder closes')
    await panel.act(() => panel.finderEntryButton('s-result').props.onClick({ currentTarget: {} }))
    const reopened = panel.finderBar('s-result')
    assert.equal(reopened.caseButton.props['aria-pressed'], true)
    assert.equal(reopened.wordButton.props['aria-pressed'], true)
    await panel.act(() => reopened.view.onEditKey('next', 'config'))
    assert.equal(panel.finderBar('s-result').view.total, 1, 'both remembered switches affect the search')
  } finally {
    panel.dispose()
  }

  const fresh = mountFinder({ texts: ['config', 'Config', 'configuration'], storage })
  try {
    await openFinderWith(fresh, 'config')
    const bar = fresh.finderBar('s-result')
    assert.equal(bar.caseButton.props['aria-pressed'], true, 'a new instance restores case matching')
    assert.equal(bar.wordButton.props['aria-pressed'], true, 'a new instance restores whole-word matching')
    assert.equal(bar.view.total, 1, 'the initial search uses both restored switches')
  } finally {
    fresh.dispose()
  }
})

test('both matching switches are offered and re-run the search when flipped', () => {
  const bar = source.slice(source.indexOf('function FinderBar'), source.indexOf('function FinderEntry'))
  assert.ok(bar.includes("t('finder.matchCase')"), 'the case switch is labelled')
  assert.ok(bar.includes("t('finder.wholeWord')"), 'the word switch is labelled')
  assert.ok(bar.includes("onMatchOption?.('matchCase', draftText())"), 'the case switch uses the current draft')
  assert.ok(bar.includes("onMatchOption?.('wholeWord', draftText())"), 'the word switch uses the current draft')

  const toggle = source.indexOf('const setMatchOption = React.useCallback')
  assert.ok(toggle > 0, 'the toggle action exists')
  const body = source.slice(toggle, toggle + 1400)
  assert.ok(body.includes('writeFinderOptions(next)'), 'the switch is remembered')
  assert.ok(body.includes('landOnStop('), 'flipping a switch re-runs the search')
})

test('the matching switches are remembered like the origin', () => {
  const factory = new Function('localStorage', `
    const OPTIONS_STORAGE_KEY = 'dsh-session-search:finder-options'
    ${bundleFunction('readFinderOptions')}
    ${bundleFunction('writeFinderOptions')}
    return { readFinderOptions, writeFinderOptions }
  `)
  const values = new Map()
  const store = factory({
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)) },
  })
  assert.deepEqual(store.readFinderOptions(), { matchCase: false, wholeWord: false }, 'defaults are off')
  store.writeFinderOptions({ matchCase: true, wholeWord: true })
  assert.deepEqual(store.readFinderOptions(), { matchCase: true, wholeWord: true }, 'both switches round-trip')
  store.writeFinderOptions({ matchCase: true })
  assert.deepEqual(store.readFinderOptions(), { matchCase: true, wholeWord: false }, 'a partial update clears the rest')
})

test('a fresh finder reuses the remembered matching switches', () => {
  const start = source.indexOf('const startFinder = React.useCallback')
  const body = source.slice(start, source.indexOf('// A header entry belongs', start))
  assert.ok(body.includes('readFinderOptions()'), 'the switches are read when the finder opens')
  assert.ok(body.includes('wholeWord'), 'the word switch is applied')
  assert.ok(body.includes('matchCase'), 'the case switch is applied')
})

// --- hover-to-select ---------------------------------------------------------
// Following the pointer is opt-in: passing the mouse over the session list should
// not replace the matches on the right, and the choice survives a reload.
test('the hover-select preference is remembered and defaults to off', () => {
  const factory = new Function('localStorage', `
    const HOVER_SELECT_STORAGE_KEY = 'dsh-session-search:hover-select'
    ${bundleFunction('readHoverSelect')}
    ${bundleFunction('writeHoverSelect')}
    return { readHoverSelect, writeHoverSelect }
  `)
  const values = new Map()
  const store = factory({
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)) },
  })
  assert.equal(store.readHoverSelect(), false, 'an unset preference keeps hover-select off')
  store.writeHoverSelect(true)
  assert.equal(store.readHoverSelect(), true, 'turning it on is remembered')
  store.writeHoverSelect(false)
  assert.equal(store.readHoverSelect(), false, 'turning it off is remembered too')
  values.set('dsh-session-search:hover-select', 'bogus')
  assert.equal(store.readHoverSelect(), false, 'an unknown stored value falls back to off')
})

test('a blocked storage area leaves hover-select off', () => {
  const factory = new Function('localStorage', `
    const HOVER_SELECT_STORAGE_KEY = 'dsh-session-search:hover-select'
    ${bundleFunction('readHoverSelect')}
    ${bundleFunction('writeHoverSelect')}
    return { readHoverSelect, writeHoverSelect }
  `)
  const store = factory({
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  })
  assert.equal(store.readHoverSelect(), false, 'a blocked read keeps the default')
  assert.doesNotThrow(() => store.writeHoverSelect(true), 'a blocked write does not throw')
})

test('the session row only follows the pointer when the switch is on', () => {
  const start = source.indexOf('function SessionSummary')
  const body = source.slice(start, source.indexOf('function SessionHits', start))
  assert.ok(body.includes('hoverSelect === true'), 'the pointer handler is gated by the switch')
  assert.ok(
    /onMouseMove: hoverSelect === true\s*\n?\s*\?/u.test(body),
    'the handler is absent when the switch is off',
  )
  assert.ok(body.includes('onClick: () => onSelect()'), 'a click always selects')
  assert.ok(source.includes("t('panel.hoverSelect')"), 'the switch is labelled')
  assert.ok(source.includes('writeHoverSelect(next)'), 'flipping the switch is remembered')
})

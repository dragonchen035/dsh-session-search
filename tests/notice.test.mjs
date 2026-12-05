/**
 * Behaviour checks for the search panel's transient notices and session opens.
 *
 * The real Client factory is mounted with small React and service doubles. The
 * harness runs effects and their cleanup across renders, so these tests cover
 * the panel's lifetime rather than just its initial markup.
 *
 * Run: node tests/notice.test.mjs
 */

import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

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

/**
 * Mount the plugin against in-memory session and workspace services.
 * @param {{openSession?: (id: string) => void, reindex?: Promise<object>,
 *   writeText?: (text: string) => Promise<void>}} [options] service behaviour.
 */
function mountPanel(options = {}) {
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

  let openerFocusCount = 0
  const openerTarget = { focus() { openerFocusCount += 1 }, isConnected: true }
  const inputTarget = { focus() {}, select() {}, isConnected: true }
  const panelTarget = { contains: () => true, querySelectorAll: () => [] }
  const listTarget = { querySelector: () => null }
  const document = {
    activeElement: openerTarget,
    body: {},
    documentElement: {},
    querySelector: () => null,
    getElementById: id => styleNodes.get(id) ?? null,
    createElement: () => ({ id: '', textContent: '', remove() {} }),
    head: { appendChild: node => styleNodes.set(node.id, node) },
  }
  const browser = {
    __ModuleLoader__: { load: registration => registrations.push(registration) },
    addEventListener() {},
    removeEventListener() {},
    innerHeight: 800,
  }
  const workspace = {
    openSession(id) {
      openCalls.push(id)
      options.openSession?.(id)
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
      sessions: [{ session, matches: 1, best: { seq: 7, turn: 2, snippet: 'needle', time: 1700000000000 } }],
      matchedSessions: 1,
    },
    session: {
      ok: true, session, total: 1, offset: 0, hasMore: false,
      events: [{ seq: 7, turn: 2, type: 'assistant/message', snippet: 'needle', time: 1700000000000 }],
    },
  }
  const fetch = async (_url, init) => {
    const request = JSON.parse(init.body)
    requestMethods.push(request.method)
    if (request.method === 'reindex' && options.reindex !== undefined) {
      return { status: 200, json: async () => options.reindex }
    }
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
  const highlights = new Map()
  class MutationObserverStub { observe() {} disconnect() {} }
  class HighlightStub { constructor(...ranges) { this.ranges = ranges } }
  class ElementStub {}
  const evaluate = new Function(
    'window', 'document', 'console', 'fetch', 'CSS', 'Highlight', 'MutationObserver',
    'getComputedStyle', 'navigator', 'Element', source,
  )
  evaluate(
    browser, document, console, fetch, { highlights }, HighlightStub, MutationObserverStub,
    () => ({ getPropertyValue: () => '' }),
    options.writeText === undefined ? {} : { clipboard: { writeText: options.writeText } },
    ElementStub,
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
  assert.equal(typeof overlay, 'function')
  assert.equal(typeof finderDock, 'function')
  assert.equal(commands.length, 1)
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

  function statusText() {
    return elements(instance.tree, node => node.props?.role === 'status')
      .map(node => textOf(node, renderChild)).join('')
  }

  function finderInput(sessionId) {
    const dock = finderDock({ sessionId })
    if (dock === null) return null
    return elements(dock, node => hasClass(node, 'ss-finderInput'))[0] ?? null
  }

  return {
    openCalls, requestMethods, act, find, statusText, finderInput,
    openerFocusCount: () => openerFocusCount,
    open: () => act(() => commands[0].resolve({}).run()),
    recent: () => find(node => hasClass(node, 'ss-recentRow'), 'recent session'),
    input: () => find(node => hasClass(node, 'ss-input'), 'search input'),
    searchButton: () => find(node => hasClass(node, 'ss-button'), 'search button'),
    clearButton: () => find(node => hasClass(node, 'ss-clearbutton'), 'clear button'),
    result: () => find(node => hasClass(node, 'ss-row'), 'search result'),
    // The right column fills from the selection, so opening and copying both act on
    // the hit list rather than on an inline expansion.
    expandButton: () => find(node => hasClass(node, 'ss-hitbutton'), 'match button'),
    copyButton: () => find(node => hasClass(node, 'ss-hitcopy'), 'copy hit button'),
    closeButton: () => find(node => node.type === 'button' && node.props?.['aria-label'] === '关闭', 'close button'),
    reindexButton: () => find(node => node.type === 'button' && textOf(node, renderChild) === '重建索引', 'reindex button'),
    dialog: () => find(node => node.props?.role === 'dialog', 'open dialog'),
    dispose() {
      for (const hook of instance.hooks) hook?.cleanup?.()
      for (const dispose of disposers) dispose()
    },
  }
}

test('opening a recent session does not leave a warning or open an empty finder', async () => {
  const panel = mountPanel()
  try {
    await panel.open()
    assert.ok(panel.requestMethods.includes('list'), 'opening loads the recent sessions')
    await panel.act(() => panel.recent().props.onClick())
    assert.deepEqual(panel.openCalls, ['s-recent'])
    assert.equal(panel.finderInput('s-recent'), null, 'a plain session open does not start the finder')
    assert.equal(panel.openerFocusCount(), 0, 'opening a session does not pull focus back to the trigger')
    await panel.open()
    assert.equal(panel.input().props.value, '')
    assert.equal(panel.statusText(), '', 'the next panel open has no stale notice')
    panel.recent()
  } finally {
    panel.dispose()
  }
})

test('Enter on a recent session allows the native button click to open it', async () => {
  const panel = mountPanel()
  try {
    await panel.open()
    const recent = panel.recent()
    assert.equal(recent.type, 'button')
    // The event target is the focused button; the harness does not create DOM
    // elements, so provide the closest() behaviour a native button has.
    const target = {
      tagName: 'BUTTON',
      closest(selector) { return selector === 'button' ? this : null },
    }
    let prevented = false
    await panel.act(() => {
      panel.dialog().props.onKeyDown({
        key: 'Enter', target, nativeEvent: { isComposing: false },
        preventDefault() { prevented = true },
      })
      assert.equal(prevented, false, 'the panel must not cancel native button activation')
      assert.deepEqual(panel.openCalls, [], 'the key handler does not open the session itself')
      if (!prevented) recent.props.onClick()
    })
    assert.deepEqual(panel.openCalls, ['s-recent'])
    assert.equal(panel.finderInput('s-recent'), null)
  } finally {
    panel.dispose()
  }
})

test('after an open failure a manual close restores focus', async () => {
  const panel = mountPanel({ openSession: () => { throw new Error('open failed') } })
  try {
    await panel.open()
    await panel.act(() => panel.recent().props.onClick())
    assert.match(panel.statusText(), /无法打开/u)
    await panel.act(() => panel.closeButton().props.onClick())
    assert.equal(panel.openerFocusCount(), 1)
    await panel.open()
    assert.equal(panel.statusText(), '', 'closing the panel clears the failure')
  } finally {
    panel.dispose()
  }
})

test('a real open failure stays visible and a later successful open clears it', async () => {
  let fail = true
  const panel = mountPanel({ openSession: () => { if (fail) throw new Error('open failed') } })
  try {
    await panel.open()
    await panel.act(() => panel.recent().props.onClick())
    panel.dialog()
    assert.match(panel.statusText(), /无法打开/u, 'the failure is visible in the still-open panel')
    assert.equal(panel.finderInput('s-recent'), null)
    fail = false
    await panel.act(() => panel.recent().props.onClick())
    assert.deepEqual(panel.openCalls, ['s-recent', 's-recent'])
    await panel.open()
    assert.equal(panel.statusText(), '', 'a successful action does not preserve the old failure')
  } finally {
    panel.dispose()
  }
})

for (const method of ['clear button', 'Escape']) {
  test(`clearing the query with ${method} removes an old notice`, async () => {
    const panel = mountPanel({ openSession: () => { throw new Error('open failed') } })
    try {
      await panel.open()
      await panel.act(() => panel.recent().props.onClick())
      assert.match(panel.statusText(), /无法打开/u)
      await panel.act(() => panel.input().props.onChange({ target: { value: 'needle' } }))
      if (method === 'clear button') {
        await panel.act(() => panel.clearButton().props.onClick())
      } else {
        await panel.act(() => panel.dialog().props.onKeyDown({
          key: 'Escape', nativeEvent: { isComposing: false }, preventDefault() {},
        }))
      }
      assert.equal(panel.input().props.value, '')
      assert.equal(panel.statusText(), '', 'the old failure is not shown in the empty state')
      panel.recent()
    } finally {
      panel.dispose()
    }
  })
}

test('opening a search result opens its session and shows its query in the finder', async () => {
  const panel = mountPanel()
  try {
    await panel.open()
    await panel.act(() => panel.input().props.onChange({ target: { value: 'needle' } }))
    await panel.act(() => panel.searchButton().props.onClick())
    assert.ok(panel.requestMethods.includes('search'))
    // Selecting a session fills the right column; the match there is the jump.
    await panel.act(() => panel.result().props.onClick())
    await panel.act(() => panel.expandButton().props.onClick())
    assert.deepEqual(panel.openCalls, ['s-result'])
    const finder = panel.finderInput('s-result')
    assert.ok(finder, 'the selected session has a finder')
    assert.equal(finder.props.value, 'needle')
    await panel.open()
    assert.equal(panel.statusText(), '', 'opening a result does not leave a spurious warning')
  } finally {
    panel.dispose()
  }
})

test('a reindex failure arriving after closing and reopening does not restore an old notice', async () => {
  let rejectReindex
  const reindex = new Promise((_resolve, reject) => { rejectReindex = reject })
  const panel = mountPanel({ reindex })
  try {
    await panel.open()
    await panel.act(() => panel.reindexButton().props.onClick())
    assert.ok(panel.requestMethods.includes('reindex'))
    await panel.act(() => panel.closeButton().props.onClick())
    await panel.open()
    await panel.act(() => rejectReindex(new Error('late reindex failure')))
    assert.equal(panel.statusText(), '', 'the old operation cannot report into the new panel')
  } finally {
    panel.dispose()
  }
})

test('a copy finishing after clearing the query does not restore an old notice', async () => {
  let finishCopy
  const copying = new Promise(resolve => { finishCopy = resolve })
  const panel = mountPanel({ writeText: () => copying })
  try {
    await panel.open()
    await panel.act(() => panel.input().props.onChange({ target: { value: 'needle' } }))
    await panel.act(() => panel.searchButton().props.onClick())
    await panel.act(() => panel.copyButton().props.onClick({ stopPropagation() {} }))
    await panel.act(() => panel.clearButton().props.onClick())
    await panel.act(() => finishCopy())
    assert.equal(panel.statusText(), '', 'the cleared search cannot receive the old copy result')
    panel.recent()
  } finally {
    panel.dispose()
  }
})

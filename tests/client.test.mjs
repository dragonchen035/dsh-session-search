/**
 * Client-half harness for dsh-session-search.
 *
 * Loads the real `client.js` inside a fake `window.__ModuleLoader__` with a
 * stubbed React, then drives `apply()` exactly as the module system does:
 * records what it registers on each slot, checks that every declared effect
 * returns a disposer, and renders the panel through the stub renderer to confirm
 * the closed state renders nothing but the stylesheet and the open state renders
 * the dialog with its controls.
 */

import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'

// ---------------------------------------------------------------- fake React

const HOOK_STATE = []
let hookCursor = 0

/**
 * Rules-of-Hooks guard.
 *
 * While a memo / effect / callback body runs, reaching another hook is a
 * violation: React throws for it in the real app and the slot entry goes blank.
 * The harness must fail the same way instead of silently tolerating it.
 */
let insideHookBody = false
const hookViolations = []

/** Mark the start of one hook body; nested hook calls are then recorded. */
function beginHookBody() {
  const previous = insideHookBody
  insideHookBody = true
  return () => {
    insideHookBody = previous
  }
}

/** Record one hook entry, flagging a nested call. */
function enterHook(name) {
  if (insideHookBody) hookViolations.push(name)
}

/** Minimal hooks: the panel only uses these, and the harness drives one render. */
const React = {
  Component: class {
    constructor(props) {
      this.props = props ?? {}
      this.state = {}
    }
  },
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat() }
  },
  Fragment: Symbol('Fragment'),
  useSyncExternalStore(subscribe, getSnapshot) {
    enterHook('useSyncExternalStore')
    // The harness controls the store value directly, so subscribe is recorded
    // and the snapshot is read on every render.
    return getSnapshot()
  },
  useState(initial) {
    enterHook('useState')
    const index = hookCursor
    hookCursor += 1
    if (HOOK_STATE[index] === undefined) HOOK_STATE[index] = { value: initial }
    const cell = HOOK_STATE[index]
    return [cell.value, (next) => {
      cell.value = typeof next === 'function' ? next(cell.value) : next
    }]
  },
  useRef(initial) {
    enterHook('useRef')
    const index = hookCursor
    hookCursor += 1
    if (HOOK_STATE[index] === undefined) HOOK_STATE[index] = { current: initial }
    return HOOK_STATE[index]
  },
  useCallback(fn) {
    enterHook('useCallback')
    hookCursor += 1
    return fn
  },
  useEffect(effect) {
    enterHook('useEffect')
    hookCursor += 1
    void effect
  },
  useMemo(fn) {
    enterHook('useMemo')
    hookCursor += 1
    const end = beginHookBody()
    try {
      return fn()
    } finally {
      end()
    }
  },
}

// -------------------------------------------------------------- fake window

const registrations = []
const factories = []

globalThis.window = {
  __ModuleLoader__: {
    load(registration) {
      registrations.push(registration)
    },
  },
  addEventListener() {},
  removeEventListener() {},
}

globalThis.document = {
  activeElement: null,
}

/** Stub service container the client half asks for. */
function makeClientContext(options = {}) {
  const effects = []
  const slots = []
  const localeDicts = []
  const shortcuts = []
  const listeners = []
  const ctx = {
    effect(factory, label) {
      const disposer = factory()
      effects.push({ label, disposer })
      return () => {}
    },
    get(name) {
      if (name === 'locale' && options.locale !== false) {
        return {
          register(ns, locale, dict) {
            localeDicts.push({ ns, locale, dict })
            return () => {}
          },
          bind(ns) {
            return (key) => {
              const hit = localeDicts.find(entry => entry.ns === ns && entry.locale === 'zh')
              return hit?.dict?.[key] ?? key
            }
          },
        }
      }
      if (name === 'shortcuts' && options.shortcuts === true) {
        const catalogListeners = []
        return {
          register(command) {
            shortcuts.push(command)
            return () => {}
          },
          catalog: {
            getSnapshot: () => [{ id: 'dsh-session-search', keys: ['Ctrl', 'Shift', 'F'], label: 'x', aliases: [], binding: null, modified: false, conflicts: [], issue: null, aria: undefined }],
            subscribe: (listener) => {
              catalogListeners.push(listener)
              return () => {}
            },
          },
        }
      }
      if (name === 'uiWorkspace' && options.uiWorkspace !== undefined) {
        return options.uiWorkspace
      }
      return undefined
    },
    slots: {
      inject(owner, callback) {
        slots.push({ owner, callback })
        return () => {}
      },
      register(options, component) {
        return { options, component }
      },
    },
    on(name, listener) {
      listeners.push({ name, listener })
      return () => {}
    },
  }
  return { ctx, effects, slots, localeDicts, shortcuts }
}

/**
 * Minimal DOM good enough for the in-document marker: a root with paragraph
 * text nodes, plus the handful of APIs `highlightInDocument` uses.
 * @param {string} html initial markup (p and div only).
 */
function makeFakeDom(html) {
  /** One text or element node. */
  class FakeNode {
    constructor(type, value) {
      this.nodeType = type
      this.nodeValue = value ?? null
      this.childNodes = []
      this.parentNode = null
      this.tagName = null
      this.className = ''
      this.attributes = {}
    }
    get parentElement() {
      return this.parentNode instanceof FakeElement ? this.parentNode : null
    }
  }
  class FakeElement extends FakeNode {
    constructor(tag) {
      super(1)
      this.tagName = tag.toUpperCase()
    }
    get textContent() {
      return this.childNodes.map(child => child.nodeValue ?? child.textContent ?? '').join('')
    }
    set textContent(value) {
      this.childNodes = []
      const text = new FakeNode(3, String(value))
      text.parentNode = this
      this.childNodes.push(text)
    }
    appendChild(child) {
      child.parentNode = this
      this.childNodes.push(child)
      return child
    }
    replaceChild(next, previous) {
      const at = this.childNodes.indexOf(previous)
      if (at >= 0) this.childNodes[at] = next
      next.parentNode = this
      previous.parentNode = null
      return previous
    }
    normalize() {
      const merged = []
      for (const child of this.childNodes) {
        const last = merged[merged.length - 1]
        if (child.nodeType === 3 && last?.nodeType === 3) last.nodeValue += child.nodeValue
        else merged.push(child)
      }
      this.childNodes = merged
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value)
      if (name === 'class') this.className = String(value)
    }
    removeAttribute(name) {
      delete this.attributes[name]
    }
    get classList() {
      const self = this
      return {
        toggle(name, force) {
          const set = new Set(self.className.split(/\s+/u).filter(Boolean))
          const want = force === undefined ? !set.has(name) : force === true
          if (want) set.add(name)
          else set.delete(name)
          self.className = [...set].join(' ')
        },
        add(name) {
          const set = new Set(self.className.split(/\s+/u).filter(Boolean))
          set.add(name)
          self.className = [...set].join(' ')
        },
        contains(name) {
          return self.className.split(/\s+/u).includes(name)
        },
      }
    }
    closest(selector) {
      const wanted = selector.split(',').map(part => part.trim()).filter(Boolean)
      let node = this
      while (node !== null && node !== undefined) {
        for (const rule of wanted) {
          if (rule.startsWith('.') && node.className?.split(/\s+/u).includes(rule.slice(1))) return node
          if (!rule.startsWith('.') && node.tagName === rule.toUpperCase()) return node
        }
        node = node.parentNode
      }
      return null
    }
    querySelector() { return null }
    querySelectorAll() { return [] }
    scrollIntoView(options) {
      // Record the call so a test can assert the finder centred the match.
      globalThis.__scrolledTo = { node: this, options }
      scrollLog.push({ kind: 'scrollIntoView', options })
    }
  }
  const root = new FakeElement('div')
  root.setAttribute('data-conversation-scroll', '')
  // Scroller geometry and the offset the finder assigns.
  root.scrollHeight = 4000
  root.clientHeight = 600
  root.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: 600, bottom: 600, right: 800 })
  root.scrollBy = (options) => {
    scrollLog.push({ kind: 'scrollBy', options })
  }
  Object.defineProperty(root, 'scrollTop', {
    get() {
      const entries = scrollLog.filter(entry => entry.kind === 'scrollTop')
      return entries.length > 0 ? entries.at(-1).value : 0
    },
    set(value) {
      scrollLog.push({ kind: 'scrollTop', value })
    },
  })
  // Parse the tiny subset this test needs: <p>text</p> sequences.
  const body = /<div[^>]*>([\s\S]*)<\/div>/u.exec(html)?.[1] ?? ''
  for (const match of body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gu)) {
    const paragraph = new FakeElement('p')
    paragraph.appendChild(new FakeNode(3, match[1]))
    root.appendChild(paragraph)
  }
  /** Collect all descendant text nodes, in document order. */
  const textNodes = (node, out = []) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) out.push(child)
      else textNodes(child, out)
    }
    return out
  }
  const scrollLog = []
  /**
   * One DOM Range over a single text node, which is all the finder needs.
   * `getBoundingClientRect` reports a non-empty box so the reveal path treats
   * the match as visible.
   */
  class FakeRange {
    constructor() {
      this.startContainer = null
      this.endContainer = null
      this.startOffset = 0
      this.endOffset = 0
    }
    setStart(node, offset) {
      this.startContainer = node
      this.startOffset = offset
    }
    setEnd(node, offset) {
      this.endContainer = node
      this.endOffset = offset
    }
    toString() {
      const text = this.startContainer?.nodeValue ?? ''
      return text.slice(this.startOffset, this.endOffset)
    }
    getBoundingClientRect() {
      // Positioned well below the fold so the reveal has a real offset to apply;
      // a match already at the top would legitimately need no scroll.
      return { top: 2400, left: 0, width: 40, height: 18, bottom: 2418, right: 40 }
    }
  }
  root.scrollBy = (options) => {
    scrollLog.push({ kind: 'scrollBy', options })
  }
  root.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: 600, bottom: 600, right: 800 })
  const document = {
    querySelector(selector) {
      if (selector.includes('data-conversation-scroll')) return root
      return null
    },
    querySelectorAll() {
      return []
    },
    createRange() {
      return new FakeRange()
    },
    createTreeWalker(node, _what, filter) {
      const nodes = textNodes(node)
      let cursor = 0
      return {
        nextNode() {
          while (cursor < nodes.length) {
            const candidate = nodes[cursor]
            cursor += 1
            // Re-read the live parent: an earlier replacement may have removed it.
            if (candidate.parentNode === null) continue
            if (filter.acceptNode(candidate) === NodeFilter.FILTER_ACCEPT) return candidate
          }
          return null
        },
      }
    },
    createTextNode(value) {
      return new FakeNode(3, String(value))
    },
    createDocumentFragment() {
      const fragment = new FakeElement('fragment')
      return fragment
    },
    createElement(tag) {
      return new FakeElement(tag)
    },
    body: new FakeElement('body'),
  }
  const NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }
  /**
   * Minimal `<style>` host plus a theme reader, so the highlight-painting path
   * can be exercised end to end (it injects literal colours, not variables).
   */
  let styleNode = null
  const documentWithStyles = {
    ...document,
    documentElement: {},
    head: {
      appendChild(node) {
        styleNode = node
      },
    },
    getElementById(id) {
      return styleNode !== null && styleNode.id === id ? styleNode : null
    },
    createElement(tag) {
      return { tagName: tag.toUpperCase(), id: '', textContent: '' }
    },
  }
  globalThis.getComputedStyle = () => ({
    getPropertyValue(name) {
      // Return a token literal so the resolved value is a plain colour.
      if (name.includes('warn')) return '#f5b301'
      if (name.includes('brand') || name.includes('business')) return '#3b6cf6'
      if (name.includes('on-color')) return '#ffffff'
      return ''
    },
  })
  return {
    document: documentWithStyles,
    NodeFilter,
    scrollLog,
    resetScrollLog: () => {
      scrollLog.length = 0
    },
    installStyleHost: () => {
      styleNode = null
      return {
        get textContent() {
          return styleNode?.textContent ?? ''
        },
      }
    },
    textOfRoot: () => root.childNodes.map(child => child.textContent).join(''),
  }
}

/**
 * Fake virtualised Conversation: a scroll container whose rows carry
 * `data-chat-turn`, where only the listed rows are "rendered" — the same shape
 * the real Chat view produces with `overscan: 3`.
 * @param {Array<{turn: number, text: string}>} rows rendered rows.
 */
function makeVirtualDom(rows) {
  const scrollLog = []
  /** One rendered row plus its single text node. */
  const rowNodes = rows.map((row) => {
    const element = {
      nodeType: 1,
      tagName: 'DIV',
      parentNode: null,
      attributes: { 'data-chat-turn': String(row.turn) },
      getAttribute(name) {
        return this.attributes[name] ?? null
      },
      getBoundingClientRect() {
        return { top: 10, left: 0, width: 600, height: 40, bottom: 50, right: 600 }
      },
      scrollIntoView(options) {
        scrollLog.push({ kind: 'scrollIntoView', turn: row.turn, options })
      },
      closest(selector) {
        // `findTurnRow` filters out hidden ancestors; nothing is hidden here.
        if (selector === '[hidden]') return null
        if (selector === '[data-chat-turn]') return this
        return null
      },
      // `scrollMatchIntoView` walks up looking for a block-level ancestor, so the
      // stub needs the two properties that walk reads.
      get parentElement() {
        return this.parentNode
      },
      get style() {
        return {}
      },
      scrollIntoView(options) {
        scrollLog.push({ kind: 'scrollIntoView', turn: row.turn, options })
      },
      querySelector() {
        return null
      },
      querySelectorAll() {
        return []
      },
      contains() {
        return true
      },
    }
    const text = {
      nodeType: 3,
      nodeValue: row.text,
      get parentElement() {
        return element
      },
      parentNode: element,
    }
    return { element, text, turn: row.turn }
  })

  class FakeRange {
    constructor() {
      this.startContainer = null
      this.endContainer = null
      this.startOffset = 0
      this.endOffset = 0
    }
    setStart(node, offset) {
      this.startContainer = node
      this.startOffset = offset
    }
    setEnd(node, offset) {
      this.endContainer = node
      this.endOffset = offset
    }
    toString() {
      const text = this.startContainer?.nodeValue ?? ''
      return text.slice(this.startOffset, this.endOffset)
    }
    getBoundingClientRect() {
      return { top: 20, left: 0, width: 40, height: 18, bottom: 38, right: 40 }
    }
  }

  const root = {
    getBoundingClientRect() {
      return { top: 0, left: 0, width: 800, height: 600, bottom: 600, right: 800 }
    },
    scrollHeight: 4000,
    clientHeight: 600,
    querySelector(selector) {
      // `[data-chat-turn="N"]:not([hidden])...`
      const match = /\[data-chat-turn="(\d+)"\]/u.exec(selector)
      if (match === null) return null
      const wanted = Number(match[1])
      return rowNodes.find(row => row.turn === wanted)?.element ?? null
    },
    querySelectorAll(selector) {
      if (selector === '[data-chat-turn]') return rowNodes.map(row => row.element)
      // `[data-chat-turn="N"]` — findTurnRow searches one Turn's rows.
      const match = /\[data-chat-turn="(\d+)"\]/u.exec(selector)
      if (match !== null) {
        const wanted = Number(match[1])
        return rowNodes.filter(row => row.turn === wanted).map(row => row.element)
      }
      return []
    },
    /** Assigning `scrollTop` is how the finder scrolls, so record it. */
    set scrollTop(value) {
      scrollLog.push({ kind: 'scrollTop', value })
    },
    get scrollTop() {
      const entries = scrollLog.filter(entry => entry.kind === 'scrollTop')
      return entries.length > 0 ? entries.at(-1).value : 0
    },
    scrollBy(options) {
      scrollLog.push({ kind: 'scrollBy', options })
    },
    closest() {
      return null
    },
  }
  for (const row of rowNodes) row.element.parentNode = root

  const document = {
    querySelector(selector) {
      if (selector.includes('data-conversation-scroll')) return root
      return null
    },
    querySelectorAll() {
      return []
    },
    createRange() {
      return new FakeRange()
    },
    createTreeWalker(node, _what, filter) {
      // Walking the scroll container visits every rendered row; walking one row
      // visits only that row's text, which is how a Turn-scoped search works.
      const scope = node === root
        ? rowNodes.map(row => row.text)
        : rowNodes.filter(row => row.element === node).map(row => row.text)
      let cursor = 0
      return {
        nextNode() {
          while (cursor < scope.length) {
            const candidate = scope[cursor]
            cursor += 1
            if (candidate === null || candidate === undefined) continue
            if (filter.acceptNode(candidate) === NodeFilter.FILTER_ACCEPT) return candidate
          }
          return null
        },
      }
    },
  }
  const NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }
  return {
    document,
    NodeFilter,
    scrollLog,
    resetScrollLog: () => {
      scrollLog.length = 0
    },
  }
}

/** Recursively collect every host element tag in a rendered tree. */
function tagsOf(node, out = []) {  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) tagsOf(child, out)
    return out
  }
  if (typeof node.type === 'string') out.push(node.type)
  for (const child of node.children ?? []) tagsOf(child, out)
  return out
}

/** Collect every string in a rendered tree (for copy checks). */
function textOf(node, out = []) {
  if (node === null || node === undefined) return out
  if (typeof node === 'string') {
    out.push(node)
    return out
  }
  if (typeof node === 'number') return out
  if (Array.isArray(node)) {
    for (const child of node) textOf(child, out)
    return out
  }
  if (typeof node === 'object') {
    for (const child of node.children ?? []) textOf(child, out)
  }
  return out
}

async function main() {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

  // The real bundle registers its factory on window.__ModuleLoader__; run it in
  // this process with the stub React/DOM already installed.
  const realRequire = (spec) => {
    if (spec === 'react') return React
    throw new Error(`unexpected require(${spec})`)
  }
  const sandbox = { window: globalThis.window, document: globalThis.document, console, fetch: () => Promise.reject(new Error('no network')) }
  const factory = new Function('window', 'document', 'console', 'fetch', `${source}; return window.__ModuleLoader__;`)
  const loader = factory(sandbox.window, sandbox.document, console, sandbox.fetch)
  assert.equal(registrations.length, 1, 'the bundle registers exactly one factory')
  assert.equal(registrations[0].id, 'dsh-session-search', 'factory id equals the package name')

  const module = registrations[0].factory(realRequire)
  assert.equal(typeof module.apply, 'function', 'apply is exported')
  assert.deepEqual(module.inject, ['slots'], 'client injects the slot service')
  console.log('module shape ok')

  // --- apply: slots, locale, effects ---------------------------------------
  const mounted = makeClientContext({ shortcuts: true })
  module.apply(mounted.ctx)
  assert.equal(mounted.slots.length, 4, 'panel, sidebar, finder entry and dock are registered')
  assert.deepEqual(
    mounted.slots.map(entry => entry.owner).sort(),
    ['conversation.input.dock', 'conversation.session.header.utilities', 'shell.overlay', 'sidebar.panellist.actions'],
    'registers the finder in session-owned layout slots and the panel entry in the More menu',
  )
  assert.ok(mounted.localeDicts.some(entry => entry.locale === 'zh'), 'registers Chinese copy')
  assert.ok(mounted.localeDicts.some(entry => entry.locale === 'en'), 'registers English copy')
  assert.equal(mounted.shortcuts.length, 1, 'registers one keyboard command')
  const command = mounted.shortcuts[0]
  assert.equal(command.id, 'dsh-session-search')
  assert.deepEqual(command.defaults['web:windows'], { code: 'KeyF', modifiers: ['primary', 'shift'] })
  assert.equal(typeof command.resolve, 'function')
  assert.equal(command.resolve({ region: 'page', modal: null, target: null }).status, 'handled')
  for (const effect of mounted.effects) {
    assert.equal(typeof effect.disposer, 'function', `effect "${effect.label}" returns a disposer`)
  }
  console.log('apply ok')

  // --- registrations: options and components ------------------------------
  const registered = mounted.slots.map((entry) => {
    const result = entry.callback()
    return { owner: entry.owner, result }
  })
  for (const entry of registered) {
    assert.ok(entry.result !== undefined, `injection into ${entry.owner} produced a registration`)
  }
  const menuAction = registered.find(entry => entry.owner === 'sidebar.panellist.actions')
  assert.equal(menuAction.result.options.name, 'sidebar.panellist.actions')
  assert.equal(menuAction.result.options.id, 'dsh-session-search')
  const overlay = registered.find(entry => entry.owner === 'shell.overlay')
  assert.equal(overlay.result.options.name, 'shell.overlay')
  assert.equal(overlay.result.options.id, 'dsh-session-search')
  const finderEntry = registered.find(entry => entry.owner === 'conversation.session.header.utilities')
  const finderDock = registered.find(entry => entry.owner === 'conversation.input.dock')
  assert.equal(finderEntry.result.options.id, 'dsh-session-search:find-entry')
  assert.equal(finderDock.result.options.id, 'dsh-session-search:find-dock')
  const findButton = finderEntry.result.component({ sessionId: 's-alpha' })
  assert.equal(findButton.type, 'button')
  assert.equal(findButton.props['aria-label'], '页内查找')
  assert.equal(findButton.props['aria-expanded'], false)
  assert.equal(findButton.props.title.includes('Ctrl'), false, 'does not advertise the session-search shortcut')
  assert.equal(finderDock.result.component({ sessionId: 's-alpha' }), null, 'closed finder does not occupy the dock')

  // The registered entry is the panel behind an error boundary; render through
  // the boundary so the tests exercise the component the app actually mounts.
  const renderPanel = (props) => {
    const entry = overlay.result.component(props)
    assert.ok(entry !== null && typeof entry === 'object', 'the overlay entry renders')
    assert.equal(typeof entry.type, 'function', 'the entry is a component element')
    // `GuardedPanel` renders `h(PanelBoundary, null, h(SearchPanel, props))`, so
    // the panel element is the boundary's first child.
    const wrapped = entry.children?.[0]
    assert.ok(wrapped !== null && typeof wrapped === 'object', 'the boundary wraps the panel')
    return wrapped.type(wrapped.props ?? {})
  }
  console.log('registrations ok')

  // --- rendering: closed panel renders only its stylesheet -----------------
  hookCursor = 0
  HOOK_STATE.length = 0
  const closed = renderPanel({})
  const closedTags = tagsOf(closed)
  // The entry and bar are rendered in separate session-owned slots.
  assert.equal(closedTags[0], 'style', 'the stylesheet is always present')
  assert.equal(closedTags.includes('div'), false, 'the panel itself stays unmounted while closed')
  assert.equal(
    closedTags.includes('button'),
    false,
    'the overlay does not render a floating finder entry',
  )
  console.log('closed render ok')

  // --- the error boundary is real ------------------------------------------
  // A render failure inside a slot entry blanks the whole seat; the boundary
  // turns that silence into a visible, reportable notice.
  const entryElement = overlay.result.component({})
  const boundary = new entryElement.type(entryElement.props)
  boundary.state = { error: new Error('boom') }
  const failed = boundary.render()
  assert.ok(failed !== null, 'the boundary renders a notice instead of nothing')
  assert.ok(
    textOf(failed).some(part => String(part).includes('搜索面板渲染失败')),
    'the notice names the failure',
  )
  boundary.state = { error: null }
  assert.equal(boundary.render(), null, 'a healthy boundary renders its child')
  console.log('error boundary ok')

  // --- Rules of Hooks ------------------------------------------------------
  // A hook called from inside another hook's body takes the whole slot entry
  // down in the real app; the panel would render nothing at all.
  assert.deepEqual(
    hookViolations,
    [],
    `hooks must not be nested: ${hookViolations.join(', ')}`,
  )
  console.log('hooks ok')

  // --- rendering: More-menu row -------------------------------------------
  hookCursor = 0
  let dismissed = 0
  const action = menuAction.result.component({ onDismiss: () => { dismissed += 1 } })
  assert.equal(action.type, 'button')
  assert.equal(action.props.role, 'menuitem', 'the row behaves like a menu item')
  assert.equal(action.props['aria-label'], '搜索会话内容')
  assert.equal(action.props['aria-haspopup'], 'dialog')
  assert.equal(action.props['aria-expanded'], false, 'the row reports the panel state')
  assert.equal(action.props['aria-keyshortcuts'], 'Control+Shift+F', 'the row exposes its chord')
  assert.ok(textOf(action).includes('搜索会话内容'), 'the row shows its label')
  assert.ok(textOf(action).includes('Ctrl+Shift+F'), 'the row shows its keycaps')
  // A menu row must close the menu it sits in before doing its own work.
  action.props.onClick()
  assert.equal(dismissed, 1, 'opening the panel dismisses the menu it was launched from')
  console.log('more menu row ok')

  // --- opening the panel ---------------------------------------------------
  hookCursor = 0
  const resolve = command.resolve({ region: 'page', modal: null, target: null })
  assert.equal(resolve.status, 'handled')
  resolve.run()

  hookCursor = 0
  // Re-render after opening: the store now reports open, so the dialog appears.
  const open = renderPanel({})
  const openTags = tagsOf(open)
  assert.ok(openTags.includes('div'), 'the open panel renders a container')
  assert.equal(openTags.filter(tag => tag === 'style').length, 1, 'exactly one stylesheet')
  const openText = textOf(open)
  assert.ok(openText.includes('搜索会话内容'), 'the dialog is titled')
  assert.ok(openText.some(part => String(part).includes('关键词')), 'the field shows a placeholder')
  assert.ok(openText.some(part => String(part).includes('输入关键词开始搜索')), 'the idle state invites a search')
  const buttons = []
  const collect = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collect); return }
    if (node.type === 'button') buttons.push(node.props)
    ;(node.children ?? []).forEach(collect)
  }
  collect(open)
  assert.ok(buttons.length >= 4, `expected several controls, saw ${buttons.length}`)
  assert.ok(buttons.every(b => b.type === 'button'), 'every control is a real button')
  assert.ok(buttons.some(b => b['aria-pressed'] !== undefined), 'type toggles expose aria-pressed')
  // The row carries its own expand button, so rows are list items, not listbox
  // options (which admit no interactive children).
  const roles = []
  const collectRoles = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collectRoles); return }
    if (typeof node.props?.role === 'string') roles.push(node.props.role)
    ;(node.children ?? []).forEach(collectRoles)
  }
  collectRoles(open)
  assert.ok(roles.includes('dialog'), 'the panel is a dialog')
  assert.ok(!roles.includes('option'), 'no listbox option wraps a button')

  // The stylesheet must actually style the class the markup uses: a mismatch
  // silently removed the match-count control in the shipped build.
  const styleText = openTags.includes('style')
    ? String(textOf(open).find(part => String(part).includes('.ss-expand')) ?? '')
    : ''
  assert.ok(styleText.includes('.ss-expand{'), 'the match-count control is styled')
  assert.ok(styleText.includes('.ss-hit.ss-hitActive'), 'an active hit is styled')
  assert.ok(
    /\.ss-snippet em[^{]*\{[^}]*background:/u.test(styleText),
    'highlighted matches carry a background, not only a text colour',
  )
  assert.ok(/\.ss-row\{[^}]*box-sizing:border-box/u.test(styleText), 'rows size with their padding')
  console.log('open render ok')

  // --- highlight helper ----------------------------------------------------
  const h = (type, props, ...children) => ({ type, props: props ?? {}, children })
  const helperSource = source.slice(
    source.indexOf('function shortPath('),
    source.indexOf('// ---------------------------------------------------------------- pieces'),
  )
  const helpers = new Function('h', 'navigator', 'document', `${helperSource}; return { highlight, copyText }`)(
    h,
    { clipboard: { writeText: async () => true } },
    {},
  )
  const parts = helpers.highlight('本设备的 APLog 会话 是 3 个', '会话')
  assert.equal(parts.filter(part => typeof part === 'object' && part.type === 'em').length, 1, 'a CJK match is emphasized')
  const latin = helpers.highlight('Deployment finished', 'deployment')
  assert.equal(latin.filter(part => typeof part === 'object').length, 1, 'a Latin match is emphasized')
  console.log('highlight ok')

  // --- scope switch and the floating finder --------------------------------
  assert.ok(styleText.includes('.ss-finder{'), 'the finder dock is styled')
  assert.ok(styleText.includes('.ss-finderInput{'), 'the finder has its own search field, like VS Code')
  for (const className of ['ss-findEntry', 'ss-finder']) {
    const rule = styleText.match(new RegExp(`\\.${className}\\{([^}]*)\\}`, 'u'))?.[1] ?? ''
    assert.ok(rule, `${className} has a style rule`)
    assert.equal(/position\s*:\s*fixed/u.test(rule), false, `${className} does not cover the sidebar`)
  }

  // The ::highlight() rules must NOT be in the stylesheet: those pseudo-elements
  // ignore var(), which is why the first build painted nothing. They are injected
  // as literals instead, so the stylesheet declaring them would be the bug.
  assert.equal(
    /::highlight\([^{]*\)\{/u.test(styleText),
    false,
    'the highlight rules are not declared with var() in the stylesheet',
  )
  assert.ok(
    /function ensureHighlightStyles/u.test(source),
    'the highlight rules are injected from resolved colours',
  )
  assert.ok(
    /function readThemeColor/u.test(source),
    'the highlight colours are read from the live theme',
  )
  // The tokens live on <body>, not on the document root: reading the root was the
  // bug that made every colour resolve to '' and the fallback hide the finder.
  const resolveStart = source.indexOf('function resolveToken')
  const resolveSource = source.slice(resolveStart, source.indexOf('function readThemeColor'))
  assert.ok(resolveStart > 0 && resolveSource.length > 100, 'the token resolver was found')
  assert.ok(resolveSource.includes('document.body'), 'the token is read from body, which defines it')
  assert.ok(resolveSource.includes('var('), 'nested var() is followed')
  assert.ok(/for \(let depth = 0; depth < \d+/u.test(resolveSource), 'the resolution is depth-limited')
  assert.ok(resolveSource.includes('chain.includes'), 'a var() cycle cannot hang the page')

  const emRule = styleText.match(/\.ss-snippet em[^{]*\{([^}]*)\}/u)?.[1] ?? ''
  assert.ok(/background:var\(--dsw-alias-state-warn-primary\)/u.test(emRule), 'panel highlights are opaque')


  // Scope chips are exclusive and the session scope is disabled without one.
  const chips = []
  const collectChips = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collectChips); return }
    if (node.props?.['aria-pressed'] !== undefined && node.type === 'button') chips.push(node.props)
    ;(node.children ?? []).forEach(collectChips)
  }
  collectChips(open)
  const pressed = chips.filter(chip => chip['aria-pressed'] === true)
  // Only the scope chips remain: the index holds readable text alone, so there is
  // no content-type filter to press.
  assert.equal(pressed.length, 1, `one scope chip is pressed, saw ${pressed.length}`)
  assert.equal(
    source.includes("t('panel.type.all')"),
    false,
    'the content-type chips are gone with the tool-output indexing',
  )
  console.log('scope + finder styles ok')

  // --- match collection and scroll ----------------------------------------
  // The finder must locate every occurrence in the rendered text and scroll the
  // one it stands on into the middle of the view — the behaviour the earlier
  // <mark>-based version got wrong by desynchronising React's tree.
  const dom = makeFakeDom('<div data-conversation-scroll><p>会话 one</p><p>会话 two</p></div>')
  const fakeHighlights = new Map()
  const CSSStub = {
    highlights: {
      set(name, value) {
        fakeHighlights.set(name, value)
      },
      delete(name) {
        fakeHighlights.delete(name)
      },
      get(name) {
        return fakeHighlights.get(name)
      },
    },
  }
  class HighlightStub {
    constructor(...ranges) {
      this.ranges = ranges
    }
  }
  const docHelpers = new Function(
    'h', 'document', 'NodeFilter', 'CSS', 'Highlight', 'getComputedStyle', 'window',
    `${helperSource}; return { collectMatches, paintHighlights, clearHighlights, ensureHighlightStyles, scrollOffset }`,
  )(h, dom.document, dom.NodeFilter, CSSStub, HighlightStub, globalThis.getComputedStyle, globalThis.window)

  const ranges = docHelpers.collectMatches('会话')
  assert.equal(ranges.length, 2, 'both occurrences are found')
  assert.equal(ranges[0].toString(), '会话', 'the first range covers the phrase')
  assert.equal(ranges[1].toString(), '会话', 'the second range covers the phrase')

  assert.equal(docHelpers.collectMatches('').length, 0, 'an empty phrase finds nothing')
  assert.equal(docHelpers.collectMatches('absent').length, 0, 'a missing phrase finds nothing')

  // Painting separates the stop from its neighbours: registering every range in
  // the accent colour is what made the view look randomly marked.
  docHelpers.paintHighlights(ranges, 1)
  assert.ok(fakeHighlights.has('dsh-session-search-all'), 'the neighbour matches are registered')
  assert.ok(fakeHighlights.has('dsh-session-search-current'), 'the current match is registered')
  assert.equal(
    fakeHighlights.get('dsh-session-search-all').ranges.length,
    1,
    'the neighbour set excludes the current stop',
  )
  assert.equal(fakeHighlights.get('dsh-session-search-current').ranges.length, 1, 'one match is current')
  assert.equal(
    fakeHighlights.get('dsh-session-search-current').ranges[0],
    ranges[1],
    'the current paint is the match the reader stands on',
  )
  assert.equal(
    fakeHighlights.get('dsh-session-search-all').ranges.includes(ranges[1]),
    false,
    'the current stop is not also painted as a neighbour',
  )
  docHelpers.clearHighlights()
  assert.equal(fakeHighlights.size, 0, 'clearing removes both registry entries')

  // The injected rules must carry literal colours: `::highlight()` ignores var(),
  // which is why the earlier build painted nothing despite correct ranges.
  const styleHost = dom.installStyleHost()
  docHelpers.paintHighlights(ranges, 0)
  const injected = styleHost.textContent
  assert.ok(injected.includes('dsh-session-search-all'), 'the all-matches rule is injected')
  assert.ok(injected.includes('dsh-session-search-current'), 'the current-match rule is injected')
  assert.equal(/var\(/u.test(injected), false, 'the injected rules contain no custom properties')
  assert.ok(/background-color:#/u.test(injected), 'the injected rules carry literal colours')
  console.log('highlight painting ok')

  // The widget is a browser-style find over the loaded text, so its stops are the
  // rendered matches and nothing else: a match the page has not loaded cannot be
  // reached (the virtualiser reverts a programmatic offset within a moment).
  assert.equal(
    source.includes('const initial = collectMatches(phrase, null, matchOptions)'),
    true,
    'a stop is drawn from the rendered matches',
  )
  assert.equal(docHelpers.collectMatches('absent').length, 0, 'a missing phrase has no stops')
  console.log('visible stops ok')
  console.log('in-document highlight ok')

  // --- finder arrows --------------------------------------------------------
  // The first build rotated a right chevron for "previous" and left "next"
  // untouched, so the down button pointed right. Each direction must now be
  // drawn from its own path.
  const upPaths = [...source.matchAll(/M3\.5 10 8 5\.5 12\.5 10/gu)]
  const downPaths = [...source.matchAll(/M3\.5 6 8 10\.5 12\.5 6/gu)]
  assert.equal(upPaths.length, 1, 'the previous arrow is drawn pointing up')
  assert.equal(downPaths.length, 1, 'the next arrow is drawn pointing down')
  assert.equal(
    /h\(ArrowIcon, null\)/u.test(source) && /h\(ArrowIcon, \{ down: true \}\)/u.test(source),
    true,
    'previous and next ask for opposite directions',
  )
  // The rotating helper that caused the bug must not style a finder button.
  assert.equal(
    /\.ss-finderUp\{/u.test(source),
    false,
    'the rotation hack is gone',
  )
  console.log('finder arrows ok')

  // The widget is a browser-style find over the loaded text. Earlier designs tried to
  // reach matches the session had not loaded; that is impossible here because the
  // virtualiser reverts a programmatic offset within a moment (measured live), so the
  // machinery for it was removed rather than patched again.
  assert.equal(
    source.includes('async function waitForRangesInTurn'),
    false,
    'the Turn-walking wait is gone',
  )
  assert.equal(
    source.includes('scrollTurnIntoView'),
    false,
    'the programmatic Turn scroll is gone',
  )
  assert.equal(
    source.includes('function matchesNearSnippet'),
    false,
    'the host-snippet matcher is gone',
  )
  assert.equal(
    source.includes('async function pageToText'),
    false,
    'the history pager is gone',
  )
  const landStart = source.indexOf('const landOnStop = React.useCallback')
  const landEnd = source.indexOf('const startFinder = React.useCallback')
  const landBody = source.slice(landStart, landEnd)
  assert.ok(landStart > 0 && landEnd > landStart, 'the stop routine exists')
  // A stop comes from the rendered text: this is a browser-style find, so every
  // stop is a place the reader can actually see.
  assert.ok(landBody.includes('collectMatches(phrase, null, matchOptions)'), 'a stop uses the active matching options')
  assert.equal(landBody.includes('data-chat-turn'), false, 'a stop no longer anchors on the Turn index')
  assert.equal(landBody.includes('snippet'), false, 'a stop no longer depends on host snippets')
  assert.ok(landBody.includes('landOnRange('), 'an off-screen stop is scrolled to')
  // `scrollIntoView` is a no-op inside this virtualised scroller.
  assert.equal(
    landBody.includes('scrollIntoView'),
    false,
    'the stop routine does not rely on scrollIntoView',
  )
  console.log('stepping stays responsive ok')

  // --- virtualised Conversation --------------------------------------------
  // Only the rows near the viewport exist in the DOM, which is exactly why the widget
  // reports what is loaded rather than what the whole session contains.
  const virtual = makeVirtualDom([
    { turn: 1, text: 'nothing here' },
    { turn: 2, text: 'panic happened once' },
    { turn: 3, text: 'unrelated row' },
  ])
  const virtualHelpers = new Function(
    'h', 'document', 'NodeFilter', 'CSS', 'Highlight', 'window',
    `${helperSource}; return { collectMatches, paintHighlights, clearHighlights }`,
  )(h, virtual.document, virtual.NodeFilter, CSSStub, HighlightStub, { innerHeight: 800 })

  const renderedMatches = virtualHelpers.collectMatches('panic')
  assert.equal(renderedMatches.length, 1, 'only the rendered row contributes a match')
  assert.equal(virtualHelpers.collectMatches('absent').length, 0, 'an unloaded phrase has no stops')
  console.log('virtualised conversation ok')

  // --- locale fallback -----------------------------------------------------
  const noLocale = makeClientContext({ locale: false })
  module.apply(noLocale.ctx)
  const fallbackMenu = noLocale.slots
    .find(entry => entry.owner === 'sidebar.panellist.actions')
    .callback()
  hookCursor = 0
  const fallbackAction = fallbackMenu.component({ onDismiss() {} })
  assert.ok(textOf(fallbackAction).includes('搜索会话内容'), 'copy still resolves without a locale service')
  console.log('locale fallback ok')

  // --- missing shortcut service: a direct listener is installed -----------
  const noShortcut = makeClientContext({ shortcuts: false })
  module.apply(noShortcut.ctx)
  assert.equal(noShortcut.shortcuts.length, 0)
  assert.ok(
    noShortcut.effects.some(effect => /shortcut/u.test(effect.label)),
    'falls back to its own key listener',
  )
  console.log('shortcut fallback ok')

  console.log('\nALL CLIENT CHECKS PASSED')
}

await main()

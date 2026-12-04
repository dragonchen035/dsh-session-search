/**
 * Guard check: prove the Rules-of-Hooks detector actually fires.
 *
 * `client.test.mjs` renders the panel through a stub React that records any
 * hook called from inside another hook's body — the mistake that made the
 * sidebar action do nothing in the shipped build. This file feeds the very same
 * stub a deliberately broken component and asserts the detector reports it.
 *
 * Run: node tests/guard.test.mjs
 */

import { strict as assert } from 'node:assert'

// ---------------------------------------------------------------- stub React
// Mirrors the stub in client.test.mjs; sharing it by import would couple the
// harness to a test file, so the rule is restated in one place each.

const HOOK_STATE = []
let hookCursor = 0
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

const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  Fragment: Symbol('Fragment'),
  useState(initial) {
    enterHook('useState')
    const index = hookCursor
    hookCursor += 1
    if (HOOK_STATE[index] === undefined) HOOK_STATE[index] = { value: initial }
    return [HOOK_STATE[index].value, () => {}]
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
  useEffect() {
    enterHook('useEffect')
    hookCursor += 1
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

/** Reset the recorder between cases. */
function reset() {
  hookCursor = 0
  insideHookBody = false
  hookViolations.length = 0
  HOOK_STATE.length = 0
}

// --- the bug that shipped: a hook called from inside a memo body -----------
reset()
function BrokenPanel(props) {
  React.useMemo(() => {
    // `props.useSessions` is a hook; calling it here is the violation.
    return props.useSessions((value) => value)
  }, [props.useSessions])
  return null
}
BrokenPanel({ useSessions: () => React.useRef(null) })
assert.deepEqual(hookViolations, ['useRef'], 'the detector names the nested hook')

// --- the fixed shape: every hook sits at the top level --------------------
reset()
function FixedPanel(props) {
  const list = props.useSessions((value) => value)
  return React.useMemo(() => (list === null ? null : list.id), [list])
}
FixedPanel({ useSessions: () => null })
assert.deepEqual(hookViolations, [], 'top-level hooks are not flagged')

console.log('nested-hook guard ok')
console.log('\nALL GUARD CHECKS PASSED')

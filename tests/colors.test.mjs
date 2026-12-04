/**
 * Verify the highlight colour pipeline end to end.
 *
 * The user's console reported `getComputedStyle(document.documentElement)
 * .getPropertyValue('--dsw-alias-brand-primary').trim()` as `''`, which is the
 * exact failure that made the finder paint nothing: DSH defines its tokens on
 * <body>, and the alias values are themselves `var(...)` references that
 * `::highlight()` cannot follow. This test pins both halves of the fix.
 *
 * Run: node tests/colors.test.mjs
 */

import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

const start = source.indexOf('function resolveToken')
const end = source.indexOf('}')
assert.ok(start > 0, 'the resolver exists')

// Lift the whole colour block: resolveToken, readProperty, readThemeColor,
// contrastText and parseColor.
const blockStart = source.indexOf('function ensureHighlightStyles')
const blockEnd = source.indexOf('// ---', source.indexOf('function parseColor'))
const block = source.slice(blockStart, blockEnd === -1 ? undefined : blockEnd)
assert.ok(block.includes('function resolveToken'), 'the colour block was captured')

// A DOM stub that reproduces DSH's real shape: tokens on <body>, alias values
// pointing at other tokens, nothing on documentElement.
const TOKENS = {
  '--dsw-alias-brand-primary': 'var(--dsw-static-neutral-bluish-1000)',
  '--dsw-static-neutral-bluish-1000': '#1a1a1a',
  '--dsw-alias-state-warn-primary': 'var(--dsw-static-orange-500)',
  '--dsw-static-orange-500': 'rgb(245, 179, 1)',
  '--dsw-alias-label-on-color': 'var(--dsw-static-neutral-bluish-0)',
  '--dsw-static-neutral-bluish-0': '#ffffff',
}

const bodyStub = {}
const documentElementStub = {}
const conversationRoot = {}

const document = {
  body: bodyStub,
  documentElement: documentElementStub,
  querySelector(selector) {
    if (selector.includes('data-conversation-scroll')) return conversationRoot
    return null
  },
  getElementById() {
    return null
  },
  createElement() {
    return { id: '', textContent: '' }
  },
  head: { appendChild() {} },
}

/** documentElement knows nothing; body knows everything, like DSH. */
function getComputedStyle(element) {
  const table = element === bodyStub ? TOKENS : {}
  return {
    getPropertyValue(name) {
      return table[name] ?? ''
    },
  }
}

const build = new Function(
  'document', 'getComputedStyle', 'resolveConversationRoot',
  `${block}; return { resolveToken, readThemeColor, contrastText, parseColor, contrastRatio }`,
)
const helpers = build(document, getComputedStyle, () => conversationRoot)

// --- the bug: reading the root yields nothing ------------------------------
assert.equal(
  getComputedStyle(documentElementStub).getPropertyValue('--dsw-alias-brand-primary'),
  '',
  'the document root carries no token, which is what the console showed',
)

// --- the fix: the alias chain resolves to a literal ------------------------
assert.equal(
  helpers.resolveToken('--dsw-alias-brand-primary', conversationRoot),
  '#1a1a1a',
  'an alias token resolves through var() to a literal',
)
assert.equal(
  helpers.resolveToken('--dsw-alias-state-warn-primary', conversationRoot),
  'rgb(245, 179, 1)',
  'an rgb() literal passes through unchanged',
)

// --- theme colour lookup ---------------------------------------------------
assert.equal(
  helpers.readThemeColor(['--dsw-alias-brand-primary'], '#fallback'),
  '#1a1a1a',
  'the theme colour is read from body',
)
assert.equal(
  helpers.readThemeColor(['--does-not-exist'], '#fallback'),
  '#fallback',
  'an unknown token falls back to a literal',
)

// --- a var() cycle must not hang ------------------------------------------
{
  const cyclic = {
    body: bodyStub,
    documentElement: documentElementStub,
    querySelector: () => null,
  }
  const cyclicTokens = {
    '--a': 'var(--b)',
    '--b': 'var(--a)',
  }
  const cyclicHelpers = new Function(
    'document', 'getComputedStyle', 'resolveConversationRoot',
    `${block}; return { resolveToken }`,
  )(
    { ...cyclic, body: {}, documentElement: {}, head: { appendChild() {} }, getElementById: () => null, createElement: () => ({}) },
    () => ({ getPropertyValue: (name) => cyclicTokens[name] ?? '' }),
    () => null,
  )
  // The depth limit and the cycle check both stop this; it must return, not hang.
  const result = cyclicHelpers.resolveToken('--a', null)
  assert.equal(typeof result, 'string', 'a cyclic token resolves to something, not a hang')
}

// --- contrast picks legible text ------------------------------------------
assert.equal(helpers.contrastText('#ffffff'), '#1a1a1a', 'dark text on a white fill')
assert.equal(helpers.contrastText('#000000'), '#ffffff', 'light text on a black fill')
// Amber is bright enough that dark text wins on WCAG numbers (~8.9:1 vs ~2.4:1).
// Accepting dark here is correct; a naive "always white on warn" would fail 3:1.
assert.equal(helpers.contrastText('rgb(245, 179, 1)'), '#1a1a1a', 'dark text on a bright amber fill')
assert.equal(helpers.contrastText('#f5b301'), '#1a1a1a', 'hex and rgb agree')
assert.equal(helpers.contrastText('#3b6cf6'), '#ffffff', 'light text on a saturated blue fill')
assert.equal(helpers.contrastText('not-a-colour'), '#ffffff', 'an unparsable fill falls back to light text')

// Whichever fill the theme supplies, the chosen text must clear WCAG AA — except
// for the inherently impossible mid-grey band, where no text colour can reach
// 4.5:1. The finder avoids that case by choosing vivid fills, so the guarantee is
// asserted for the colours it actually picks.
for (const fill of ['#ffffff', '#000000', '#f5b301', '#3b6cf6', '#1a1a1a']) {
  const text = helpers.contrastText(fill)
  const ratio = helpers.contrastRatio(helpers.parseColor(fill), helpers.parseColor(text))
  assert.ok(ratio >= 4.5, `text on ${fill} must reach 4.5:1, got ${ratio.toFixed(2)}:1`)
}
// A mid grey cannot carry either extreme at 4.5:1; confirm the picker still
// chooses the better of the two rather than silently picking the worse one.
{
  const grey = helpers.parseColor('rgb(120, 120, 120)')
  const picked = helpers.parseColor(helpers.contrastText('rgb(120, 120, 120)'))
  const best = Math.max(
    helpers.contrastRatio(grey, [26, 26, 26]),
    helpers.contrastRatio(grey, [255, 255, 255]),
  )
  assert.equal(
    helpers.contrastRatio(grey, picked),
    best,
    'the picker takes the stronger of the two text colours',
  )
}

// --- the stylesheet is never written with var() ---------------------------
assert.equal(
  /background-color:\s*var\(/u.test(block),
  false,
  'no injected rule writes a custom property',
)

// --- the global `CSS` object must not be shadowed -------------------------
// A module-scope `const CSS = \`...\`` (the panel stylesheet) shadowed the global
// `CSS` object, so `CSS.highlights` read as `undefined` on a string and every
// paint fell back to the overlay. The stylesheet must live under a different name.
assert.equal(
  /\bconst CSS\s*=/.test(source),
  false,
  'no module-scope binding shadows the global CSS object',
)
assert.equal(
  /\blet CSS\s*=|\bvar CSS\s*=/.test(source),
  false,
  'no other declaration shadows the global CSS object',
)
assert.ok(
  source.includes('const STYLE_SHEET = `'),
  'the stylesheet uses a name that cannot shadow a browser global',
)
// Every `CSS.` reference must therefore reach the real registry.
assert.ok(
  /CSS\.highlights/.test(source),
  'the registry is still addressed through the real CSS object',
)

// --- the registry is used directly, with an honest failure report ----------
// The old code feature-probed the API and silently fell back to a positioned
// overlay on any throw, even though the API worked. It now registers directly and
// reports the real failure.
assert.ok(
  source.includes('function registerHighlights'),
  'the registry write is attempted directly',
)
assert.ok(
  source.includes('warnOnce('),
  'a real registry failure is reported instead of silently swapping painters',
)
assert.ok(
  source.includes("new Error('CSS Custom Highlight API is unavailable')"),
  'an absent API is named explicitly',
)
// The style injection must not be able to reroute the paint path: it runs before
// the registry write and its own catch only logs.
{
  const paintStart = source.indexOf('function paintHighlights')
  const paintBody = source.slice(paintStart, source.indexOf('function registerHighlights'))
  assert.ok(
    paintBody.indexOf('ensureHighlightStyles()') < paintBody.indexOf('registerHighlights('),
    'styles are injected before registration',
  )
  const styleCatch = paintBody.slice(
    paintBody.indexOf("warnOnce('highlight styles'"),
    paintBody.indexOf("warnOnce('highlight styles'") + 200,
  )
  assert.ok(styleCatch.includes('warnOnce'), 'a style failure is logged')
}

// --- the overlay, when it is used, must land where the text is ------------
// `getClientRects()` is viewport-relative; the previous code added scrollTop,
// double-counting the offset and throwing every box thousands of pixels away.
assert.ok(
  source.includes('rect.top - originY') && source.includes('rect.left - originX'),
  'overlay boxes subtract the host origin instead of adding scroll offsets',
)
assert.equal(
  /rect\.top \+ host\.scrollTop/u.test(source),
  false,
  'the double-counted scroll offset is gone',
)

// --- a near-black "brand" token must not be the accent -------------------
// `--dsw-alias-brand-primary` is #0f1115 in the light theme, which painted the
// current match as a dark blob. The saturated business token must lead.
const accentOrder = /--dsw-alias-state-business-primary', '--dsw-alias-brand-primary/u
assert.ok(accentOrder.test(source), 'the saturated business token leads the accent lookup')

console.log('colour pipeline ok')
console.log('\nALL COLOR CHECKS PASSED')

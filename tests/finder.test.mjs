/**
 * Source-level regression checks for the find widget.
 *
 * Each check names a defect that reached the user and the property that must now
 * hold. Unlike the behaviour tests, these read the shipped file, so a refactor that
 * silently reintroduces a defect fails here.
 *
 * The widget is a browser-style find over the text loaded on the page. Earlier
 * versions tried to jump to matches the session had not loaded yet; live testing
 * showed that is impossible — the virtualiser reverts a programmatic `scrollTop`
 * within 500 ms (measured 30490 -> 21544 -> 30490), so those stops led nowhere.
 *
 * Run: node tests/finder.test.mjs
 */

import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

/** Assert one property with a message naming the defect it guards. */
function expect(condition, message) {
  assert.equal(condition, true, message)
}

// --- the arrows ------------------------------------------------------------
// The previous build rotated a right chevron for "previous" and left "next" alone,
// so the down button pointed right.
expect(source.includes('M3.5 10 8 5.5 12.5 10'), 'the previous arrow is drawn pointing up')
expect(source.includes('M3.5 6 8 10.5 12.5 6'), 'the next arrow is drawn pointing down')
expect(!source.includes('.ss-finderUp{'), 'the rotation hack that caused the wrong arrow is gone')
expect(
  source.includes('h(ArrowIcon, null)') && source.includes('h(ArrowIcon, { down: true })'),
  'the two buttons request opposite directions',
)

// --- an in-page find, not a cross-session jump -----------------------------
const landStart = source.indexOf('const landOnStop = React.useCallback')
const landEnd = source.indexOf('const startFinder = React.useCallback')
const landBody = source.slice(landStart, landEnd)
expect(landStart > 0 && landEnd > landStart, 'the stop routine exists')
expect(landBody.includes('collectMatches(phrase, null, matchOptions)'), 'a stop uses the active matching options')
// The old designs anchored on Turn numbers and on snippets from the session log.
// Both were removed: `data-chat-turn` is a window index that renumbers on scroll,
// and a snippet often described text the page had not loaded.
expect(!landBody.includes('data-chat-turn'), 'a stop no longer anchors on the Turn index')
expect(!landBody.includes('snippet'), 'a stop no longer depends on host snippets')
expect(!source.includes('function matchesNearSnippet'), 'the snippet matcher is gone')
expect(!source.includes('async function pageToText'), 'the history pager is gone')

// --- the counter -----------------------------------------------------------
// The count must describe what the arrows walk, so "3 of 12" and twelve stops agree.
const finderStart = source.indexOf('function FinderBar')
const finderBody = source.slice(finderStart, finderStart + 3000)
expect(finderBody.includes("t('finder.count', { index: index + 1, total })"), 'the counter reports the stop and total')
expect(
  source.includes("index: finder.stop ?? 0,") && source.includes("total: finder.total ?? 0,"),
  'the bar receives the live stop and total',
)

// --- stepping --------------------------------------------------------------
const stepStart = source.indexOf('const stepFinder = React.useCallback')
const stepBody = source.slice(stepStart, stepStart + 600)
expect(stepStart > 0, 'the step action exists')
expect(stepBody.includes('landOnStop(') && stepBody.includes('delta'), 'stepping moves by one stop')
expect(landBody.includes('% initial.length'), 'stepping wraps at both ends')

// --- the search origin ------------------------------------------------------
// The reader can start from the match nearest the viewport instead of from the
// first one, so a phrase they already see on screen lands on its neighbour.
expect(source.includes('function nearestMatchIndex'), 'the nearest-match picker exists')
const nearestStart = source.indexOf('function nearestMatchIndex')
const nearestBody = source.slice(nearestStart, source.indexOf('function scrollOffset', nearestStart))
expect(nearestBody.includes('box.top + box.height / 2'), 'distance is measured from the scrollport middle')
expect(nearestBody.includes('rect.height <= 0 && rect.width <= 0'), 'an unlaid match cannot win on a zero rect')
expect(source.includes("originMode === 'nearest'"), 'the origin mode gates the start index')
expect(
  source.includes("onOriginMode: setOriginMode") && source.includes("'aria-pressed': nearest"),
  'the bar exposes a switch bound to the mode',
)

// --- the reveal ------------------------------------------------------------
// A loaded match may still be outside the viewport or clipped by a nested
// scrollport, so every scrollable ancestor is centred; each offset is clamped
// because the virtualiser rejects a value past its estimate.
// The stop is aligned through `landOnRange`, which repeats the correction until it
// holds: the view reclaims its own scroll, so a single assignment would be undone.
expect(landBody.includes('landOnRange('), 'the chosen match is aligned')
const landRangeStart = source.indexOf('async function landOnRange')
const landRangeBody = source.slice(landRangeStart, source.indexOf('const landOnStop = React.useCallback'))
expect(landRangeStart > 0, 'the alignment routine exists')
expect(landRangeBody.includes('beforematch'), 'it announces a reading intent first')
expect(landRangeBody.includes('port.scrollTop ='), 'it moves the scrollport')
expect(landRangeBody.includes('revealCollapsed('), 'a folded match is revealed rather than skipped')

// --- collapsed content ------------------------------------------------------
// DSH keeps folded rows mounted with `hidden="until-found"` and reveals them from a
// `beforematch` listener that updates React state. Dispatching that event expands a
// fold; removing the attribute directly would desynchronise the view.
const revealStart = source.indexOf('async function revealCollapsed')
const revealEnd = source.indexOf('function flattenPhrase', revealStart)
const revealBody = source.slice(revealStart, revealEnd)
expect(revealStart > 0, 'the collapse reveal exists')
expect(revealEnd > revealStart, 'the reveal has a clear end')
expect(revealBody.includes("new Event('beforematch')"), 'the native reveal event is dispatched')
expect(revealBody.includes("getAttribute('hidden') === 'until-found'"), 'only until-found folds are revealed')
expect(revealBody.includes('.reverse()'), 'outer folds open before inner ones')
expect(!revealBody.includes('removeAttribute'), 'the attribute is left to React state')
expect(landBody.includes('revealCollapsed('), 'a stop reveals its collapsed ancestors')

// --- highlight actually paints ---------------------------------------------
// `::highlight()` ignores var() in Chromium, so a stylesheet rule using theme tokens
// renders nothing at all.
expect(
  !/::highlight\([^{]*\)\{/u.test(source.slice(0, source.indexOf('const STYLE_SHEET = '))),
  'no ::highlight() rule is declared with theme variables',
)
expect(source.includes('function ensureHighlightStyles'), 'the rules are injected from resolved colours')
expect(
  source.includes('function readThemeColor') && source.includes('document.body'),
  'the colours come from the live theme, read from body which defines the tokens',
)
expect(
  source.includes("attributeFilter: ['data-theme', 'class', 'style']"),
  'a theme switch repaints the literals',
)

// --- the global CSS object must not be shadowed ----------------------------
// A module-scope `const CSS = \`...\`` shadowed the global `CSS`, so
// `CSS.highlights` read as undefined and every paint fell back to the overlay.
expect(!/\bconst CSS\s*=/.test(source), 'no module-scope binding shadows the global CSS object')
expect(source.includes('const STYLE_SHEET = `'), 'the stylesheet uses a non-shadowing name')

// --- VS Code-shaped widget -------------------------------------------------
expect(finderBody.includes('ss-finderInput'), 'the widget has its own search field')
expect(finderBody.includes('onEditKey'), 'the field re-runs or steps on Enter')
expect(source.includes('const restartFinder = React.useCallback'), 'editing the phrase re-runs the search')

// --- keyboard parity, without stealing Ctrl+F -------------------------------
// Ctrl+F belongs to the browser. The widget opens from its own entry point and from
// a modifier combination that browsers do not claim.
expect(source.includes('const isEnter = event.key === \'Enter\''), 'Enter steps the finder')
expect(source.includes('const isF3 = event.key === \'F3\''), 'F3 steps the finder too')
expect(stepBody.includes('event.shiftKey ? -1 : 1') || source.includes('event.shiftKey ? -1 : 1'), 'Shift reverses the step')
expect(
  source.includes('input, textarea') && source.includes('contenteditable'),
  'the shortcut never steals Enter from a field or editor',
)
expect(!/key === 'f' &&[\s\S]{0,80}(ctrlKey|metaKey)/iu.test(source), 'Ctrl+F is left to the browser')

console.log('finder source checks ok')
console.log('\nALL FINDER CHECKS PASSED')

/**
 * Live-DOM probe for the finder highlight geometry.
 *
 * Paste the body of `main` into the page console (or load this file as a
 * bookmarklet) while a Conversation containing matches is on screen and the
 * finder dock is open. It reports, for every painted `::highlight` range and
 * every overlay box, the text the range actually covers and its client rect, so
 * a "block in the wrong place" can be diagnosed from facts instead of guesses.
 *
 * Usage in the console:
 *   await window.__dssProbe('你的关键词')
 */

/* eslint-disable no-console */

/**
 * Collect the ranges the finder has registered with the CSS highlight registry.
 * @returns {Array<{registry: string, text: string, rect: DOMRect|null}>} ranges.
 */
function readHighlights() {
  const out = []
  if (typeof CSS === 'undefined' || CSS.highlights === undefined) return out
  for (const [name, highlight] of CSS.highlights) {
    for (const range of highlight) {
      // A detached range reports an empty rect; that is itself the finding.
      let rect = null
      try {
        rect = range.getBoundingClientRect()
      } catch {
        rect = null
      }
      out.push({
        registry: name,
        text: (() => {
          try {
            return range.toString()
          } catch {
            return '<detached>'
          }
        })(),
        attached: range.startContainer.isConnected === true,
        rect: rect === null ? null : {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        },
      })
    }
  }
  return out
}

/**
 * Read the text that sits under one client point.
 * @param {number} x viewport x.
 * @param {number} y viewport y.
 * @returns {string} the deepest text at that point.
 */
function textAtPoint(x, y) {
  const element = document.elementFromPoint(x, y)
  if (element === null) return '<nothing>'
  return (element.textContent ?? '').slice(0, 40)
}

/**
 * Compare each painted range with the text actually rendered underneath it.
 * @param {string} phrase searched phrase.
 * @returns {object[]} per-range verdicts.
 */
function checkMatches(phrase) {
  const report = []
  const ranges = collectLiveRanges(phrase)
  for (const range of ranges) {
    const rect = range.getBoundingClientRect()
    // The centre of the range's box must sit on text that contains the phrase.
    const centreX = rect.x + rect.width / 2
    const centreY = rect.y + rect.height / 2
    const under = textAtPoint(centreX, centreY)
    report.push({
      text: range.toString().slice(0, 30),
      attached: range.startContainer.isConnected === true,
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
      underCentre: under,
      matchesUnder: under.toLowerCase().includes(phrase.toLowerCase()),
    })
  }
  return report
}

/**
 * Re-scan the conversation for the phrase, without touching what is painted.
 * @param {string} phrase phrase to find.
 * @returns {Range[]} fresh ranges.
 */
function collectLiveRanges(phrase) {
  const root = document.querySelector('[data-conversation-scroll]')
  if (root === null) return []
  const words = phrase.replace(/\s+/gu, ' ').trim().split(' ')
  const pattern = words.map(part => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('\\s+')
  const matcher = new RegExp(pattern, 'giu')
  const ranges = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (parent === null) return NodeFilter.FILTER_REJECT
      if (parent.closest('.ss-root, .ss-finder, script, style')) return NodeFilter.FILTER_REJECT
      matcher.lastIndex = 0
      return matcher.test(node.nodeValue ?? '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  let node = walker.nextNode()
  while (node !== null) {
    const text = node.nodeValue ?? ''
    matcher.lastIndex = 0
    let match = matcher.exec(text)
    while (match !== null) {
      const range = document.createRange()
      range.setStart(node, match.index)
      range.setEnd(node, match.index + match[0].length)
      ranges.push(range)
      if (match[0].length === 0) matcher.lastIndex += 1
      match = matcher.exec(text)
    }
    node = walker.nextNode()
  }
  return ranges
}

/**
 * Run the whole probe.
 * @param {string} phrase searched phrase.
 * @returns {object} the diagnosis.
 */
function probe(phrase) {
  const painted = readHighlights()
  const checked = checkMatches(phrase)
  const badPainted = painted.filter(entry => (
    entry.text === '' || entry.text === '<detached>' || entry.attached !== true
    || entry.rect === null || entry.rect.w === 0 || entry.rect.h === 0
  ))
  return {
    phrase,
    paintedCount: painted.length,
    painted,
    suspicious: badPainted,
    liveMatches: checked.length,
    verdict: checked.filter(entry => entry.matchesUnder === false).length,
    checked,
    overlayBoxes: document.querySelectorAll('.dss-overlay-mark').length,
    registryKeys: typeof CSS !== 'undefined' && CSS.highlights !== undefined
      ? [...CSS.highlights.keys()]
      : '<no highlight API>',
  }
}

window.__dssProbe = probe
console.log('__dssProbe ready — run: await __dssProbe("你的关键词")')

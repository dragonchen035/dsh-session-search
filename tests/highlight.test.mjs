/**
 * Focused check of the panel's highlight helper: the snippet splitter must
 * produce `<em>` spans for the searched phrase, including CJK phrases without
 * spaces and case-insensitive Latin matches.
 *
 * Run: node tests/highlight.test.mjs
 */

import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

// Lift the two pure helpers out of the module so they run without a browser.
const start = source.indexOf('const CJK_CHAR = ')
const end = source.indexOf('// ---------------------------------------------------------------- pieces')
assert.ok(start > 0 && end > start, 'the highlight helpers exist in client.js')
const code = source.slice(start, end)

const h = (type, props, ...children) => ({ type, props: props ?? {}, children })
const build = new Function('h', `${code}; return { escapeLiteral, highlight };`)
const { escapeLiteral, highlight } = build(h)

/** Flatten rendered parts into plain text. */
const textOf = (parts) => parts.map((part) => (
  typeof part === 'string' ? part : (part.children ?? []).join('')
)).join('')

/** Collect the emphasized spans. */
const emphasized = (parts) => parts
  .filter((part) => typeof part === 'object' && part.type === 'em')
  .map((part) => (part.children ?? []).join(''))

// --- Latin ---------------------------------------------------------------
{
  const parts = highlight('The deployment finished successfully', 'deployment')
  assert.equal(textOf(parts), 'The deployment finished successfully', 'text is preserved')
  assert.deepEqual(emphasized(parts), ['deployment'], 'the match is emphasized')
}

// --- case-insensitive ----------------------------------------------------
{
  const parts = highlight('DEPLOYMENT done', 'deployment')
  assert.deepEqual(emphasized(parts), ['DEPLOYMENT'], 'case-insensitive emphasis')
}

// --- CJK without internal spaces -----------------------------------------
{
  const parts = highlight('1) **本设备的 APLog 会话 是 3 个**', '会话')
  assert.deepEqual(emphasized(parts), ['会话'], 'a CJK phrase is emphasized')
  assert.equal(textOf(parts), '1) **本设备的 APLog 会话 是 3 个**', 'CJK text is preserved')
}

// --- CJK phrase typed with a space matches text written without one -------
{
  const parts = highlight('这就是搜索会话内容的插件', '搜索 会话')
  assert.equal(emphasized(parts).length > 0, true, '空格分隔的中文词仍能命中')
  assert.equal(textOf(parts), '这就是搜索会话内容的插件')
}

// --- regex metacharacters are literal ------------------------------------
{
  const parts = highlight('call a.b( now', 'a.b(')
  assert.deepEqual(emphasized(parts), ['a.b('], 'regex metacharacters match literally')
}

// --- no match: whole text as one part ------------------------------------
{
  const parts = highlight('nothing here', 'absent')
  assert.deepEqual(emphasized(parts), [])
  assert.equal(textOf(parts), 'nothing here')
}

// --- empty inputs ---------------------------------------------------------
{
  assert.deepEqual(highlight('', 'x'), [''])
  assert.deepEqual(highlight('text', ''), ['text'])
}

// --- escapeLiteral keeps CJK adjacency optional --------------------------
{
  const pattern = new RegExp(escapeLiteral('搜索会话'), 'iu')
  assert.equal(pattern.test('搜索会话'), true)
  assert.equal(pattern.test('搜索 会话'), true, 'a space may appear between CJK characters')
}

console.log('highlight helpers ok')
console.log('\nALL HIGHLIGHT CHECKS PASSED')

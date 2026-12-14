/**
 * Manifest checks.
 *
 * `engines.dsh` is what decides whether DSH activates this plugin at all: DSH
 * refuses a bundle whose range rejects the running version and asks the user to
 * reinstall. When DSH moved to a new release line, a range that only named the
 * old one turned a working plugin into an "incompatible" one, so the declaration
 * is checked here instead of being trusted.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

assert.equal(typeof manifest.name, 'string', 'the package is named')
assert.equal(typeof manifest.version, 'string', 'the package is versioned')

const range = manifest.engines?.dsh
assert.equal(typeof range, 'string', 'engines.dsh is declared')
assert.ok(range.trim() !== '', 'engines.dsh is not empty')

// An empty or invalid range rejects every version, so a range must name the
// releases it supports. Requiring more than one alternative means a new DSH line
// is added alongside the old one rather than replacing it.
const alternatives = range.split('||').map(part => part.trim()).filter(part => part !== '')
assert.ok(
  alternatives.length >= 2,
  `engines.dsh should name each supported DSH release line, got "${range}"`,
)
for (const alternative of alternatives) {
  assert.match(
    alternative,
    /^\^?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u,
    `"${alternative}" is not a caret or exact version range`,
  )
}

// The client half is loaded by the module loader, so the declared inject list is
// the only statement of which runtime modules it expects to exist.
assert.equal(manifest.dsh?.client?.platform, 'web', 'the browser half targets the web platform')
assert.ok(Array.isArray(manifest.dsh?.client?.inject), 'the client declares its injected modules')
assert.ok(manifest.dsh.client.inject.length > 0, 'the client injects at least one module')

const files = manifest.files
assert.ok(Array.isArray(files) && files.includes('lib'), 'the package ships its built code')
assert.ok(files.includes('cordis.patch.yml'), 'the package ships its profile patch')

console.log('manifest checks ok')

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

// The range must not be empty, invalid, or a `workspace:` range: each of those
// rejects every version. This plugin also carries no dependencies, so the check
// stays dependency-free instead of importing a semver implementation.
assert.ok(!range.includes('workspace:'), 'engines.dsh must not use a workspace: range')

// An open lower bound is the intended shape. DSH evaluates the range with
// { includePrerelease: true }, so `>0.2.3-alpha.3` keeps accepting later release
// lines — including their prereleases — without listing each one by hand. A range
// that names discrete lines instead narrows again as soon as DSH moves on, which
// is the failure this file exists to catch.
const openBound = /^>=?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(range)
assert.ok(openBound !== null, `engines.dsh should be an open lower bound, got "${range}"`)
assert.ok(!range.includes('||'), 'engines.dsh must not enumerate release lines once it has an open bound')
assert.ok(!range.includes('<'), 'engines.dsh must not cap its upper bound')

// An exclusive bound must not accept the release it names.
if (range.startsWith('>') && !range.startsWith('>=')) {
  assert.equal(openBound[1], '0.2.3-alpha.3', 'the exclusive bound names the release this plugin widened past')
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

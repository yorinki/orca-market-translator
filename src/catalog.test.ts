import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { CatalogStore, isNewerVersion } from './catalog'
import { effectiveGroups, categoryLabel } from './categories'
import { writeOrcaFixture } from './fixtures'

test('loads both catalogs, groups, stats, lock state and repository links', () => {
  const fixture = writeOrcaFixture()
  try {
    const store = new CatalogStore({ dataDirs: [fixture.dir] })
    const data = store.load()
    assert.equal(data.entries.length, 4)
    assert.deepEqual(
      data.catalogs.map(catalog => [catalog.id, catalog.official, catalog.pluginCount]),
      [
        ['off1', true, 1],
        ['com1', false, 3]
      ]
    )
    assert.equal(data.snapshotAt, 1_700_000_005_000)
    assert.deepEqual(data.warnings, [])

    const excalidraw = data.entries.find(entry => entry.key === 'stablyai.orca-excalidraw')
    assert.ok(excalidraw)
    assert.equal(excalidraw.official, true)
    assert.equal(excalidraw.name, 'Excalidraw')
    assert.equal(excalidraw.version, '1.2.0')
    assert.deepEqual(excalidraw.groups, ['editors'])
    assert.equal(excalidraw.license, 'MIT')
    assert.equal(excalidraw.minimumOrca, '1.4.248')
    assert.equal(excalidraw.installs, 50)
    assert.equal(excalidraw.releaseCount, 2)
    assert.equal(excalidraw.repositoryUrl, 'https://github.com/stablyai/orca-plugins/tree/main/plugins/excalidraw')
    assert.equal(excalidraw.catalogName, 'Orca Official Plugins')
    assert.equal(excalidraw.catalogOfficial, true)

    const notes = data.entries.find(entry => entry.key === 'alice.notes')
    assert.ok(notes)
    assert.deepEqual(notes.groups, ['commands'])
    assert.equal(notes.installs, 1200)
    assert.equal(notes.repositoryUrl, 'https://github.com/alice/orca-notes')
    assert.equal(notes.updatedAt, Date.parse('2026-01-02T00:00:00Z'))
    assert.deepEqual(notes.capabilities, ['storage:own'])
    assert.deepEqual(notes.sourceLabel, 'alice/orca-notes@main')
    assert.equal(notes.catalogId, 'com1')

    const zh = data.entries.find(entry => entry.key === 'bob.zh-pack')
    assert.ok(zh)
    assert.deepEqual(zh.groups, ['translations'])

    const syntax = data.entries.find(entry => entry.key === 'carol.syntax')
    assert.ok(syntax)
    // No categories: derived from what the release contributes.
    assert.deepEqual(syntax.groups, ['languages'])
    assert.equal(syntax.official, false)

    const installed = store.installed()
    assert.deepEqual(installed.get('alice.notes'), { version: '0.2.0', sourceKind: 'marketplace' })
    assert.equal(installed.has('stablyai.orca-excalidraw'), false)

    // Same directory and files: a second load reuses the parsed copy.
    assert.equal(store.load(), data)

    // Touching the lockfile makes the store re-read installed state.
    writeFileSync(
      join(fixture.dir, 'plugins', 'plugins.lock.json'),
      JSON.stringify({
        version: 1,
        plugins: {
          'alice.notes': { pluginKey: 'alice.notes', version: '0.3.0', source: { kind: 'marketplace' } },
          'bob.zh-pack': { pluginKey: 'bob.zh-pack', version: '1.0.0', source: { kind: 'marketplace', padding: 'changed-size' } }
        }
      })
    )
    const reloaded = store.load()
    assert.equal(store.installed().get('alice.notes')?.version, '0.3.0')
    assert.equal(store.installed().get('bob.zh-pack')?.version, '1.0.0')
    assert.equal(reloaded.entries.length, 4)
  } finally {
    fixture.cleanup()
  }
})

test('a missing catalog folder gives a helpful warning', () => {
  const store = new CatalogStore({ dataDirs: ['Z:\\definitely-not-an-orca-folder'] })
  const data = store.load()
  assert.equal(data.entries.length, 0)
  assert.equal(data.snapshotAt, null)
  assert.equal(data.warnings.length, 1)
  assert.match(data.warnings[0], /设置 → 插件/)
})

test('keeps the first catalog listing when the same plugin appears twice', () => {
  const fixture = writeOrcaFixture()
  try {
    const snapshot = {
      schemaVersion: 2,
      sourceId: 'com2',
      source: { kind: 'git', url: 'https://github.com/example/other.git', ref: 'main' },
      fetchedAt: 1_700_000_010_000,
      marketplace: {
        name: 'Another Catalog',
        owner: 'example',
        plugins: [
          {
            id: 'alice.notes',
            source: { kind: 'git', url: 'https://github.com/alice/orca-notes.git', ref: 'main' },
            description: 'Duplicate listing',
            categories: ['panels'],
            releases: [{ version: '0.3.0', name: 'Notes Panel' }]
          }
        ]
      }
    }
    writeFileSync(
      join(fixture.dir, 'plugins-data', 'marketplaces', 'snapshots', 'com2.v2.json'),
      JSON.stringify(snapshot)
    )
    const store = new CatalogStore({ dataDirs: [fixture.dir] })
    const data = store.load(true)
    assert.equal(data.entries.length, 4)
    const notes = data.entries.find(entry => entry.key === 'alice.notes')
    assert.ok(notes)
    assert.equal(notes.description, 'A sidebar panel for quick notes.')
    assert.equal(notes.catalogName, 'Orca Community Plugins')
    assert.deepEqual(notes.alsoInCatalogs, ['Another Catalog'])
    assert.equal(data.catalogs.length, 3)
  } finally {
    fixture.cleanup()
  }
})

test('version comparison handles dotted numbers and pre-releases', () => {
  assert.equal(isNewerVersion('0.3.0', '0.2.0'), true)
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false)
  assert.equal(isNewerVersion('1.0.0', '1.0.1'), false)
  assert.equal(isNewerVersion('1.10.0', '1.9.9'), true)
  assert.equal(isNewerVersion('2.0.0', '2.0.0-beta.1'), true)
  assert.equal(isNewerVersion('2.0.0-beta.1', '2.0.0'), false)
  assert.equal(isNewerVersion('', '1.0.0'), false)
})

test('categories fold into Orca-style filter groups with Chinese labels', () => {
  assert.deepEqual(effectiveGroups(['syntax', 'official']), ['languages'])
  assert.deepEqual(effectiveGroups(['panels', 'keybindings', 'integrations']), ['commands', 'integrations'])
  assert.deepEqual(effectiveGroups(['language-packs']), ['translations'])
  assert.deepEqual(effectiveGroups([], [{ kind: 'customEditors' }]), ['editors'])
  assert.deepEqual(effectiveGroups(['unknown-kind']), ['unknown-kind'])
  assert.equal(categoryLabel('commands'), '命令和面板')
  assert.equal(categoryLabel('translations'), '翻译')
  assert.equal(categoryLabel('mystery'), 'mystery')
})

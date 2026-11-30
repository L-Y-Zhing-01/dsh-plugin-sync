import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { readLocalInventory } from '../src/inventory.js'
import { __setOfficialNamesForTest } from '../src/official.js'

async function writePackage(root, name, manifest) {
  const dir = path.join(root, 'node_modules', ...name.split('/'))
  await fsp.mkdir(dir, { recursive: true })
  await fsp.writeFile(path.join(dir, 'package.json'), `${JSON.stringify({ name, ...manifest }, null, 2)}\n`)
  return dir
}

test('local inventory uses profile bundles as enablement authority and excludes official packages', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-plugin-sync-inventory-'))
  try {
    __setOfficialNamesForTest(['@deepseek-ai/dsh-official'])
    await writePackage(root, '@deepseek-ai/dsh-official', {
      version: '0.2.0',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    await writePackage(root, 'dsh-a', {
      version: '1.2.3',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    await writePackage(root, 'dsh-disabled', {
      version: '2.0.0',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    await writePackage(root, 'dsh-local', {
      version: '3.0.0',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    await writePackage(root, '@deepseek-ai/dsh-unknown', {
      version: '4.0.0',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    await fsp.writeFile(path.join(root, 'package.json'), `${JSON.stringify({
      name: 'dsh-profile-test',
      private: true,
      dependencies: {
        '@deepseek-ai/dsh-official': '0.2.0',
        'dsh-a': '1.2.3',
        'dsh-disabled': '2.0.0',
        'dsh-local': 'file:C:\\local\\dsh-local',
        '@deepseek-ai/dsh-unknown': '4.0.0',
      },
      dsh: {
        profile: {
          bundles: ['@deepseek-ai/dsh-official', 'dsh-a'],
        },
      },
    }, null, 2)}\n`)

    const inventory = await readLocalInventory({
      profileName: 'desktop',
      profileDir: root,
      listBundles: async () => ([
        { name: 'dsh-a', installed: true, availability: 'profile', enabled: true, version: '1.2.3' },
        { name: 'dsh-disabled', installed: true, availability: 'profile', enabled: false, version: '2.0.0' },
        { name: 'dsh-local', installed: true, availability: 'profile', enabled: false, version: '3.0.0' },
        { name: '@deepseek-ai/dsh-official', installed: true, availability: 'profile', enabled: true, official: true },
      ]),
    })

    assert.deepEqual(inventory.officialNames, ['@deepseek-ai/dsh-official'])
    const byName = new Map(inventory.plugins.map(plugin => [plugin.name, plugin]))
    assert.equal(byName.has('@deepseek-ai/dsh-official'), false)
    assert.equal(byName.get('dsh-a').enabled, true)
    assert.equal(byName.get('dsh-a').portability, 'portable')
    assert.equal(byName.get('dsh-disabled').enabled, false)
    assert.equal(byName.get('dsh-disabled').installed, true)
    assert.equal(byName.get('dsh-local').portability, 'machine-bound')
    assert.equal(byName.get('dsh-local').source.type, 'local')
    assert.equal(byName.get('@deepseek-ai/dsh-unknown').classification, 'suspected-official-needs-review')
  } finally {
    await fsp.rm(root, { recursive: true, force: true })
  }
})

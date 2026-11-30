import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { SyncEngine } from '../src/sync.js'
import { __setOfficialNamesForTest } from '../src/official.js'

const AUTH = `Basic ${Buffer.from('me@example.com:app-password', 'utf8').toString('base64')}`

function createDavServer() {
  const directories = new Set(['/dav/'])
  const files = new Map()
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== AUTH) {
      res.writeHead(401)
      res.end('unauthorized')
      return
    }
    const pathName = new URL(req.url, 'http://localhost').pathname
    if (req.method === 'PROPFIND') {
      if (!directories.has(pathName) && !files.has(pathName)) {
        res.writeHead(404)
        res.end()
        return
      }
      res.writeHead(207, { 'Content-Type': 'application/xml' })
      res.end('<d:multistatus xmlns:d="DAV:"/>')
      return
    }
    if (req.method === 'MKCOL') {
      const parent = pathName.replace(/[^/]+\/$/, '')
      if (!directories.has(parent)) {
        res.writeHead(409)
        res.end()
        return
      }
      directories.add(pathName)
      res.writeHead(201)
      res.end()
      return
    }
    if (req.method === 'GET') {
      if (!files.has(pathName)) {
        res.writeHead(404)
        res.end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(files.get(pathName))
      return
    }
    if (req.method === 'PUT') {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', chunk => { body += chunk })
      req.on('end', () => {
        files.set(pathName, body)
        res.writeHead(204)
        res.end()
      })
      return
    }
    res.writeHead(405)
    res.end()
  })
  return { server, directories, files }
}

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${server.address().port}`
}

async function writePackage(root, name, version) {
  const dir = path.join(root, 'node_modules', ...name.split('/'))
  await fsp.mkdir(dir, { recursive: true })
  await fsp.writeFile(path.join(dir, 'package.json'), `${JSON.stringify({
    name,
    version,
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  }, null, 2)}\n`)
}

test('pull keeps an empty cloud from disabling locals, then push and strict pull align state', async () => {
  __setOfficialNamesForTest([])
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-plugin-sync-engine-'))
  const { server, files } = createDavServer()
  const origin = await listen(server)
  try {
    for (const name of ['dsh-a', 'dsh-b']) await writePackage(root, name, name === 'dsh-a' ? '1.0.0' : '2.0.0')
    const writeProfile = async (bundles) => {
      await fsp.writeFile(path.join(root, 'package.json'), `${JSON.stringify({
        name: 'dsh-profile-engine-test',
        private: true,
        dependencies: { 'dsh-a': '1.0.0', 'dsh-b': '2.0.0' },
        dsh: { profile: { bundles } },
      }, null, 2)}\n`)
    }
    await writeProfile(['dsh-a', 'dsh-b'])
    const calls = { install: [], enable: [] }
    const pluginManager = {
      async listBundles() {
        const packageJson = JSON.parse(await fsp.readFile(path.join(root, 'package.json'), 'utf8'))
        const selected = new Set(packageJson.dsh.profile.bundles)
        return ['dsh-a', 'dsh-b'].map(name => ({
          name,
          version: name === 'dsh-a' ? '1.0.0' : '2.0.0',
          installed: true,
          availability: 'profile',
          enabled: selected.has(name),
        }))
      },
      async installBundle(spec, options) {
        calls.install.push({ spec, options })
        return { application: 'restart-required', changed: true }
      },
      async listVersions(name) {
        return {
          status: 'listed',
          installed: '1.0.0',
          registry: null,
          versions: [{ version: '2.0.0', bundle: true, tags: [], prerelease: false }],
        }
      },
      async updateBundle(name, version) {
        await writePackage(root, name, version)
        return {
          from: '1.0.0',
          to: version,
          step: 'install',
          result: { application: 'restart-required', changed: true },
        }
      },
      async setBundleEnabled(name, enabled) {
        calls.enable.push({ name, enabled })
        const packageJson = JSON.parse(await fsp.readFile(path.join(root, 'package.json'), 'utf8'))
        const selected = new Set(packageJson.dsh.profile.bundles)
        if (enabled) selected.add(name)
        else selected.delete(name)
        await writeProfile([...selected])
        return { application: 'applied', changed: true }
      },
    }
    const state = { initialSyncDone: false, cloud: null, lastSync: null }
    const engine = new SyncEngine({
      getConfig: () => ({
        serverUrl: `${origin}/dav/`,
        account: 'me@example.com',
        manifestPath: '/dsh-plugin-sync/dsh-plugin-sync.json',
        autoInstall: true,
        alignEnabled: true,
        disableLocalOnly: true,
        requestTimeoutMs: 5000,
      }),
      getPassword: async () => 'app-password',
      pluginManager,
      profileName: 'desktop',
      profileDir: root,
      state,
      saveState: async () => {},
      onStep: () => {},
    })

    const first = await engine.pull()
    assert.equal(first.status, 'needs-initial-upload')
    assert.deepEqual(first.summary.candidates.sort(), ['dsh-a', 'dsh-b'])
    assert.equal(calls.enable.length, 0, 'first run must not disable local-only plugins')
    assert.equal(calls.install.length, 0)

    const pushed = await engine.push(['dsh-a'])
    assert.deepEqual(pushed.summary.added, ['dsh-a'])
    assert.equal(state.initialSyncDone, true)
    const cloudFile = files.get('/dav/dsh-plugin-sync/dsh-plugin-sync.json')
    const cloud = JSON.parse(cloudFile)
    assert.equal(cloud.plugins.length, 1)
    assert.equal(cloud.plugins[0].enabled, true)
    assert.equal(cloud.plugins[0].portability, 'portable')

    // The other machine records dsh-a as disabled and adds a missing plugin.
    cloud.plugins = [
      { ...cloud.plugins[0], enabled: false },
      {
        name: 'dsh-c',
        version: '3.0.0',
        source: { type: 'npm', spec: 'dsh-c@3.0.0' },
        origin: 'user-added',
        portability: 'portable',
        enabled: true,
      },
    ]
    files.set('/dav/dsh-plugin-sync/dsh-plugin-sync.json', `${JSON.stringify(cloud, null, 2)}\n`)

    const second = await engine.pull()
    assert.equal(second.status, 'success')
    assert.deepEqual(second.summary.installed, ['dsh-c'])
    assert.deepEqual(calls.install[0], {
      spec: 'dsh-c@3.0.0',
      options: {
        enabled: true,
        saveExact: true,
        expected: { name: 'dsh-c', version: '3.0.0' },
      },
    })
    assert.ok(calls.enable.some(call => call.name === 'dsh-a' && call.enabled === false))
    assert.ok(calls.enable.some(call => call.name === 'dsh-b' && call.enabled === false))
    assert.deepEqual(second.summary.disabled.sort(), ['dsh-b'])

    // AC-04: enable a recorded plugin locally, then upload its actual state.
    await pluginManager.setBundleEnabled('dsh-a', true)
    await engine.push(['dsh-a'])
    const updated = JSON.parse(files.get('/dav/dsh-plugin-sync/dsh-plugin-sync.json'))
    assert.equal(updated.plugins.find(plugin => plugin.name === 'dsh-a').enabled, true)

    // Local is newer: pull repairs the stale cloud version.
    updated.plugins.find(plugin => plugin.name === 'dsh-a').version = '0.9.0'
    files.set('/dav/dsh-plugin-sync/dsh-plugin-sync.json', `${JSON.stringify(updated, null, 2)}\n`)
    const newer = await engine.pull()
    assert.ok(newer.summary.cloudUpdated.includes('dsh-a'))
    const repaired = JSON.parse(files.get('/dav/dsh-plugin-sync/dsh-plugin-sync.json'))
    assert.equal(repaired.plugins.find(plugin => plugin.name === 'dsh-a').version, '1.0.0')

    // Local is older: pull reports the mismatch and never downgrades or upgrades.
    repaired.plugins.find(plugin => plugin.name === 'dsh-a').version = '9.0.0'
    files.set('/dav/dsh-plugin-sync/dsh-plugin-sync.json', `${JSON.stringify(repaired, null, 2)}\n`)
    const older = await engine.pull()
    assert.ok(older.summary.versionMismatch.includes('dsh-a'))
    const stillCloudNewer = JSON.parse(files.get('/dav/dsh-plugin-sync/dsh-plugin-sync.json'))
    assert.equal(stillCloudNewer.plugins.find(plugin => plugin.name === 'dsh-a').version, '9.0.0')

    // Local is older: one click upgrades to the newest published version, not
    // the cloud version, and refreshes the cloud row when it becomes higher.
    stillCloudNewer.plugins.find(plugin => plugin.name === 'dsh-a').version = '1.5.0'
    files.set('/dav/dsh-plugin-sync/dsh-plugin-sync.json', `${JSON.stringify(stillCloudNewer, null, 2)}\n`)
    const upgraded = await engine.upgrade('dsh-a')
    assert.equal(upgraded.summary.from, '1.0.0')
    assert.equal(upgraded.summary.to, '2.0.0')
    assert.equal(upgraded.summary.targetVersion, '2.0.0')
    assert.equal(upgraded.summary.cloudUpdated, true)
    const afterUpgrade = JSON.parse(files.get('/dav/dsh-plugin-sync/dsh-plugin-sync.json'))
    assert.equal(afterUpgrade.plugins.find(plugin => plugin.name === 'dsh-a').version, '2.0.0')
  } finally {
    await new Promise(resolve => server.close(resolve))
    await fsp.rm(root, { recursive: true, force: true })
  }
})

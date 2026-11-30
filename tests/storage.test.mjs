import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { NutstoreWebDAVAdapter } from '../src/storage.js'

const AUTH = `Basic ${Buffer.from('me@example.com:app-password', 'utf8').toString('base64')}`

function createDavServer(options = {}) {
  const directories = new Set(['/dav/'])
  const files = new Map()
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== AUTH) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="test"' })
      res.end('unauthorized')
      return
    }
    const url = new URL(req.url, 'http://localhost')
    const path = url.pathname
    const isDirectory = path.endsWith('/')
    if (req.method === 'PROPFIND' || req.method === 'HEAD') {
      const exists = directories.has(path) || files.has(path)
      if (!exists) {
        if (options.missingStatus === 409) {
          res.writeHead(409, { 'Content-Type': 'application/xml' })
          res.end('<?xml version="1.0"?><d:error xmlns:d="DAV:" xmlns:s="http://ns.jianguoyun.com"><s:exception>AncestorsNotFound</s:exception><s:message>The ancestors of this location does not found</s:message></d:error>')
          return
        }
        res.writeHead(404)
        res.end('missing')
        return
      }
      if (req.method === 'HEAD') {
        res.writeHead(200)
        res.end()
        return
      }
      res.writeHead(207, { 'Content-Type': 'application/xml' })
      res.end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>${path}</d:href><d:propstat><d:prop><d:resourcetype>${isDirectory ? '<d:collection/>' : ''}</d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`)
      return
    }
    if (req.method === 'MKCOL') {
      const parent = path.endsWith('/') ? path.replace(/[^/]+\/$/, '') : path.replace(/[^/]+$/, '')
      if (!directories.has(parent)) {
        res.writeHead(409)
        res.end('parent missing')
        return
      }
      if (options.rejectTrailingMkcol && path.endsWith('/')) {
        res.writeHead(409, { 'Content-Type': 'application/xml' })
        res.end('<?xml version="1.0"?><d:error xmlns:d="DAV:" xmlns:s="http://ns.jianguoyun.com"><s:exception>AncestorsNotFound</s:exception><s:message>The ancestors of this location does not found</s:message></d:error>')
        return
      }
      if (directories.has(path)) {
        res.writeHead(405)
        res.end('already exists')
        return
      }
      directories.add(path)
      directories.add(path.endsWith('/') ? path.slice(0, -1) : `${path}/`)
      res.writeHead(201)
      res.end()
      return
    }
    if (req.method === 'GET') {
      if (!files.has(path)) {
        res.writeHead(404)
        res.end('missing')
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(files.get(path))
      return
    }
    if (req.method === 'PUT') {
      const parent = path.replace(/[^/]+$/, '')
      if (!directories.has(parent)) {
        res.writeHead(409)
        res.end('parent missing')
        return
      }
      let body = ''
      req.setEncoding('utf8')
      req.on('data', chunk => { body += chunk })
      req.on('end', () => {
        files.set(path, body)
        res.writeHead(files.has(path) ? 204 : 201)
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
  const address = server.address()
  return `http://127.0.0.1:${address.port}`
}

test('Nutstore adapter creates directories, reads, writes, and maps auth failures', async () => {
  const { server, directories, files } = createDavServer()
  const origin = await listen(server)
  try {
    const adapter = new NutstoreWebDAVAdapter({
      serverUrl: `${origin}/dav/`,
      account: 'me@example.com',
      password: 'app-password',
      manifestPath: '/dsh-plugin-sync/dsh-plugin-sync.json',
      timeoutMs: 5000,
    })
    assert.equal(await adapter.getManifestText(), null)
    const connected = await adapter.testConnection()
    assert.equal(connected.ok, true)
    assert.equal(connected.manifestExists, false)
    assert.equal(connected.directoryCreated, true)
    assert.ok(directories.has('/dav/dsh-plugin-sync/'))

    const payload = '{"schema_version":1,"plugins":[]}\n'
    await adapter.putManifestText(payload)
    assert.equal(files.get('/dav/dsh-plugin-sync/dsh-plugin-sync.json'), payload)
    assert.equal(await adapter.getManifestText(), payload)
    assert.equal(await adapter.exists(), true)

    const after = await adapter.testConnection()
    assert.equal(after.manifestExists, true)
    assert.equal(after.pluginCount, 0)

    const bad = new NutstoreWebDAVAdapter({
      serverUrl: `${origin}/dav/`,
      account: 'me@example.com',
      password: 'wrong-password',
      manifestPath: '/dsh-plugin-sync/dsh-plugin-sync.json',
      timeoutMs: 5000,
    })
    await assert.rejects(bad.testConnection(), error => error.code === 'auth-failed')
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('manifest path stays inside the configured base and rejects traversal', () => {
  assert.throws(() => new NutstoreWebDAVAdapter({
    serverUrl: 'https://dav.example.com/dav/',
    account: 'a',
    password: 'b',
    manifestPath: '/../../etc/passwd',
  }), error => error.code === 'config')
})

test('Nutstore AncestorsNotFound is treated as missing, and trailing MKCOL is retried without the slash', async () => {
  const { server, directories, files } = createDavServer({ missingStatus: 409, rejectTrailingMkcol: true })
  const origin = await listen(server)
  try {
    const adapter = new NutstoreWebDAVAdapter({
      serverUrl: `${origin}/dav/`,
      account: 'me@example.com',
      password: 'app-password',
      manifestPath: '/dav/dsh-plugin-sync/dsh-plugin-sync.json',
      timeoutMs: 5000,
    })
    assert.equal(await adapter.getManifestText(), null)
    const connected = await adapter.testConnection()
    assert.equal(connected.ok, true)
    assert.equal(connected.manifestExists, false)
    await adapter.putManifestText('{"schema_version":1,"plugins":[]}\n')
    assert.ok(files.has('/dav/dsh-plugin-sync/dsh-plugin-sync.json'))
    assert.ok(directories.has('/dav/dsh-plugin-sync') || directories.has('/dav/dsh-plugin-sync/'))
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

/**
 * Host runtime: owns the sync engine, persisted state, credential access,
 * automatic pull trigger, and the small same-origin HTTP bridge the settings
 * section calls.
 *
 * The bridge is deliberately narrow. It has no cookie/session authority, so it
 * checks the page origin, requires JSON + a plugin header on mutations, and
 * only exposes this plugin's own operations.
 *
 * @module dsh-plugin-sync/runtime
 */

import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { readConfig } from './config.js'
import { API_PATH, API_REQUEST_HEADER, CREDENTIAL_KEY_PREFIX } from './constants.js'
import { emptyManifest, normalizeManifest } from './model.js'
import { loadOfficialBundles, officialClassificationState } from './official.js'
import { readState, writeState, defaultState } from './state.js'
import { SyncEngine } from './sync.js'
import { normalizeManifestPath } from './storage.js'
import {
  SyncError,
  clamp,
  credentialsFilePath,
  dshHome,
  errorCode,
  errorMessage,
  nowIso,
  profileDir,
  profileName,
  stateFilePath,
} from './util.js'

const MAX_BODY_BYTES = 512 * 1024
const INVENTORY_TTL_MS = 2500

/** @param {string} value */
function normalizeServerUrl(value) {
  let url
  try {
    url = new URL(String(value).trim())
  } catch {
    throw new SyncError('config', 'The WebDAV server URL is not a valid URL.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new SyncError('config', 'The WebDAV server URL must use http or https.')
  }
  if (url.username || url.password) {
    throw new SyncError('config', 'Do not put the account or password in the WebDAV URL; use the fields above.')
  }
  url.search = ''
  url.hash = ''
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return url.href
}

/** @param {string} value */
function normalizeCredentialKey(value) {
  const key = String(value || '').trim()
  const suffix = key.startsWith(CREDENTIAL_KEY_PREFIX) ? key.slice(CREDENTIAL_KEY_PREFIX.length) : ''
  if (!/^[A-Za-z0-9._-]+$/.test(suffix)) {
    throw new SyncError('config', `The credential record key must look like "${CREDENTIAL_KEY_PREFIX}<id>".`)
  }
  return key
}

export class PluginSyncRuntime {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx
   * @param {Record<string, unknown>} rawConfig
   */
  constructor(ctx, rawConfig) {
    this.ctx = ctx
    this.rawConfig = rawConfig
    this.state = defaultState()
    this.inventory = null
    this.inventoryReadAt = 0
    this.inventoryError = null
    this.job = null
    this.accountStatus = 'unknown'
    this.disposed = false
    this.started = false
    this.autoPullTimer = null
    this.autoPullLastAt = 0
    this.lastAutoPullReason = null
    this.autoPullSkipReason = null
    this.accountAbort = null
    this.logger = makeLogger(ctx)
    this.engine = new SyncEngine({
      getConfig: () => readConfig(this.rawConfig),
      getPassword: () => this.getPassword(),
      pluginManager: ctx.pluginManager,
      log: (message, level) => this.logger[level || 'info'](message),
      onStep: step => this.recordStep(step),
      profileName: profileName(),
      profileDir: profileDir(),
      state: this.state,
      saveState: () => this.persistState(),
    })
  }

  getConfig() {
    return readConfig(this.rawConfig)
  }

  async load() {
    const official = await loadOfficialBundles()
    if (!official.loaded) {
      this.logger.warn(`official bundle lists unavailable (${official.error || 'unknown error'}); scoped packages stay in manual review`)
    }
    this.state = await readState(stateFilePath(), message => this.logger.warn(message))
    this.state = restoreCloudCache(this.state)
    this.engine.state = this.state
    await this.refreshInventory(true)
  }

  async start() {
    if (this.started) return
    this.started = true
    await this.load()
    if (this.disposed) return
    this.startAccountTrigger()
  }

  dispose() {
    this.disposed = true
    if (this.autoPullTimer) {
      clearTimeout(this.autoPullTimer)
      this.autoPullTimer = null
    }
    this.accountAbort?.abort()
    this.accountAbort = null
  }

  startAccountTrigger() {
    const account = this.ctx.get('deepseekAccount')
    if (account && typeof account.watch === 'function') {
      this.accountAbort = new AbortController()
      void this.watchAccount(account, this.accountAbort.signal)
      return
    }
    this.accountStatus = 'unavailable'
    // Headless or SDK compositions may not mount an account service. A
    // configured profile still gets one startup pull.
    this.scheduleAutoPull('startup', 3500)
  }

  /** @param {any} account @param {AbortSignal} signal */
  async watchAccount(account, signal) {
    try {
      for await (const update of account.watch(signal, true)) {
        if (this.disposed) return
        const signedIn = update?.state?.status === 'credential-stored'
        this.accountStatus = signedIn ? 'signed-in' : 'signed-out'
        if (signedIn) this.scheduleAutoPull('sign-in', 1800)
      }
    } catch (error) {
      if (signal.aborted || this.disposed) return
      this.accountStatus = 'unavailable'
      this.logger.warn(`account watch stopped: ${errorMessage(error)}`)
      this.scheduleAutoPull('startup', 3500)
    }
  }

  /** @param {string} reason @param {number} delay */
  scheduleAutoPull(reason, delay) {
    if (this.disposed) return
    const config = this.getConfig()
    if (!config.autoPull) {
      this.autoPullSkipReason = 'auto-pull-disabled'
      return
    }
    const now = Date.now()
    if (now - this.autoPullLastAt < 30000) return
    if (this.job?.status === 'running') return
    this.lastAutoPullReason = reason
    if (this.autoPullTimer) clearTimeout(this.autoPullTimer)
    this.autoPullTimer = setTimeout(() => {
      this.autoPullTimer = null
      void this.autoPull(reason)
    }, clamp(delay, 0, 60000, 1800))
  }

  async autoPull(reason) {
    if (this.disposed) return
    if (this.job?.status === 'running') return
    const config = this.getConfig()
    if (!config.account) {
      this.autoPullSkipReason = 'no-account'
      return
    }
    if (!(await this.passwordConfigured())) {
      this.autoPullSkipReason = 'no-password'
      return
    }
    this.autoPullLastAt = Date.now()
    this.autoPullSkipReason = null
    await this.startJob('pull', { auto: true, reason })
  }

  /* ------------------------------------------------------------------ */
  /* credentials                                                          */
  /* ------------------------------------------------------------------ */

  credentialsService() {
    return this.ctx.get('credentials')
  }

  async passwordConfigured() {
    const credentials = this.credentialsService()
    if (!credentials) return false
    try {
      const config = this.getConfig()
      const info = await credentials.describeRecord(config.credentialKey)
      return info?.configured === true
    } catch {
      return false
    }
  }

  async getPassword() {
    const credentials = this.credentialsService()
    if (!credentials) throw new SyncError('credentials-unavailable', 'The DSH credentials service is not mounted.')
    const config = this.getConfig()
    const record = await credentials.readRecord(config.credentialKey)
    if (!record) return ''
    if (record.kind === 'api-key' && typeof record.key === 'string') return record.key
    return ''
  }

  async setPassword(password) {
    const credentials = this.credentialsService()
    if (!credentials) throw new SyncError('credentials-unavailable', 'The DSH credentials service is not mounted.')
    const config = this.getConfig()
    const key = normalizeCredentialKey(config.credentialKey)
    await credentials.modifyRecord(key, async () => ({ kind: 'api-key', key: password }))
  }

  async clearPassword() {
    const credentials = this.credentialsService()
    if (!credentials) throw new SyncError('credentials-unavailable', 'The DSH credentials service is not mounted.')
    const config = this.getConfig()
    await credentials.deleteRecord(normalizeCredentialKey(config.credentialKey))
  }

  /* ------------------------------------------------------------------ */
  /* config                                                               */
  /* ------------------------------------------------------------------ */

  async updateConfig(patch) {
    const editor = this.ctx.get('configEditor')
    const entry = this.ctx.fiber?.entry
    if (!editor || !entry) {
      throw new SyncError('config-unavailable', 'This profile cannot save plugin configuration through the running plugin.')
    }
    await editor.edit(entry, current => ({ ...current, ...patch }))
  }

  async saveConnection(input) {
    const serverUrl = normalizeServerUrl(input.serverUrl)
    const account = String(input.account || '').trim()
    if (!account) throw new SyncError('config', 'Enter the Nutstore account (usually the email address).')
    const manifestPath = normalizeManifestPath(input.manifestPath)
    const credentialKey = normalizeCredentialKey(input.credentialKey || this.getConfig().credentialKey)
    const password = typeof input.password === 'string' ? input.password : ''
    if (password) await this.setPasswordFor(credentialKey, password)
    if (input.clearPassword === true) {
      const credentials = this.credentialsService()
      if (!credentials) throw new SyncError('credentials-unavailable', 'The DSH credentials service is not mounted.')
      await credentials.deleteRecord(credentialKey)
    }
    await this.updateConfig({
      serverUrl,
      account,
      manifestPath,
      credentialKey,
    })
    this.autoPullSkipReason = null
    if (this.getConfig().autoPull) this.scheduleAutoPull('connection-saved', 1000)
    return this.getState()
  }

  async setPasswordFor(key, password) {
    const credentials = this.credentialsService()
    if (!credentials) throw new SyncError('credentials-unavailable', 'The DSH credentials service is not mounted.')
    await credentials.modifyRecord(normalizeCredentialKey(key), async () => ({ kind: 'api-key', key: password }))
  }

  async saveOptions(input) {
    const patch = {}
    for (const key of ['autoPull', 'autoInstall', 'disableLocalOnly', 'alignEnabled']) {
      if (typeof input[key] === 'boolean') patch[key] = input[key]
    }
    if (input.requestTimeoutMs !== undefined) {
      patch.requestTimeoutMs = clamp(input.requestTimeoutMs, 3000, 120000, 30000)
    }
    if (Object.keys(patch).length === 0) throw new SyncError('config', 'No options to save.')
    await this.updateConfig(patch)
    if (patch.autoPull === true) this.scheduleAutoPull('options-saved', 1000)
    return this.getState()
  }

  /* ------------------------------------------------------------------ */
  /* inventory / view                                                     */
  /* ------------------------------------------------------------------ */

  async refreshInventory(force = false) {
    if (!force && this.inventory && Date.now() - this.inventoryReadAt < INVENTORY_TTL_MS) return this.inventory
    if (!officialClassificationState().loaded) await loadOfficialBundles()
    try {
      this.inventory = await this.engine.inventory()
      this.inventoryReadAt = Date.now()
      this.inventoryError = null
    } catch (error) {
      this.inventoryError = errorMessage(error)
      this.logger.warn(`cannot read local inventory: ${this.inventoryError}`)
    }
    return this.inventory
  }

  async getState() {
    await this.refreshInventory(this.inventory === null)
    const local = this.inventory || {
      profileName: profileName(),
      profileDir: profileDir(),
      profilePackagePath: path.join(profileDir(), 'package.json'),
      selected: [],
      plugins: [],
      officialNames: [],
      suspected: [],
      warnings: [this.inventoryError || 'local inventory unavailable'],
    }
    const cloud = this.state.cloud || {
      manifest: emptyManifest(profileName()),
      exists: false,
      fetchedAt: null,
      warnings: [],
    }
    const view = this.engine.buildView({ local, cloud })
    const config = this.getConfig()
    const credentialConfigured = await this.passwordConfigured()
    return {
      ...view,
      config: {
        serverUrl: config.serverUrl,
        account: config.account,
        manifestPath: config.manifestPath,
        credentialKey: config.credentialKey,
        autoPull: config.autoPull,
        autoInstall: config.autoInstall,
        disableLocalOnly: config.disableLocalOnly,
        alignEnabled: config.alignEnabled,
        requestTimeoutMs: config.requestTimeoutMs,
      },
      credential: {
        configured: credentialConfigured,
        writable: Boolean(this.credentialsService()),
      },
      profile: {
        name: profileName(),
        dir: profileDir(),
        packagePath: local.profilePackagePath,
      },
      storage: {
        stateFile: stateFilePath(),
        credentialsFile: credentialsFilePath(),
        dshHome: dshHome(),
      },
      lastSync: this.state.lastSync,
      job: this.job,
      accountStatus: this.accountStatus,
      autoPull: {
        enabled: config.autoPull,
        lastReason: this.lastAutoPullReason,
        skippedReason: this.autoPullSkipReason,
      },
      official: officialClassificationState(),
      inventoryError: this.inventoryError,
      now: nowIso(),
    }
  }

  /* ------------------------------------------------------------------ */
  /* jobs                                                                 */
  /* ------------------------------------------------------------------ */

  recordStep(step) {
    if (!this.job) return
    const existing = this.job.steps.find(item => item.id === step.id)
    if (existing) {
      existing.status = step.status
      existing.detail = step.detail
      existing.at = nowIso()
    } else if (this.job.steps.length < 250) {
      this.job.steps.push({ ...step, at: nowIso() })
    }
  }

  /**
   * @param {'refresh' | 'pull' | 'push' | 'remove'} kind
   * @param {Record<string, any>} payload
   */
  async startJob(kind, payload = {}) {
    if (this.job?.status === 'running') {
      throw new SyncError('busy', 'Another sync operation is already running.')
    }
    const job = {
      id: randomUUID(),
      kind,
      status: 'running',
      startedAt: nowIso(),
      finishedAt: null,
      steps: [],
      error: null,
      result: null,
      payload: { ...payload, names: Array.isArray(payload.names) ? [...payload.names] : undefined },
    }
    this.job = job
    void this.runJob(job)
    return {
      jobId: job.id,
      kind: job.kind,
      status: job.status,
      startedAt: job.startedAt,
    }
  }

  async runJob(job) {
    try {
      let result
      if (job.kind === 'refresh') result = await this.engine.refresh()
      else if (job.kind === 'pull') result = await this.engine.pull()
      else if (job.kind === 'push') result = await this.engine.push(job.payload.names || [])
      else if (job.kind === 'remove') result = await this.engine.remove(job.payload.names || [])
      else if (job.kind === 'sync-version') result = await this.engine.syncVersion(String(job.payload.name || ''))
      else if (job.kind === 'upgrade') result = await this.engine.upgrade(String(job.payload.name || ''))
      else throw new SyncError('internal-error', `Unknown job kind ${job.kind}`)
      job.result = {
        kind: result.kind,
        status: result.status,
        summary: result.summary,
        at: result.at,
      }
      job.status = result.status === 'partial' ? 'partial' : 'success'
      this.state.lastSync = result.kind === 'pull' || result.kind === 'refresh' || result.kind === 'push' || result.kind === 'remove'
        || result.kind === 'sync-version' || result.kind === 'upgrade'
        ? { at: result.at, kind: result.kind, status: result.status, summary: result.summary }
        : this.state.lastSync
      this.state.cloud = result.cloud || this.state.cloud
      await this.refreshInventory(true)
      await this.persistState()
    } catch (error) {
      const code = errorCode(error)
      const message = errorMessage(error)
      job.error = { code, message, ...(error?.detail ? { detail: String(error.detail).slice(0, 500) } : {}) }
      job.status = 'failed'
      this.state.lastSync = {
        at: nowIso(),
        kind: job.kind,
        status: 'failed',
        summary: {
          error: job.error,
          retry: {
            kind: job.kind,
            payload: job.payload,
          },
        },
      }
      this.logger.warn(`${job.kind} failed: ${message}`)
      await this.persistState()
    } finally {
      job.finishedAt = nowIso()
      this.inventoryReadAt = 0
    }
  }

  async persistState() {
    await writeState(this.state, stateFilePath(), message => this.logger.warn(message))
  }

  /* ------------------------------------------------------------------ */
  /* HTTP bridge                                                          */
  /* ------------------------------------------------------------------ */

  /**
   * Register the same-origin JSON bridge. The caller owns the effect.
   * @param {import('@deepseek-ai/dsh-host-webserver').WebServer} webServer
   */
  registerHttp(webServer) {
    return webServer.register({
      kind: 'exact',
      path: API_PATH,
      handler: (req, res) => this.handleHttp(webServer, req, res),
    })
  }

  /** @param {any} webServer @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  async handleHttp(webServer, req, res) {
    try {
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST')
        this.respond(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use GET or POST.' } })
        return
      }
      if (!this.isSameOrigin(webServer, req)) {
        this.respond(res, 403, { ok: false, error: { code: 'forbidden-origin', message: 'This endpoint only serves the DSH page origin.' } })
        return
      }
      if (req.method === 'GET') {
        this.respond(res, 200, { ok: true, data: await this.getState() })
        return
      }
      if (req.headers[API_REQUEST_HEADER] !== '1') {
        this.respond(res, 400, { ok: false, error: { code: 'bad-request', message: 'Missing plugin request header.' } })
        return
      }
      const type = String(req.headers['content-type'] || '')
      if (!type.includes('application/json')) {
        this.respond(res, 415, { ok: false, error: { code: 'unsupported-media-type', message: 'Send application/json.' } })
        return
      }
      const body = await readBody(req)
      let parsed
      try {
        parsed = JSON.parse(body || '{}')
      } catch {
        throw new SyncError('bad-request', 'The request body is not valid JSON.')
      }
      const action = parsed?.action
      const payload = parsed?.payload && typeof parsed.payload === 'object' ? parsed.payload : {}
      const data = await this.dispatch(action, payload)
      this.respond(res, 200, { ok: true, data })
    } catch (error) {
      if (res.writableEnded) return
      const code = errorCode(error)
      const message = errorMessage(error)
      if (!(error instanceof SyncError)) this.logger.error(`${code}: ${message}`)
      this.respond(res, httpStatusFor(code), {
        ok: false,
        error: {
          code,
          message,
          ...(error?.detail ? { detail: String(error.detail).slice(0, 500) } : {}),
        },
      })
    }
  }

  async dispatch(action, payload) {
    switch (action) {
      case 'state':
        return this.getState()
      case 'save-connection':
        return this.saveConnection(payload)
      case 'save-options':
        return this.saveOptions(payload)
      case 'test-connection': {
        const result = await this.engine.testConnection(payload)
        return { result, state: await this.getState() }
      }
      case 'refresh':
        return this.startJob('refresh', {})
      case 'pull':
        return this.startJob('pull', {})
      case 'push': {
        if (!Array.isArray(payload.names) || payload.names.length === 0) {
          throw new SyncError('invalid-selection', 'Select at least one plugin to upload.')
        }
        return this.startJob('push', { names: payload.names.map(String) })
      }
      case 'remove': {
        if (!Array.isArray(payload.names) || payload.names.length === 0) {
          throw new SyncError('invalid-selection', 'Select at least one cloud record to remove.')
        }
        return this.startJob('remove', { names: payload.names.map(String) })
      }
      case 'sync-version': {
        if (!payload.name) throw new SyncError('invalid-selection', 'Missing plugin name.')
        return this.startJob('sync-version', { name: String(payload.name) })
      }
      case 'upgrade': {
        if (!payload.name) throw new SyncError('invalid-selection', 'Missing plugin name.')
        return this.startJob('upgrade', { name: String(payload.name) })
      }
      case 'set-enabled': {
        const result = await this.engine.setEnabled(String(payload.name || ''), payload.enabled === true)
        await this.refreshInventory(true)
        return { result, state: await this.getState() }
      }
      case 'clear-password':
        await this.clearPassword()
        return this.getState()
      default:
        throw new SyncError('bad-request', `Unknown action ${JSON.stringify(action)}.`)
    }
  }

  /** @param {any} webServer @param {import('node:http').IncomingMessage} req */
  isSameOrigin(webServer, req) {
    const origin = req.headers.origin
    if (!origin) return true
    let expected
    try {
      expected = webServer.getOrigin()
    } catch {
      return false
    }
    return origin === expected
  }

  /** @param {import('node:http').ServerResponse} res @param {number} status @param {any} body */
  respond(res, status, body) {
    if (res.writableEnded) return
    const text = JSON.stringify(body)
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(text)
  }
}

/** @param {import('node:http').IncomingMessage} req */
async function readBody(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new SyncError('bad-request', 'The request body is too large.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * The state file may come from an older release. Normalize the cached manifest
 * so a stale schema cannot take the settings page down.
 * @param {any} state
 */
function restoreCloudCache(state) {
  if (!state?.cloud || typeof state.cloud !== 'object') return state
  try {
    const normalized = normalizeManifest(state.cloud.manifest, profileName())
    return {
      ...state,
      cloud: {
        manifest: normalized.manifest,
        exists: state.cloud.exists === true,
        warnings: Array.isArray(state.cloud.warnings) ? state.cloud.warnings.slice(0, 50) : [],
        fetchedAt: typeof state.cloud.fetchedAt === 'string' ? state.cloud.fetchedAt : null,
      },
    }
  } catch {
    return { ...state, cloud: null }
  }
}

function makeLogger(ctx) {
  const logger = ctx?.logger
  const emit = (level, message) => {
    try {
      const fn = logger?.[level]
      if (typeof fn === 'function') fn.call(logger, `[plugin-sync] ${message}`)
    } catch {
      // Logging must never break sync.
    }
  }
  return {
    info: message => emit('info', message),
    warn: message => emit('warn', message),
    error: message => emit('error', message),
  }
}

function httpStatusFor(code) {
  switch (code) {
    case 'bad-request':
    case 'invalid-selection':
    case 'not-configured':
    case 'auth-missing':
    case 'unsupported-schema':
    case 'manifest-invalid':
    case 'config':
      return 400
    case 'forbidden-origin':
    case 'auth-failed':
      return 403
    case 'not-found':
      return 404
    case 'busy':
      return 409
    case 'timeout':
      return 504
    case 'network':
    case 'server-error':
      return 502
    default:
      return 500
  }
}

export { API_PATH }

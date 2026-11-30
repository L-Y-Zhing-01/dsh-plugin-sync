/**
 * Sync policy: pull the cloud manifest, align this profile, and upload explicit
 * selections. The engine never touches `node_modules` directly; installation
 * and enablement go through `pluginManager`, the same implementation behind
 * `dsh plugin`.
 *
 * @module dsh-plugin-sync/sync
 */

import { readLocalInventory, publicInventory } from './inventory.js'
import { classifyPlugin, officialClassificationState } from './official.js'
import {
  SCHEMA_VERSION,
  compareVersions,
  diffPlugins,
  emptyManifest,
  mergeCloudEntries,
  normalizeManifest,
  removeCloudEntries,
  toCloudEntry,
  updateCloudVersion,
} from './model.js'
import { createStorageAdapter, normalizeManifestPath } from './storage.js'
import { SyncError, errorCode, errorMessage, nowIso, profileName } from './util.js'

/**
 * @typedef {object} SyncDependencies
 * @property {() => Record<string, any>} getConfig
 * @property {() => Promise<string>} getPassword
 * @property {{ listBundles: Function, installBundle: Function, setBundleEnabled: Function }} pluginManager
 * @property {(message: string, level?: 'info' | 'warn' | 'error') => void} [log]
 * @property {(step: object) => void} [onStep]
 * @property {string} [profileName]
 * @property {string} [profileDir]
 * @property {{ initialSyncDone?: boolean, cloud?: any, lastSync?: any }} [state]
 * @property {(state: any) => Promise<void>} [saveState]
 */

function failed(result) {
  return !result
    || result.application === 'failed'
    || result.application === 'cancelled'
    || result.error !== null && result.error !== undefined
}

function applicationOf(result) {
  return result && typeof result.application === 'string' ? result.application : 'unknown'
}

function stepDetail(result) {
  if (!result) return 'no result'
  if (result.error) {
    const error = result.error
    return [error.code, error.diagnostic].filter(Boolean).join(': ') || 'operation failed'
  }
  return applicationOf(result)
}

export class SyncEngine {
  /** @param {SyncDependencies} deps */
  constructor(deps) {
    this.deps = deps
    this.log = deps.log || (() => {})
    this.state = deps.state || {}
    this.profileName = deps.profileName || profileName()
    this.profileDir = deps.profileDir
    this.createAdapter = deps.createAdapter || createStorageAdapter
  }

  getConfig() {
    return this.deps.getConfig()
  }

  #emit(step) {
    try {
      this.deps.onStep?.(step)
    } catch {
      // Progress reporting must never break the sync.
    }
  }

  /**
   * @param {string} id
   * @param {string} detail
   * @param {() => Promise<any>} operation
   */
  async #step(id, detail, operation) {
    this.#emit({ id, status: 'running', detail })
    try {
      const value = await operation()
      this.#emit({ id, status: 'done', detail: typeof value === 'string' ? value : detail })
      return value
    } catch (error) {
      this.#emit({ id, status: 'failed', detail: errorMessage(error) })
      throw error
    }
  }

  #warn(message) {
    this.log(message, 'warn')
  }

  /** @returns {{ config: Record<string, any>, manifestPath: string }} */
  #connectionConfig() {
    const config = this.getConfig()
    const manifestPath = normalizeManifestPath(config.manifestPath)
    if (!String(config.serverUrl || '').trim()) {
      throw new SyncError('not-configured', 'Set the Nutstore WebDAV server URL first.')
    }
    if (!String(config.account || '').trim()) {
      throw new SyncError('not-configured', 'Set the Nutstore account (usually the email address) first.')
    }
    return { config, manifestPath }
  }

  async #adapter() {
    const { config, manifestPath } = this.#connectionConfig()
    let password
    try {
      password = await this.deps.getPassword()
    } catch (error) {
      throw new SyncError('auth-missing', `Cannot read the Nutstore application password: ${errorMessage(error)}`)
    }
    if (!password) {
      throw new SyncError(
        'auth-missing',
        'No Nutstore application password is stored. Generate one in Account information → Security options → Third-party app management, then save it here.',
      )
    }
    return this.createAdapter({
      serverUrl: config.serverUrl,
      account: config.account,
      password,
      manifestPath,
      timeoutMs: config.requestTimeoutMs,
    })
  }

  async #writeCloud(manifest) {
    const adapter = await this.#adapter()
    await adapter.putManifestText(`${JSON.stringify(manifest, null, 2)}\n`)
    return manifest
  }

  async inventory() {
    return readLocalInventory({
      profileName: this.profileName,
      profileDir: this.profileDir,
      listBundles: () => this.deps.pluginManager.listBundles(),
      warn: message => this.#warn(message),
    })
  }

  /**
   * Read the cloud manifest and normalize it.
   * @returns {Promise<{ manifest: import('./model.js').CloudManifest, exists: boolean, warnings: string[], fetchedAt: string }>}
   */
  async fetchCloud() {
    const adapter = await this.#adapter()
    return this.#step('fetch-manifest', 'Reading the cloud manifest', async () => {
      const text = await adapter.getManifestText()
      if (text === null) {
        return {
          manifest: emptyManifest(this.profileName),
          exists: false,
          warnings: [],
          fetchedAt: nowIso(),
        }
      }
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch (error) {
        throw new SyncError(
          'manifest-invalid',
          `The cloud manifest is not valid JSON: ${errorMessage(error)}`,
          { detail: text.slice(0, 300) },
        )
      }
      const normalized = normalizeManifest(parsed, this.profileName)
      return {
        manifest: normalized.manifest,
        exists: true,
        warnings: normalized.warnings,
        fetchedAt: nowIso(),
      }
    })
  }

  async testConnection(overrides = {}) {
    let adapter
    const draftPassword = typeof overrides.password === 'string' ? overrides.password : ''
    if (
      (typeof overrides.serverUrl === 'string' && overrides.serverUrl.trim())
      || (typeof overrides.account === 'string' && overrides.account.trim())
      || (typeof overrides.manifestPath === 'string' && overrides.manifestPath.trim())
    ) {
      const config = this.getConfig()
      const password = draftPassword || await this.deps.getPassword()
      if (!password) {
        throw new SyncError('auth-missing', 'Enter the Nutstore application password, or save it first.')
      }
      adapter = this.createAdapter({
        serverUrl: overrides.serverUrl || config.serverUrl,
        account: overrides.account || config.account,
        password,
        manifestPath: overrides.manifestPath || config.manifestPath,
        timeoutMs: config.requestTimeoutMs,
      })
    } else {
      adapter = await this.#adapter()
    }
    return this.#step('test-connection', 'Testing Nutstore WebDAV', async () => adapter.testConnection())
  }

  /** Refresh only; never mutates local plugins. */
  async refresh() {
    this.#emit({ id: 'resolve-credentials', status: 'running', detail: 'Resolving credentials' })
    const cloud = await this.fetchCloud()
    this.#emit({ id: 'resolve-credentials', status: 'done', detail: 'Credentials available' })
    this.state.cloud = cloud
    if (cloud.exists && cloud.manifest.plugins.length > 0) this.state.initialSyncDone = true
    const local = await this.inventory()
    const summary = this.buildSummary(local, cloud, {
      installed: [],
      aligned: [],
      disabled: [],
      versionMismatch: [],
      manual: [],
      pendingReview: [],
      failed: [],
    })
    const result = {
      at: nowIso(),
      kind: 'refresh',
      status: 'success',
      summary,
      cloud,
    }
    this.state.lastSync = publicSyncResult(result)
    this.state.cloud = cloud
    await this.deps.saveState?.(this.state)
    return result
  }

  /**
   * Full pull and alignment.
   * The first sync on an empty cloud deliberately stops before disabling
   * anything so a rich local plugin set can be uploaded first.
   */
  async pull() {
    this.#emit({ id: 'resolve-credentials', status: 'running', detail: 'Resolving credentials' })
    await this.#adapter()
    this.#emit({ id: 'resolve-credentials', status: 'done', detail: 'Credentials available' })

    const cloud = await this.fetchCloud()
    const local = await this.inventory()
    const emptyCloud = !cloud.exists || cloud.manifest.plugins.length === 0
    // An empty cloud is never a strict-alignment baseline. A missing file can
    // happen on a new machine or after an accidental deletion; disabling every
    // local plugin in either case would be destructive.
    const firstRun = emptyCloud
    if (firstRun) {
      const candidates = uploadable(local)
      const summary = this.buildSummary(local, cloud, {
        installed: [],
        aligned: [],
        disabled: [],
        versionMismatch: [],
        manual: [],
        pendingReview: [],
        failed: [],
      })
      summary.candidates = candidates.map(plugin => plugin.name)
      summary.firstRun = true
      const result = {
        at: nowIso(),
        kind: 'pull',
        status: 'needs-initial-upload',
        summary,
        cloud,
      }
      this.state.lastSync = publicSyncResult(result)
      this.state.cloud = cloud
      this.state.initialSyncDone = false
      await this.deps.saveState?.(this.state)
      return result
    }

    /** @type {{ installed: string[], aligned: string[], disabled: string[], versionMismatch: string[], versionMismatchDetails: {name: string, localVersion: string | null, cloudVersion: string | null}[], cloudUpdated: string[], manual: string[], pendingReview: string[], failed: {name: string, code: string, message: string}[], restartRequired: boolean, warnings: string[] }} */
    const work = {
      installed: [],
      aligned: [],
      disabled: [],
      versionMismatch: [],
      versionMismatchDetails: [],
      cloudUpdated: [],
      manual: [],
      pendingReview: [],
      failed: [],
      restartRequired: false,
      warnings: [...cloud.warnings, ...local.warnings],
    }
    const localByName = new Map(local.plugins.map(plugin => [plugin.name, plugin]))
    const cloudNames = new Set(cloud.manifest.plugins.map(plugin => plugin.name))
    const autoInstall = this.getConfig().autoInstall !== false
    const alignEnabled = this.getConfig().alignEnabled !== false
    const disableLocalOnly = this.getConfig().disableLocalOnly !== false
    let cloudDirty = false
    let cloudWriteFailed = false
    const pendingCloudUpdated = []

    for (const entry of cloud.manifest.plugins) {
      const classification = classifyPlugin(entry.name)
      if (classification === 'official') continue
      if (classification === 'suspected-official-needs-review') {
        work.pendingReview.push(entry.name)
        continue
      }
      const localPlugin = localByName.get(entry.name)
      if (!localPlugin) {
        if (entry.portability !== 'portable' || (entry.source.type !== 'npm' && entry.source.type !== 'github')) {
          work.manual.push(entry.name)
          continue
        }
        if (!autoInstall) {
          work.manual.push(entry.name)
          continue
        }
        const outcome = await this.#installOne(entry)
        if (outcome.ok) {
          work.installed.push(entry.name)
          work.restartRequired ||= outcome.restartRequired
        } else {
          work.failed.push({ name: entry.name, code: outcome.code, message: outcome.message })
        }
        continue
      }
      const comparison = compareVersions(localPlugin.version, entry.version)
      if (comparison === null) {
        work.versionMismatch.push(entry.name)
        work.versionMismatchDetails.push({
          name: entry.name,
          localVersion: localPlugin.version,
          cloudVersion: entry.version,
        })
        continue
      }
      if (comparison > 0) {
        // The cloud is stale. Update its version/source to this machine's
        // higher installed version, but keep cloud-owned enablement.
        const updated = updateCloudVersion(cloud.manifest, localPlugin, nowIso())
        if (updated.entry) {
          cloud.manifest = updated.manifest
          cloudDirty = true
          pendingCloudUpdated.push(entry.name)
        }
      } else if (comparison < 0) {
        work.versionMismatch.push(entry.name)
        work.versionMismatchDetails.push({
          name: entry.name,
          localVersion: localPlugin.version,
          cloudVersion: entry.version,
        })
        continue
      }
      if (alignEnabled && localPlugin.enabled !== (entry.enabled === true)) {
        const outcome = await this.#alignOne(entry.name, entry.enabled === true)
        if (outcome.ok) work.aligned.push(entry.name)
        else work.failed.push({ name: entry.name, code: outcome.code, message: outcome.message })
      }
    }

    if (cloudDirty) {
      try {
        await this.#step('write-manifest', 'Updating cloud versions', async () => {
          await this.#writeCloud(cloud.manifest)
          return 'updated'
        })
        cloud.fetchedAt = nowIso()
        this.state.cloud = cloud
        work.cloudUpdated.push(...pendingCloudUpdated)
      } catch (error) {
        cloudWriteFailed = true
        work.failed.push({ name: 'cloud manifest', code: errorCode(error), message: errorMessage(error) })
      }
    }

    if (disableLocalOnly) {
      for (const plugin of local.plugins) {
        if (cloudNames.has(plugin.name)) continue
        if (plugin.classification !== 'third-party') continue
        if (!plugin.enabled) continue
        const outcome = await this.#disableOne(plugin.name)
        if (outcome.ok) work.disabled.push(plugin.name)
        else work.failed.push({ name: plugin.name, code: outcome.code, message: outcome.message })
      }
    }

    this.state.initialSyncDone = true
    const summary = this.buildSummary(local, cloud, work)
    const status = work.failed.length === 0 ? 'success' : 'partial'
    const result = {
      at: nowIso(),
      kind: 'pull',
      status,
      summary,
      ...(cloudWriteFailed ? {} : { cloud }),
    }
    this.state.lastSync = publicSyncResult(result)
    if (!cloudWriteFailed) this.state.cloud = cloud
    await this.deps.saveState?.(this.state)
    return result
  }

  /** @param {import('./model.js').PluginEntry} entry */
  async #installOne(entry) {
    const spec = entry.source.spec || (entry.version ? `${entry.name}@${entry.version}` : entry.name)
    this.#emit({ id: `install:${entry.name}`, status: 'running', detail: spec })
    try {
      const options = {
        enabled: entry.enabled === true,
        saveExact: true,
        ...(entry.version ? { expected: { name: entry.name, version: entry.version } } : {}),
      }
      const result = await this.deps.pluginManager.installBundle(spec, options)
      if (failed(result)) {
        const message = stepDetail(result)
        this.#emit({ id: `install:${entry.name}`, status: 'failed', detail: message })
        return { ok: false, code: 'install-failed', message }
      }
      const application = applicationOf(result)
      // The install option already carries `enabled`; set it explicitly too so
      // a backend that only installs still ends in the cloud's state.
      const aligned = await this.deps.pluginManager.setBundleEnabled(entry.name, entry.enabled === true)
      if (failed(aligned)) {
        const message = stepDetail(aligned)
        this.#emit({ id: `install:${entry.name}`, status: 'failed', detail: message })
        return { ok: false, code: 'enable-failed', message }
      }
      this.#emit({
        id: `install:${entry.name}`,
        status: 'done',
        detail: application === 'restart-required' ? 'installed; restart required' : application,
      })
      return { ok: true, restartRequired: application === 'restart-required' }
    } catch (error) {
      const message = errorMessage(error)
      this.#emit({ id: `install:${entry.name}`, status: 'failed', detail: message })
      return { ok: false, code: errorCode(error), message }
    }
  }

  /** @param {string} name @param {boolean} enabled */
  async #alignOne(name, enabled) {
    this.#emit({ id: `align:${name}`, status: 'running', detail: enabled ? 'enabling' : 'disabling' })
    try {
      const result = await this.deps.pluginManager.setBundleEnabled(name, enabled)
      if (failed(result)) {
        const message = stepDetail(result)
        this.#emit({ id: `align:${name}`, status: 'failed', detail: message })
        return { ok: false, code: 'enable-failed', message }
      }
      const application = applicationOf(result)
      this.#emit({ id: `align:${name}`, status: 'done', detail: application })
      return { ok: true, application }
    } catch (error) {
      const message = errorMessage(error)
      this.#emit({ id: `align:${name}`, status: 'failed', detail: message })
      return { ok: false, code: errorCode(error), message }
    }
  }

  /** @param {string} name */
  async #disableOne(name) {
    this.#emit({ id: `disable:${name}`, status: 'running', detail: 'disabling local-only plugin' })
    try {
      const result = await this.deps.pluginManager.setBundleEnabled(name, false)
      if (failed(result)) {
        const message = stepDetail(result)
        this.#emit({ id: `disable:${name}`, status: 'failed', detail: message })
        return { ok: false, code: 'disable-failed', message }
      }
      this.#emit({ id: `disable:${name}`, status: 'done', detail: applicationOf(result) })
      return { ok: true, application: applicationOf(result) }
    } catch (error) {
      const message = errorMessage(error)
      this.#emit({ id: `disable:${name}`, status: 'failed', detail: message })
      return { ok: false, code: errorCode(error), message }
    }
  }

  /**
   * Upload only the explicitly selected local plugins. Every selected row's
   * `enabled` value is read from the local inventory immediately before the
   * write; unselected cloud rows are preserved.
   * @param {string[]} names
   */
  async push(names) {
    const selectedNames = [...new Set((Array.isArray(names) ? names : []).filter(name => typeof name === 'string' && name))]
    if (selectedNames.length === 0) {
      throw new SyncError('invalid-selection', 'Select at least one local plugin to upload.')
    }
    this.#emit({ id: 'resolve-credentials', status: 'running', detail: 'Resolving credentials' })
    await this.#adapter()
    this.#emit({ id: 'resolve-credentials', status: 'done', detail: 'Credentials available' })

    const local = await this.inventory()
    const byName = new Map(local.plugins.map(plugin => [plugin.name, plugin]))
    const selected = []
    for (const name of selectedNames) {
      const plugin = byName.get(name)
      if (!plugin) throw new SyncError('invalid-selection', `${name} is not installed in this profile.`)
      if (plugin.origin !== 'user-added') throw new SyncError('invalid-selection', `${name} is not a user-added plugin.`)
      if (plugin.portability !== 'portable') {
        throw new SyncError('invalid-selection', `${name} is machine-bound and cannot be uploaded for another computer.`)
      }
      if (plugin.classification !== 'third-party') {
        throw new SyncError('invalid-selection', `${name} needs manual official-package review and cannot be uploaded automatically.`)
      }
      selected.push(plugin)
    }

    const cloud = await this.fetchCloud()
    const now = nowIso()
    const merged = mergeCloudEntries(cloud.manifest, selected, this.profileName, now)
    const text = `${JSON.stringify(merged.manifest, null, 2)}\n`
    const adapter = await this.#adapter()
    await this.#step('write-manifest', 'Writing the cloud manifest', async () => {
      await adapter.putManifestText(text)
      return 'uploaded'
    })
    this.state.initialSyncDone = true
    this.state.cloud = {
      manifest: merged.manifest,
      exists: true,
      warnings: [],
      fetchedAt: now,
    }
    const summary = {
      added: merged.added,
      updated: merged.updated,
      count: selected.length,
      cloudCount: merged.manifest.plugins.length,
    }
    const result = {
      at: now,
      kind: 'push',
      status: 'success',
      summary,
      cloud: this.state.cloud,
    }
    this.state.lastSync = publicSyncResult(result)
    await this.deps.saveState?.(this.state)
    return result
  }

  /** Explicitly remove cloud records; this never uninstalls anything locally. */
  async remove(names) {
    const removedNames = [...new Set((Array.isArray(names) ? names : []).filter(name => typeof name === 'string' && name))]
    if (removedNames.length === 0) throw new SyncError('invalid-selection', 'Select at least one cloud record to remove.')
    this.#emit({ id: 'resolve-credentials', status: 'running', detail: 'Resolving credentials' })
    await this.#adapter()
    const cloud = await this.fetchCloud()
    if (!cloud.exists) throw new SyncError('not-found', 'The cloud manifest does not exist yet.')
    const now = nowIso()
    const removed = removeCloudEntries(cloud.manifest, removedNames, now)
    if (removed.removed.length === 0) throw new SyncError('not-found', 'None of the selected records exist in the cloud manifest.')
    const text = `${JSON.stringify(removed.manifest, null, 2)}\n`
    const adapter = await this.#adapter()
    await this.#step('write-manifest', 'Writing the cloud manifest', async () => {
      await adapter.putManifestText(text)
      return 'uploaded'
    })
    this.state.cloud = {
      manifest: removed.manifest,
      exists: true,
      warnings: [],
      fetchedAt: now,
    }
    const result = {
      at: now,
      kind: 'remove',
      status: 'success',
      summary: { removed: removed.removed, count: removed.removed.length, cloudCount: removed.manifest.plugins.length },
      cloud: this.state.cloud,
    }
    this.state.lastSync = publicSyncResult(result)
    await this.deps.saveState?.(this.state)
    return result
  }

  /** Toggle a bundle without touching the cloud; an upload records the state. */
  async setEnabled(name, enabled) {
    if (typeof name !== 'string' || !name) throw new SyncError('invalid-selection', 'Missing plugin name.')
    const local = await this.inventory()
    const plugin = local.plugins.find(item => item.name === name)
    if (!plugin) throw new SyncError('not-found', `${name} is not installed in this profile.`)
    if (plugin.classification !== 'third-party') {
      throw new SyncError('invalid-selection', `${name} is not a third-party plugin.`)
    }
    const result = await this.deps.pluginManager.setBundleEnabled(name, enabled === true)
    if (failed(result)) {
      throw new SyncError('enable-failed', stepDetail(result))
    }
    return {
      name,
      enabled: enabled === true,
      application: applicationOf(result),
      changed: result?.changed === true,
    }
  }

  /** Update the cloud version to this machine's higher installed version. */
  async syncVersion(name) {
    const local = await this.inventory()
    const plugin = local.plugins.find(item => item.name === name)
    if (!plugin) throw new SyncError('not-found', `${name} is not installed in this profile.`)
    const cloud = await this.fetchCloud()
    const entry = cloud.manifest.plugins.find(item => item.name === name)
    if (!entry) throw new SyncError('not-found', `${name} is not recorded in the cloud manifest.`)
    const comparison = compareVersions(plugin.version, entry.version)
    if (comparison === null) throw new SyncError('version-unknown', `Cannot compare ${plugin.version || 'unknown'} with ${entry.version || 'unknown'}.`)
    if (comparison <= 0) throw new SyncError('version-not-newer', 'The local version is not higher than the cloud version.')
    this.#emit({ id: 'write-manifest', status: 'running', detail: `Updating ${name} to ${plugin.version}` })
    const updated = updateCloudVersion(cloud.manifest, plugin, nowIso())
    if (!updated.entry) throw new SyncError('not-found', `${name} is not recorded in the cloud manifest.`)
    try {
      await this.#writeCloud(updated.manifest)
      this.#emit({ id: 'write-manifest', status: 'done', detail: `${name} ${plugin.version}` })
    } catch (error) {
      this.#emit({ id: 'write-manifest', status: 'failed', detail: errorMessage(error) })
      throw error
    }
    this.state.cloud = {
      manifest: updated.manifest,
      exists: true,
      warnings: cloud.warnings,
      fetchedAt: nowIso(),
    }
    const result = {
      at: nowIso(),
      kind: 'sync-version',
      status: 'success',
      summary: {
        name,
        updated: [name],
        from: entry.version,
        to: plugin.version,
        cloudCount: updated.manifest.plugins.length,
      },
      cloud: this.state.cloud,
    }
    this.state.lastSync = publicSyncResult(result)
    await this.deps.saveState?.(this.state)
    return result
  }

  /**
   * Upgrade a lower local plugin to the newest compatible published version.
   * The target is the registry's latest version, not the cloud manifest's
   * version. After a successful upgrade, a now-higher local version refreshes
   * the cloud row.
   */
  async upgrade(name) {
    const before = await this.inventory()
    const localBefore = before.plugins.find(item => item.name === name)
    if (!localBefore) throw new SyncError('not-found', `${name} is not installed in this profile.`)
    const cloud = await this.fetchCloud()
    const entry = cloud.manifest.plugins.find(item => item.name === name)
    if (!entry) throw new SyncError('not-found', `${name} is not recorded in the cloud manifest.`)
    const beforeComparison = compareVersions(localBefore.version, entry.version)
    if (beforeComparison === null) {
      throw new SyncError('version-unknown', `Cannot compare ${localBefore.version || 'unknown'} with ${entry.version || 'unknown'}.`)
    }
    if (beforeComparison >= 0) {
      throw new SyncError('version-not-older', 'Only a lower local version needs an upgrade.')
    }
    if (typeof this.deps.pluginManager.listVersions !== 'function') {
      throw new SyncError('update-unavailable', 'This DSH version does not expose plugin version listing.')
    }
    const list = await this.#step('list-versions', `Checking published versions of ${name}`, async () => {
      const result = await this.deps.pluginManager.listVersions(name)
      if (!result || result.status !== 'listed') {
        throw new SyncError('version-list-failed', result?.reason || 'The registry did not return a version list.')
      }
      return result
    })
    const candidate = (Array.isArray(list.versions) ? list.versions : [])
      .find(version => version.bundle === true && !version.incompatible)
    if (!candidate) {
      throw new SyncError('no-newer-version', `No newer compatible published version of ${name} is available.`)
    }
    const targetVersion = candidate.version
    const options = list.registry ? { registry: list.registry } : {}
    const update = await this.#step('upgrade-plugin', `Updating ${name} to ${targetVersion}`, async () => {
      return this.deps.pluginManager.updateBundle(name, targetVersion, options)
    })
    const change = update?.result
    if (failed(change)) {
      throw new SyncError('upgrade-failed', stepDetail(change))
    }
    const after = await this.inventory()
    const localAfter = after.plugins.find(item => item.name === name)
    const installedVersion = localAfter?.version || targetVersion
    let cloudUpdated = false
    let cloudError = null
    if (localAfter) {
      const cloudComparison = compareVersions(installedVersion, entry.version)
      if (cloudComparison !== null && cloudComparison > 0) {
        try {
          const updatedCloud = updateCloudVersion(cloud.manifest, localAfter, nowIso())
          await this.#writeCloud(updatedCloud.manifest)
          this.state.cloud = {
            manifest: updatedCloud.manifest,
            exists: true,
            warnings: cloud.warnings,
            fetchedAt: nowIso(),
          }
          cloudUpdated = true
        } catch (error) {
          cloudError = errorMessage(error)
        }
      }
    }
    const result = {
      at: nowIso(),
      kind: 'upgrade',
      status: cloudError ? 'partial' : 'success',
      summary: {
        name,
        from: localBefore.version,
        to: installedVersion,
        targetVersion,
        cloudFrom: entry.version,
        cloudTo: cloudUpdated ? installedVersion : entry.version,
        cloudUpdated,
        ...(cloudError ? { cloudError } : {}),
        restartRequired: applicationOf(change) === 'restart-required',
      },
      ...(cloudUpdated ? { cloud: this.state.cloud } : {}),
    }
    this.state.lastSync = publicSyncResult(result)
    await this.deps.saveState?.(this.state)
    return result
  }

  /**
   * View model for the settings section.
   * @param {{ local: any, cloud: any }} input
   */
  buildView(input) {
    const local = input.local
    const empty = emptyManifest(this.profileName)
    const cloud = input.cloud && input.cloud.manifest && Array.isArray(input.cloud.manifest.plugins)
      ? input.cloud
      : { manifest: empty, exists: false, warnings: [], fetchedAt: null }
    const rows = diffPlugins(local.plugins, cloud.manifest.plugins, classifyPlugin)
    const firstRun = Boolean(cloud.fetchedAt) && cloud.manifest.plugins.length === 0
    const candidates = uploadable(local).filter(plugin => rows.some(row => (
      row.name === plugin.name && !row.cloud && row.status === 'local-only'
    )))
    return {
      rows: rows.map(row => ({
        name: row.name,
        status: row.status,
        hasCloud: row.cloud !== null,
        hasLocal: row.local !== null,
        version: row.local?.version ?? row.cloud?.version ?? null,
        cloudVersion: row.cloud?.version ?? null,
        localVersion: row.local?.version ?? null,
        versionComparison: compareVersions(row.local?.version, row.cloud?.version),
        enabled: row.local?.enabled ?? row.cloud?.enabled ?? false,
        cloudEnabled: row.cloud?.enabled ?? null,
        localEnabled: row.local?.enabled ?? null,
        portability: row.local?.portability ?? row.cloud?.portability ?? null,
        source: row.local?.source ?? row.cloud?.source ?? null,
        classification: row.local?.classification ?? classifyPlugin(row.name),
        installed: Boolean(row.local),
      })),
      candidates: candidates.map(plugin => ({
        name: plugin.name,
        version: plugin.version,
        enabled: plugin.enabled,
        source: plugin.source,
        portability: plugin.portability,
      })),
      firstRun: firstRun && candidates.length > 0,
      initialSyncDone: this.state.initialSyncDone === true,
      cloud: {
        exists: cloud.exists === true,
        fetchedAt: cloud.fetchedAt || null,
        updatedAt: cloud.manifest.updated_at || null,
        schemaVersion: cloud.manifest.schema_version || SCHEMA_VERSION,
        profileHint: cloud.manifest.profile_hint || '',
        pluginCount: cloud.manifest.plugins.length,
        warnings: cloud.warnings || [],
      },
      local: publicInventory(local),
      official: officialClassificationState(),
    }
  }

  /**
   * @param {any} local
   * @param {any} cloud
   * @param {any} work
   */
  buildSummary(local, cloud, work) {
    return {
      cloudCount: cloud.manifest.plugins.length,
      localCount: local.plugins.length,
      installed: work.installed,
      aligned: work.aligned,
      disabled: work.disabled,
      versionMismatch: work.versionMismatch,
      versionMismatchDetails: work.versionMismatchDetails || [],
      cloudUpdated: work.cloudUpdated || [],
      manual: work.manual,
      pendingReview: work.pendingReview,
      failed: work.failed,
      restartRequired: work.restartRequired === true,
      warnings: work.warnings || [],
    }
  }
}

/** Local candidates that can be uploaded without manual review. */
export function uploadable(inventory) {
  return inventory.plugins.filter(plugin => (
    plugin.origin === 'user-added'
    && plugin.portability === 'portable'
    && plugin.classification === 'third-party'
  ))
}

/** Strip the cached manifest from a sync result before persisting it. */
export function publicSyncResult(result) {
  return {
    at: result.at,
    kind: result.kind,
    status: result.status,
    summary: result.summary,
  }
}

export { toCloudEntry }

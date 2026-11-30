/**
 * Data model for `dsh-sync-alan`.
 *
 * The manifest is deliberately small and versioned. Every field the two
 * machines exchange is plain JSON so an older DSH can still read the file and
 * a person can inspect or repair it in a text editor.
 *
 * @module dsh-sync-alan/model
 */

import { CREDENTIAL_KEY_PREFIX, LEGACY_PLUGIN_ID, PLUGIN_ID } from './constants.js'

export const SCHEMA_VERSION = 1
export const PLUGIN_NAME = PLUGIN_ID
export const DEFAULT_SERVER_URL = 'https://dav.jianguoyun.com/dav/'
// The manifest path and credential key keep the original `dsh-plugin-sync`
// namespace so an existing cloud manifest and saved app password still work.
export const DEFAULT_MANIFEST_PATH = `/${LEGACY_PLUGIN_ID}/${LEGACY_PLUGIN_ID}.json`
export const DEFAULT_CREDENTIAL_KEY = `${CREDENTIAL_KEY_PREFIX}nutstore-app-password`

/** @typedef {'npm' | 'github' | 'local' | 'tarball'} SourceType */
/** @typedef {'portable' | 'machine-bound'} Portability */
/** @typedef {'user-added' | 'bundled'} Origin */
/** @typedef {'official' | 'suspected-official-needs-review' | 'third-party'} PluginClassification */

/** @typedef {{ type: SourceType, spec: string }} PluginSource */
/**
 * @typedef {object} PluginEntry
 * @property {string} name
 * @property {string | null} version
 * @property {PluginSource} source
 * @property {Origin} origin
 * @property {Portability} portability
 * @property {boolean} enabled
 */

/** One local inventory row; extends the wire model with facts that stay local. */
/**
 * @typedef {PluginEntry & {
 *   classification: PluginClassification,
 *   selected: boolean,
 *   installed: boolean,
 *   localDir?: string,
 *   installTarget?: string,
 * }} LocalPlugin
 */

/**
 * @typedef {object} CloudManifest
 * @property {number} schema_version
 * @property {string | null} updated_at
 * @property {string} profile_hint
 * @property {PluginEntry[]} plugins
 */

/** A manifest value that cannot be understood without guessing. */
export class ManifestError extends Error {
  /**
   * @param {string} message
   * @param {string} code
   */
  constructor(message, code = 'invalid-manifest') {
    super(message)
    this.name = 'ManifestError'
    this.code = code
  }
}

/** @param {unknown} value */
export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** @param {string} value */
function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * Infer the install source from a dependency spec.
 * @param {unknown} spec
 * @param {string} name
 * @param {string | null} version
 * @returns {PluginSource}
 */
export function sourceFromSpec(spec, name, version) {
  const value = nonEmpty(spec) ? spec.trim() : ''
  if (!value) return { type: 'npm', spec: version ? `${name}@${version}` : name }
  if (/^(file:|link:|portal:|workspace:)/i.test(value)) return { type: 'local', spec: value }
  if (/^(?:\.{1,2}[\\/]|[A-Za-z]:[\\/]|\\\\)/.test(value)) return { type: 'local', spec: value }
  if (/^https?:\/\/\S+\.(?:tgz|tar\.gz)(?:[?#].*)?$/i.test(value)) return { type: 'tarball', spec: value }
  if (/^(?:git\+|git:|github:|gitlab:|bitbucket:|git@|ssh:\/\/)/i.test(value)) return { type: 'github', spec: value }
  if (/^https?:\/\/github\.com\//i.test(value)) return { type: 'github', spec: value }
  if (/^https?:\/\//i.test(value)) return { type: 'tarball', spec: value }
  // Registry package. The manifest pins the installed version instead of the
  // dependency range so the other machine asks for exactly what this one runs.
  return { type: 'npm', spec: version ? `${name}@${version}` : name }
}

/**
 * `portability` follows the install source, never the package's usefulness.
 * @param {unknown} type
 * @returns {Portability}
 */
export function portabilityOfSource(type) {
  return type === 'local' || type === 'tarball' ? 'machine-bound' : 'portable'
}

/**
 * @param {unknown} value
 * @returns {value is SourceType}
 */
export function isSourceType(value) {
  return value === 'npm' || value === 'github' || value === 'local' || value === 'tarball'
}

/**
 * @param {unknown} value
 * @returns {value is Portability}
 */
export function isPortability(value) {
  return value === 'portable' || value === 'machine-bound'
}

/**
 * @param {unknown} value
 * @returns {value is Origin}
 */
export function isOrigin(value) {
  return value === 'user-added' || value === 'bundled'
}

/** @returns {CloudManifest} */
export function emptyManifest(profileHint = '') {
  return {
    schema_version: SCHEMA_VERSION,
    updated_at: null,
    profile_hint: String(profileHint || ''),
    plugins: [],
  }
}

/**
 * Compare two semantic-ish versions without adding a runtime dependency.
 * Returns `null` when either side is not parseable.
 * @param {string | null | undefined} left
 * @param {string | null | undefined} right
 * @returns {-1 | 0 | 1 | null}
 */
export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return null
  for (let index = 0; index < 3; index += 1) {
    if (a.core[index] !== b.core[index]) return a.core[index] > b.core[index] ? 1 : -1
  }
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1
  if (b.pre.length === 0) return -1
  const length = Math.max(a.pre.length, b.pre.length)
  for (let index = 0; index < length; index += 1) {
    const first = a.pre[index]
    const second = b.pre[index]
    if (first === undefined) return -1
    if (second === undefined) return 1
    if (first === second) continue
    const firstNumeric = /^\d+$/.test(first)
    const secondNumeric = /^\d+$/.test(second)
    if (firstNumeric && secondNumeric) return Number(first) > Number(second) ? 1 : -1
    if (firstNumeric) return -1
    if (secondNumeric) return 1
    return first > second ? 1 : -1
  }
  return 0
}

function parseVersion(value) {
  if (typeof value !== 'string') return null
  const text = value.trim().replace(/^[v=]+/i, '').split('+')[0]
  const strict = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text)
  if (strict) {
    return {
      core: [Number(strict[1]), Number(strict[2]), Number(strict[3])],
      pre: strict[4] ? strict[4].split('.') : [],
    }
  }
  const loose = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(text)
  if (!loose) return null
  return {
    core: [Number(loose[1]), Number(loose[2] || 0), Number(loose[3] || 0)],
    pre: [],
  }
}

/**
 * Update one cloud row's version from the local inventory. Enablement and
 * portability stay cloud-owned; a machine-bound local source is not copied
 * over a portable cloud source.
 * @param {CloudManifest} manifest
 * @param {LocalPlugin} plugin
 * @param {string} now
 * @returns {{ manifest: CloudManifest, entry: PluginEntry | null }}
 */
export function updateCloudVersion(manifest, plugin, now) {
  let entry = null
  const plugins = manifest.plugins.map((current) => {
    if (current.name !== plugin.name) return current
    entry = {
      ...current,
      version: plugin.version,
      ...(plugin.portability === 'portable'
        ? { source: { type: plugin.source.type, spec: plugin.source.spec }, portability: plugin.portability }
        : {}),
    }
    return entry
  })
  if (!entry) return { manifest, entry: null }
  return {
    manifest: { ...manifest, updated_at: now, plugins },
    entry,
  }
}

/**
 * Build the exact wire row the cloud stores for one local plugin.
 * The caller writes the current local `enabled` value; this function never
 * invents one.
 * @param {LocalPlugin} plugin
 * @returns {PluginEntry}
 */
export function toCloudEntry(plugin) {
  return {
    name: plugin.name,
    version: plugin.version,
    source: { type: plugin.source.type, spec: plugin.source.spec },
    origin: plugin.origin,
    portability: plugin.portability,
    enabled: plugin.enabled === true,
  }
}

/**
 * Validate and normalize a manifest downloaded from WebDAV.
 * Unknown roots fail; malformed individual rows are dropped with a warning so
 * one bad entry cannot make a whole machine's list unusable.
 * @param {unknown} value
 * @param {string} fallbackProfileHint
 * @returns {{ manifest: CloudManifest, warnings: string[] }}
 */
export function normalizeManifest(value, fallbackProfileHint = '') {
  if (!isPlainObject(value)) throw new ManifestError('The manifest root must be a JSON object.')
  const rawVersion = value.schema_version
  if (rawVersion !== undefined && rawVersion !== SCHEMA_VERSION) {
    throw new ManifestError(
      `Unsupported manifest schema_version ${JSON.stringify(rawVersion)}; this plugin understands version ${SCHEMA_VERSION}.`,
      'unsupported-schema',
    )
  }
  const warnings = []
  const rawPlugins = Array.isArray(value.plugins) ? value.plugins : []
  if (value.plugins !== undefined && !Array.isArray(value.plugins)) {
    warnings.push('`plugins` is not an array; the manifest was treated as empty.')
  }
  const plugins = []
  const seen = new Set()
  for (const [index, raw] of rawPlugins.entries()) {
    if (!isPlainObject(raw) || !nonEmpty(raw.name)) {
      warnings.push(`Plugin row ${index + 1} has no package name and was ignored.`)
      continue
    }
    const name = raw.name.trim()
    if (seen.has(name)) {
      warnings.push(`Duplicate cloud row for ${name}; the first one was kept.`)
      continue
    }
    const sourceObject = isPlainObject(raw.source) ? raw.source : {}
    const type = isSourceType(sourceObject.type) ? sourceObject.type : 'npm'
    const spec = nonEmpty(sourceObject.spec) ? sourceObject.spec.trim() : name
    const version = nonEmpty(raw.version) ? raw.version.trim() : null
    const sourcePortability = portabilityOfSource(type)
    const declaredPortability = isPortability(raw.portability) ? raw.portability : sourcePortability
    const portability = sourcePortability === 'machine-bound' ? 'machine-bound' : declaredPortability
    const origin = isOrigin(raw.origin) ? raw.origin : 'user-added'
    if (!isSourceType(sourceObject.type)) {
      warnings.push(`Cloud row ${name} has no valid source.type; it was treated as npm.`)
    }
    if (declaredPortability !== sourcePortability) {
      warnings.push(`Cloud row ${name} declares ${declaredPortability}, but its ${type} source is ${sourcePortability}; the source type wins.`)
    }
    if (origin === 'bundled') {
      warnings.push(`Cloud row ${name} is marked bundled and was ignored.`)
      continue
    }
    plugins.push({
      name,
      version,
      source: { type, spec },
      origin,
      portability,
      enabled: raw.enabled !== false,
    })
    seen.add(name)
  }
  return {
    manifest: {
      schema_version: SCHEMA_VERSION,
      updated_at: nonEmpty(value.updated_at) ? value.updated_at : null,
      profile_hint: nonEmpty(value.profile_hint) ? value.profile_hint.trim() : fallbackProfileHint,
      plugins,
    },
    warnings,
  }
}

/**
 * Diff cloud rows against local rows without applying anything.
 * Status values are UI vocabulary:
 * - `synced`: installed, same version, cloud owns enablement
 * - `cloud-only`: installable from this machine
 * - `version-mismatch`: installed but deliberately not upgraded
 * - `manual`: cloud-only, but its source cannot travel
 * - `local-only`: installed locally, not recorded in the cloud
 * - `local-only-machine`: local only and not portable
 * - `pending-review`: scope matches `@deepseek-ai/` but no official list hit
 * @param {LocalPlugin[]} localPlugins
 * @param {PluginEntry[]} cloudPlugins
 * @param {(name: string) => PluginClassification} classify
 */
export function diffPlugins(localPlugins, cloudPlugins, classify) {
  const localByName = new Map(localPlugins.map(plugin => [plugin.name, plugin]))
  const cloudByName = new Map(cloudPlugins.map(plugin => [plugin.name, plugin]))
  /** @type {Array<{ name: string, local: LocalPlugin | null, cloud: PluginEntry | null, status: string }>} */
  const rows = []
  for (const cloud of cloudPlugins) {
    const local = localByName.get(cloud.name) || null
    const classification = classify(cloud.name)
    let status
    if (classification === 'official') status = 'official'
    else if (classification === 'suspected-official-needs-review') status = 'pending-review'
    else if (!local) status = cloud.portability === 'portable' ? 'cloud-only' : 'manual'
    else if ((local.version || '') !== (cloud.version || '')) status = 'version-mismatch'
    else status = 'synced'
    rows.push({ name: cloud.name, local, cloud, status })
  }
  for (const local of localPlugins) {
    if (cloudByName.has(local.name)) continue
    let status = 'local-only'
    if (local.classification === 'suspected-official-needs-review') status = 'pending-review'
    else if (local.portability !== 'portable') status = 'local-only-machine'
    rows.push({ name: local.name, local, cloud: null, status })
  }
  return rows
}

/**
 * Merge explicitly selected local rows into an existing cloud manifest.
 * Unselected cloud rows stay untouched. A selected row is created or replaced.
 * @param {CloudManifest} manifest
 * @param {LocalPlugin[]} selected
 * @param {string} profileHint
 * @param {string} now ISO timestamp
 * @returns {{ manifest: CloudManifest, added: string[], updated: string[] }}
 */
export function mergeCloudEntries(manifest, selected, profileHint, now) {
  const current = new Map(manifest.plugins.map(plugin => [plugin.name, plugin]))
  const added = []
  const updated = []
  for (const plugin of selected) {
    const next = toCloudEntry(plugin)
    if (current.has(plugin.name)) updated.push(plugin.name)
    else added.push(plugin.name)
    current.set(plugin.name, next)
  }
  return {
    manifest: {
      schema_version: SCHEMA_VERSION,
      updated_at: now,
      profile_hint: profileHint || manifest.profile_hint || '',
      plugins: [...current.values()].sort((a, b) => a.name.localeCompare(b.name)),
    },
    added,
    updated,
  }
}

/**
 * Remove explicit names from a cloud manifest.
 * @param {CloudManifest} manifest
 * @param {string[]} names
 * @param {string} now
 */
export function removeCloudEntries(manifest, names, now) {
  const removed = new Set(names)
  const kept = manifest.plugins.filter(plugin => !removed.has(plugin.name))
  return {
    manifest: {
      ...manifest,
      updated_at: now,
      plugins: kept,
    },
    removed: manifest.plugins.filter(plugin => removed.has(plugin.name)).map(plugin => plugin.name),
  }
}

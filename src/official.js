/**
 * Official-bundle classification.
 *
 * A `@deepseek-ai/` prefix only makes a package *suspected* official. The
 * authoritative answer comes from `@deepseek-ai/dsh-official-bundles`, the
 * installation-owned data package every launcher-side decision reads. If that
 * package cannot be loaded we fail closed: every scoped package stays
 * "suspected" and therefore never enters an automatic upload, install, or
 * disable path.
 *
 * @module dsh-plugin-sync/official
 */

import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

/** Lists the current official-bundles package exports, plus older/newer names. */
const OFFICIAL_LIST_EXPORTS = [
  'PROFILE_TEMPLATES',
  'DEFAULT_PROFILE_BUNDLES',
  'OPTIONAL_BUNDLES',
  'PROTECTED_PLUGINS',
  'HIDDEN_BUNDLES',
  'ON_DEMAND_BUNDLES',
  'RETIRED_BUNDLES',
  'CONNECTOR_BUNDLES',
  'EXTENSION_BUNDLES',
  'MORE_BUNDLES',
  'EXPERIMENTAL_BUNDLES',
  'OFFICIAL_ON_DEMAND_CATALOG',
]

/** @type {Set<string>} */
let officialNames = new Set()
let loaded = false
let loadError = null

/** @param {string} packageName */
function isScopedOfficialCandidate(packageName) {
  return typeof packageName === 'string' && packageName.startsWith('@deepseek-ai/')
}

/** @param {unknown} value @param {Set<string>} target @param {number} depth */
function collectScopedNames(value, target, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return
  if (typeof value === 'string') {
    if (isScopedOfficialCandidate(value)) target.add(value)
    return
  }
  if (Array.isArray(value) || value instanceof Set) {
    for (const item of value) collectScopedNames(item, target, depth + 1)
    return
  }
  if (typeof value === 'object') {
    const record = /** @type {Record<string, unknown>} */ (value)
    for (const [key, item] of Object.entries(record)) {
      if (isScopedOfficialCandidate(key)) target.add(key)
      if (key === 'packageName' && typeof item === 'string' && isScopedOfficialCandidate(item)) {
        target.add(item)
        continue
      }
      // Metadata objects carry human text, not package lists. Avoid walking
      // arbitrary strings inside them; list exports are the only source.
      if (key === 'meta' || key === 'description' || key === 'title' || key === 'icon') continue
      collectScopedNames(item, target, depth + 1)
    }
  }
}

/** @param {Record<string, unknown>} exports */
export function collectOfficialNames(exports) {
  const names = new Set()
  for (const key of OFFICIAL_LIST_EXPORTS) {
    if (!(key in exports)) continue
    collectScopedNames(exports[key], names)
  }
  return names
}

async function importOfficialBundles() {
  const specifier = '@deepseek-ai/dsh-official-bundles'
  try {
    return await import(specifier)
  } catch (firstError) {
    const anchors = [
      process.env.DSH_INSTALL_DIR,
      process.env.DSH_PROFILE_DIR,
    ].filter(Boolean)
    for (const anchor of anchors) {
      try {
        const requireFrom = createRequire(path.join(anchor, 'package.json'))
        const resolved = requireFrom.resolve(specifier)
        return await import(pathToFileURL(resolved).href)
      } catch {
        // Try the next anchor.
      }
    }
    // Node 24 can require ESM; this also covers an ASAR path that import()
    // cannot traverse in a particular Electron layout.
    for (const anchor of anchors) {
      try {
        const requireFrom = createRequire(path.join(anchor, 'package.json'))
        const module = requireFrom(specifier)
        return module?.default || module
      } catch {
        // Try the next anchor.
      }
    }
    throw firstError
  }
}

/**
 * Load the authoritative lists once.
 * Calling this is safe to retry after a failed load.
 * @returns {Promise<{ loaded: boolean, count: number, error: string | null }>}
 */
export async function loadOfficialBundles() {
  try {
    const module = await importOfficialBundles()
    const exports = module?.default && typeof module.default === 'object'
      ? { ...module, ...module.default }
      : module
    officialNames = collectOfficialNames(exports)
    loaded = officialNames.size > 0
    loadError = loaded ? null : new Error('official-bundles exports contained no package names')
    return { loaded, count: officialNames.size, error: loadError ? loadError.message : null }
  } catch (error) {
    loaded = false
    officialNames = new Set()
    loadError = error instanceof Error ? error : new Error(String(error))
    return { loaded: false, count: 0, error: loadError.message }
  }
}

/**
 * Two-stage classification.
 *
 * - Not scoped as `@deepseek-ai/` → `third-party`.
 * - Scoped and present in any official list → `official`.
 * - Scoped but absent, or the official package could not be loaded →
 *   `suspected-official-needs-review`.
 *
 * @param {string} packageName
 * @returns {'official' | 'suspected-official-needs-review' | 'third-party'}
 */
export function classifyPlugin(packageName) {
  if (!isScopedOfficialCandidate(packageName)) return 'third-party'
  if (!loaded) return 'suspected-official-needs-review'
  return officialNames.has(packageName) ? 'official' : 'suspected-official-needs-review'
}

/** For tests and for the state payload. */
export function officialClassificationState() {
  return {
    loaded,
    count: officialNames.size,
    error: loadError ? loadError.message : null,
  }
}

/** Test seam: replace the loaded set without touching the real installation. */
export function __setOfficialNamesForTest(names) {
  officialNames = new Set(names)
  loaded = true
  loadError = null
}

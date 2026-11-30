/**
 * Local inventory built from the profile's authoritative `dsh.profile.bundles`
 * list, augmented with installed bundle dependencies that are currently
 * deselected (so a disabled plugin can still be re-enabled without a
 * reinstall).
 *
 * @module dsh-plugin-sync/inventory
 */

import fsp from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { PLUGIN_NAME, portabilityOfSource, sourceFromSpec } from './model.js'
import { classifyPlugin } from './official.js'

/**
 * @typedef {object} InventoryResult
 * @property {string} profileName
 * @property {string} profileDir
 * @property {string} profilePackagePath
 * @property {string[]} selected
 * @property {import('./model.js').LocalPlugin[]} plugins
 * @property {string[]} officialNames
 * @property {import('./model.js').LocalPlugin[]} suspected
 * @property {string[]} warnings
 */

/** @param {string} file */
async function readJsonFile(file) {
  const text = await fsp.readFile(file, 'utf8')
  return JSON.parse(text)
}

/** @param {string} dir */
async function readPackageManifest(dir) {
  const file = path.join(dir, 'package.json')
  const parsed = await readJsonFile(file)
  if (!parsed || typeof parsed !== 'object') throw new Error(`${file} is not a JSON object`)
  return { manifest: parsed, file }
}

/** @param {unknown} manifest */
function bundlePatchOf(manifest) {
  if (!manifest || typeof manifest !== 'object') return null
  const dsh = /** @type {Record<string, unknown>} */ (manifest).dsh
  if (!dsh || typeof dsh !== 'object') return null
  const bundle = /** @type {Record<string, unknown>} */ (dsh).bundle
  if (!bundle || typeof bundle !== 'object') return null
  const patch = /** @type {Record<string, unknown>} */ (bundle).patch
  return typeof patch === 'string' && patch ? patch : null
}

/**
 * Locate a package directory with the same resolution base the profile uses.
 * @param {string} profileDir
 * @param {string} packageName
 */
export async function resolvePackageDir(profileDir, packageName) {
  const direct = path.join(profileDir, 'node_modules', ...packageName.split('/'))
  if (existsSync(path.join(direct, 'package.json'))) return direct

  const anchors = [profileDir, process.env.DSH_INSTALL_DIR].filter(Boolean)
  for (const anchor of anchors) {
    try {
      const requireFrom = createRequire(path.join(anchor, 'package.json'))
      let resolved
      try {
        resolved = requireFrom.resolve(`${packageName}/package.json`)
      } catch {
        resolved = requireFrom.resolve(packageName)
      }
      const dir = nearestPackageDir(resolved, packageName)
      if (dir) return dir
    } catch {
      // Try the next anchor.
    }
  }
  return null
}

/** @param {string} resolved @param {string} packageName */
function nearestPackageDir(resolved, packageName) {
  let current = path.dirname(resolved)
  while (true) {
    const candidate = path.join(current, 'package.json')
    if (existsSync(candidate)) {
      try {
        const parsed = JSON.parse(readFileSync(candidate, 'utf8'))
        if (parsed?.name === packageName) return current
      } catch {
        // Keep walking.
      }
    }
    const parent = path.dirname(current)
    if (parent === current) return null
    current = parent
  }
}

/** @param {unknown} spec @param {string | null} installedVersion */
function exactVersionFromSpec(spec, installedVersion) {
  if (installedVersion) return installedVersion
  if (typeof spec !== 'string') return null
  const match = spec.trim().match(/^(?:=|v)?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/)
  return match ? match[1] : null
}

/**
 * Build the local view.
 * @param {{
 *   profileName: string,
 *   profileDir: string,
 *   listBundles?: () => Promise<unknown[]>,
 *   warn?: (message: string) => void,
 * }} options
 * @returns {Promise<InventoryResult>}
 */
export async function readLocalInventory(options) {
  const warn = options.warn || (() => {})
  const profileDir = options.profileDir
  const profilePackagePath = path.join(profileDir, 'package.json')
  const profilePackage = await readJsonFile(profilePackagePath).catch((error) => {
    throw new Error(`Cannot read the active profile manifest ${profilePackagePath}: ${error instanceof Error ? error.message : String(error)}`)
  })
  const dsh = profilePackage?.dsh && typeof profilePackage.dsh === 'object' ? profilePackage.dsh : {}
  const profile = dsh.profile && typeof dsh.profile === 'object' ? dsh.profile : {}
  const selected = new Set(
    (Array.isArray(profile.bundles) ? profile.bundles : [])
      .filter(name => typeof name === 'string' && name.trim())
      .map(name => name.trim()),
  )
  const dependencies = profilePackage?.dependencies && typeof profilePackage.dependencies === 'object'
    ? profilePackage.dependencies
    : {}

  /** @type {Map<string, any>} */
  const bundleInfo = new Map()
  if (typeof options.listBundles === 'function') {
    try {
      const bundles = await options.listBundles()
      for (const bundle of Array.isArray(bundles) ? bundles : []) {
        if (bundle && typeof bundle.name === 'string') bundleInfo.set(bundle.name, bundle)
      }
    } catch (error) {
      warn(`pluginManager.listBundles() failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const names = new Set([...selected, ...Object.keys(dependencies)])
  /** @type {import('./model.js').LocalPlugin[]} */
  const plugins = []
  const officialNames = []
  const warnings = []

  for (const name of names) {
    if (name === PLUGIN_NAME) continue
    const classification = classifyPlugin(name)
    if (classification === 'official') {
      officialNames.push(name)
      continue
    }
    const info = bundleInfo.get(name)
    const selectedHere = selected.has(name)
    const packageDir = await resolvePackageDir(profileDir, name)
    /** @type {Record<string, unknown> | null} */
    let manifest = null
    if (packageDir) {
      try {
        manifest = (await readPackageManifest(packageDir)).manifest
      } catch (error) {
        warnings.push(`Cannot read ${name}'s package.json: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const hasBundlePatch = bundlePatchOf(manifest) !== null
    const bundleProblem = info?.error?.code === 'not-bundle'
    if (bundleProblem) {
      warnings.push(`${name} is installed as a dependency but declares no bundle patch; it was left out of plugin sync.`)
      continue
    }
    const isBundle = hasBundlePatch
      || (info && (info.availability === 'profile' || info.installed === true))
    if (!selectedHere && !isBundle) continue
    if (!selectedHere && !manifest && !info) continue
    if (info && info.availability === 'installation') {
      // Installation-carried bundles are official even if a future list omits
      // one; they never belong to the sync set.
      continue
    }

    const dependencySpec = typeof dependencies[name] === 'string' ? dependencies[name] : null
    const version = typeof manifest?.version === 'string'
      ? manifest.version
      : typeof info?.version === 'string'
        ? info.version
        : exactVersionFromSpec(dependencySpec, null)
    const installTarget = typeof info?.installTarget?.spec === 'string'
      ? info.installTarget.spec
      : dependencySpec
    const source = sourceFromSpec(installTarget, name, version)
    const enabled = selectedHere

    plugins.push({
      name,
      version: version || null,
      source,
      origin: 'user-added',
      portability: portabilityOfSource(source.type),
      enabled,
      classification,
      selected: selectedHere,
      installed: Boolean(manifest || info?.installed === true),
      ...(packageDir ? { localDir: packageDir } : {}),
      ...(typeof installTarget === 'string' ? { installTarget: installTarget } : {}),
    })
  }

  plugins.sort((a, b) => a.name.localeCompare(b.name))
  const suspected = plugins.filter(plugin => plugin.classification === 'suspected-official-needs-review')
  if (!existsSync(profilePackagePath)) {
    warn(`profile package.json not found: ${profilePackagePath}`)
  }
  return {
    profileName: options.profileName,
    profileDir,
    profilePackagePath,
    selected: [...selected],
    plugins,
    officialNames: [...new Set(officialNames)].sort(),
    suspected,
    warnings,
  }
}

/**
 * Convert an inventory to the public local row shape, hiding filesystem paths.
 * @param {InventoryResult} inventory
 */
export function publicInventory(inventory) {
  return {
    profileName: inventory.profileName,
    profilePackagePath: inventory.profilePackagePath,
    officialCount: inventory.officialNames.length,
    plugins: inventory.plugins.map(plugin => ({
      name: plugin.name,
      version: plugin.version,
      source: plugin.source,
      origin: plugin.origin,
      portability: plugin.portability,
      enabled: plugin.enabled,
      classification: plugin.classification,
      selected: plugin.selected,
      installed: plugin.installed,
      ...(plugin.installTarget ? { installTarget: plugin.installTarget } : {}),
    })),
    warnings: inventory.warnings,
  }
}

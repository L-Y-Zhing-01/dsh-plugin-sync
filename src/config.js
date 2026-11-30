/**
 * The public plugin configuration.
 *
 * These fields are `.volatile()`: the settings section writes them through
 * DSH's config editor, and the running plugin reads the live reference with
 * `get()` instead of being restarted on every save. The Nutstore application
 * password is deliberately not here — it is a credential record, and this
 * schema only names that record's key.
 *
 * @module dsh-sync-alan/config
 */

import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import {
  DEFAULT_CREDENTIAL_KEY,
  DEFAULT_MANIFEST_PATH,
  DEFAULT_SERVER_URL,
  PLUGIN_NAME,
} from './model.js'

/** Resolve schemastery from the running DSH installation, not from this checkout. */
async function loadSchemastery() {
  try {
    const module = await import('@deepseek-ai/schemastery')
    return module.default || module
  } catch {
    // A linked local bundle sits outside DSH's node_modules. Resolve through
    // the installation anchors the Host exposes instead of guessing a global.
    const anchors = [
      process.env.DSH_INSTALL_DIR,
      process.env.DSH_PROFILE_DIR,
    ].filter(Boolean)
    for (const anchor of anchors) {
      try {
        const requireFrom = createRequire(path.join(anchor, 'package.json'))
        const resolved = requireFrom.resolve('@deepseek-ai/schemastery')
        const module = await import(pathToFileURL(resolved).href)
        return module.default || module
      } catch {
        // Try the next installation anchor.
      }
    }
  }
  throw new Error(`${PLUGIN_NAME}: cannot resolve @deepseek-ai/schemastery from this DSH installation`)
}

const z = await loadSchemastery()

export const Config = z.object({
  serverUrl: z.string()
    .description('Nutstore WebDAV base URL, for example https://dav.jianguoyun.com/dav/')
    .default(DEFAULT_SERVER_URL)
    .volatile(),
  account: z.string()
    .description('Nutstore account, usually the email address used to sign in to Nutstore')
    .default('')
    .volatile(),
  manifestPath: z.string()
    .description('Manifest path under the WebDAV base URL')
    .default(DEFAULT_MANIFEST_PATH)
    .volatile(),
  credentialKey: z.string()
    .description('Credential-store record key that holds the Nutstore application password')
    .default(DEFAULT_CREDENTIAL_KEY)
    .volatile(),
  autoPull: z.boolean()
    .description('Pull and align the cloud manifest after DSH sign-in and on startup')
    .default(true)
    .volatile(),
  autoInstall: z.boolean()
    .description('Install cloud-only portable plugins automatically')
    .default(true)
    .volatile(),
  disableLocalOnly: z.boolean()
    .description('After the first sync, disable local-only plugins instead of unloading or removing them')
    .default(true)
    .volatile(),
  alignEnabled: z.boolean()
    .description('Apply the cloud enabled field to installed plugins')
    .default(true)
    .volatile(),
  requestTimeoutMs: z.number()
    .description('WebDAV request timeout in milliseconds')
    .default(30000)
    .volatile(),
})

/** @typedef {'serverUrl' | 'account' | 'manifestPath' | 'credentialKey' | 'autoPull' | 'autoInstall' | 'disableLocalOnly' | 'alignEnabled' | 'requestTimeoutMs'} ConfigKey */

/** Read a possibly-volatile Cordis config field. */
export function readConfigValue(config, key, fallback) {
  const field = config?.[key]
  let value = field
  if (field !== null && typeof field === 'object' && typeof field.get === 'function') {
    value = field.get()
  }
  return value === undefined || value === null ? fallback : value
}

/**
 * Snapshot the live config into plain values for the settings UI and host
 * operations.
 * @param {Record<string, unknown>} config
 */
export function readConfig(config) {
  return {
    serverUrl: String(readConfigValue(config, 'serverUrl', DEFAULT_SERVER_URL)),
    account: String(readConfigValue(config, 'account', '')),
    manifestPath: String(readConfigValue(config, 'manifestPath', DEFAULT_MANIFEST_PATH)),
    credentialKey: String(readConfigValue(config, 'credentialKey', DEFAULT_CREDENTIAL_KEY)),
    autoPull: readConfigValue(config, 'autoPull', true) !== false,
    autoInstall: readConfigValue(config, 'autoInstall', true) !== false,
    disableLocalOnly: readConfigValue(config, 'disableLocalOnly', true) !== false,
    alignEnabled: readConfigValue(config, 'alignEnabled', true) !== false,
    requestTimeoutMs: normalizeTimeout(readConfigValue(config, 'requestTimeoutMs', 30000)),
  }
}

function normalizeTimeout(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 30000
  return Math.min(120000, Math.max(3000, Math.round(number)))
}

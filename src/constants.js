/**
 * Names shared by the Host modules and the browser bridge.
 *
 * The client bundle is served as its own module and cannot import this file,
 * so `client.js` keeps a copy of `API_PATH` and `API_REQUEST_HEADER`; both
 * copies name this module in a comment and must be changed together.
 */

/**
 * Package and bundle identity. DSH resolves this name, the browser bundle
 * registers its module under it, and the plugin excludes it from its own
 * inventory.
 */
export const PLUGIN_ID = 'dsh-sync-alan'

/**
 * Wire identity kept from the original `dsh-plugin-sync` name. Existing
 * manifests, credential records, saved profile configuration, and HTTP
 * clients keep working across the rename; changing any of these would orphan
 * user data.
 */
export const LEGACY_PLUGIN_ID = 'dsh-plugin-sync'

export const API_PATH = `/${LEGACY_PLUGIN_ID}/api`
export const API_REQUEST_HEADER = `x-${LEGACY_PLUGIN_ID}`
export const CREDENTIAL_KEY_PREFIX = `${LEGACY_PLUGIN_ID}/`
export const STATE_DIRECTORY = 'plugin-sync'

/**
 * Names shared by the Host modules and the browser bridge.
 *
 * The client bundle is served as its own module and cannot import this file,
 * so `client.js` keeps a copy of `API_PATH` and `API_REQUEST_HEADER`; both
 * copies name this module in a comment and must be changed together.
 */

export const PLUGIN_ID = 'dsh-plugin-sync'
export const API_PATH = '/dsh-plugin-sync/api'
export const API_REQUEST_HEADER = 'x-dsh-plugin-sync'
export const CREDENTIAL_KEY_PREFIX = 'dsh-plugin-sync/'
export const STATE_DIRECTORY = 'plugin-sync'

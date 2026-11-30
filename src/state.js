/**
 * Non-secret, profile-scoped persistence for the last sync result and the
 * cached cloud manifest. Secrets never enter this file.
 *
 * @module dsh-plugin-sync/state
 */

import fsp from 'node:fs/promises'
import path from 'node:path'
import { stateFilePath } from './util.js'

const STATE_VERSION = 1

export function defaultState() {
  return {
    version: STATE_VERSION,
    initialSyncDone: false,
    lastSync: null,
    cloud: null,
    firstRunDismissed: false,
  }
}

/**
 * @param {string} file
 * @param {(message: string) => void} [warn]
 */
export async function readState(file = stateFilePath(), warn = () => {}) {
  try {
    const text = await fsp.readFile(file, 'utf8')
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaultState()
    return {
      version: STATE_VERSION,
      initialSyncDone: parsed.initialSyncDone === true,
      lastSync: parsed.lastSync && typeof parsed.lastSync === 'object' ? parsed.lastSync : null,
      cloud: parsed.cloud && typeof parsed.cloud === 'object' ? parsed.cloud : null,
      firstRunDismissed: parsed.firstRunDismissed === true,
    }
  } catch (error) {
    if (error && error.code === 'ENOENT') return defaultState()
    warn(`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`)
    return defaultState()
  }
}

/**
 * @param {ReturnType<typeof defaultState>} state
 * @param {string} file
 * @param {(message: string) => void} [warn]
 */
export async function writeState(state, file = stateFilePath(), warn = () => {}) {
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true })
    const temp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`)
    await fsp.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    try {
      await fsp.rename(temp, file)
    } catch {
      await fsp.copyFile(temp, file)
      await fsp.rm(temp, { force: true })
    }
  } catch (error) {
    warn(`cannot write ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

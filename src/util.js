/** Small shared helpers; no DSH service access belongs here. */

import os from 'node:os'
import path from 'node:path'
import { STATE_DIRECTORY } from './constants.js'

/** A failure with a stable code the settings UI can translate and act on. */
export class SyncError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ retryable?: boolean, detail?: string, status?: number }} [options]
   */
  constructor(code, message, options = {}) {
    super(message)
    this.name = 'SyncError'
    this.code = code
    this.retryable = options.retryable !== false
    if (options.detail) this.detail = options.detail
    if (options.status !== undefined) this.status = options.status
  }
}

/** @param {unknown} error */
export function errorMessage(error) {
  if (error === null || error === undefined) return 'Unknown error'
  if (typeof error === 'string') return error.slice(0, 2000)
  if (typeof error.message === 'string') return error.message.slice(0, 2000)
  try {
    return JSON.stringify(error).slice(0, 2000)
  } catch {
    return String(error).slice(0, 2000)
  }
}

/** @param {unknown} error */
export function errorCode(error) {
  if (error && typeof error === 'object' && typeof error.code === 'string') return error.code
  return 'internal-error'
}

/** @param {string} value */
export function redactUrl(value) {
  try {
    const url = new URL(value)
    if (url.username) url.username = '***'
    if (url.password) url.password = '***'
    return url.href
  } catch {
    return value
  }
}

export function nowIso() {
  return new Date().toISOString()
}

export function dshHome() {
  return process.env.DSH_HOME ? path.resolve(process.env.DSH_HOME) : path.join(os.homedir(), '.dsh')
}

export function profileName() {
  if (process.env.DSH_PROFILE) return process.env.DSH_PROFILE
  // The profile directory names the profile when DSH did not export its name.
  if (process.env.DSH_PROFILE_DIR) return path.basename(path.resolve(process.env.DSH_PROFILE_DIR))
  // The desktop app's default profile, used only by a process DSH launched
  // without either environment fact.
  return 'desktop'
}

export function profileDir() {
  if (process.env.DSH_PROFILE_DIR) return path.resolve(process.env.DSH_PROFILE_DIR)
  return path.join(dshHome(), 'profiles', profileName())
}

/** A profile-scoped, non-secret state path. */
export function stateFilePath() {
  const safeProfile = profileName().replace(/[^A-Za-z0-9._-]+/g, '_')
  return path.join(dshHome(), STATE_DIRECTORY, `state-${safeProfile}.json`)
}

export function credentialsFilePath() {
  return path.join(dshHome(), '.credentials.yaml')
}

/** Deliberately tolerant: package display names may contain non-ASCII. */
export function compareNames(a, b) {
  return a.localeCompare(b, 'en', { sensitivity: 'base' })
}

export function clamp(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

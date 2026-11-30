/**
 * WebDAV storage seam.
 *
 * The sync engine only needs text, existence, and directory creation. Keeping
 * those four operations behind `StorageAdapter` leaves room for another
 * backend (an S3 bucket, a LAN share service) without touching sync policy.
 *
 * @module dsh-plugin-sync/storage
 */

import { DEFAULT_MANIFEST_PATH } from './model.js'
import { SyncError, errorMessage, redactUrl } from './util.js'

const PROPFIND_BODY = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<d:propfind xmlns:d="DAV:">',
  '<d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop>',
  '</d:propfind>',
].join('')

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024

/** Abstract storage contract. */
export class StorageAdapter {
  /** @returns {Promise<{ ok: boolean, manifestExists: boolean, pluginCount: number, directoryCreated: boolean }>} */
  async testConnection() {
    throw new Error('StorageAdapter.testConnection is abstract')
  }

  /** @returns {Promise<string | null>} */
  async getManifestText() {
    throw new Error('StorageAdapter.getManifestText is abstract')
  }

  /** @param {string} text @returns {Promise<void>} */
  async putManifestText(text) {
    void text
    throw new Error('StorageAdapter.putManifestText is abstract')
  }

  /** @returns {Promise<boolean>} */
  async exists() {
    throw new Error('StorageAdapter.exists is abstract')
  }
}

/** @param {string} message */
function networkError(message, cause) {
  const detail = cause ? errorMessage(cause) : message
  return new SyncError(
    'network',
    `${message}. Check the network, proxy, and the Nutstore WebDAV address.`,
    { detail },
  )
}

/**
 * Nutstore's WebDAV endpoint with HTTP Basic authentication.
 *
 * The password is a Nutstore **application password**, generated in
 * Account information → Security options → Third-party app management. It is
 * not the Nutstore login password and does not require OAuth redirects.
 */
export class NutstoreWebDAVAdapter extends StorageAdapter {
  /**
   * @param {{
   *   serverUrl: string,
   *   account: string,
   *   password: string,
   *   manifestPath: string,
   *   timeoutMs?: number,
   * }} options
   */
  constructor(options) {
    super()
    const server = String(options.serverUrl || '').trim()
    if (!server) throw new SyncError('config', 'The Nutstore WebDAV server URL is empty.')
    let base
    try {
      base = new URL(server)
    } catch {
      throw new SyncError('config', `The Nutstore WebDAV server URL is invalid: ${redactUrl(server)}`)
    }
    if (base.protocol !== 'https:' && base.protocol !== 'http:') {
      throw new SyncError('config', 'The Nutstore WebDAV server URL must use http or https.')
    }
    if (!base.pathname.endsWith('/')) base.pathname += '/'
    base.search = ''
    base.hash = ''
    this.baseUrl = base
    if (!String(options.account || '').trim()) {
      throw new SyncError('config', 'The Nutstore account is empty.')
    }
    if (!String(options.password || '')) {
      throw new SyncError('auth-missing', 'No Nutstore application password is stored for this profile.')
    }
    this.account = String(options.account).trim()
    this.password = String(options.password)
    this.timeoutMs = options.timeoutMs || 30000
    this.manifestPath = normalizeManifestPath(options.manifestPath)
    this.manifestUrl = this.#resolveRelative(this.manifestPath)
    this.directoryUrl = new URL('./', this.manifestUrl)
    this.authHeader = `Basic ${Buffer.from(`${this.account}:${this.password}`, 'utf8').toString('base64')}`
  }

  /** @param {string} relativePath */
  #resolveRelative(relativePath) {
    let relative = String(relativePath || '').replace(/^\/+/, '')
    if (!relative) throw new SyncError('config', 'The manifest path is empty.')
    // A user may paste the full path including the WebDAV mount point. If the
    // configured base already ends in `/dav/`, do not ask for `/dav/dav/...`.
    const basePath = this.baseUrl.pathname.replace(/^\/+|\/+$/g, '')
    if (basePath && (relative === basePath || relative.startsWith(`${basePath}/`))) {
      relative = relative.slice(basePath.length).replace(/^\/+/, '')
    }
    const url = new URL(relative, this.baseUrl)
    if (!url.pathname.startsWith(this.baseUrl.pathname)) {
      throw new SyncError('config', 'The manifest path must stay inside the configured WebDAV base URL.')
    }
    return url
  }

  #signal() {
    return AbortSignal.timeout(this.timeoutMs)
  }

  /**
   * One authenticated request. HTTP errors are mapped before their body gets
   * a chance to appear in a log or an error message.
   * @param {string} method
   * @param {URL} url
   * @param {{ body?: string, headers?: Record<string, string>, allow404?: boolean }} [options]
   * @returns {Promise<Response | null>}
   */
  async #request(method, url, options = {}) {
    const headers = {
      Authorization: this.authHeader,
      ...options.headers,
    }
    let response
    try {
      response = await fetch(url.href, {
        method,
        headers,
        body: options.body,
        redirect: 'follow',
        signal: this.#signal(),
      })
    } catch (error) {
      if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new SyncError(
          'timeout',
          `The WebDAV request timed out after ${this.timeoutMs} ms.`,
          { detail: errorMessage(error) },
        )
      }
      throw networkError(`Cannot reach ${redactUrl(url.href)}`, error)
    }

    if (options.allow404 && response.status === 404) {
      void response.body?.cancel()
      return null
    }
    if (options.allow404 && response.status === 409) {
      const detail = await readShortBody(response)
      // Nutstore returns 409 AncestorsNotFound for a GET of a file whose parent
      // collection has not been created yet. For a read/existence probe that
      // is the same fact as 404: the manifest is absent.
      if (/AncestorsNotFound|ancestors of this location/i.test(detail)) return null
      throw new SyncError('webdav-error', `WebDAV ${method} returned HTTP 409.`, {
        status: 409,
        detail,
      })
    }
    if (response.status === 401 || response.status === 403) {
      const detail = await readShortBody(response)
      throw new SyncError(
        'auth-failed',
        `Nutstore rejected the WebDAV credentials (HTTP ${response.status}). Check the account email and application password. A revoked application password stops working immediately.`,
        { status: response.status, detail },
      )
    }
    if (response.status === 404) {
      const detail = await readShortBody(response)
      throw new SyncError('not-found', `The WebDAV path was not found: ${redactUrl(url.href)}`, {
        status: 404,
        detail,
      })
    }
    if (response.status >= 500) {
      const detail = await readShortBody(response)
      throw new SyncError('server-error', `Nutstore WebDAV returned HTTP ${response.status}.`, {
        status: response.status,
        detail,
      })
    }
    if (!response.ok) {
      const detail = await readShortBody(response)
      throw new SyncError('webdav-error', `WebDAV ${method} returned HTTP ${response.status}.`, {
        status: response.status,
        detail,
      })
    }
    return response
  }

  async #propfind(url) {
    const response = await this.#request('PROPFIND', url, {
      headers: {
        Depth: '0',
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: PROPFIND_BODY,
      allow404: true,
    })
    if (response === null) return false
    void response.body?.cancel()
    return true
  }

  async #head(url) {
    const response = await this.#request('HEAD', url, { allow404: true })
    if (response === null) return false
    void response.body?.cancel()
    return true
  }

  /** @param {URL} url */
  async #existsUrl(url) {
    try {
      return await this.#propfind(url)
    } catch (error) {
      if (error instanceof SyncError && error.status === 405) {
        return this.#head(url)
      }
      // Nutstore reports a missing collection as 409 AncestorsNotFound for
      // some operations instead of 404. For an existence probe that means
      // "not there"; the caller must create the ancestor chain.
      if (isAncestorsNotFound(error)) return false
      throw error
    }
  }

  /**
   * Create the manifest's parent directory, creating missing ancestors too.
   * Nutstore has no app sandbox directory, so this is what makes the default
   * path work on a fresh account.
   * @returns {Promise<boolean>} whether at least one collection was created
   */
  async ensureDirectory() {
    return this.#ensureDirectoryUrl(this.directoryUrl, new Set())
  }

  /** @param {URL} url @param {Set<string>} visited */
  async #ensureDirectoryUrl(url, visited) {
    if (visited.has(url.href)) return false
    visited.add(url.href)
    if (url.pathname === this.baseUrl.pathname || !url.pathname.startsWith(this.baseUrl.pathname)) {
      return false
    }
    if (await this.#existsUrl(url)) return false
    // Parent first. A 409 from MKCOL usually means this step was skipped.
    let createdParent = false
    const parent = new URL('../', url)
    if (parent.pathname !== url.pathname && parent.pathname.length >= this.baseUrl.pathname.length) {
      createdParent = await this.#ensureDirectoryUrl(parent, visited)
    }
    const mkcol = async (target) => {
      try {
        const response = await this.#request('MKCOL', target, { allow404: false })
        void response.body?.cancel()
        return true
      } catch (error) {
        // 405 means "already there"; treat it as success.
        if (error instanceof SyncError && error.status === 405) return false
        throw error
      }
    }
    try {
      return (await mkcol(url)) || createdParent
    } catch (error) {
      if (!isAncestorsNotFound(error)) throw collectionCreateError(url, error)
      // Nutstore accepts both spellings on most accounts, but some WebDAV
      // front ends resolve a trailing collection slash differently. One retry
      // without the slash still stays inside the configured base.
      const bare = new URL(url.href)
      bare.pathname = bare.pathname.replace(/\/+$/, '')
      if (bare.pathname === this.baseUrl.pathname.replace(/\/+$/, '')) {
        throw collectionCreateError(url, error)
      }
      try {
        return (await mkcol(bare)) || createdParent
      } catch (retryError) {
        throw collectionCreateError(url, retryError)
      }
    }
  }

  async testConnection() {
    const root = await this.#propfind(this.baseUrl).catch((error) => {
      if (error instanceof SyncError && error.status === 405) return false
      throw error
    })
    if (!root) {
      // Some WebDAV services do not answer PROPFIND on the collection root.
      // The manifest directory probe below remains the meaningful check.
    }
    const before = await this.#existsUrl(this.directoryUrl).catch(() => false)
    const directoryCreated = await this.ensureDirectory()
    const manifestExists = await this.exists()
    let pluginCount = 0
    if (manifestExists) {
      const text = await this.getManifestText()
      if (text) {
        try {
          const parsed = JSON.parse(text)
          pluginCount = Array.isArray(parsed?.plugins) ? parsed.plugins.length : 0
        } catch {
          // The connection is healthy even when the file is malformed; the
          // first pull will report the manifest error precisely.
        }
      }
    }
    return {
      ok: true,
      manifestExists,
      pluginCount,
      directoryCreated: directoryCreated || (!before && manifestExists),
    }
  }

  async exists() {
    return this.#existsUrl(this.manifestUrl)
  }

  /** @returns {Promise<string | null>} */
  async getManifestText() {
    const response = await this.#request('GET', this.manifestUrl, { allow404: true })
    if (response === null) return null
    const length = Number(response.headers.get('content-length') || 0)
    if (length > MAX_MANIFEST_BYTES) {
      void response.body?.cancel()
      throw new SyncError('manifest-too-large', `The manifest is larger than ${MAX_MANIFEST_BYTES} bytes.`)
    }
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > MAX_MANIFEST_BYTES) {
      throw new SyncError('manifest-too-large', `The manifest is larger than ${MAX_MANIFEST_BYTES} bytes.`)
    }
    return text
  }

  /** @param {string} text */
  async putManifestText(text) {
    await this.ensureDirectory()
    const put = async () => this.#request('PUT', this.manifestUrl, {
      body: text,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
    })
    try {
      const response = await put()
      void response?.body?.cancel()
    } catch (error) {
      // A 404/409 on PUT usually means the collection vanished or the server
      // wanted its parent created first. One explicit retry is enough.
      if (error instanceof SyncError && (error.status === 404 || error.status === 409)) {
        await this.ensureDirectory()
        const response = await this.#request('PUT', this.manifestUrl, {
          body: text,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        })
        void response?.body?.cancel()
        return
      }
      throw error
    }
  }
}

/** @param {unknown} value */
export function normalizeManifestPath(value) {
  let input = String(value || '').trim()
  if (!input) input = DEFAULT_MANIFEST_PATH
  if (/^https?:\/\//i.test(input)) {
    throw new SyncError('config', 'The manifest path must be a path, not a URL. Set the server URL separately.')
  }
  input = input.replace(/\\/g, '/')
  if (!input.startsWith('/')) input = `/${input}`
  if (input.includes('?') || input.includes('#')) {
    throw new SyncError('config', 'The manifest path must not contain a query string or fragment.')
  }
  if (input.split('/').includes('..')) {
    throw new SyncError('config', 'The manifest path must not contain "..".')
  }
  if (input.endsWith('/')) {
    throw new SyncError('config', 'The manifest path must name a file, not a directory.')
  }
  return input
}

/** @param {Response} response */
async function readShortBody(response) {
  try {
    const text = await response.text()
    return text.replace(/\s+/g, ' ').trim().slice(0, 500)
  } catch {
    return ''
  }
}

/** Nutstore's DAV error for a missing parent collection. */
function isAncestorsNotFound(error) {
  if (!(error instanceof SyncError)) return false
  if (error.status !== 409) return false
  const detail = String(error.detail || '')
  return /AncestorsNotFound|ancestors of this location/i.test(detail)
    || /AncestorsNotFound|ancestors of this location/i.test(error.message)
}

/** Explain a failed MKCOL without leaking credentials or response headers. */
function collectionCreateError(url, cause) {
  return new SyncError(
    'collection-create-failed',
    `Nutstore could not create the WebDAV collection ${url.pathname}. The server reported that an ancestor collection does not exist. Check that the server URL is the account root (default https://dav.jianguoyun.com/dav/) and that the manifest path is relative to it, then retry.`,
    {
      status: cause instanceof SyncError ? cause.status : undefined,
      detail: cause instanceof SyncError ? cause.detail || cause.message : String(cause),
    },
  )
}

/**
 * Factory kept separate so a future backend can be selected by config.
 * @param {ConstructorParameters<typeof NutstoreWebDAVAdapter>[0]} options
 */
export function createStorageAdapter(options) {
  return new NutstoreWebDAVAdapter(options)
}

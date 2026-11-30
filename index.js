/**
 * dsh-sync-alan Host half.
 *
 * The bundle inserts one Host row. It owns the WebDAV sync engine and serves
 * the same-origin JSON bridge used by the settings section; the browser half
 * is `client.js`.
 *
 * @module dsh-sync-alan
 */

import { PLUGIN_ID } from './src/constants.js'
import { Config } from './src/config.js'
import { PluginSyncRuntime } from './src/runtime.js'
import { errorMessage } from './src/util.js'

export { Config }
export const name = PLUGIN_ID
export const inject = ['pluginManager']

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} config
 */
export function apply(ctx, config) {
  const runtime = new PluginSyncRuntime(ctx, config)
  const logger = ctx.logger || console

  ctx.effect(() => {
    void runtime.start().catch((error) => {
      logger.error(`[plugin-sync] startup failed: ${errorMessage(error)}`)
    })
    return () => runtime.dispose()
  }, 'plugin-sync: runtime')

  // The settings UI exists only in a Web composition. Keeping `webServer`
  // optional means a headless profile can still perform an explicit or
  // account-triggered sync.
  const removeInjector = ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(
      () => runtime.registerHttp(webCtx.webServer),
      'plugin-sync: same-origin JSON bridge',
    )
  })
  ctx.effect(() => removeInjector, 'plugin-sync: web bridge injector')
}

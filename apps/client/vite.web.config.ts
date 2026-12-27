/**
 * Browser build of the phone layout: `pnpm build:web`.
 * It reuses vite.config.ts and swaps the Tauri modules for src/platform/web.
 * Native builds never load this file.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { type ConfigEnv, defineConfig, mergeConfig, type Plugin, type UserConfig } from 'vite'
import { parseRoutes } from './build/config/web-routes'
import { DEEP_LINK_RULE } from './src/utils/DeepLinkRestore'
import baseConfig from './vite.config'

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url))

const SHIMS: Record<string, string> = {
  '@tauri-apps/api/app': 'app',
  '@tauri-apps/api/core': 'core',
  '@tauri-apps/api/dpi': 'dpi',
  '@tauri-apps/api/event': 'event',
  '@tauri-apps/api/path': 'path',
  '@tauri-apps/api/tray': 'tray',
  '@tauri-apps/api/webview': 'webviewWindow',
  '@tauri-apps/api/webviewWindow': 'webviewWindow',
  '@tauri-apps/api/window': 'window',
  '@tauri-apps/plugin-autostart': 'autostart',
  '@tauri-apps/plugin-clipboard-manager': 'clipboard',
  '@tauri-apps/plugin-dialog': 'dialog',
  '@tauri-apps/plugin-fs': 'fs',
  '@tauri-apps/plugin-global-shortcut': 'global-shortcut',
  '@tauri-apps/plugin-http': 'http',
  '@tauri-apps/plugin-log': 'log',
  '@tauri-apps/plugin-notification': 'notification',
  '@tauri-apps/plugin-opener': 'opener',
  '@tauri-apps/plugin-os': 'os',
  '@tauri-apps/plugin-process': 'process',
  '@tauri-apps/plugin-shell': 'opener',
  '@tauri-apps/plugin-updater': 'updater',
  'tauri-plugin-mic-recorder-api': 'mic-recorder'
}

// Runs before the app so a reload restores the session through the splash screen, as the native app does.
// It also keeps the page the user asked for, because the splash rewrite would otherwise hide it from the router.
// The rule is DEEP_LINK_RULE in src/utils/DeepLinkRestore.ts, serialized here as plain data. No code is evaluated.
const bootScript = (
  rule: Record<string, unknown>
) => `if (localStorage.getItem('qc-web-session') && location.pathname !== '/mobile/splashscreen') {
  var rule = ${JSON.stringify(rule)}
  var p = location.pathname + location.search + location.hash
  var only = location.pathname
  var allowed = rule.exact.indexOf(only) !== -1 || new RegExp(rule.channelDetailPattern).test(only) || new RegExp(rule.splitRoomPattern).test(only)
  var safe = allowed && p.indexOf('//') === -1 && p.indexOf(String.fromCharCode(92)) === -1 &&
    !new RegExp(rule.controlPattern).test(p) && !new RegExp(rule.encodedSeparatorPattern, 'i').test(p)
  try { if (safe) sessionStorage.setItem('qc.deepLinkRestore', p) } catch (e) { /* best effort */ }
  history.replaceState(null, '', '/mobile/splashscreen')
}
`

// Vant lists a CDN copy of its icon font after the inlined one. The CSP refuses it, so it is removed.
const CDN_FONT = /,\s*url\(["']?(?:https?:)?\/\/at\.alicdn\.com\/[^)]*\)\s*format\(["']?woff["']?\)/g

const webPlugin = (apiUrl: string): Plugin => {
  const api = new URL(apiUrl)
  const socket = `${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}`
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${api.origin}`,
    `media-src 'self' data: blob: ${api.origin}`,
    "font-src 'self' data:",
    `connect-src 'self' data: blob: ${api.origin} ${socket}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'"
  ].join('; ')
  const headers = [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: geolocation=(), camera=(), microphone=()',
    ''
  ].join('\n')
  const routesId = 'virtual:qc-routes'

  return {
    name: 'quantchat-web',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === routesId) return `\0${routesId}`
      if (source.startsWith('@tauri-apps/') && importer && !importer.includes('node_modules')) {
        this.error(`${source} has no web replacement (imported by ${importer}). Add one to vite.web.config.ts`)
      }
      return null
    },
    load(id) {
      if (id !== `\0${routesId}`) return null
      const source = file('./src-tauri/src/im_request_client.rs')
      this.addWatchFile(source)
      return `export default ${JSON.stringify(parseRoutes(readFileSync(source, 'utf8')))}`
    },
    transformIndexHtml() {
      return [{ tag: 'script', attrs: { src: '/web-boot.js' }, injectTo: 'head-prepend' }]
    },
    generateBundle: {
      // After the CSS assets exist.
      order: 'post',
      handler(_options, bundle) {
        for (const asset of Object.values(bundle)) {
          if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue
          asset.source = String(asset.source).replace(CDN_FONT, '')
        }
        this.emitFile({ type: 'asset', fileName: 'web-boot.js', source: bootScript(DEEP_LINK_RULE) })
        this.emitFile({ type: 'asset', fileName: '_headers', source: headers })
      }
    }
  }
}

export default defineConfig((env: ConfigEnv) => {
  // Selects the phone layout's component folders in the base config.
  process.env.TAURI_ENV_PLATFORM = 'android'
  const apiUrl = (process.env.QC_API_URL || 'https://quantchat-api.quantrinity.workers.dev').replace(/\/+$/, '')
  const base = (baseConfig as unknown as (env: ConfigEnv) => UserConfig)(env)

  return mergeConfig(base, {
    resolve: {
      alias: [
        ...Object.entries(SHIMS).map(([id, name]) => ({
          find: new RegExp(`^${id}$`),
          replacement: file(`./src/platform/web/tauri/${name}.ts`)
        })),
        { find: /^@\/stores\/thumbnailCache$/, replacement: file('./src/platform/web/stores/thumbnailCache.ts') }
      ]
    },
    // Turns on the web-only deep-link restore (src/utils/DeepLinkRestore.ts). Native never loads this file.
    define: {
      'import.meta.env.VITE_QC_API_URL': JSON.stringify(apiUrl),
      'import.meta.env.VITE_QC_WEB': JSON.stringify('true')
    },
    plugins: [webPlugin(apiUrl)],
    build: { outDir: 'dist-web' }
  })
})

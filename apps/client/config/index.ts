import { defineConfig, type UserConfigExport } from '@tarojs/cli'
import fs from 'node:fs'
import path from 'node:path'

const sharedPackageSources = [
  path.resolve(__dirname, '../../../packages/application/src'),
  path.resolve(__dirname, '../../../packages/contracts/src'),
  path.resolve(__dirname, '../../../packages/domain/src'),
]

const galleryRoot = path.resolve(__dirname, '../public/gallery')

/** 组件库演示页：开发时由 Vite 中间件直接返回，构建时作为独立文件写进 dist/gallery/index.html。 */
function galleryStaticPlugin() {
  return {
    name: 'gallery-static',
    configureServer(server: { middlewares: { use: (fn: (req: { url?: string }, res: { setHeader: (name: string, value: string) => void }, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const pathname = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/')
        if (!pathname.startsWith('/gallery/')) { next(); return }
        const relative = pathname.slice('/gallery/'.length) || 'index.html'
        const file = path.resolve(galleryRoot, relative)
        if (!file.startsWith(galleryRoot) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { next(); return }
        res.setHeader('content-type', file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream')
        fs.createReadStream(file).pipe(res as unknown as NodeJS.WritableStream)
      })
    },
    generateBundle(this: { emitFile: (asset: { type: 'asset'; fileName: string; source: string }) => void }) {
      this.emitFile({ type: 'asset', fileName: 'gallery/index.html', source: fs.readFileSync(path.join(galleryRoot, 'index.html'), 'utf8') })
    },
  }
}

const config: UserConfigExport<'vite'> = {
  projectName: 'knowledge-base',
  date: '2026-07-18',
  // 现有页面按 750；NutUI 官方按 375。按文件路径分流，避免整站换基准把旧 UI 撑坏。
  designWidth(input) {
    const file = typeof input === 'object' && input && 'file' in input
      ? String((input as { file?: string }).file ?? '')
      : String(input ?? '')
    if (file.replace(/\\+/g, '/').includes('@nutui')) {
      return 375
    }
    return 750
  },
  deviceRatio: {
    375: 2,
    640: 1.17,
    750: 1,
    828: 0.905,
  },
  sourceRoot: 'src',
  outputRoot: 'dist',
  framework: 'react',
  compiler: { type: 'vite', vitePlugins: [galleryStaticPlugin()] },
  plugins: ['@tarojs/plugin-html'],
  alias: {
    '@knowledge-base/application': path.resolve(__dirname, '../../../packages/application/src'),
    '@knowledge-base/contracts': path.resolve(__dirname, '../../../packages/contracts/src'),
    '@knowledge-base/domain': path.resolve(__dirname, '../../../packages/domain/src'),
  },
  mini: {
    compile: { include: sharedPackageSources },
  },
  h5: {
    // Keep the production bundle openable from file:// as well as served over HTTP.
    publicPath: './',
    staticDirectory: 'static',
    router: { mode: 'hash' },
    devServer: {
      host: '0.0.0.0',
      port: 10086,
      proxy: {
        '/api/v1': { target: 'http://127.0.0.1:32146', changeOrigin: true, headers: { origin: 'http://127.0.0.1:10086' } },
        '/health': { target: 'http://127.0.0.1:32146', changeOrigin: true, headers: { origin: 'http://127.0.0.1:10086' } },
      },
    },
    compile: { include: sharedPackageSources },
  },
}

export default defineConfig(() => config)

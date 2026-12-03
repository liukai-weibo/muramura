import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const html = readFileSync(new URL('../apps/client/public/gallery/index.html', import.meta.url), 'utf8')
const config = readFileSync(new URL('../apps/client/config/index.ts', import.meta.url), 'utf8')
const page = readFileSync(new URL('../apps/client/src/pages/index/index.tsx', import.meta.url), 'utf8')
const doc = readFileSync(new URL('../docs/product/组件库约定.md', import.meta.url), 'utf8')

// 组件库是独立静态页面，有自己的 URL（/gallery/index.html），不参与应用取数。
describe('component gallery', () => {
  it('is a standalone static html page', () => {
    expect(html).toContain('<title>Muramura · 组件库演示</title>')
    expect(html).not.toContain('api-client')
    expect(html).not.toContain('fetch(')
  })

  it('demonstrates every category with interactive samples', () => {
    for (const id of ['buttons', 'switches', 'inputs', 'cards', 'modals', 'empties', 'states']) {
      expect(html).toContain(`id="${id}"`)
    }
    expect(html).toContain('function toast(')
    expect(html).toContain('function openModal(')
    expect(html).toContain('function addChip(')
  })

  it('is served at its own path in dev and emitted into dist on build', () => {
    expect(config).toContain("name: 'gallery-static'")
    expect(config).toContain("pathname.startsWith('/gallery/')")
    expect(config).toContain("fileName: 'gallery/index.html'")
    expect(config).toContain("compiler: { type: 'vite', vitePlugins: [galleryStaticPlugin()] }")
  })

  it('opens as a separate page from an admin-only entry', () => {
    const tabLine = page.split('\n').find(item => item.includes('组件库</Text>'))
    expect(tabLine).toBeTruthy()
    expect(tabLine).toContain('isAdministrator')
    expect(tabLine).toContain("window.open(url, '_blank')")
    expect(page).not.toContain('GalleryFrame')
  })

  it('documents that new components must be added to this page', () => {
    expect(doc).toContain('新组件必须进组件库')
    expect(doc).toContain('gallery/index.html')
  })
})
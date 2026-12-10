#!/usr/bin/env node
/**
 * 视觉读图回归：一条命令验证 modlens 的配置、网关连通性和真实图片解析。
 *
 *   node scripts/vision-check.mjs                 # 用临时目录里最新的截图测
 *   node scripts/vision-check.mjs 路径/图.png      # 指定图片
 *
 * 检查项：配置 → /models → 纯文本 → 1×1 图片 → 真实截图 analyze。
 * 退出码非 0 表示有失败项，具体原因看输出。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const configPath = path.join(os.homedir(), '.modlens', 'config.json')
const cliPath = path.join(os.homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', '@liustack', 'modlens', 'dist', 'main.js')

const results = []
const record = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`)
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'))
  } catch (error) {
    record('读取 modlens 配置', false, String(error).slice(0, 120))
    return undefined
  }
}

function latestScreenshot() {
  const dir = os.tmpdir()
  try {
    return fs.readdirSync(dir)
      .filter(name => name.startsWith('ScreenShot_') && name.endsWith('.png'))
      .map(name => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }))
      .sort((left, right) => right.time - left.time)
      .map(item => path.join(dir, item.name))[0]
  } catch {
    return undefined
  }
}

async function postJson(url, body, key) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, text: await response.text() }
}

async function main() {
  const config = readConfig()
  if (!config) return
  const provider = config.providers?.openai
  if (!provider) {
    record('openai provider 已配置', false, 'config.json 里没有 providers.openai')
    return
  }
  console.log(`provider=openai model=${provider.model} baseUrl=${provider.baseUrl}`)
  console.log(`structuredOutput=${Boolean(provider.structuredOutput)} extraBody=${JSON.stringify(provider.extraBody ?? {})}`)
  record('开启结构化输出', Boolean(provider.structuredOutput), provider.structuredOutput ? '' : 'node dist/main.js config set openai.structuredOutput true')

  const base = String(provider.baseUrl).replace(/\/$/, '')
  const key = provider.apiKey

  try {
    const response = await fetch(`${base}/models`, { headers: { authorization: `Bearer ${key}` } })
    const text = await response.text()
    record('GET /models', response.status === 200, `${response.status} ${text.slice(0, 60).replace(/\s+/g, ' ')}`)
  } catch (error) {
    record('GET /models', false, String(error).slice(0, 120))
  }

  try {
    const { status, text } = await postJson(`${base}/chat/completions`, {
      model: provider.model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 8,
    }, key)
    record('纯文本请求', status === 200, `${status} ${text.slice(0, 80).replace(/\s+/g, ' ')}`)
  } catch (error) {
    record('纯文本请求', false, String(error).slice(0, 120))
  }

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  try {
    const { status } = await postJson(`${base}/chat/completions`, {
      model: provider.model,
      messages: [{ role: 'user', content: [{ type: 'text', text: '一句话描述' }, { type: 'image_url', image_url: { url: png } }] }],
      max_tokens: 24,
    }, key)
    record('图片请求（1×1）', status === 200, String(status))
  } catch (error) {
    record('图片请求（1×1）', false, String(error).slice(0, 120))
  }

  const image = process.argv[2] ? path.resolve(process.argv[2]) : latestScreenshot()
  if (!image || !fs.existsSync(image)) {
    record('真实截图 analyze', false, '没有找到截图；可传路径：node scripts/vision-check.mjs 图片.png')
    return
  }
  try {
    const output = execFileSync(process.execPath, [cliPath, 'analyze', '-i', image, '--prompt', '一句话描述'], { encoding: 'utf8', timeout: 180_000 })
    const ok = output.includes('"result"')
    record('真实截图 analyze', ok, ok ? path.basename(image) : output.slice(0, 120).replace(/\s+/g, ' '))
  } catch (error) {
    record('真实截图 analyze', false, String(error.stderr ?? error).slice(0, 200).replace(/\s+/g, ' '))
  }
}

await main()
const failed = results.filter(item => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} 通过`)
if (failed.length) process.exitCode = 1

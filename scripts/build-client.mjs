#!/usr/bin/env node
/**
 * Deterministic client bundler: src/client/entry.js -> client.js.
 *
 * Preserves hard DSH host invariants:
 * - Top-level `window.__ModuleLoader__.load({ id: 'dsh-meme', factory: (() => { ... })() })`
 *   with zero bare top-level `const`/`let` outside the IIFE (issue #69).
 * - Only external `require('react')`; never requires `dsh.client.inject` packages (issue #71).
 * - Captures script src / baseURI at script execution time before lazy `factory(require)` (issue #64).
 * - Supports `--check` mode for CI freshness verification.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '..')
const entryFile = resolve(repoRoot, 'src/client/entry.js')
const outFile = resolve(repoRoot, 'client.js')
const checkMode = process.argv.includes('--check')

const hostReactPlugin = {
  name: 'dsh-host-react',
  setup(b) {
    b.onResolve({ filter: /^react$/ }, (args) => {
      if (args.namespace === 'host-react') return { path: 'react', external: true }
      return { path: 'react', namespace: 'host-react' }
    })
    b.onLoad({ filter: /.*/, namespace: 'host-react' }, () => ({
      contents: 'const React = require("react"); export default React;',
      loader: 'js',
    }))
  },
}

async function bundleClient() {
  const result = await build({
    absWorkingDir: repoRoot,
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: ['es2022'],
    charset: 'utf8',
    legalComments: 'none',
    minify: false,
    plugins: [hostReactPlugin],
  })

  if (!result.outputFiles || result.outputFiles.length !== 1) {
    throw new Error('esbuild produced unexpected output file count')
  }

  // Normalize Windows path separators in esbuild module comments and enforce LF for cross-OS determinism.
  const body = result.outputFiles[0].text
    .replace(/\r\n/g, '\n')
    .replace(/^(\/\/ )([^\n]+)$/gm, (_, prefix, p) => prefix + p.replace(/\\/g, '/'))
    .trimEnd()

  const indentedBody = body
    .split('\n')
    .map((line) => (line ? '    ' + line : ''))
    .join('\n')

  return [
    '/**',
    ' * dsh-meme — 设置页表情包管理面板与聊天气泡装饰（Client 构建产物）。',
    ' *',
    ' * 由 `npm run build:client` 从 `src/client/` 确定性打包生成，请勿直接手工修改本文件。',
    ' * 注册 id 必须留在 load() 的实参对象字面量顶层（issue #69），factory 由 IIFE 提供。',
    ' */',
    "window.__ModuleLoader__.load({ id: 'dsh-meme', factory: (() => {",
    '  const __DSH_MEME_BOOT__ = {',
    "    scriptSrc: (typeof document !== 'undefined' && document && document.currentScript && document.currentScript.src) || '',",
    "    baseURI: (typeof document !== 'undefined' && document && document.baseURI) || '',",
    "    href: (typeof location !== 'undefined' && location && location.href) || '',",
    '    scripts: (() => {',
    '      try {',
    "        if (typeof document === 'undefined' || !document || typeof document.querySelectorAll !== 'function') return []",
    '        return Array.from(document.querySelectorAll(\'script[src]\'), (el) => el && el.src).filter(Boolean)',
    '      } catch (e) {',
    '        return []',
    '      }',
    '    })(),',
    '  }',
    '  return (require) => {',
    '    var module = { exports: {} }',
    '    var exports = module.exports',
    indentedBody,
    "    if (module.exports && typeof module.exports === 'object' && !(Symbol.toStringTag in module.exports)) {",
    "      Object.defineProperty(module.exports, Symbol.toStringTag, { value: 'Module' })",
    '    }',
    '    return module.exports',
    '  }',
    '})() })',
    '',
  ].join('\n')
}

const output = await bundleClient()

if (checkMode) {
  let existing = ''
  try {
    existing = readFileSync(outFile, 'utf8')
  } catch {
    console.error('[check:client] client.js does not exist; run "npm run build:client".')
    process.exit(1)
  }
  if (existing.replace(/\r\n/g, '\n') !== output) {
    console.error('[check:client] client.js is out of date with src/client/; run "npm run build:client".')
    process.exit(1)
  }
  console.log('[check:client] OK: client.js matches src/client/ (' + Buffer.byteLength(output, 'utf8') + ' bytes).')
} else {
  writeFileSync(outFile, output, 'utf8')
  console.log('[build:client] Wrote client.js (' + Buffer.byteLength(output, 'utf8') + ' bytes).')
}

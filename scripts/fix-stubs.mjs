/**
 * fix-stubs.mjs
 * 解析 esbuild 错误输出，找到每个缺失模块被引用的文件路径，
 * 然后在正确位置创建 stub 文件。
 */

import { execSync } from 'node:child_process'
import { writeFile, mkdir } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const BUILD = join(ROOT, 'build-src')
const ENTRY = join(BUILD, 'entry.ts')

console.log('🔍 分析缺失模块...')

// 获取完整的 esbuild 错误输出
let output = ''
try {
  execSync(
    `npx esbuild "${ENTRY}" --bundle --platform=node --target=node18 --format=esm --packages=external --external:'bun:*' --log-level=error --log-limit=0 --outfile=/dev/null`,
    { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] }
  )
} catch (e) {
  output = e.stderr?.toString() || ''
}

// 解析错误：esbuild 输出格式：
//   ✘ [ERROR] Could not resolve "./foo.js"
//
//       build-src/src/xxx.ts:10:20:
//         10 │ import foo from './foo.js'
const lines = output.split('\n')
const pairs = [] // { missing, fromFile }

for (let i = 0; i < lines.length; i++) {
  const line = lines[i]
  const m = line.match(/Could not resolve "([^"]+)"/)
  if (!m) continue
  const missing = m[1]

  // 向后找引用文件路径（格式：    path/to/file.ts:行:列:）
  // esbuild 输出的是相对于 ROOT 的路径
  let fromFile = null
  for (let j = i + 1; j < Math.min(i + 10, lines.length); j++) {
    // 匹配格式：    build-src/src/xxx.ts:10:20:
    const fm = lines[j].match(/^\s+([^\s:]+\.[tj]sx?):\d+:\d+:/)
    if (fm) {
      fromFile = resolve(ROOT, fm[1])
      break
    }
  }

  if (fromFile) {
    pairs.push({ missing, fromFile })
  }
}

// 去重：同一个 (missing, fromFile) 只处理一次
const seen = new Set()
const unique = pairs.filter(p => {
  const key = `${p.fromFile}::${p.missing}`
  if (seen.has(key)) return false
  seen.add(key)
  return true
})

console.log(`📦 找到 ${unique.length} 个缺失引用，开始创建 stubs...\n`)

let created = 0
let skipped = 0

for (const { missing, fromFile } of unique) {
  const absDir = dirname(fromFile)
  // 去掉 .js 扩展名，尝试 .ts
  const missingWithTs = missing.replace(/\.js$/, '.ts')
  const targetPath = resolve(absDir, missingWithTs)

  if (existsSync(targetPath)) {
    skipped++
    continue
  }

  await mkdir(dirname(targetPath), { recursive: true })

  // 根据文件类型生成不同内容
  if (/\.(txt|md)$/.test(missing)) {
    await writeFile(targetPath, '', 'utf8')
  } else if (/\.json$/.test(missing)) {
    await writeFile(targetPath, '{}', 'utf8')
  } else {
    // JS/TS 模块 → 只用 export default，避免重复导出错误
    await writeFile(targetPath, `// Auto-generated stub for: ${missing}\nexport default {}\n`, 'utf8')
  }

  console.log(`  ✅ 创建: ${targetPath.replace(ROOT + '/', '')}`)
  created++
}

console.log(`\n完成！创建 ${created} 个 stub，跳过 ${skipped} 个已存在的文件`)
if (created > 0) {
  console.log('\n现在重新运行编译：')
  console.log('  node scripts/build.mjs')
}
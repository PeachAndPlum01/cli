/**
 * fix-exports.mjs
 * 解析 esbuild "No matching export" 错误，自动向 stub 文件添加缺失的具名导出
 */

import { execSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const BUILD = join(ROOT, 'build-src')
const ENTRY = join(BUILD, 'entry.ts')

console.log('🔍 分析缺失导出...')

let output = ''
try {
  execSync(
    `npx esbuild "${ENTRY}" --bundle --platform=node --target=node18 --format=esm --packages=external --external:'bun:*' --loader:.md=text --loader:.txt=text --log-level=error --log-limit=0 --outfile=/dev/null`,
    { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] }
  )
} catch (e) {
  output = e.stderr?.toString() || ''
}

// 解析 "No matching export in "X" for import "Y"" 错误
// 格式：✘ [ERROR] No matching export in "src/foo.ts" for import "BAR"
const lines = output.split('\n')
// Map: filePath -> Set<exportName>
const fileExports = new Map()

for (const line of lines) {
  const m = line.match(/No matching export in "([^"]+)" for import "([^"]+)"/)
  if (!m) continue
  const [, filePath, exportName] = m
  const absPath = resolve(ROOT, filePath)
  if (!fileExports.has(absPath)) fileExports.set(absPath, new Set())
  fileExports.get(absPath).add(exportName)
}

console.log(`📦 找到 ${fileExports.size} 个文件需要添加导出\n`)

for (const [filePath, exports] of fileExports) {
  let content = ''
  try {
    content = await readFile(filePath, 'utf8')
  } catch {
    content = '// Auto-generated stub\nexport default {}\n'
  }

  // 添加缺失的具名导出
  const additions = []
  for (const name of exports) {
    // 检查是否已经有这个导出
    if (!content.includes(`export const ${name}`) && 
        !content.includes(`export function ${name}`) &&
        !content.includes(`export class ${name}`) &&
        !content.includes(`export { ${name}`) &&
        !content.includes(`export type ${name}`)) {
      additions.push(`export const ${name} = undefined`)
    }
  }

  if (additions.length > 0) {
    content = content.trimEnd() + '\n' + additions.join('\n') + '\n'
    await writeFile(filePath, content, 'utf8')
    console.log(`  ✅ ${filePath.replace(ROOT + '/', '')}`)
    console.log(`     添加: ${[...exports].join(', ')}`)
  }
}

console.log('\n完成！重新运行编译：')
console.log('  node scripts/build-final.mjs')

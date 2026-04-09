/**
 * post-build.mjs
 * 对 dist/cli.cjs 进行后处理，修复所有已知的兼容性问题：
 * 1. bun:bundle / bun:ffi 替换
 * 2. feature() 调用替换为 false
 * 3. import_meta.url 修复
 * 4. @ant/* 内部包 stub
 * 5. @anthropic-ai/sandbox-runtime stub
 * 6. jsonc-parser ESM 路径修复
 */

import { readFile, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const CLI = join(ROOT, 'dist', 'cli.cjs')

console.log('🔧 后处理 dist/cli.cjs...')

let code = await readFile(CLI, 'utf8')
const original = code

// 1. 替换 bun:bundle 和 bun:ffi
code = code.replace(/require\("bun:bundle"\)/g, '{ feature: () => false }')
code = code.replace(/require\("bun:ffi"\)/g, '{}')
console.log('  ✅ 修复 bun:bundle / bun:ffi')

// 2. 替换所有独立的 feature("...") 调用为 false（bun 编译时特性标志）
const featureCount = (code.match(/\bfeature\(\s*"[^"]*"\s*\)/g) || []).length
code = code.replace(/\bfeature\(\s*"[^"]*"\s*\)/g, 'false')
console.log(`  ✅ 修复 feature() 调用 (${featureCount} 处)`)

// 3. 修复 import_meta = {} 导致 import_meta.url 为 undefined
const metaCount = (code.match(/import_meta\d* = \{\}/g) || []).length
code = code.replace(/import_meta(\d*) = \{\}/g, 'import_meta$1 = { url: require("url").pathToFileURL(__filename).href }')
console.log(`  ✅ 修复 import_meta.url (${metaCount} 处)`)

// 4. 修复 jsonc-parser ESM 路径（ESM 版本内部 import 缺少 .js 扩展名）
code = code.replace(/require\("jsonc-parser\/lib\/esm\/main\.js"\)/g, 'require("jsonc-parser/lib/umd/main.js")')
console.log('  ✅ 修复 jsonc-parser ESM 路径')

// 5. 修复 @anthropic-ai/sandbox-runtime stub
const sandboxStub = `{
  SandboxManager: {
    getFsReadConfig: () => null,
    getFsWriteConfig: () => null,
    getNetworkRestrictionConfig: () => null,
    getIgnoreViolations: () => false,
    getAllowUnixSockets: () => true,
    getAllowLocalBinding: () => true,
    getEnableWeakerNestedSandbox: () => false,
    wrapWithSandbox: (fn) => fn,
    initialize: async () => {},
    updateConfig: () => {},
    reset: () => {},
    checkDependencies: async () => ({ satisfied: true })
  },
  SandboxRuntimeConfigSchema: { parse: (x) => x },
  SandboxViolationStore: class { add() {} getAll() { return [] } }
}`
const sandboxCount = (code.match(/import_sandbox_runtime\d* = \{\}/g) || []).length
code = code.replace(/import_sandbox_runtime(\d*) = \{\}/g, `import_sandbox_runtime$1 = ${sandboxStub}`)
console.log(`  ✅ 修复 sandbox-runtime stub (${sandboxCount} 处)`)

// 6. 修复 @ant/claude-for-chrome-mcp stub（需要 BROWSER_TOOLS 数组）
const chromeStub = `{ BROWSER_TOOLS: [], NATIVE_HOST_IDENTIFIER: '', NATIVE_HOST_MANIFEST_NAME: '', shouldAutoEnable: () => false }`
const chromeCount = (code.match(/import_claude_for_chrome_mcp\d* = \{\}/g) || []).length
code = code.replace(/import_claude_for_chrome_mcp(\d*) = \{\}/g, `import_claude_for_chrome_mcp$1 = ${chromeStub}`)
console.log(`  ✅ 修复 claude-for-chrome-mcp stub (${chromeCount} 处)`)

// 7. 修复 Commander.js 不支持的短标志格式 -d2e
code = code.replace('"-d2e, --debug-to-stderr"', '"--debug-to-stderr"')
console.log('  ✅ 修复 Commander.js 短标志格式')

await writeFile(CLI, code, 'utf8')

const changed = code !== original
console.log(`\n${changed ? '✅' : '⚠️'} 后处理完成！`)
if (changed) {
  console.log('  运行: node dist/cli.cjs --version')
}

// 文档口径对账门禁：README/REFERENCE/PR 模板声称的 lint 规则数必须与 LINT_RULES 一致。
// 背景：README 曾写「22 条（缺 9/11/18）」而实际 23 条且 18 存在；REFERENCE 写「11 条」。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LINT_RULES } from '../src/lint.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** 由 LINT_RULES 推导 README 口径句前缀（README 句子以「；0 error 才允许构建）」收尾，故只断言前缀） */
function ruleCountPrefix(): string {
  const last = LINT_RULES[LINT_RULES.length - 1]!.n
  const present = new Set(LINT_RULES.map(r => r.n))
  const missing: number[] = []
  for (let n = 1; n <= last; n++) if (!present.has(n)) missing.push(n)
  return `\`kg:lint\` ${LINT_RULES.length} 条现行规则（编号至 ${last}，缺 ${missing.join('/')}`
}

test('README 质量门禁段的规则口径与 LINT_RULES 一致', () => {
  const readme = readFileSync(resolve(root, 'README.md'), 'utf8')
  assert.ok(readme.includes(ruleCountPrefix()), 'README 规则数与代码不符：改规则时必须同步改 README（本测试即门禁）')
})

test('REFERENCE 命令示例的规则口径与 LINT_RULES 一致', () => {
  const ref = readFileSync(resolve(root, 'docs/REFERENCE.md'), 'utf8')
  assert.ok(ref.includes(`（${LINT_RULES.length} 条规则，0 error 方可通过）`), 'REFERENCE 规则数与代码不符')
})

test('PR 模板检查清单的规则口径与 LINT_RULES 一致', () => {
  const tpl = readFileSync(resolve(root, '.github/pull_request_template.md'), 'utf8')
  assert.ok(tpl.includes(`（${LINT_RULES.length} 条规则，含先修无环与页码必填）`), 'PR 模板规则数与代码不符')
})

test('graph/index.md 统计区块存在（build 自动刷新目标未被移除）', () => {
  const index = readFileSync(resolve(root, 'graph/index.md'), 'utf8')
  assert.ok(index.includes('<!-- stats:begin -->') && index.includes('<!-- stats:end -->'))
})

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendFailureLog } from '../src/eval_failure_log.js'

// 用临时 root，避免污染真实台账
const tmp = mkdtempSync(join(tmpdir(), 'kg-flog-'))
const root = tmp

test('appendFailureLog：追加 + 同日同源同 case 去重', () => {
  appendFailureLog(root, 'golden', [{ caseId: 'c1', failures: ['required_ids 缺失: x'] }])
  appendFailureLog(root, 'golden', [{ caseId: 'c1', failures: ['required_ids 缺失: x'] }])   // 同日去重
  appendFailureLog(root, 'golden', [{ caseId: 'c2', failures: ['min_count 不足'] }])
  appendFailureLog(root, 'prereq', [{ caseId: 'c1', failures: ['不同源不去重'] }])           // 跨 source 保留
  const lines = readFileSync(resolve(root, 'tools/kg/state/quality/eval/failure-log.jsonl'), 'utf8')
    .trim().split('\n')
  assert.equal(lines.length, 3)
  const rec = JSON.parse(lines[0]!) as { date: string; source: string; caseId: string; failures: string[] }
  assert.match(rec.date, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(rec.source, 'golden')
})

test('appendFailureLog：空 entries 不写文件', () => {
  const before = readFileSync(resolve(root, 'tools/kg/state/quality/eval/failure-log.jsonl'), 'utf8').length
  appendFailureLog(root, 'golden', [])
  const afterLen = readFileSync(resolve(root, 'tools/kg/state/quality/eval/failure-log.jsonl'), 'utf8').length
  assert.equal(before, afterLen)
})

// node:test 的 test() 回调在模块求值后才执行——清理必须挂 after 钩子；顶层 rmSync 会先删掉 tmp
after(() => { rmSync(tmp, { recursive: true, force: true }) })

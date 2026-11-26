// eval 失败原始台账（append-only JSONL）：任何 eval 挂掉的 case 都追加一条，同日同源同 case 去重。
// 分层纪律：error-patterns/ 保持「提炼后模式（≥3 次）」语义；本文件是提炼素材，kg-review 巡检时提炼。
// 台账已被 .gitignore 排除（state/quality/ 私有），与 eval-results-*.json 同目录共存。
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'

export interface FailureEntry { caseId: string; failures: string[] }

export function appendFailureLog(root: string, source: string, entries: FailureEntry[]): void {
  if (!entries.length) return
  const p = resolve(root, 'tools/kg/state/quality/eval/failure-log.jsonl')
  const today = new Date().toISOString().slice(0, 10)
  const seen = new Set<string>()
  if (existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const rec = JSON.parse(line) as { date?: string; source?: string; caseId?: string }
        if (rec.date === today && rec.source === source && rec.caseId) seen.add(rec.caseId)
      } catch { /* 单行损坏跳过：append-only 观察数据，不为它中断评测 */ }
    }
  }
  const fresh = entries.filter(e => !seen.has(e.caseId))
  if (!fresh.length) return
  mkdirSync(dirname(p), { recursive: true })   // 新 clone 上 state/quality/eval/ 可能不存在（无 .gitkeep），幂等创建
  const lines = fresh.map(e => JSON.stringify({ date: today, source, caseId: e.caseId, failures: e.failures }))
  appendFileSync(p, lines.join('\n') + '\n')
}

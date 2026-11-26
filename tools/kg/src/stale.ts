// kg:stale —— 时效感知：教材内容最后变更晚于治理台账（state/log.md）对该书的最近记录
// → 列入「建议复核清单」。log.md 头行格式见该文件头部约定（## [YYYY-MM-DD] 类型 | 范围 | 描述）。
// 报告级工具；git 不可用（浅 clone/非 git 环境）→ 全量 unknown 兜底，不阻断。
// 输出：stdout + state/quality/stale-report.md（gitignore 私有）。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execSync } from 'node:child_process'
import { loadGraph } from './load.js'

/** 解析 log.md 头行 → 范围(键) -> 最近日期；支持「全仓」范围词 */
function readLogDates(root: string): Map<string, string> {
  const p = resolve(root, 'tools/kg/state/log.md')
  const out = new Map<string, string>()
  if (!existsSync(p)) return out
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^## \[(\d{4}-\d{2}-\d{2})\]\s*[^|]+\|\s*([^|]+?)\s*\|/)
    if (!m) continue
    const prev = out.get(m[2]!)
    if (!prev || m[1]! > prev) out.set(m[2]!, m[1]!)
  }
  return out
}

/** 单次 git log 全历史扫描：content 文件相对路径 -> 最早遇到的（即最新的）提交时间 */
function gitDates(root: string): Map<string, string> | null {
  try {
    const out = execSync('git -c core.quotePath=false log --pretty=format:%cI --name-only', {
      // quotePath=false：git 默认把中文路径转义加引号（content 全是中文路径），不加此配置解析全盲
      cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
    })
    const dates = new Map<string, string>()
    let cur: string | null = null
    for (const line of out.split('\n')) {
      if (!line.trim()) { cur = null; continue }
      if (/^\d{4}-\d{2}-\d{2}T/.test(line)) { cur = line; continue }
      if (cur && line.startsWith('content/') && !dates.has(line)) dates.set(line, cur)
    }
    return dates
  } catch {
    return null
  }
}

function lastTouch(logDates: Map<string, string>, relPath: string): string | undefined {
  let best: string | undefined
  for (const [scope, date] of logDates) {
    const hit = scope === '全仓' || relPath.includes(scope)
    if (hit && (!best || date > best)) best = date
  }
  return best
}

function main(): void {
  const arg = process.argv.slice(2).filter(a => !a.startsWith('-'))[0]
  const root = resolve(arg ?? '../..')
  const g = loadGraph(root)
  const logDates = readLogDates(root)
  const dates = gitDates(root)

  const sectionFile = new Map<string, string>()
  for (const e of g.entities) {
    if (e.type !== 'Section') continue
    const ref = (e as { sourceRef?: string }).sourceRef
    if (ref) sectionFile.set(e.id, ref)
  }
  const coveredCount = new Map<string, number>()
  for (const r of g.relations) {
    if (r.type !== 'covered_by') continue
    const f = sectionFile.get(r.to)
    if (f) coveredCount.set(f, (coveredCount.get(f) ?? 0) + 1)
  }

  if (!dates) {
    console.log('git 信息不可用（浅 clone / 非 git 环境）：全量 unknown，不阻断')
    return
  }
  const rows: { file: string; gitDate: string; logDate?: string; edges: number }[] = []
  for (const [file, gitDate] of dates) {
    const logDate = lastTouch(logDates, file)
    // 无台账记录的书 = unknown-log；有记录且 git 更新 = stale；其余 = ok 不列
    if (!logDate || gitDate > logDate) rows.push({ file, gitDate, logDate, edges: coveredCount.get(file) ?? 0 })
  }
  rows.sort((a, b) => b.gitDate.localeCompare(a.gitDate))
  const stale = rows.filter(r => r.logDate)
  const unknown = rows.filter(r => !r.logDate)

  console.log(`kg:stale：content ${dates.size} 个文件有 git 历史；台账覆盖 ${logDates.size} 个范围`)
  console.log(`  stale（content 变更晚于台账）：${stale.length}`)
  console.log(`  unknown-log（台账无该范围记录）：${unknown.length}`)
  for (const r of stale.slice(0, 30)) {
    console.log(`  [stale] ${r.file}（content ${r.gitDate.slice(0, 10)} > 台账 ${r.logDate!.slice(0, 10)}，节级 covered_by ${r.edges} 条）`)
  }
  for (const r of unknown.slice(0, 10)) {
    console.log(`  [unknown] ${r.file}（content ${r.gitDate.slice(0, 10)}，台账无记录）`)
  }
  if (rows.length > 40) console.log(`  …共 ${rows.length} 条，全量见报告文件`)

  const outDir = resolve(root, 'tools/kg/state/quality')
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
  const day = new Date().toISOString().slice(0, 10)
  const lines = [
    `# 时效报告 ${day}`, '',
    `- stale：${stale.length}（content 变更晚于台账最近记录，建议逐节复核概念/边）`,
    `- unknown-log：${unknown.length}（台账无该范围记录——补 log.md 后自动收敛）`, '',
    ...rows.map(r => `- [${r.logDate ? 'stale' : 'unknown'}] ${r.file} content=${r.gitDate.slice(0, 10)}${r.logDate ? ` 台账=${r.logDate.slice(0, 10)}` : ''} covered_by=${r.edges}`),
  ]
  writeFileSync(resolve(outDir, `stale-report-${day}.md`), lines.join('\n') + '\n')
  console.log(`报告已写入: tools/kg/state/quality/stale-report-${day}.md`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()

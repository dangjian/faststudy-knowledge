// kg:audit —— 必要性审计（报告级，不阻断）。对标 同类实践 `npm run audit`（2026-11-24）。
// 用法：pnpm kg:audit [--strict]；--strict 时存在 finding 即退出码 1（默认 exit 0）。
// 输出：stdout 摘要 + state/quality/audit/audit-YYYYMMDD.md（gitignore 私有）。
// R6（缺失侧）不做——lint rule 22/25 + diag_gap.py 已覆盖；本工具报告里引用对账即可。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { globSync } from 'glob'
import { loadGraph } from './load.js'
import { r1ZeroInstanceTypes, r2Islands, r3Consumption, r4Snapshots, r5Transcription } from './audit_rules.js'
import type { AuditInput, AuditFinding } from './audit_rules.js'

/** 机读豁免段解析：<!-- audit-exempt:begin --> 与 end 之间每行 `规则 | 对象 | 理由 | 日期` */
function loadAuditExemptions(root: string): Set<string> {
  const out = new Set<string>()
  const p = resolve(root, 'tools/kg/state/exemptions.md')
  if (!existsSync(p)) return out
  let inBlock = false
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (line.includes('audit-exempt:begin')) { inBlock = true; continue }
    if (line.includes('audit-exempt:end')) { inBlock = false; continue }
    if (!inBlock || !line.trim() || line.trim().startsWith('#')) continue
    // 逐段 trim：台账行格式为 `规则 | 对象 | 理由 | 日期`（段间带空格），规则侧匹配键无空格
    const key = line.trim().split('|').map(s => s.trim()).slice(0, 2).join('|')
    if (key) out.add(key)
  }
  return out
}

function buildSectionBodies(root: string): Map<string, string> {
  const bodies = new Map<string, string>()
  for (const f of globSync(resolve(root, 'content/**/sections/*.md'))) {
    bodies.set(f.slice(resolve(root).length + 1), readFileSync(f, 'utf8'))
  }
  return bodies
}

/** R3 消费语料：仓内默认检索面 + 外部语料注入（--corpus 参数可重复 + state/audit-corpora.txt 私有清单）。
 *  外部路径不写死在本文件：本仓开源门禁对宿主工程模块名零容忍，monorepo 检出者把路径写进私有清单即可。 */
function buildCorpus(root: string, extra: string[]): string {
  const parts: string[] = []
  for (const f of globSync(resolve(root, 'graph/index.md'))) parts.push(readFileSync(f, 'utf8'))
  for (const f of globSync(resolve(root, 'tools/skills/**/*.md'))) parts.push(readFileSync(f, 'utf8'))
  for (const f of globSync(resolve(root, 'tools/kg/src/*.ts'))) parts.push(readFileSync(f, 'utf8'))
  for (const f of globSync(resolve(root, 'tools/kg/eval/*.{yaml,md}'))) parts.push(readFileSync(f, 'utf8'))
  for (const dir of extra) {
    for (const f of globSync(resolve(root, dir, '**/*.ts'))) parts.push(readFileSync(f, 'utf8'))
    for (const f of globSync(resolve(root, dir, '**/*.md'))) parts.push(readFileSync(f, 'utf8'))
  }
  return parts.join('\n')
}

/** 私有外部语料清单：tools/kg/state/audit-corpora.txt（gitignore，每行一个相对 root 的目录路径；# 开头为注释） */
function readCorporaFile(root: string): string[] {
  const p = resolve(root, 'tools/kg/state/audit-corpora.txt')
  if (!existsSync(p)) return []
  return readFileSync(p, 'utf8').split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'))
}

function main(): void {
  const argv = process.argv.slice(2)
  const strict = argv.includes('--strict')
  const arg = argv.filter(a => !a.startsWith('-'))[0]
  const root = resolve(arg ?? '../..')

  // 外部消费语料：--corpus <dir>（可重复）+ state/audit-corpora.txt 私有清单（monorepo 检出注入宿主工程消费模块）
  const extra: string[] = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--corpus' && argv[i + 1]) extra.push(argv[i + 1]!)
  }
  extra.push(...readCorporaFile(root))

  const input: AuditInput = {
    g: loadGraph(root),
    sectionBodies: buildSectionBodies(root),
    corpusText: buildCorpus(root, extra),
    exempt: loadAuditExemptions(root),
  }
  const findings: AuditFinding[] = [
    ...r1ZeroInstanceTypes(input),
    ...r2Islands(input),
    ...r3Consumption(input),
    ...r4Snapshots(input),
    ...r5Transcription(input),
  ]

  const byRule = new Map<string, number>()
  for (const f of findings) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1)
  console.log('必要性审计（报告级；数据修正走 kg-edit / kg-delta / kg-repair）')
  for (const rule of ['R1-zero-instance-type', 'R2-island', 'R3-unconsumed-type', 'R4-snapshot', 'R5-transcribe']) {
    console.log(`  ${rule}: ${byRule.get(rule) ?? 0}`)
  }
  for (const f of findings.slice(0, 50)) {
    console.log(`  [${f.rule}] ${f.message}${f.ref ? ` (${f.ref.slice(0, 80)})` : ''}`)
  }
  if (findings.length > 50) console.log(`  …共 ${findings.length} 条，全量见报告文件`)

  const outDir = resolve(root, 'tools/kg/state/quality/audit')
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
  const day = new Date().toISOString().slice(0, 10)
  const file = resolve(outDir, `audit-${day}.md`)
  const lines = [
    `# 必要性审计 ${day}`, '',
    `共 ${findings.length} 条 finding（豁免 ${input.exempt.size} 条已登记并剔除）。`, '',
    ...findings.map(f => `- [${f.rule}] ${f.message}${f.ref ? `（ref: ${f.ref}）` : ''}`),
  ]
  writeFileSync(file, lines.join('\n') + '\n')
  console.log(`报告已写入: tools/kg/state/quality/audit/audit-${day}.md`)
  if (strict && findings.length) process.exit(1)
}

if (import.meta.url === `file://${process.argv[1]}`) main()

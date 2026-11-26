// 必要性审计规则库（纯函数，零 IO 零副作用）：输入图谱与语料索引，输出 Finding[]。
// 对标 同类实践 同类知识库 necessity audit（2026-11-24 上线），按教育域适配：
//   R1 零实例类型 / R2 孤岛簇（内容可达性口径）/ R3 类型×消费面对账 / R4 统计快照 / R5 转抄嫌疑。
// R6（缺失侧）不在此实现——已有 lint rule 22/25 + diag_gap.py 覆盖，audit 报告只引用对账。
// 报告级工具：不阻断 CI、不改任何文件；数据修正一律走 kg-edit / kg-delta / kg-repair。
import type { LoadedGraph } from './load.js'

export type AuditRule =
  | 'R1-zero-instance-type' | 'R2-island' | 'R3-unconsumed-type' | 'R4-snapshot' | 'R5-transcribe'

export interface AuditFinding {
  rule: AuditRule
  message: string
  ref?: string
}

export interface AuditInput {
  g: LoadedGraph
  /** content 节文件相对路径 -> 全文（R5 用） */
  sectionBodies: Map<string, string>
  /** 消费语料全文拼接（R3 用） */
  corpusText: string
  /** 机读豁免（exemptions.md audit-exempt 段），key = `规则|对象` */
  exempt: Set<string>
}

// ---- R1 零实例类型 ----
export function r1ZeroInstanceTypes(input: AuditInput): AuditFinding[] {
  const counts = new Map<string, number>()
  for (const e of input.g.entities) counts.set(e.type, (counts.get(e.type) ?? 0) + 1)
  const out: AuditFinding[] = []
  for (const t of Object.keys(input.g.ontology.entity_types)) {
    if ((counts.get(t) ?? 0) === 0) {
      if (input.exempt.has(`R1|${t}`)) continue
      out.push({ rule: 'R1-zero-instance-type', message: `类型 ${t} 本体注册但零实例：确认是预留还是走退役（历史先例 Figure/ExamModel，退役=从 ontology.yaml 删除并注释留痕）`, ref: t })
    }
  }
  return out
}

// ---- R2 孤岛簇 ----
// 口径：Concept→Concept 连通分量（prerequisite/related/part_of）≥2 概念，且整簇无任何
// covered_by —— 簇内自洽成网但不可从教材内容触达。单点零边概念归 lint rule 7，不在此报。
// （对 spec §5.2「按 subject 分组最大分量」的实现细化：本仓按节聚簇是常态结构，
//   同类实践 最大分量语义会误报数百节级小簇；本口径与「每 Concept ≥1 covered_by」交付门禁同源。）
export function r2Islands(input: AuditInput): AuditFinding[] {
  const conceptIds = new Set(input.g.entities.filter(e => e.type === 'Concept').map(e => e.id))
  const covered = new Set<string>()
  for (const r of input.g.relations) {
    if (r.type === 'covered_by' && conceptIds.has(r.from)) covered.add(r.from)
  }
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    let root = x
    while (parent.get(root) !== root) root = parent.get(root)!
    let cur = x
    while (parent.get(cur) !== cur) { const next = parent.get(cur)!; parent.set(cur, root); cur = next }
    return root
  }
  const union = (a: string, b: string): void => {
    for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x)
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }
  for (const r of input.g.relations) {
    if (r.type !== 'prerequisite' && r.type !== 'related' && r.type !== 'part_of') continue
    if (conceptIds.has(r.from) && conceptIds.has(r.to)) union(r.from, r.to)
  }
  const members = new Map<string, string[]>()
  for (const id of parent.keys()) {
    const root = find(id)
    const arr = members.get(root) ?? []
    arr.push(id)
    members.set(root, arr)
  }
  const out: AuditFinding[] = []
  for (const ids of members.values()) {
    if (ids.length < 2) continue
    if (ids.some(id => covered.has(id))) continue
    const key = ids.slice().sort().join(',')
    if (input.exempt.has(`R2|${key}`)) continue
    out.push({ rule: 'R2-island', message: `孤岛簇 ${ids.length} 个概念互连但整簇无 covered_by（内容不可达）：${ids.slice(0, 8).join('、')}${ids.length > 8 ? ' …' : ''}`, ref: key })
  }
  return out
}

// ---- R3 类型 × 消费面对账 ----
// 不做实体级零消费（8,282 概念对语料必然大量零命中，是噪音）；只找「有类型无消费方」。
// 消费语料由 audit.ts 拼装：仓内默认（graph/index.md + tools/skills + tools/kg src/eval）
// + 外部语料经 --corpus 参数或 state/audit-corpora.txt（gitignore 私有）注入——monorepo
// 检出者按私有配置注入宿主工程 kg 消费模块路径；开源独立检出者无外部语料（仓内默认即完整面）。
export function r3Consumption(input: AuditInput): AuditFinding[] {
  const out: AuditFinding[] = []
  for (const t of Object.keys(input.g.ontology.entity_types)) {
    if (!new RegExp(`\\b${t}\\b`).test(input.corpusText)) {
      if (input.exempt.has(`R3|${t}`)) continue
      out.push({ rule: 'R3-unconsumed-type', message: `类型 ${t} 在消费语料零命中——确认是否有消费方，无则评估退役`, ref: t })
    }
  }
  return out
}

// ---- R4 统计快照嫌疑 ----
// 只抓「会随时间失真的统计口径」；数学常数（180°、1/2、比例）不匹配此表。
const R4_RE = /(覆盖率|占比|正确率|通过率|合格率|共\s*\d+\s*条|截至\s*\d{4}\s*年|\d{4}\s*年\s*\d{1,2}\s*月)/

export function r4Snapshots(input: AuditInput): AuditFinding[] {
  const out: AuditFinding[] = []
  for (const e of input.g.entities) {
    if (e.type !== 'Concept') continue
    const expl = (e as { explanation?: string }).explanation
    if (!expl || !R4_RE.test(expl)) continue
    if (input.exempt.has(`R4|${e.id}`)) continue
    out.push({ rule: 'R4-snapshot', message: `explanation 疑嵌统计快照（会随时间失真）：「${expl.slice(0, 40)}${expl.length > 40 ? '…' : ''}」`, ref: e.id })
  }
  return out
}

// ---- R5 转抄嫌疑 ----
// explanation 归一化（去空白/标点）后 ≥12 字且逐字出现在其节级 covered_by 节正文 →
// 「一句话概括」被抄成原文。rule 12 只查高度查不出这个；informational 供人工裁决。
const normalizeText = (s: string): string =>
  s.replace(/[\s，。、；：！？（）「」『』《》〈〉·—\-.,:;!?"'()<>]/g, '')

export function r5Transcription(input: AuditInput): AuditFinding[] {
  // Section id -> content 文件路径（Section.sourceRef 由 load.ts:114 派生，即节 md 路径）
  const sectionFile = new Map<string, string>()
  for (const e of input.g.entities) {
    if (e.type !== 'Section') continue
    const ref = (e as { sourceRef?: string }).sourceRef
    if (ref) sectionFile.set(e.id, ref)
  }
  const explanationOf = new Map<string, string>()
  for (const e of input.g.entities) {
    if (e.type !== 'Concept') continue
    const expl = (e as { explanation?: string }).explanation
    if (expl) explanationOf.set(e.id, expl)
  }
  const sectionCover = new Map<string, string[]>()   // conceptId -> 节 id[]
  for (const r of input.g.relations) {
    if (r.type !== 'covered_by' || !sectionFile.has(r.to)) continue   // 只对节级锚定比对（章级无单节正文）
    const arr = sectionCover.get(r.from) ?? []
    arr.push(r.to)
    sectionCover.set(r.from, arr)
  }
  const out: AuditFinding[] = []
  for (const [cid, secIds] of sectionCover) {
    const expl = explanationOf.get(cid)
    if (!expl) continue
    const norm = normalizeText(expl)
    if (norm.length < 12) continue
    for (const sid of secIds) {
      const body = input.sectionBodies.get(sectionFile.get(sid) ?? '')
      if (body && body.includes(norm)) {
        if (input.exempt.has(`R5|${cid}`)) continue
        out.push({ rule: 'R5-transcribe', message: `explanation 与节正文逐字重复（转抄嫌疑）：${sectionFile.get(sid)}`, ref: cid })
        break
      }
    }
  }
  return out
}

import type { Entity, RelationEdge } from './schema/types.js'

/**
 * dist/coverage.json 的计算逻辑（纯函数）。
 *
 * 只回答「哪里不完整」，不产生任何新真源：所有字段都能由 graph/ + chapter-standards +
 * curriculum-standards 重算，因此本模块不读文件、不读时间、不读环境。
 *
 * 两个口径必须写死在类型上，防止被误读：
 * - standards.granularity 恒为 'theme'：课标条目只到主题级，不是条款级覆盖
 * - textbooks.byEdition 描述「该教材的章节挂的是哪一版课标」，不是教材自身版次
 *   （教材版次见 state/textbook-editions.tsv，两者不可混为一谈）
 */

export type NotReferencedKind = 'superseded' | 'no-chapter'

export interface UnusedStandard {
  id: string
  subject: string
  edition: string
  theme: string
  kind: NotReferencedKind
}

export interface EditionStat {
  entries: number
  referenced: number
  chapters: number
  textbooks: number
}

export interface CoverageReport {
  standards: {
    granularity: 'theme'
    entries: number
    referenced: number
    unused: UnusedStandard[]
    conceptsWithStandards: number
    byEdition: Record<string, EditionStat>
  }
  textbooks: {
    total: number
    byEdition: Record<string, number>
    byGrade: Record<string, number>
  }
  prerequisite: {
    total: number
    byStrength: Record<string, number>
    byReviewed: Record<string, number>
    crossBook: number
    withReason: number
  }
  concepts: {
    total: number
    withType: number
    withMasteryCriteria: number
    withMisconceptions: number
    orphan: number
  }
  edges: {
    byType: Record<string, number>
    duplicateCoveredByPairs: number
  }
}

export interface CoverageMaps {
  sectionChapter: Map<string, string>
  sectionTextbook: Map<string, string>
  chapterTextbook: Map<string, string>
  conceptSections: Map<string, string[]>
  conceptChapters: Map<string, string[]>
}

export interface CoverageInput {
  entities: Entity[]
  /** 已补默认 strength 的边（与 dist 同源） */
  edges: RelationEdge[]
  chapterMap: Map<string, string[]>
  standardsRegistry: Map<string, { subject: string; edition: string; theme: string }>
  maps: CoverageMaps
}

function sortedRecord(m: Map<string, number>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of [...m.keys()].sort()) out[k] = m.get(k)!
  return out
}

function bump(m: Map<string, number>, k: string): void {
  m.set(k, (m.get(k) ?? 0) + 1)
}

/** 概念 → 它所属教材集合（节级 + 章级 covered_by 都算） */
function textbooksOfConcept(cid: string, maps: CoverageMaps): Set<string> {
  const books = new Set<string>()
  for (const secId of maps.conceptSections.get(cid) ?? []) {
    const tb = maps.sectionTextbook.get(secId)
    if (tb) books.add(tb)
  }
  for (const chId of maps.conceptChapters.get(cid) ?? []) {
    const tb = maps.chapterTextbook.get(chId)
    if (tb) books.add(tb)
  }
  return books
}

export function computeCoverage(input: CoverageInput): CoverageReport {
  const { entities, edges, chapterMap, standardsRegistry, maps } = input

  // ── 概念 ─────────────────────────────────────────────
  const concepts = entities.filter(e => e.type === 'Concept') as Array<Record<string, unknown>>
  let withType = 0
  let withMasteryCriteria = 0
  let withMisconceptions = 0
  for (const c of concepts) {
    if (typeof c.conceptType === 'string' && c.conceptType) withType++
    if (Array.isArray(c.masteryCriteria) && c.masteryCriteria.length) withMasteryCriteria++
    if (Array.isArray(c.misconceptions) && c.misconceptions.length) withMisconceptions++
  }

  // 孤儿口径 = 无 covered_by（与台账「孤儿概念」同义，不是「无任何边」）
  const coveredFrom = new Set<string>()
  for (const e of edges) if (e.type === 'covered_by') coveredFrom.add(e.from)
  const orphan = concepts.filter(c => !coveredFrom.has(String(c.id))).length

  // 概念课标覆盖：与 build.ts 的派生口径一致（covered_by → 节/章 → chapter-standards）
  let conceptsWithStandards = 0
  for (const c of concepts) {
    const cid = String(c.id)
    const stds = new Set<string>()
    for (const secId of maps.conceptSections.get(cid) ?? []) {
      const chId = maps.sectionChapter.get(secId)
      if (!chId) continue
      for (const s of chapterMap.get(chId) ?? []) stds.add(s)
    }
    for (const chId of maps.conceptChapters.get(cid) ?? []) {
      for (const s of chapterMap.get(chId) ?? []) stds.add(s)
    }
    if (stds.size) conceptsWithStandards++
  }

  // ── 课标 ─────────────────────────────────────────────
  const stdChapterCount = new Map<string, number>()
  for (const ids of chapterMap.values()) {
    for (const id of ids) bump(stdChapterCount, id)
  }

  const editionEntries = new Map<string, number>()
  const editionReferenced = new Map<string, number>()
  const editionChapters = new Map<string, Set<string>>()
  const editionTextbooks = new Map<string, Set<string>>()
  const unused: UnusedStandard[] = []

  for (const [id, meta] of standardsRegistry) {
    bump(editionEntries, meta.edition)
    const used = stdChapterCount.has(id)
    if (used) bump(editionReferenced, meta.edition)
    else unused.push({ id, subject: meta.subject, edition: meta.edition, theme: meta.theme, kind: meta.edition === '2011版' ? 'superseded' : 'no-chapter' })
  }
  // 按版本统计覆盖的章与教材（一张章挂多条同版条目只算一次）
  for (const [chapterId, ids] of chapterMap) {
    const editions = new Set<string>()
    for (const id of ids) {
      const meta = standardsRegistry.get(id)
      if (meta) editions.add(meta.edition)
    }
    if (!editions.size) continue
    const tb = maps.chapterTextbook.get(chapterId)
    for (const ed of editions) {
      if (!editionChapters.has(ed)) editionChapters.set(ed, new Set())
      editionChapters.get(ed)!.add(chapterId)
      if (tb) {
        if (!editionTextbooks.has(ed)) editionTextbooks.set(ed, new Set())
        editionTextbooks.get(ed)!.add(tb)
      }
    }
  }

  const byEdition: Record<string, EditionStat> = {}
  for (const ed of [...editionEntries.keys()].sort()) {
    byEdition[ed] = {
      entries: editionEntries.get(ed) ?? 0,
      referenced: editionReferenced.get(ed) ?? 0,
      chapters: editionChapters.get(ed)?.size ?? 0,
      textbooks: editionTextbooks.get(ed)?.size ?? 0,
    }
  }

  const referencedIds = new Set<string>()
  for (const ids of chapterMap.values()) for (const id of ids) if (standardsRegistry.has(id)) referencedIds.add(id)

  // ── 教材 ─────────────────────────────────────────────
  const textbooks = entities.filter(e => e.type === 'Textbook') as Array<Record<string, unknown>>
  const gradeCount = new Map<string, number>()
  for (const t of textbooks) bump(gradeCount, String(t.grade ?? 'unknown'))
  const tbByEdition = new Map<string, number>()
  for (const [ed, books] of editionTextbooks) tbByEdition.set(ed, books.size)

  // ── 先修边 ───────────────────────────────────────────
  const byStrength = new Map<string, number>()
  const byReviewed = new Map<string, number>()
  let prereqTotal = 0
  let crossBook = 0
  let withReason = 0
  for (const e of edges) {
    if (e.type !== 'prerequisite') continue
    prereqTotal++
    bump(byStrength, e.strength ?? 'hard')
    bump(byReviewed, e.reviewed ?? 'none')
    if (typeof e.reason === 'string' && e.reason.trim()) withReason++
    // 跨书口径：存在一对 (from 所在书, to 所在书) 不相等。两端任一侧无教材归属则不计。
    const fromBooks = textbooksOfConcept(e.from, maps)
    const toBooks = textbooksOfConcept(e.to, maps)
    if (!fromBooks.size || !toBooks.size) continue
    for (const a of fromBooks) {
      let differs = false
      for (const b of toBooks) if (a !== b) differs = true
      if (differs) {
        crossBook++
        break
      }
    }
  }

  // ── 边 ───────────────────────────────────────────────
  const byType = new Map<string, number>()
  const coveredPairs = new Map<string, number>()
  for (const e of edges) {
    bump(byType, e.type)
    if (e.type === 'covered_by') bump(coveredPairs, `${e.from}→${e.to}`)
  }
  let duplicateCoveredByPairs = 0
  for (const n of coveredPairs.values()) if (n > 1) duplicateCoveredByPairs++

  return {
    standards: {
      granularity: 'theme',
      entries: standardsRegistry.size,
      referenced: referencedIds.size,
      unused: unused.sort((a, b) => a.id.localeCompare(b.id)),
      conceptsWithStandards,
      byEdition,
    },
    textbooks: {
      total: textbooks.length,
      byEdition: sortedRecord(tbByEdition),
      byGrade: sortedRecord(gradeCount),
    },
    prerequisite: {
      total: prereqTotal,
      byStrength: sortedRecord(byStrength),
      byReviewed: sortedRecord(byReviewed),
      crossBook,
      withReason,
    },
    concepts: {
      total: concepts.length,
      withType,
      withMasteryCriteria,
      withMisconceptions,
      orphan,
    },
    edges: {
      byType: sortedRecord(byType),
      duplicateCoveredByPairs,
    },
  }
}

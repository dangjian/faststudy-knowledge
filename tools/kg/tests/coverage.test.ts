import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeCoverage } from '../src/coverage.js'
import type { Entity, RelationEdge } from '../src/schema/types.js'

function mapsOf(nodes: Entity[], edges: RelationEdge[]) {
  const sectionChapter = new Map<string, string>()
  const sectionTextbook = new Map<string, string>()
  const chapterTextbook = new Map<string, string>()
  for (const n of nodes) {
    if (n.type === 'Section') {
      sectionChapter.set(n.id, (n as { chapterId: string }).chapterId)
      sectionTextbook.set(n.id, (n as { textbookId: string }).textbookId)
    }
    if (n.type === 'Chapter') chapterTextbook.set(n.id, (n as { textbookId: string }).textbookId)
  }
  const conceptSections = new Map<string, string[]>()
  const conceptChapters = new Map<string, string[]>()
  for (const e of edges) {
    if (e.type !== 'covered_by') continue
    if (sectionChapter.has(e.to)) {
      const arr = conceptSections.get(e.from) ?? []
      arr.push(e.to)
      conceptSections.set(e.from, arr)
    } else if (chapterTextbook.has(e.to)) {
      const arr = conceptChapters.get(e.from) ?? []
      arr.push(e.to)
      conceptChapters.set(e.from, arr)
    }
  }
  return { sectionChapter, sectionTextbook, chapterTextbook, conceptSections, conceptChapters }
}

// 一本书 / 一章 / 一节 / 三个概念（C 无 covered_by，用来看孤儿口径）
const nodes = [
  { id: 'Textbook:1', type: 'Textbook', title: '数学九上', grade: '9' },
  { id: 'Chapter:1', type: 'Chapter', title: '第一章', textbookId: 'Textbook:1' },
  { id: 'Section:1', type: 'Section', title: '1.1', chapterId: 'Chapter:1', textbookId: 'Textbook:1' },
  { id: 'Concept:A', type: 'Concept', title: 'A', conceptType: '概念型' },
  { id: 'Concept:B', type: 'Concept', title: 'B' },
  { id: 'Concept:C', type: 'Concept', title: 'C' },
] as Entity[]

const edges = [
  { type: 'covered_by', from: 'Concept:A', to: 'Section:1' },
  { type: 'covered_by', from: 'Concept:B', to: 'Section:1' },
  { type: 'prerequisite', from: 'Concept:A', to: 'Concept:B', strength: 'hard', reviewed: 'audited' },
] as RelationEdge[]

const chapterMap = new Map([['Chapter:1', ['std-x']]])
const standardsRegistry = new Map([
  ['std-x', { subject: '数学', edition: '2022版', theme: '数与代数' }],
  ['std-old', { subject: '地理', edition: '2011版', theme: '地球与地图' }],
])

test('coverage：条目/引用/零引用分档与 byEdition', () => {
  const r = computeCoverage({
    entities: nodes,
    edges,
    chapterMap,
    standardsRegistry,
    maps: mapsOf(nodes, edges),
  })

  assert.equal(r.standards.entries, 2)
  assert.equal(r.standards.referenced, 1)
  assert.deepEqual(r.standards.unused, [
    { id: 'std-old', subject: '地理', edition: '2011版', theme: '地球与地图', kind: 'superseded' },
  ])
  assert.equal(r.standards.granularity, 'theme')
  assert.equal(r.standards.conceptsWithStandards, 2)
  assert.deepEqual(r.standards.byEdition, {
    '2011版': { entries: 1, referenced: 0, chapters: 0, textbooks: 0 },
    '2022版': { entries: 1, referenced: 1, chapters: 1, textbooks: 1 },
  })
})

test('coverage：教材按章挂载的课标版本归属', () => {
  const r = computeCoverage({
    entities: nodes,
    edges,
    chapterMap,
    standardsRegistry,
    maps: mapsOf(nodes, edges),
  })
  assert.equal(r.textbooks.total, 1)
  assert.deepEqual(r.textbooks.byEdition, { '2022版': 1 })
  assert.deepEqual(r.textbooks.byGrade, { '9': 1 })
})

test('coverage：概念字段覆盖率与孤儿口径（无 covered_by 即孤儿）', () => {
  const r = computeCoverage({
    entities: nodes,
    edges,
    chapterMap,
    standardsRegistry,
    maps: mapsOf(nodes, edges),
  })
  assert.equal(r.concepts.total, 3)
  assert.equal(r.concepts.withType, 1)
  assert.equal(r.concepts.withMasteryCriteria, 0)
  assert.equal(r.concepts.orphan, 1) // Concept:C
})

test('coverage：先修边按强度/档位统计，无 reason 时 withReason=0', () => {
  const r = computeCoverage({
    entities: nodes,
    edges,
    chapterMap,
    standardsRegistry,
    maps: mapsOf(nodes, edges),
  })
  assert.equal(r.prerequisite.total, 1)
  assert.deepEqual(r.prerequisite.byStrength, { hard: 1 })
  assert.deepEqual(r.prerequisite.byReviewed, { audited: 1 })
  assert.equal(r.prerequisite.crossBook, 0)
  assert.equal(r.prerequisite.withReason, 0)
})

test('coverage：跨书先修边与重复 covered_by 计数', () => {
  const twoBooks = [
    { id: 'Textbook:1', type: 'Textbook', title: '书1', grade: '7' },
    { id: 'Textbook:2', type: 'Textbook', title: '书2', grade: '8' },
    { id: 'Chapter:1', type: 'Chapter', title: 'C1', textbookId: 'Textbook:1' },
    { id: 'Chapter:2', type: 'Chapter', title: 'C2', textbookId: 'Textbook:2' },
    { id: 'Section:1', type: 'Section', title: 'S1', chapterId: 'Chapter:1', textbookId: 'Textbook:1' },
    { id: 'Section:2', type: 'Section', title: 'S2', chapterId: 'Chapter:2', textbookId: 'Textbook:2' },
    { id: 'Concept:A', type: 'Concept', title: 'A' },
    { id: 'Concept:B', type: 'Concept', title: 'B' },
  ] as Entity[]
  const e = [
    { type: 'covered_by', from: 'Concept:A', to: 'Section:1' },
    { type: 'covered_by', from: 'Concept:B', to: 'Section:2' },
    // 重复边：同 (from,to) 出现两次
    { type: 'covered_by', from: 'Concept:B', to: 'Section:2' },
    { type: 'prerequisite', from: 'Concept:A', to: 'Concept:B', strength: 'soft', reason: '需要先会 A 的运算法则' },
  ] as RelationEdge[]

  const r = computeCoverage({
    entities: twoBooks,
    edges: e,
    chapterMap: new Map([['Chapter:1', ['std-x']], ['Chapter:2', ['std-y']]]),
    standardsRegistry: new Map([
      ['std-x', { subject: '数学', edition: '2011版', theme: '数与代数' }],
      ['std-y', { subject: '数学', edition: '2022版', theme: '图形与几何' }],
    ]),
    maps: mapsOf(twoBooks, e),
  })

  assert.equal(r.prerequisite.crossBook, 1)
  assert.equal(r.prerequisite.withReason, 1)
  assert.equal(r.edges.duplicateCoveredByPairs, 1)
  assert.deepEqual(r.textbooks.byEdition, { '2011版': 1, '2022版': 1 })
})

test('coverage：同一输入两次计算结果逐字段一致（可复现）', () => {
  const input = { entities: nodes, edges, chapterMap, standardsRegistry, maps: mapsOf(nodes, edges) }
  assert.deepEqual(computeCoverage(input), computeCoverage(input))
})

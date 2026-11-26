// kg:audit 规则库测试：tinyGraph 确定性单测 + 真实图谱金丝雀（Task 7 追加）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { r1ZeroInstanceTypes, r2Islands, r3Consumption, r4Snapshots, r5Transcription } from '../src/audit_rules.js'
import type { AuditInput } from '../src/audit_rules.js'
import { loadGraph } from '../src/load.js'
import type { LoadedGraph } from '../src/load.js'

/** 最小确定性图谱：c1↔c2 互连且无 covered_by（孤岛簇）；c3 有 covered_by（正常） */
function tinyGraph(): LoadedGraph {
  return {
    ontology: {
      entity_types: { Concept: { layer: 'learning', storage: 'graph', properties: [] } },
      relation_types: ['related', 'covered_by'],
      relation_endpoints: {},
      relation_semantics: {},
    },
    entities: [
      { id: 'c1', type: 'Concept', subject: '数学', title: '甲' },
      { id: 'c2', type: 'Concept', subject: '数学', title: '乙' },
      { id: 'c3', type: 'Concept', subject: '数学', title: '丙' },
      { id: 'X-C1-S1', type: 'Section', title: '节', sourceRef: 'content/x/chapters/C1/sections/S1.md' },
    ],
    relations: [
      { type: 'related', from: 'c1', to: 'c2' },
      { type: 'covered_by', from: 'c3', to: 'X-C1-S1' },
    ],
    entityFiles: new Map(),
    rootDir: '',
  } as unknown as LoadedGraph
}

const base = (over: Partial<AuditInput> = {}): AuditInput => ({
  g: tinyGraph(),
  sectionBodies: new Map(),
  corpusText: 'Concept Section covered_by',
  exempt: new Set(),
  ...over,
})

test('R1 零实例类型：本体注册但无实例', () => {
  const input = base()
  ;(input.g.ontology.entity_types as Record<string, unknown>).Alien = { layer: 'x', storage: 'graph', properties: [] }
  const out = r1ZeroInstanceTypes(input)
  assert.ok(out.some(f => f.ref === 'Alien'))
})

test('R1 豁免生效', () => {
  const input = base({ exempt: new Set(['R1|Alien']) })
  ;(input.g.ontology.entity_types as Record<string, unknown>).Alien = { layer: 'x', storage: 'graph', properties: [] }
  assert.deepEqual(r1ZeroInstanceTypes(input), [])
})

test('R2 孤岛簇：≥2 概念互连且整簇无 covered_by', () => {
  const out = r2Islands(base())
  assert.equal(out.length, 1)
  assert.equal(out[0]!.ref, 'c1,c2')
})

test('R2 非孤岛：簇内有任一 covered_by 即内容可达', () => {
  const input = base()
  input.g.relations.push({ type: 'covered_by', from: 'c1', to: 'X-C1-S1' })
  assert.deepEqual(r2Islands(input), [])
})

test('R2 单点零边概念不报（归 rule 7）', () => {
  const input = base()
  input.g.relations = input.g.relations.filter(r => !(r.type === 'related'))
  assert.deepEqual(r2Islands(input), [])
})

test('R3 类型零消费：语料零命中', () => {
  const out = r3Consumption(base({ corpusText: '无关文本' }))
  assert.ok(out.some(f => f.ref === 'Concept'))
})

test('R3 有消费方不报', () => {
  const out = r3Consumption(base({ corpusText: '代码里有 new Query(Concept)' }))
  assert.deepEqual(out, [])
})

test('R4 统计快照嫌疑：抓统计口径放过数学常数', () => {
  const g = tinyGraph()
  ;(g.entities[0] as { explanation?: string }).explanation = '本主题覆盖率约 95%，截至 2024 年统计'
  ;(g.entities[1] as { explanation?: string }).explanation = '三角形内角和为 180°'
  const out = r4Snapshots(base({ g }))
  assert.ok(out.some(f => f.ref === 'c1'))
  assert.ok(!out.some(f => f.ref === 'c2'))
})

test('R5 转抄嫌疑：explanation 逐字出现在 covered 节正文', () => {
  const g = tinyGraph()
  ;(g.entities[0] as { explanation?: string }).explanation = '甲乙丙丁戊己庚辛壬癸子丑'
  const input = base({
    g,
    sectionBodies: new Map([['content/x/chapters/C1/sections/S1.md', '节正文……甲乙丙丁戊己庚辛壬癸子丑……']]),
  })
  input.g.relations.push({ type: 'covered_by', from: 'c1', to: 'X-C1-S1' })
  const out = r5Transcription(input)
  assert.ok(out.some(f => f.ref === 'c1'))
})

test('R5 短于 12 字（归一化后）不报', () => {
  const g = tinyGraph()
  ;(g.entities[0] as { explanation?: string }).explanation = '甲乙丙丁'
  const input = base({ g, sectionBodies: new Map([['content/x/chapters/C1/sections/S1.md', '甲乙丙丁在正文里']]) })
  input.g.relations.push({ type: 'covered_by', from: 'c1', to: 'X-C1-S1' })
  assert.deepEqual(r5Transcription(input), [])
})

test('真实图谱金丝雀：全类型有实例（Figure/ExamModel 退役后零复活）', () => {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
  const input = base({ g: loadGraph(repoRoot) })
  assert.deepEqual(r1ZeroInstanceTypes(input).map(f => f.ref), [])
})

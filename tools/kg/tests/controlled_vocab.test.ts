// 受控词表门禁：subject/grade/term 只收词表内值（表外值修数据，不给 enum 加别名兜底，决策纪律 2026-10-03）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ConceptSchema, TextbookSchema } from '../src/schema/entities.js'

test('subject 受控词表：表外值拒绝', () => {
  const bad = ConceptSchema.safeParse({ id: 'c', type: 'Concept', subject: 'english', title: 'x' })
  assert.equal(bad.success, false)
  const good = ConceptSchema.safeParse({ id: 'c', type: 'Concept', subject: '英语', title: 'x' })
  assert.equal(good.success, true)
})

test('grade/term 受控词表（term 0=全一册）', () => {
  const tb = (grade: string, term: string): unknown => ({
    id: 'B', type: 'Textbook', title: 't', grade, term, subject: '数学', publisher: 'p', totalPages: 1, origin: 'textbook',
  })
  assert.equal(TextbookSchema.safeParse(tb('8', '1')).success, true)
  assert.equal(TextbookSchema.safeParse(tb('九年级', '上册')).success, false)
  assert.equal(TextbookSchema.safeParse(tb('9', '0')).success, true)
})

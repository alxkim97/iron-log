import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyBlobOp } from '../src/blobs.js'

test('mapSet adds one note without dropping notes another device added', () => {
  // Phone queued note a; meanwhile the desktop saved note b to the cloud.
  const cloud = { goalWeight: 80, claudeNotes: { b: { at: '2026-12-27T10:00:00Z', text: 'from desktop' } } }
  const out = applyBlobOp('iron_prefs', cloud, { type: 'mapSet', key: 'claudeNotes', id: 'a', value: { at: '2026-12-27T11:00:00Z', text: 'from phone' } })
  assert.deepEqual(Object.keys(out.claudeNotes).sort(), ['a', 'b'])
  assert.equal(out.goalWeight, 80)
  assert.equal(cloud.claudeNotes.a, undefined) // input untouched
})

test('mapSet with null removes the entry; works on an empty blob', () => {
  const start = applyBlobOp('iron_prefs', null, { type: 'mapSet', key: 'claudeNotes', id: 'a', value: { text: 'x' } })
  assert.deepEqual(start, { claudeNotes: { a: { text: 'x' } } })
  const out = applyBlobOp('iron_prefs', start, { type: 'mapSet', key: 'claudeNotes', id: 'a', value: null })
  assert.deepEqual(out.claudeNotes, {})
})

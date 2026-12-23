import test from 'node:test'
import assert from 'node:assert/strict'
import { addStep, listSteps, moveStep, moveTo, nextId, removeButton, removeStep, setNext } from './botSteps.js'

const e = (source, target, sourceHandle = null) => ({ id: source + target, source, target, sourceHandle })
const N = (id, type, data = {}) => ({ id, type, data })
// start > a > b > menu; menu button 0 > c > hand, button 1 = own reply, button 2 > hand; k1, k2 = keywords (k1 has an old unused line from menu)
const F = {
  nodes: [N('start', 'start'), N('a', 'message'), N('b', 'message'), N('menu', 'buttons', { buttons: [{ label: 'Rates' }, { label: 'Hi' }, { label: 'Call' }] }), N('c', 'message'), N('hand', 'handoff'), N('k1', 'keyword'), N('k2', 'keyword')],
  edges: [e('start', 'a'), e('a', 'b'), e('b', 'menu'), e('menu', 'k1'), e('menu', 'c', 'btn_0'), e('c', 'hand'), e('menu', 'hand', 'btn_2')],
}
const ids = f => listSteps(f).map(x => x.node.id).join(' ')

test('steps are listed in the order the live bot walks them', () => {
  assert.equal(ids(F), 'a b menu c hand k1 k2')
  assert.equal(listSteps(F)[3].note, 'when "Rates" is tapped')
  assert.equal(ids({ nodes: [N('start', 'start'), N('a', 'message'), N('b', 'message')], edges: [e('start', 'a'), e('a', 'b'), e('b', 'a')] }), 'a b')
})
test('moving keeps every path whole', () => {
  const m = moveStep(F, 'a', 1)
  assert.equal(ids(m), 'b a menu c hand k1 k2')
  assert.equal(m.edges.length, F.edges.length)
  assert.equal(moveStep(F, 'b', 1), null)      // nothing runs after Buttons
  assert.equal(moveStep(F, 'c', 1), null)      // Handoff ends the path
  assert.equal(moveStep(F, 'a', -1), null)
  assert.equal(ids(moveStep(F, 'k2', -1)), 'a b menu c hand k2 k1')
  assert.equal(moveTo(F, 'menu', 0), F)
  assert.equal(ids(moveTo(F, 'b', 0)), 'b a menu c hand k1 k2')
  const shared = { ...F, edges: [...F.edges, e('menu', 'b', 'btn_1')] }
  assert.equal(moveStep(shared, 'a', 1), null) // a button also leads to b, so swapping would change that button
})
test('add, delete and button changes keep the links right', () => {
  assert.equal(nextId(addStep(F, N('x', 'message')).edges, 'menu', 'btn_1'), null)
  assert.equal(ids(addStep({ nodes: [N('start', 'start')], edges: [] }, N('x', 'message'))), 'x')
  assert.equal(addStep({ nodes: [N('start', 'start')], edges: [] }, N('x', 'keyword')).edges.length, 0)
  assert.equal(ids(removeStep(F, 'a')), 'b menu c hand k1 k2')
  assert.equal(removeStep(F, 'hand').edges.some(x => x.target === 'hand'), false)
  const r = removeButton(F, 'menu', 1)
  assert.equal(nextId(r.edges, 'menu', 'btn_1'), 'hand'); assert.equal(nextId(r.edges, 'menu', 'btn_2'), null)
  assert.equal(nextId(removeButton(F, 'menu', 0).edges, 'menu', 'btn_0'), null)
  assert.equal(nextId(setNext(F.edges, 'c', null, null), 'c'), null)
})

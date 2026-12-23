// The chatbot graph (campaign_bot_flows.draft_flow) shown and edited as a list of steps.
// Follows the live bot's own walk (api/wa/webhook.js runFlow): a step goes on by its FIRST edge, Buttons waits and
// goes on by its btn_<i> edges, Handoff ends, and a Keyword step can start at any time (first match in nodes order).
const btn = (h) => /^btn_\d+$/.test(h || '')
export const isEnd = (n) => n.type === 'buttons' || n.type === 'handoff' || (n.type === 'action' && n.data?.kind === 'handoff')
const same = (e, id, h) => e.source === id && (h == null || (e.sourceHandle || null) === h)
export const nextId = (edges, id, h = null) => edges.find(e => same(e, id, h))?.target || null

// Edges the live bot can really use to reach a step.
const into = ({ nodes, edges }, id) => edges.filter(e => {
  const s = nodes.find(n => n.id === e.source)
  if (!s || e.target !== id) return false
  if (s.type === 'buttons') return btn(e.sourceHandle) && +e.sourceHandle.slice(4) < (s.data?.buttons || []).length
  return !isEnd(s) && edges.find(x => x.source === s.id) === e
})

// Steps in the order a customer meets them: main path, each button's path, keywords, then steps nothing leads to.
export function listSteps({ nodes, edges }) {
  const by = Object.fromEntries(nodes.map(n => [n.id, n])), seen = new Set(), out = []
  const walk = (id, note) => {
    let n = by[id]
    while (n && n.type !== 'start' && !seen.has(n.id)) {
      seen.add(n.id); out.push({ node: n, note }); note = ''
      if (n.type === 'buttons') { (n.data?.buttons || []).forEach((b, i) => walk(nextId(edges, n.id, 'btn_' + i), `when "${b.label || 'Button ' + (i + 1)}" is tapped`)); return }
      if (isEnd(n)) return
      n = by[nextId(edges, n.id)]
    }
  }
  const start = nodes.find(n => n.type === 'start')
  if (start) walk(nextId(edges, start.id), '')
  nodes.filter(n => n.type === 'keyword').forEach(n => walk(n.id, 'any time these words come'))
  nodes.forEach(n => walk(n.id, 'nothing leads here yet'))
  return out
}

export function setNext(edges, id, h, target) {
  if (!target) return edges.filter(e => !same(e, id, h))
  const i = edges.findIndex(e => same(e, id, h)), e = { id: `e_${id}_${h || 'next'}_${target}`, source: id, sourceHandle: h, target }
  return i < 0 ? [...edges, e] : edges.map((x, j) => (j === i ? e : x))
}

// One place up (-1) or down (1). Null when the move would change what another path does, or leave a step after an end.
export function moveStep(flow, id, d) {
  const L = listSteps(flow).map(x => x.node), i = L.findIndex(n => n.id === id), a = L[Math.min(i, i + d)], b = L[Math.max(i, i + d)]
  if (i < 0 || !a || !b) return null
  const { nodes, edges } = flow
  if (a.type === 'keyword' && b.type === 'keyword' && !into(flow, a.id).length && !into(flow, b.id).length) {
    return { nodes: nodes.map(n => (n.id === a.id ? b : n.id === b.id ? a : n)), edges }
  }
  const after = nextId(edges, b.id)
  if (isEnd(a) || isEnd(b) || nextId(edges, a.id) !== b.id || after === a.id || into(flow, b.id).length !== 1) return null
  const e = edges.map(x => (x.target === a.id ? { ...x, target: b.id } : x))
  return { nodes, edges: setNext(setNext(e, a.id, null, after), b.id, null, a.id) }
}

// Drag: as far towards that row as the rules allow. Same flow back = nothing moved.
export function moveTo(flow, id, to) {
  for (let n = 0; n < 50; n++) {
    const i = listSteps(flow).findIndex(x => x.node.id === id)
    const next = i < 0 || i === to ? null : moveStep(flow, id, i < to ? 1 : -1)
    if (!next) break
    flow = next
  }
  return flow
}

// A new step joins the end of the main path. A Keyword works on its own; after Buttons or Handoff the owner picks who leads to it.
export function addStep({ nodes, edges }, node) {
  let cur = nodes.find(n => n.type === 'start'), hops = 0
  while (cur && !isEnd(cur) && hops++ < 50) { const n = nodes.find(x => x.id === nextId(edges, cur.id)); if (!n) break; cur = n }
  const join = node.type !== 'keyword' && cur && !isEnd(cur) && !nextId(edges, cur.id)
  return { nodes: [...nodes, node], edges: join ? setNext(edges, cur.id, null, node.id) : edges }
}

// Whoever led to the deleted step now leads to the one after it.
export function removeStep({ nodes, edges }, id) {
  const n = nodes.find(x => x.id === id), after = n && !isEnd(n) ? nextId(edges, id) : null
  return {
    nodes: nodes.filter(x => x.id !== id),
    edges: edges.filter(e => e.source !== id).map(e => (e.target === id && after && after !== e.source ? { ...e, target: after } : e)).filter(e => e.target !== id),
  }
}

// Buttons are linked by their number, so the ones after it move up by one.
export function removeButton({ nodes, edges }, id, i) {
  return {
    nodes: nodes.map(n => (n.id === id ? { ...n, data: { ...n.data, buttons: n.data.buttons.filter((_, j) => j !== i) } } : n)),
    edges: edges.filter(e => !(e.source === id && e.sourceHandle === 'btn_' + i))
      .map(e => (e.source === id && btn(e.sourceHandle) && +e.sourceHandle.slice(4) > i ? { ...e, sourceHandle: 'btn_' + (+e.sourceHandle.slice(4) - 1) } : e)),
  }
}

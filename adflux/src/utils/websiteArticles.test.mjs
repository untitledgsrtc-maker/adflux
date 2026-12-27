import assert from 'node:assert/strict'
import { blocks, inline, readArticle, slugOf } from './websiteArticles.js'
assert.equal(slugOf(' What does Auto hood branding cost? '), 'what-does-auto-hood-branding-cost')
assert.match(slugOf('a '.repeat(100)), /^[a-z0-9]+(-[a-z0-9]+)*$/) // the database refuses any other shape
const full = { title: 'A', summary: 's', body: 'b', author: 'x', photo: '', service: null, slug: 'hack' }
assert.deepEqual(readArticle(full, true).row, { title: 'A', summary: 's', body: 'b', author: 'x', photo: '', service: '' })
assert.ok(readArticle({ title: 'A' }, false).row && readArticle({ title: 'A' }, true).error && readArticle({ title: 'ગુજરાત' }, false).error)
assert.deepEqual(blocks('## H\none\ntwo\n\n- a\n- b').map(b => b.type), ['h2', 'p', 'ul'])
assert.deepEqual(inline('x **b** [w](/auto) [bad](javascript:alert)').map(p => p.bold || p.href || p.text), ['x ', 'b', ' ', '/auto', ' ', '[bad](javascript:alert)'])
console.log('websiteArticles ok')

// Run: node --test src/utils/youtube.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { youtubeId } from './youtube.js'

test('reads_the_usual_youtube_links', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'youtube.com/shorts/dQw4w9WgXcQ',
    'https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ?t=5'])
    assert.equal(youtubeId(u), 'dQw4w9WgXcQ', u)
})
test('other_links_are_not_youtube', () => {
  for (const u of ['https://www.youtube.com/channel/UCloyTNHytskr0vssWMzuPyA', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/short', '', null])
    assert.equal(youtubeId(u), null, String(u))
})

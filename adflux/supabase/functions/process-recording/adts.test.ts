import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAdts, adtsToM4a } from './adts.ts'

// one ADTS frame: AAC LC, 44.1 kHz, stereo, 7-byte header + 5 payload bytes
function frame(payload: number[]): number[] {
  const len = 7 + payload.length
  return [0xff, 0xf1, 0x50, 0x80 | ((len >> 11) & 3), (len >> 3) & 0xff, ((len & 7) << 5) | 0x1f, 0xfc, ...payload]
}

test('splits ADTS into raw frames and reads the format', () => {
  const b = new Uint8Array([...frame([1, 2, 3, 4, 5]), ...frame([6, 7, 8])])
  const a = parseAdts(b)!
  assert.equal(a.frames.length, 2)
  assert.deepEqual([...a.frames[1]], [6, 7, 8])
  assert.equal(a.sampleRate, 44100); assert.equal(a.channels, 2); assert.equal(a.objectType, 2)
})

test('not ADTS gives null', () => {
  assert.equal(parseAdts(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0])), null)
  assert.equal(adtsToM4a(new Uint8Array([1, 2, 3])), null)
})

test('m4a has ftyp, moov, mdat in order and the chunk offset points at the audio', () => {
  const b = new Uint8Array([...frame([1, 2, 3, 4, 5]), ...frame([6, 7, 8])])
  const m = adtsToM4a(b)!
  const txt = new TextDecoder('latin1').decode(m)
  assert.equal(txt.slice(4, 8), 'ftyp')
  const mdat = txt.indexOf('mdat')
  assert.ok(txt.indexOf('moov') < mdat)
  const st = txt.indexOf('stco') + 12
  const off = (m[st] << 24) | (m[st + 1] << 16) | (m[st + 2] << 8) | m[st + 3]
  assert.equal(off, mdat + 4)
  assert.deepEqual([...m.slice(off, off + 8)], [1, 2, 3, 4, 5, 6, 7, 8])
})

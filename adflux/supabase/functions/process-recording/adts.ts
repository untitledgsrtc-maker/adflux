// Phase 758.1 - repack raw AAC (ADTS, the ".aac" files some phones such as AI+ save) into an
// .m4a file. The transcription service refuses raw ADTS but accepts the same audio inside an
// MP4 box. Nothing is re-encoded: the AAC frames are copied as they are. Pure, no imports.

const SAMPLE_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

function u32(n: number): number[] { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255] }
function u16(n: number): number[] { return [(n >>> 8) & 255, n & 255] }
function str(s: string): number[] { return Array.from(s, (c) => c.charCodeAt(0)) }
function box(type: string, ...parts: (number[] | Uint8Array)[]): Uint8Array {
  const len = 8 + parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(len)
  out.set([...u32(len), ...str(type)], 0)
  let o = 8
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
const full = (type: string, ...parts: (number[] | Uint8Array)[]) => box(type, [0, 0, 0, 0], ...parts)

export type AdtsInfo = { frames: Uint8Array[]; sampleRate: number; channels: number; objectType: number }

/** Splits an ADTS stream into its raw AAC frames. Returns null if it is not ADTS. */
export function parseAdts(b: Uint8Array): AdtsInfo | null {
  const frames: Uint8Array[] = []
  let i = 0, sampleRate = 0, channels = 0, objectType = 0
  while (i + 7 <= b.length) {
    if (b[i] !== 0xff || (b[i + 1] & 0xf0) !== 0xf0) {
      if (frames.length === 0) return null
      break   // trailing junk after real frames: stop
    }
    const noCrc = b[i + 1] & 1
    const hdr = noCrc ? 7 : 9
    const len = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5)
    if (len < hdr || i + len > b.length) break   // cut-off last frame
    if (frames.length === 0) {
      objectType = ((b[i + 2] >> 6) & 3) + 1
      sampleRate = SAMPLE_RATES[(b[i + 2] >> 2) & 15] || 0
      channels = ((b[i + 2] & 1) << 2) | (b[i + 3] >> 6)
      if (!sampleRate) return null
    }
    frames.push(b.subarray(i + hdr, i + len))
    i += len
  }
  return frames.length ? { frames, sampleRate, channels: channels || 2, objectType } : null
}

/** ADTS bytes in, .m4a bytes out (null if the input is not ADTS). */
export function adtsToM4a(b: Uint8Array): Uint8Array | null {
  const a = parseAdts(b)
  if (!a) return null
  const n = a.frames.length, rate = a.sampleRate, dur = n * 1024
  const asc = u16((a.objectType << 11) | (SAMPLE_RATES.indexOf(rate) << 7) | (a.channels << 3))
  const esds = full('esds',
    [0x03, 25, 0, 0, 0,                                       // ES descriptor
     0x04, 17, 0x40, 0x15, 0, 0, 0, ...u32(0), ...u32(0),     // decoder config: AAC audio
     0x05, 2, ...asc,                                         // decoder specific info
     0x06, 1, 0x02])                                          // SL config
  const mp4a = box('mp4a', [0, 0, 0, 0, 0, 0, ...u16(1), 0, 0, 0, 0, 0, 0, 0, 0, ...u16(a.channels), ...u16(16), 0, 0, 0, 0, ...u32(rate << 16 >>> 0)], esds)
  const stsd = full('stsd', u32(1), mp4a)
  const stts = full('stts', u32(1), u32(n), u32(1024))
  const stsc = full('stsc', u32(1), u32(1), u32(n), u32(1))
  const sizes = new Uint8Array(4 * n)
  a.frames.forEach((f, k) => sizes.set(u32(f.length), 4 * k))
  const stsz = full('stsz', u32(0), u32(n), sizes)
  const matrix = [...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)]
  const build = (chunkOffset: number) => {
    const stco = full('stco', u32(1), u32(chunkOffset))
    const stbl = box('stbl', stsd, stts, stsc, stsz, stco)
    const minf = box('minf', full('smhd', [0, 0, 0, 0]), box('dinf', full('dref', u32(1), box('url ', [0, 0, 0, 1]))), stbl)
    const mdia = box('mdia',
      full('mdhd', u32(0), u32(0), u32(rate), u32(dur), u16(0x55c4), u16(0)),
      full('hdlr', u32(0), str('soun'), u32(0), u32(0), u32(0), str('SoundHandler'), [0]),
      minf)
    const tkhd = box('tkhd', [0, 0, 0, 3], u32(0), u32(0), u32(1), u32(0), u32(dur), u32(0), u32(0), u16(0), u16(0), u16(0x100), u16(0), matrix, u32(0), u32(0))
    const mvhd = full('mvhd', u32(0), u32(0), u32(rate), u32(dur), u32(0x10000), u16(0x100), new Array(10).fill(0), matrix, new Array(24).fill(0), u32(2))
    return box('moov', mvhd, box('trak', tkhd, mdia))
  }
  const ftyp = box('ftyp', str('M4A '), u32(0), str('M4A '), str('mp42'), str('isom'))
  const moovSize = build(0).length
  const moov = build(ftyp.length + moovSize + 8)
  const dataLen = a.frames.reduce((s, f) => s + f.length, 0)
  const mdat = new Uint8Array(8 + dataLen)
  mdat.set([...u32(8 + dataLen), ...str('mdat')], 0)
  let o = 8
  for (const f of a.frames) { mdat.set(f, o); o += f.length }
  const out = new Uint8Array(ftyp.length + moov.length + mdat.length)
  out.set(ftyp, 0); out.set(moov, ftyp.length); out.set(mdat, ftyp.length + moov.length)
  return out
}

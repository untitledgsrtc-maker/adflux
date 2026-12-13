// Phase 903: the 11-character video id from any usual YouTube link (watch, youtu.be, shorts, embed, live), else null.
export function youtubeId(url) {
  const m = String(url || '').trim().match(/^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/]|$)/)
  return m ? m[1] : null
}

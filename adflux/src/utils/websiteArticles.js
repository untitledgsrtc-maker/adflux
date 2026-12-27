// Articles of untitledad.in, written on /a/website. The text rules are the same as the website's app/blog/article.js: change both together.
// shortcut: the test address, change to https://untitledad.in when the domain moves.
export const SITE = 'https://untitledad-website.vercel.app'
// Photos and service pages that exist on the website (its app/campaigns.js and app/services.js).
export const PHOTOS = [['auto', 'Auto hood branding'], ['led', 'GSRTC LED screens'], ['hoarding', 'Hoarding'], ['noparking', 'No parking board'], ['shelter', 'Bus shelter'], ['social', 'Digital marketing'], ['mall', 'Mall branding'], ['cinema', 'Cinema advertising'], ['bicycle', 'Bicycle branding']]
export const SERVICES = [['auto', 'Auto hood branding'], ['led', 'GSRTC LED screens'], ['hoarding', 'Hoardings'], ['multiplex', 'Cinema advertising'], ['mall', 'Mall branding'], ['radio', 'Radio advertising'], ['newspaper', 'Newspaper advertising'],
  ['socialmedia', 'Digital marketing'], ['influencer', 'Influencer marketing'], ['bicycle', 'Bicycle branding'], ['printing', 'Printing'], ['designing', 'Designing'], ['branding', 'Branding']]
export const LIMITS = { title: 120, summary: 300, body: 30000, author: 80, photo: 40, service: 40 }

export const slugOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-|-$/g, '')

// { row } to save, or { error } to show.
export function readArticle(from, publish) {
  const row = Object.fromEntries(Object.keys(LIMITS).map(k => [k, (from[k] || '').trim()]))
  if (!slugOf(row.title)) return { error: 'Write a title in English letters.' }
  const missing = publish && [['summary', 'short answer'], ['body', 'article'], ['author', "writer's name"]].find(([k]) => !row[k])
  return missing ? { error: `Add the ${missing[1]} before you publish.` } : { row }
}

// Blank line = new paragraph, "## " = heading, "- " = list, **bold**, [words](address). Nothing else is special, so code never runs.
export function blocks(text) {
  const out = []
  let open = null
  for (const line of text.split('\n').map(l => l.trim())) {
    const [, mark, rest] = line.match(/^(##|-)\s+(.+)$/) ?? []
    if (!line) open = null
    else if (mark === '##') { out.push({ type: 'h2', text: rest }); open = null }
    else if (mark === '-') { if (open?.type !== 'ul') out.push((open = { type: 'ul', items: [] })); open.items.push(rest) }
    else if (open?.type === 'p') open.text += ` ${line}`
    else out.push((open = { type: 'p', text: line }))
  }
  return out
}
export const inline = (text) => text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/).filter(Boolean).map(part => {
  if (/^\*\*[^*]+\*\*$/.test(part)) return { bold: part.slice(2, -2) }
  const [, words, href] = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) ?? []
  return href && /^(https?:\/\/|\/(?![/\\]))/.test(href) ? { words, href } : { text: part }
})

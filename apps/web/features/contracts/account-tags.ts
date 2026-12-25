export function formatAccountTags(tags: string[]) {
  return tags.map((tag) => tag.replace(/[\\,]/g, '\\$&')).join(', ')
}

export function parseAccountTags(value: string) {
  const tags = ['']
  for (let i = 0; i < value.length; i++) {
    if (value[i] === ',') {
      tags.push('')
      continue
    }
    if (value[i] === '\\' && [',', '\\'].includes(value[i + 1])) i++
    tags[tags.length - 1] += value[i]
  }
  return tags.map((tag) => tag.trimStart())
}

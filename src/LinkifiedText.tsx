import type { ReactNode } from 'react'

/**
 * Render pasted web addresses as safe, clickable links without interpreting
 * the surrounding text as HTML.
 */
export default function LinkifiedText({ value }: { value: string }) {
  const urlPattern = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+/gi
  const parts: ReactNode[] = []
  let lastIndex = 0
  let key = 0

  for (const match of value.matchAll(urlPattern)) {
    const rawUrl = match[0]
    const index = match.index ?? 0
    let displayUrl = rawUrl
    while (/[.,،؛:!?؟»"'’\]]$/.test(displayUrl)) displayUrl = displayUrl.slice(0, -1)
    if (!displayUrl) continue

    parts.push(value.slice(lastIndex, index))
    const href = /^www\./i.test(displayUrl) ? `https://${displayUrl}` : displayUrl
    try {
      const parsed = new URL(href)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        parts.push(<a key={key++} href={href} target="_blank" rel="noopener noreferrer">{displayUrl}</a>)
      } else {
        parts.push(displayUrl)
      }
    } catch {
      parts.push(displayUrl)
    }
    lastIndex = index + rawUrl.length
    if (displayUrl.length < rawUrl.length) parts.push(rawUrl.slice(displayUrl.length))
  }

  parts.push(value.slice(lastIndex))
  return <>{parts}</>
}

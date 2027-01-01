import type { RichObject } from '@nemux/shared'
import MarkdownIt, { type Token } from 'markdown-it'
import { h, type VNodeChild } from 'vue'

/** "html: false" turns any markup in a message into plain text. */
const parser = new MarkdownIt({ html: false, linkify: true, breaks: true }).disable(['image'])

const TAGS = new Set([
  'p', 'strong', 'em', 's', 'ul', 'ol', 'li', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
]) // prettier-ignore

/** Returns the URL when it is safe to open, otherwise null. */
export function safeUrl(value: string): string | null {
  try {
    const url = new URL(value, location.origin)
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

export type ObjectRenderer = (key: string, object: RichObject) => VNodeChild

/** Replaces {placeholders} with rich objects; unknown ones stay as the text they are. */
export function renderText(
  text: string,
  objects: Record<string, RichObject>,
  render: ObjectRenderer,
): VNodeChild[] {
  return text.split(/(\{[\w-]+\})/).map((part) => {
    const key = part.startsWith('{') ? part.slice(1, -1) : ''
    return key && Object.hasOwn(objects, key) ? render(key, objects[key]!) : part
  })
}

/**
 * Renders Markdown to virtual nodes. No HTML string is ever built, so message content
 * cannot become markup whatever it contains.
 */
export function renderMarkdown(
  source: string,
  objects: Record<string, RichObject>,
  render: ObjectRenderer,
): VNodeChild[] {
  const build = (tokens: Token[]): VNodeChild[] => {
    const root: VNodeChild[] = []
    const stack: { children: VNodeChild[]; close: (children: VNodeChild[]) => VNodeChild }[] = []
    const add = (node: VNodeChild) => (stack.at(-1)?.children ?? root).push(node)
    for (const token of tokens) {
      if (token.nesting === 1) {
        const href = token.tag === 'a' ? safeUrl(String(token.attrGet('href') ?? '')) : null
        stack.push({
          children: [],
          close: (children) => {
            if (href) return h('a', { href, target: '_blank', rel: 'noopener noreferrer nofollow' }, children)
            if (!TAGS.has(token.tag) || token.hidden) return children
            return h(token.tag, children)
          },
        })
      } else if (token.nesting === -1) {
        const frame = stack.pop()
        if (frame) add(frame.close(frame.children))
      } else if (token.type === 'inline') {
        build(token.children ?? []).forEach((node) => add(node))
      } else if (token.type === 'text') {
        renderText(token.content, objects, render).forEach(add)
      } else if (token.type === 'softbreak' || token.type === 'hardbreak') {
        add(h('br'))
      } else if (token.type === 'code_inline') {
        add(h('code', token.content))
      } else if (token.type === 'fence' || token.type === 'code_block') {
        add(h('pre', [h('code', token.content)]))
      } else if (token.type === 'hr') {
        add(h('hr'))
      } else {
        add(token.content)
      }
    }
    return root
  }
  return build(parser.parse(source, {}))
}

interface Source {
  message: string
  messageParameters: Record<string, RichObject>
  markdown?: boolean
}

/** One line for previews and quotes, without the characters that only format. */
export function previewText(message: Source): string {
  if (!message.markdown) return plainText(message)
  const text = parser
    .parse(message.message, {})
    .flatMap((token) => token.children ?? [token])
    .map((token) =>
      token.type.endsWith('break') ? ' ' : token.nesting === 0 ? token.content : token.block ? ' ' : '',
    )
  return plainText({ ...message, message: text.join('') })
}

/** The text as it was written, with the names of people and files filled in. */
export function plainText(message: Source): string {
  return message.message
    .replace(/\{([\w-]+)\}/g, (match, key: string) => message.messageParameters[key]?.name ?? match)
    .replace(/\s+/g, ' ')
    .trim()
}

import type { RichObject } from '@nemux/shared'
import { defineComponent, h, type PropType, type VNodeChild } from 'vue'
import { renderMarkdown, renderText, safeUrl } from '../lib/markdown'
import { services } from '../lib/services'

const MENTIONS = new Set(['user', 'call', 'guest', 'user-group', 'circle', 'email'])

function renderObject(key: string, object: RichObject): VNodeChild {
  if (MENTIONS.has(object.type)) {
    const own = object.type === 'user' && object.id === services().user.id
    const isMention = key.startsWith('mention')
    return h(
      'span',
      { class: ['mention', { own: own && isMention }] },
      `${isMention ? '@' : ''}${object.name}`,
    )
  }
  const href = object.link ? safeUrl(object.link) : null
  return href
    ? h('a', { href, target: '_blank', rel: 'noopener noreferrer nofollow' }, object.name)
    : h('strong', object.name)
}

export default defineComponent({
  name: 'RichText',
  props: {
    text: { type: String, required: true },
    objects: { type: Object as PropType<Record<string, RichObject>>, default: () => ({}) },
    markdown: { type: Boolean, default: false },
  },
  setup(props) {
    return () =>
      h(
        'div',
        { class: 'rich', dir: 'auto' },
        props.markdown
          ? renderMarkdown(props.text, props.objects, renderObject)
          : renderText(props.text, props.objects, renderObject),
      )
  },
})

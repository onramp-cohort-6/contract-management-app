import type { Fragment, Node } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'

const isList = (node: Node) =>
  node.type.name === 'bulletList' || node.type.name === 'orderedList'

// ProseMirror already requires a paragraph first in each item. Pactly allows
// more paragraphs and one level of sublists, but no other blocks in an item.
function supportedList(list: Node, nested = false): boolean {
  return list.children.every((item) =>
    item.children.every(
      (block) =>
        block.type.name === 'paragraph' ||
        (!nested && isList(block) && supportedList(block, true)),
    ),
  )
}

function supportedLists(content: Fragment) {
  return content.content.every(
    (block) => !isList(block) || supportedList(block),
  )
}

export function agreementStructure(report: (message: string) => void) {
  return new Plugin({
    filterTransaction(transaction) {
      if (!transaction.docChanged || supportedLists(transaction.doc.content))
        return true
      report(
        transaction.getMeta('paste')
          ? pasteError
          : 'Use at most two list levels and keep headings outside lists.',
      )
      return false
    },
    props: {
      handlePaste(_view, event, slice, plain) {
        if (plain) return false
        // The clipboard parser can flatten a heading at the start of an item.
        // Inspect the original markup in an inert template before inserting it.
        const html = event.clipboardData?.getData('text/html')
        if (html) {
          const template = document.createElement('template')
          template.innerHTML = html
          if (
            template.content.querySelector(
              'li :is(h1,h2,h3), :is(h4,h5,h6), li li :is(ol,ul), table, img',
            )
          ) {
            report(pasteError)
            return true
          }
        }
        if (supportedLists(slice.content)) return false
        report(pasteError)
        return true
      },
    },
  })
}

const pasteError =
  'Paste blocked. Use plain text or remove unsupported formatting, keep headings outside lists and limit lists to two levels.'

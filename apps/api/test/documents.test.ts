import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createContractRequestSchema,
  richTextSchema,
  documentText,
  updateContractRequestSchema,
} from '@pactly/contracts'

const text = {
  type: 'text',
  text: 'Payment',
  marks: [{ type: 'bold' }, { type: 'italic' }, { type: 'underline' }],
}
const paragraph = { type: 'paragraph', content: [text] }
const list = {
  type: 'bulletList',
  content: [{ type: 'listItem', content: [paragraph] }],
}
const document = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [text] },
    {
      type: 'paragraph',
      content: [
        text,
        { type: 'hardBreak' },
        { type: 'text', text: 'within 30 days' },
      ],
    },
    {
      type: 'orderedList',
      attrs: { start: 2, type: null },
      content: [{ type: 'listItem', content: [paragraph, list] }],
    },
  ],
}
test('manual documents preserve formatting and derive readable text from the validated tree', () => {
  const content = richTextSchema.parse(document)
  assert.deepEqual(content, document)
  assert.equal(
    documentText(content),
    'Payment\nPayment\nwithin 30 days\n2. Payment\n\u2022 Payment',
  )
  assert.equal(
    updateContractRequestSchema.safeParse({ version: 1, document }).success,
    true,
  )
  assert.equal(
    createContractRequestSchema.safeParse({
      title: 'A',
      counterparty: 'B',
      document,
      contentText: 'forged',
    }).success,
    false,
  )
})
test('marked line breaks accept distinct marks and reject duplicates', () => {
  const withBreak = (marks: typeof text.marks) => ({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [text, { type: 'hardBreak', marks }, text],
      },
    ],
  })
  const valid = withBreak(text.marks)
  assert.deepEqual(richTextSchema.parse(valid), valid)
  assert.equal(
    richTextSchema.safeParse(withBreak([{ type: 'bold' }, { type: 'bold' }]))
      .success,
    false,
  )
})

test('reject unsafe nodes, attributes, unsupported marks, empty documents and excessive nesting', () => {
  const nested = (child: object) => ({
    type: 'bulletList',
    content: [{ type: 'listItem', content: [paragraph, child] }],
  })
  for (const block of [
    { type: 'image', attrs: { src: 'https://example.test' } },
    { type: 'paragraph', attrs: { onclick: 'alert(1)' }, content: [text] },
    { type: 'heading', attrs: { level: 4 }, content: [text] },
    {
      type: 'paragraph',
      content: [
        {
          ...text,
          marks: [{ type: 'link', attrs: { href: 'javascript:bad' } }],
        },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { ...text, marks: [{ type: 'bold', attrs: { style: 'color:red' } }] },
      ],
    },
    { type: 'paragraph', content: [{ type: 'text', text: '  ' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'a\u0000b' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '\ud800' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(60001) }] },
    nested(nested(list)),
  ])
    assert.equal(
      richTextSchema.safeParse({ type: 'doc', content: [block] }).success,
      false,
      block.type,
    )
})

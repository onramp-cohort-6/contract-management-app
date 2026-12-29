'use client'

import { useEffect, useMemo } from 'react'
import {
  EditorContent,
  Extension,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Tooltip } from '@base-ui/react/tooltip'
import {
  Pilcrow,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Undo2,
  Redo2,
  Heading1,
  Heading2,
  Heading3,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { agreementStructure } from '../agreement-structure'

const columnPadding = 'sm:px-[max(40px,calc((100%-780px)/2))]'

const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: false,
    strike: false,
    trailingNode: false,
  }),
]

export function AgreementEditor({
  content,
  onChange,
  onInvalid,
  disabled = false,
  error,
}: {
  content?: JSONContent
  onChange?: (document: JSONContent) => void
  onInvalid?: (message: string) => void
  disabled?: boolean
  error?: string
}) {
  const editable = Boolean(onChange) && !disabled
  const editorExtensions = useMemo(() => {
    if (!onInvalid) return extensions
    return [
      ...extensions,
      Extension.create({
        name: 'agreementStructure',
        addProseMirrorPlugins: () => [agreementStructure(onInvalid)],
      }),
    ]
  }, [onInvalid])
  const editor = useEditor({
    extensions: editorExtensions,
    content,
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        'aria-label': 'Agreement text',
        ...(error && {
          'aria-invalid': 'true',
          'aria-describedby': 'agreement-error',
        }),
        role: onChange ? 'textbox' : 'document',
        ...(onChange ? {} : { tabindex: '0' }),
        ...(onChange && { 'aria-multiline': 'true' }),
        class: [
          'min-h-full w-full px-4 py-6 sm:py-9',
          columnPadding,
          'font-sans text-base leading-6 text-foreground caret-primary outline-none [overflow-wrap:anywhere]',
          '[&_p]:m-0 [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg',
          '[&_:is(h1,h2,h3)]:mt-5 [&_:is(h1,h2,h3)]:mb-2 [&_:is(h1,h2,h3)]:leading-snug [&_:is(h1,h2,h3)]:font-semibold [&_:is(h1,h2,h3)]:tracking-tight [&>:first-child]:mt-0',
          '[&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_li]:pl-1 [&_li::marker]:text-muted-foreground',
        ].join(' '),
      },
    },
    onUpdate: ({ editor }) => onChange?.(editor.getJSON()),
  })
  useEffect(() => {
    editor?.setEditable(editable, false)
  }, [editor, editable])
  if (!editor) return <p role="status">Loading agreement…</p>
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-lg border border-border bg-card has-[.tiptap:focus-visible]:border-ring has-[.tiptap[aria-invalid=true]]:border-destructive has-[.tiptap[aria-invalid=true]]:ring-destructive/15 has-[.tiptap:focus-visible]:ring-2 has-[.tiptap:focus-visible]:ring-ring/20">
      {onChange && <AgreementToolbar editor={editor} disabled={disabled} />}
      <EditorContent
        editor={editor}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-b-lg"
      />
    </div>
  )
}

function AgreementToolbar({
  editor,
  disabled,
}: {
  editor: Editor
  disabled: boolean
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) =>
      editor && {
        paragraph: editor.isActive('paragraph'),
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        underline: editor.isActive('underline'),
        h1: editor.isActive('heading', { level: 1 }),
        h2: editor.isActive('heading', { level: 2 }),
        h3: editor.isActive('heading', { level: 3 }),
        ordered: editor.isActive('orderedList'),
        bullet: editor.isActive('bulletList'),
        undo: editor.can().undo(),
        redo: editor.can().redo(),
      },
  })
  const controls = [
    {
      label: 'Paragraph',
      icon: Pilcrow,
      pressed: state.paragraph,
      run: () => editor.chain().focus().setParagraph().run(),
    },
    {
      label: 'Heading 1',
      icon: Heading1,
      pressed: state.h1,
      run: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      label: 'Heading 2',
      icon: Heading2,
      pressed: state.h2,
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: 'Heading 3',
      icon: Heading3,
      pressed: state.h3,
      run: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      label: 'Bold',
      icon: Bold,
      pressed: state.bold,
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: 'Italic',
      icon: Italic,
      pressed: state.italic,
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: 'Underline',
      icon: Underline,
      pressed: state.underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: 'Bulleted list',
      icon: List,
      pressed: state.bullet,
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: 'Numbered list',
      icon: ListOrdered,
      pressed: state.ordered,
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      label: 'Undo',
      icon: Undo2,
      disabled: !state.undo,
      run: () => editor.chain().focus().undo().run(),
    },
    {
      label: 'Redo',
      icon: Redo2,
      disabled: !state.redo,
      run: () => editor.chain().focus().redo().run(),
    },
  ]
  return (
    <div
      role="group"
      aria-label="Agreement formatting"
      className={`grid shrink-0 grid-cols-6 justify-items-center gap-1 rounded-t-lg border-b border-border bg-muted/30 p-2 sm:flex sm:gap-2 ${columnPadding}`}
    >
      <Tooltip.Provider delay={300}>
        {controls.map(
          ({ label, icon: Icon, pressed, run, disabled: unavailable }) => (
            <Tooltip.Root key={label}>
              <Tooltip.Trigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    aria-label={label}
                    aria-pressed={pressed}
                    disabled={disabled || unavailable}
                    onClick={run}
                    className="text-muted-foreground aria-pressed:bg-accent aria-pressed:text-primary aria-pressed:ring-1 aria-pressed:ring-primary/20"
                  />
                }
              >
                <Icon size={17} aria-hidden />
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Positioner sideOffset={6} className="z-[60]">
                  <Tooltip.Popup
                    role="tooltip"
                    className="rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-card shadow-sm"
                  >
                    {label}
                  </Tooltip.Popup>
                </Tooltip.Positioner>
              </Tooltip.Portal>
            </Tooltip.Root>
          ),
        )}
      </Tooltip.Provider>
    </div>
  )
}

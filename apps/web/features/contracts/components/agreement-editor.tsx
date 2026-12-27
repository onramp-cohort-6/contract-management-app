'use client'

import { useEffect } from 'react'
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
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
  disabled = false,
}: {
  content?: JSONContent
  onChange?: (document: JSONContent) => void
  disabled?: boolean
}) {
  const editable = Boolean(onChange) && !disabled
  const editor = useEditor({
    extensions,
    content,
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        'aria-label': 'Agreement text',
        role: onChange ? 'textbox' : 'document',
        ...(onChange ? {} : { tabindex: '0' }),
        ...(onChange && { 'aria-multiline': 'true' }),
        class:
          'min-h-64 px-4 py-5 sm:px-8 font-[Georgia,serif] leading-[1.85] text-slate-700 outline-none [overflow-wrap:anywhere] [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg [&_h1]:font-bold [&_h2]:font-semibold [&_h3]:font-semibold [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_p]:mb-2',
      },
    },
    onUpdate: ({ editor }) => onChange?.(editor.getJSON()),
  })
  useEffect(() => {
    editor?.setEditable(editable, false)
  }, [editor, editable])
  if (!editor) return <p role="status">Loading agreement…</p>
  return (
    <div className="min-w-0 rounded-lg border border-border bg-white focus-within:ring-2 focus-within:ring-ring/30">
      {onChange && <AgreementToolbar editor={editor} disabled={disabled} />}
      <EditorContent editor={editor} />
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
      className="flex flex-wrap gap-1 border-b border-border bg-muted/30 p-2"
    >
      {controls.map(
        ({ label, icon: Icon, pressed, run, disabled: unavailable }) => (
          <Button
            key={label}
            variant="ghost"
            size="icon-lg"
            aria-label={label}
            title={label}
            aria-pressed={pressed}
            disabled={disabled || unavailable}
            onClick={run}
            className="aria-pressed:bg-accent aria-pressed:text-primary"
          >
            <Icon size={17} aria-hidden />
          </Button>
        ),
      )}
    </div>
  )
}

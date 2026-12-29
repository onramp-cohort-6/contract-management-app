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
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { agreementStructure } from '../agreement-structure'

const documentWidth = 'mx-auto w-full max-w-[840px]'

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
  writing = false,
}: {
  content?: JSONContent
  onChange?: (document: JSONContent) => void
  onInvalid?: (message: string) => void
  disabled?: boolean
  error?: string
  writing?: boolean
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
          writing && 'min-h-[21rem] [@media(max-height:500px)]:min-h-36',
          'rounded-lg px-4 py-4 font-sans text-base leading-6 text-foreground caret-primary outline-none [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-invalid:focus-visible:ring-destructive sm:px-8 sm:py-6',
          '[&_p]:m-0 [&>p+p]:mt-1 [&_h1]:text-[22px] sm:[&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg',
          '[&_:is(h1,h2,h3)]:mt-4 [&_:is(h1,h2,h3)]:mb-1.5 [&_:is(h1,h2,h3)]:leading-snug [&_:is(h1,h2,h3)]:font-semibold [&_:is(h1,h2,h3)]:tracking-tight [&>:first-child]:mt-0',
          '[&_p:has(>br.ProseMirror-trailingBreak:only-child)+:is(h1,h2,h3)]:mt-0',
          '[&_:is(ul,ol)]:my-0 [&_:is(ul,ol)]:pl-6 [&_li_:is(ul,ol)]:pl-5 [&_ul]:list-disc [&_ul_ul]:list-[circle] [&_ol]:list-decimal [&_li]:pl-0.5 [&_li::marker]:text-muted-foreground',
        ]
          .filter(Boolean)
          .join(' '),
      },
    },
    onUpdate: ({ editor }) => onChange?.(editor.getJSON()),
  })
  useEffect(() => {
    editor?.setEditable(editable, false)
  }, [editor, editable])
  if (!editor) return <p role="status">Loading agreement…</p>
  const surface = (
    <EditorContent
      editor={editor}
      className={`${documentWidth} rounded-lg bg-card shadow-sm ring-1 ring-border/70 has-[.tiptap[aria-invalid=true]]:ring-destructive`}
    />
  )
  if (!writing) return surface

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {onChange && <AgreementToolbar editor={editor} disabled={disabled} />}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/60 [@media(max-height:360px)]:flex-none [@media(max-height:360px)]:overflow-visible px-3 py-3 sm:px-6 sm:py-5 [@media(max-height:500px)]:py-2">
        {surface}
      </div>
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
  const controls: {
    label: string
    controls: {
      label: string
      icon: LucideIcon
      pressed?: boolean
      disabled?: boolean
      run: () => boolean
    }[]
  }[] = [
    {
      label: 'Paragraph styles',
      controls: [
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
      ],
    },
    {
      label: 'Text formatting',
      controls: [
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
      ],
    },
    {
      label: 'Lists',
      controls: [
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
      ],
    },
    {
      label: 'Editing history',
      controls: [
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
      ],
    },
  ]
  return (
    <div className="shrink-0 border-b border-border bg-card px-3 py-1.5 sm:px-6">
      <div
        role="group"
        aria-label="Agreement formatting"
        className={`${documentWidth} grid grid-cols-[auto_1fr] items-center gap-y-1 min-[480px]:flex`}
      >
        <Tooltip.Provider delay={300}>
          {controls.map(({ label: group, controls }) => (
            <div
              key={group}
              role="group"
              aria-label={group}
              className="flex gap-0.5 border-border pr-2 even:border-l even:pl-2 min-[480px]:border-l min-[480px]:pl-2 min-[480px]:first:border-l-0 min-[480px]:first:pl-0"
            >
              {controls.map(
                ({
                  label,
                  icon: Icon,
                  pressed,
                  run,
                  disabled: unavailable,
                }) => (
                  <Tooltip.Root key={label}>
                    <Tooltip.Trigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon"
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
            </div>
          ))}
        </Tooltip.Provider>
      </div>
    </div>
  )
}

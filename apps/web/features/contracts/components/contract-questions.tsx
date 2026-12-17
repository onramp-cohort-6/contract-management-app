import { calloutClass } from '@/components/layout-classes'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type { Contract } from '@/lib/demo-models'
import { useState, type ReactNode } from 'react'
import { Sparkles, Send } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { answerQuestion, type Source } from '../mock-analysis'

export function ContractQuestions({
  contract: c,
  ready,
  waiting,
  viewSource,
}: {
  contract: Contract
  ready: boolean
  waiting: ReactNode
  viewSource: (source: Source) => void
}) {
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState<
    { id: string; who: 'user' | 'assistant'; text: string; source?: Source }[]
  >([])
  function ask(question: string) {
    const text = question.trim()
    if (!text) return
    const userId = crypto.randomUUID()
    const assistantId = crypto.randomUUID()
    setMessage('')
    setMessages((current) => [
      ...current,
      { id: userId, who: 'user', text },
      { id: assistantId, who: 'assistant', ...answerQuestion(c, text) },
    ])
  }
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Ask about this contract</CardTitle>
          <CardDescription>
            Get simulated answers from available document text. Always review
            the source.
          </CardDescription>
        </div>
        <Sparkles size={17} color="#626bca" />
      </CardHeader>
      {!ready ? (
        waiting
      ) : (
        <>
          <div
            className="flex min-h-64 min-w-0 flex-col gap-4 p-4 sm:p-6 [&_.button-row>.button]:max-w-full [&_.button-row>.button]:shrink [&_.button-row>.button]:justify-start [&_.button-row>.button]:py-2 [&_.button-row>.button]:text-left [&_.button-row>.button]:whitespace-normal"
            aria-live="polite"
          >
            {!messages.length && (
              <>
                <div className={`${calloutClass}`}>
                  <Sparkles size={15} /> Ask a question about {c.title}. Answers
                  are simulated for this prototype.
                </div>
                <div className="button-row flex min-w-0 flex-wrap items-center gap-2">
                  {[
                    'Can I terminate this contract early?',
                    'What are the payment obligations?',
                    'Does the agreement renew automatically?',
                    'What happens if either party breaches the agreement?',
                  ].map((q) => (
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      key={q}
                      onClick={() => ask(q)}
                    >
                      {q}
                    </Button>
                  ))}
                </div>
              </>
            )}
            {messages.map(({ id, who, text, source }) => (
              <div
                key={id}
                className={
                  'max-w-[88%] self-start rounded-xl border border-border bg-muted/50 px-4 py-3 text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] @max-[460px]/workspace:max-w-full' +
                  ' ' +
                  (who === 'user'
                    ? 'self-end! border-indigo-100! bg-accent! text-indigo-900'
                    : '')
                }
              >
                {text}
                {source && (
                  <div>
                    <Button
                      variant="link"
                      size="default"
                      type="button"
                      onClick={() => viewSource(source)}
                    >
                      View source · {source.label}, page {source.page}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <form
            className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border p-4 [&_input]:flex-[1_1_180px] max-[520px]:[&_input]:text-base!"
            onSubmit={(e) => {
              e.preventDefault()
              ask(message)
            }}
          >
            <Input
              aria-label="Ask a question"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ask a question about this contract..."
            />
            <Button
              variant="default"
              size="default"
              type="submit"
              disabled={!message.trim()}
            >
              <Send size={14} /> Send
            </Button>
          </form>
        </>
      )}
    </Card>
  )
}

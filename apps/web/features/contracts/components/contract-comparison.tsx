import {
  comparisonTableClass,
  calloutClass,
  emptyClass,
  tableWrapClass,
} from '@/components/layout-classes'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/badge'
import type { Contract, Template } from '@/lib/demo-models'
import { useState, type ReactNode } from 'react'
import { FileText } from 'lucide-react'
import { PactlySelect } from '@/components/pactly-select'
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { compare, type Source } from '../mock-analysis'

export function ContractComparison({
  contract: c,
  templates,
  initialTemplate,
  canEdit,
  ready,
  waiting,
  viewSource,
}: {
  contract: Contract
  templates: Template[]
  initialTemplate?: string
  canEdit: boolean
  ready: boolean
  waiting: ReactNode
  viewSource: (source: Source) => void
}) {
  const [template, setTemplate] = useState(initialTemplate ?? '')
  const [compared, setCompared] = useState(false)
  const [analysisError, setAnalysisError] = useState(false)
  const selectedTemplate = templates.find((item) => item.id === template)
  const comparison =
    compared && selectedTemplate ? compare(c, selectedTemplate) : []
  return (
    <Card className="comparison-panel">
      <CardHeader>
        <div>
          <CardTitle>Compare with a template</CardTitle>
          <CardDescription>
            Compare the current agreement with a reference template. No download
            or re-upload is needed.
          </CardDescription>
        </div>
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
          <FileText size={17} />
        </span>
      </CardHeader>
      <CardContent>
        {!ready ? (
          waiting
        ) : (
          <>
            <div className="flex min-w-0 flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/40 p-4 @max-[460px]/workspace:[&>.button]:flex-auto">
              <div className="flex min-w-0 flex-[1_1_220px] flex-col @max-[460px]/workspace:basis-full">
                <span className="mb-1 text-xs font-medium text-muted-foreground">
                  Reference template
                </span>
                <PactlySelect
                  aria-label="Select template"
                  value={template}
                  items={[
                    { value: '', label: 'Select a template' },
                    ...templates.map(({ id, name }) => ({
                      value: id,
                      label: name,
                    })),
                  ]}
                  onValueChange={(next) => {
                    setTemplate(next)
                    setCompared(false)
                    setAnalysisError(false)
                  }}
                />
              </div>
              <Button
                variant="default"
                size="default"
                type="button"
                disabled={
                  !template || !selectedTemplate?.text.trim() || !canEdit
                }
                onClick={() => {
                  setAnalysisError(false)
                  setCompared(true)
                }}
              >
                Compare documents
              </Button>
              {canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  className="border-dashed text-muted-foreground shadow-none"
                  onClick={() => setAnalysisError(true)}
                >
                  Simulate failure
                </Button>
              )}
            </div>
            {selectedTemplate && !selectedTemplate.text.trim() && (
              <p className={`${calloutClass}`}>
                This template has no reference text. Add its text in Templates
                before comparing.
              </p>
            )}
            {!canEdit && (
              <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                Viewers cannot initiate a comparison.
              </p>
            )}
            {analysisError ? (
              <div
                className={`${emptyClass} mt-4 min-h-[150px] rounded-lg border border-dashed border-border bg-muted/25`}
                role="alert"
              >
                <strong>Comparison failed</strong>
                <p>
                  The simulated comparison could not be completed. Select a
                  template and try again.
                </p>
              </div>
            ) : !compared ? (
              <div
                className={`${emptyClass} mt-4 min-h-[150px] rounded-lg border border-dashed border-border bg-muted/25`}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
                  <FileText size={22} />
                </span>
                <strong>No comparison yet</strong>
                <p>
                  {templates.length
                    ? 'Select a template to compare its standard provisions with this contract.'
                    : 'No templates are available in this workspace.'}
                </p>
              </div>
            ) : !comparison.length ? (
              <div
                className={`${emptyClass} mt-4 min-h-[150px] rounded-lg border border-dashed border-border bg-muted/25`}
              >
                <strong>No comparable terms found</strong>
                <p>Review the document and template directly.</p>
              </div>
            ) : (
              <div className={`${tableWrapClass} ${comparisonTableClass}`}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Topic</TableHead>
                      <TableHead>{selectedTemplate?.name}</TableHead>
                      <TableHead>Current contract</TableHead>
                      <TableHead>Difference &amp; impact</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {comparison.map(({ source, ...row }) => (
                      <TableRow key={row.topic}>
                        <TableCell>{row.topic}</TableCell>
                        <TableCell>
                          <div className="whitespace-pre-wrap">
                            {row.standard}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="whitespace-pre-wrap">
                            {row.current}
                          </div>
                          {source && (
                            <div>
                              <Button
                                variant="link"
                                size="default"
                                type="button"
                                onClick={() => viewSource(source)}
                              >
                                View {source.label} · Page {source.page}
                              </Button>
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge value={row.result} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

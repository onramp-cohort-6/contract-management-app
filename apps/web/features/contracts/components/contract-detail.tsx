'use client'
import Link from 'next/link'
import { emptyClass, pageHeadingClass } from '@/components/layout-classes'
import { useState } from 'react'
import { ArrowLeft, Download, RefreshCw } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatDate, type Contract, type Template } from '@/lib/demo-data'
import { analyze, type Source } from '../mock-analysis'
import type { ContractDetailPatch } from '../contract-save'
import { ContractComparison } from './contract-comparison'
import { ContractDocument } from './contract-document'
import { ContractHistory } from './contract-history'
import { ContractOverview } from './contract-overview'
import { ContractQuestions } from './contract-questions'
import { ContractRiskFlags } from './contract-risk-flags'
import { ContractSummary } from './contract-summary'

const tabs = [
  'Overview',
  'Document',
  'AI Summary',
  'Risk Flags',
  'Ask AI',
  'Comparison',
  'History',
] as const
type DetailTab = (typeof tabs)[number]
export function ContractDetail({
  contract: c,
  templates,
  initialTemplate,
  canEdit,
  backHref,
  onEdit,
  onUpdate,
  onProcess,
  onStatus,
  onDownload,
}: {
  contract: Contract
  templates: Template[]
  initialTemplate?: string
  canEdit: boolean
  backHref: string
  onEdit: () => void
  onUpdate: (patch: ContractDetailPatch) => boolean
  onProcess: () => void
  onStatus: (s: Contract['status']) => void
  onDownload: () => void
}) {
  const initialTab = initialTemplate ? 'Comparison' : 'Overview'
  const [tab, setTab] = useState<DetailTab>(initialTab)
  const [visited, setVisited] = useState<DetailTab[]>([initialTab])
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const ready = c.processing === 'Completed' && Boolean(c.text.trim())
  const analysis = analyze(c)
  const viewSource = (source: Source) => {
    setPage(source.page)
    setTab('Document')
  }
  const waiting = (
    <div className={`${emptyClass}`} role="status">
      <strong>
        {!c.text.trim()
          ? 'No document text available'
          : c.processing === 'Completed'
            ? 'No document text available'
            : `Document ${c.processing.toLowerCase()}`}
      </strong>
      <p>
        {!c.text.trim()
          ? 'Edit the contract and paste its document text to enable demo analysis.'
          : c.processing === 'Failed'
            ? 'Processing failed. Retry to make insights available.'
            : c.processing === 'Completed'
              ? 'PDF extraction is not simulated. Paste document text to use these insights.'
              : 'Insights will be available once processing is complete.'}
      </p>
      {canEdit &&
        Boolean(c.text.trim()) &&
        (c.processing === 'Pending' || c.processing === 'Failed') && (
          <Button
            variant="outline"
            size="default"
            type="button"
            onClick={onProcess}
          >
            <RefreshCw size={14} />{' '}
            {c.processing === 'Failed'
              ? 'Retry processing'
              : 'Process document'}
          </Button>
        )}
    </div>
  )
  return (
    <>
      <Link className={buttonVariants({ variant: 'link' })} href={backHref}>
        <ArrowLeft size={14} /> Back to contracts
      </Link>
      <div className={`${pageHeadingClass} mt-5 mb-5!`}>
        <div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 [&>h1]:basis-full">
            <h1>{c.title}</h1>
            <Badge value={c.status} />
            <Badge value={c.processing} />
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {c.counterparty} <span className="mx-2">·</span> Last updated{' '}
            {formatDate(c.updated)}
          </p>
        </div>
        <div className="button-row flex max-w-full min-w-0 flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="default"
            type="button"
            disabled={!c.documentKey && !c.text.trim()}
            onClick={onDownload}
          >
            <Download size={14} /> Download
          </Button>
          {canEdit && (
            <>
              <Button
                variant="outline"
                size="default"
                type="button"
                onClick={onEdit}
              >
                Edit contract
              </Button>
              {c.status === 'Draft' && (
                <Button
                  variant="default"
                  size="default"
                  type="button"
                  onClick={() => onStatus('Active')}
                >
                  Activate
                </Button>
              )}
              {c.status === 'Active' && (
                <Button
                  variant="destructive"
                  size="default"
                  type="button"
                  onClick={() => onStatus('Terminated')}
                >
                  Terminate
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      <Tabs
        value={tab}
        onValueChange={(next) => {
          const section = tabs.find((label) => label === next)
          if (section) {
            setTab(section)
            setVisited((previous) =>
              previous.includes(section) ? previous : [...previous, section],
            )
          }
        }}
      >
        <TabsList aria-label="Contract sections">
          {tabs.map((section) => (
            <TabsTrigger key={section} value={section}>
              {section}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="Overview" keepMounted>
          {visited.includes('Overview') && (
            <ContractOverview
              contract={c}
              analysis={analysis}
              canEdit={canEdit}
              ready={ready}
              waiting={waiting}
              viewSource={viewSource}
              onUpdate={onUpdate}
            />
          )}
        </TabsContent>
        <TabsContent value="Document">
          {tab === 'Document' && (
            <ContractDocument
              contract={c}
              page={page}
              zoom={zoom}
              onPageChange={setPage}
              onZoomChange={setZoom}
              onDownload={onDownload}
            />
          )}
        </TabsContent>
        <TabsContent value="AI Summary" keepMounted>
          {visited.includes('AI Summary') && (
            <ContractSummary
              summaryGenerated={c.summaryGenerated}
              analysis={analysis}
              canEdit={canEdit}
              ready={ready}
              waiting={waiting}
              viewSource={viewSource}
              onGenerate={() => onUpdate({ summaryGenerated: true })}
            />
          )}
        </TabsContent>
        <TabsContent value="Risk Flags">
          {tab === 'Risk Flags' && (
            <ContractRiskFlags
              risks={analysis.risks}
              ready={ready}
              waiting={waiting}
              viewSource={viewSource}
            />
          )}
        </TabsContent>
        <TabsContent value="Ask AI" keepMounted>
          {visited.includes('Ask AI') && (
            <ContractQuestions
              contract={c}
              ready={ready}
              waiting={waiting}
              viewSource={viewSource}
            />
          )}
        </TabsContent>
        <TabsContent value="Comparison" keepMounted>
          {visited.includes('Comparison') && (
            <ContractComparison
              contract={c}
              templates={templates}
              initialTemplate={initialTemplate}
              canEdit={canEdit}
              ready={ready}
              waiting={waiting}
              viewSource={viewSource}
            />
          )}
        </TabsContent>
        <TabsContent value="History">
          {tab === 'History' && <ContractHistory contract={c} />}
        </TabsContent>
      </Tabs>
    </>
  )
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contractHref } from '../features/contracts/contract-routes'
import { compare } from '../features/contracts/mock-analysis'
import {
  forgetFailedTemplateStage,
  removeTemplate,
  saveTemplate,
  stageTemplatePdf,
  templateWorkspace,
} from '../features/templates/template-records'
import { initialDemoSession } from '../features/workspace/demo-session'
import { emptyContract, today } from '../lib/demo-data'
import { withMembershipRole } from './fixtures/demo-membership'

const [first, second] = initialDemoSession.organizations
const original = {
  ...first.templates[0],
  documentKey: 'original-pdf',
  fileName: 'original.pdf',
}
const session = {
  ...initialDemoSession,
  organizations: [{ ...first, templates: [original] }, second],
}

test('viewers can resolve their active workspace but cannot stage or save template changes', () => {
  const viewer = withMembershipRole(session, 'Viewer')
  assert.equal(templateWorkspace(viewer, first.id)?.templates[0], original)
  assert.equal(templateWorkspace(viewer, second.id), undefined)
  assert.equal(
    templateWorkspace({ ...viewer, authenticated: false }, first.id),
    undefined,
  )
  assert.equal(
    templateWorkspace({ ...viewer, accessibleOrgIds: [] }, first.id),
    undefined,
  )
  assert.throws(
    () => stageTemplatePdf(viewer, first.id, original.id, original, 'new-pdf'),
    /cannot edit/,
  )
  assert.throws(
    () => saveTemplate(viewer, first.id, original, original),
    /cannot edit/,
  )
})

test('editors can save text templates with trimmed metadata and compare full provisions', () => {
  const editor = withMembershipRole(session, 'Editor')
  const text = 'Payment due within 30 days. Late fees require written notice.'
  const draft = {
    id: 'text-template',
    name: '  Payment terms  ',
    description: '',
    text: ` ${text} `,
    updated: '2000-01-01',
  }
  assert.throws(
    () => saveTemplate(editor, first.id, { ...draft, text: ' ' }),
    /PDF or reference text/,
  )
  const saved = templateWorkspace(
    saveTemplate(editor, first.id, draft),
    first.id,
  )?.templates[0]
  assert.ok(saved)
  assert.deepEqual(saved, {
    ...draft,
    name: 'Payment terms',
    text,
    updated: today(),
  })
  assert.equal(
    contractHref({ id: 'contract id', template: saved.id }),
    '/contracts/contract%20id?template=text-template',
  )
  const row = compare(
    { ...emptyContract(), text: 'Payment due within 30 days.' },
    saved,
  ).find(({ topic }) => topic === 'Payment')
  assert.equal(row?.standard, text)
  assert.equal(row.result, 'Review difference')
})

test('replacement and removal retain PDF keys without modifying the earlier snapshot', () => {
  const staged = stageTemplatePdf(
    session,
    first.id,
    original.id,
    original,
    'replacement-pdf',
  )
  assert.deepEqual(staged.pendingPdfDeletes, ['replacement-pdf'])
  assert.equal(
    templateWorkspace(staged, first.id)?.templates[0].documentKey,
    'original-pdf',
  )
  const replacement = {
    ...original,
    documentKey: 'replacement-pdf',
    fileName: 'replacement.pdf',
  }
  const saved = saveTemplate(staged, first.id, replacement, original)
  assert.deepEqual(saved.pendingPdfDeletes, ['original-pdf'])
  const latest = templateWorkspace(saved, first.id)?.templates[0]
  assert.ok(latest)
  assert.equal(latest.documentKey, 'replacement-pdf')
  assert.throws(
    () => saveTemplate(saved, first.id, original, original),
    /template has changed/,
  )
  assert.throws(
    () => removeTemplate(saved, first.id, original),
    /template has changed/,
  )
  assert.throws(
    () => removeTemplate(withMembershipRole(saved, 'Editor'), first.id, latest),
    /cannot delete/,
  )
  const removed = removeTemplate(saved, first.id, latest)
  assert.deepEqual(templateWorkspace(removed, first.id)?.templates, [])
  assert.deepEqual(removed.pendingPdfDeletes, [
    'original-pdf',
    'replacement-pdf',
  ])
  assert.equal(templateWorkspace(session, first.id)?.templates[0], original)
})

test('changing workspaces after staging prevents committing an in-flight template replacement', () => {
  const staged = stageTemplatePdf(
    session,
    first.id,
    original.id,
    original,
    'unused-pdf',
  )
  const moved = { ...staged, orgId: second.id }
  assert.throws(
    () =>
      saveTemplate(
        moved,
        first.id,
        { ...original, documentKey: 'unused-pdf' },
        original,
      ),
    /cannot edit/,
  )
  assert.deepEqual(moved.pendingPdfDeletes, ['unused-pdf'])
  assert.equal(moved.organizations[0].templates[0].documentKey, 'original-pdf')
})

test('failed template stage cleanup removes only the identified marker', () => {
  const staged = stageTemplatePdf(
    { ...session, pendingPdfDeletes: ['retired-pdf', 'other-stage'] },
    first.id,
    original.id,
    original,
    'failed-upload',
  )
  const next = forgetFailedTemplateStage(staged, first.id, 'failed-upload')
  assert.deepEqual(next.pendingPdfDeletes, ['retired-pdf', 'other-stage'])
  assert.equal(next.organizations, staged.organizations)
  assert.deepEqual(staged.pendingPdfDeletes, [
    'retired-pdf',
    'other-stage',
    'failed-upload',
  ])
  assert.equal(forgetFailedTemplateStage(next, first.id, 'failed-upload'), next)
})

test('failed template stage cleanup preserves keys referenced in any workspace', () => {
  const contract = { ...emptyContract(), documentKey: 'other-workspace-pdf' }
  const staged = {
    ...session,
    organizations: [
      session.organizations[0],
      { ...second, contracts: [contract] },
    ],
    pendingPdfDeletes: ['original-pdf', 'other-workspace-pdf', 'failed-upload'],
  }
  assert.equal(
    forgetFailedTemplateStage(staged, first.id, 'original-pdf'),
    staged,
  )
  assert.equal(
    forgetFailedTemplateStage(staged, first.id, 'other-workspace-pdf'),
    staged,
  )
  assert.equal(
    forgetFailedTemplateStage(staged, second.id, 'failed-upload'),
    staged,
  )
})

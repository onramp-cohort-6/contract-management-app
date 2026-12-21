export type OrganizationDraft = Partial<{ name: string; description: string }>

export function organizationChanges(
  saved: { name: string; description: string },
  draft: OrganizationDraft,
): OrganizationDraft {
  return {
    ...(draft.name !== undefined &&
      draft.name !== saved.name && { name: draft.name }),
    ...(draft.description !== undefined &&
      draft.description !== saved.description && {
        description: draft.description,
      }),
  }
}

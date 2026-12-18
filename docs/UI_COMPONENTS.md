# Frontend conventions and smoke checks

Shared shadcn components use Base UI and live in `apps/web/components/ui`. Compose them with Tailwind utilities and semantic Pactly tokens. Keep global CSS for theme configuration, essential base styles, and shared animations. Keep feature-specific forms, filters, and state in the owning feature.

Use accessible control names, explicit button types in forms, and native PDF inputs. Keep read-only document text focusable. Preserve focus when dialogs and menus close. Use route skeletons during loading. At narrow widths, keep table labels available to assistive technology and remove hidden controls from the tab order.

## Browser smoke checks

Use the [local setup](../README.md#local-setup) and sample data.

- Open all sidebar routes and a seeded contract detail URL. Check a missing contract, refresh, and a filtered return to the library.
- Add a contract with pasted sample text. Edit it, check status history, and review extraction, summary, and citations. Upload a sample PDF and verify preview and download after refreshing the same tab.
- Add a template with reference text and compare full terms from a contract. Check template search and available downloads.
- Verify owner, editor, and viewer restrictions. Test invitation acceptance, a profile settings save, and workspace changes with an email that belongs to both workspaces.
- At a narrow viewport, check the navigation drawer, focus return, table controls, and access to dialog actions.

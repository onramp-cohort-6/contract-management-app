# Frontend conventions and smoke checks

Shared shadcn components use Base UI and live in `apps/web/components/ui`. Compose them with Tailwind utilities and semantic Pactly tokens. Keep global CSS for theme configuration, essential base styles, and shared animations. Keep feature-specific forms, filters, and state in the owning feature.

Use accessible control names, explicit button types in forms, and native PDF inputs. Keep read-only document text focusable. Preserve focus when dialogs and menus close. Use route skeletons during loading. At narrow widths, keep table labels available to assistive technology and remove hidden controls from the tab order.

## Browser smoke checks

Use the [local setup](../README.md#local-setup). For backend workflows, use a disposable database and Mailpit instance.

### Account workspaces

- Switch between workspaces with different roles. Verify that member and settings controls follow the current membership, and that the workspace updates after a self-demotion or self-removal.
- Search, filter, sort, and page through account contracts created through the API. Open one, go back, and check that the filters remain.
- Reload the library and detail links in a second workspace. Revoke the membership and verify that the links show an unavailable workspace.
- Delay the next search or page response and check that prior rows and pagination disappear while the controls stay usable. Check the 20-tag and 250-character limits.
- Check a contract's overview at desktop and mobile widths, and check the not-found message for an unknown ID.
- Create and edit a contract, activate it, and check the history. Verify that Editors cannot delete and Viewers see no write actions. Confirm deletion as an Owner and check the filtered library.
- Drop a creation response after commit, reload the tab and retry the original request. Check that only one contract exists. Change the record in another tab and confirm that a stale edit retains the draft until explicit reload.
- Create and revoke invitations. Read the code in Mailpit and check both acceptance paths. Verify that a mismatched account cannot redeem the code.
- If an invitation creation response is lost, reload the tab and check the invitation list before resubmitting. Confirm that the existing record can be recovered without sending a second invitation.
- Add a text template and a PDF template. Search for them, then view, preview, download, and edit them.
- Edit the same template in two tabs and verify that the second save reports a conflict.
- Go offline, choose **Load latest version**, and verify that the draft stays open. Restore connectivity.
- Go offline, save an edit, and verify that the draft stays open. Restore connectivity.
- Verify that Editors cannot delete templates and Viewers cannot add or edit them.
- As the Owner, delete both templates.

### Demo workspace

Open the demo and use its sample data.

- Open all sidebar routes and a seeded contract detail URL. Check a missing contract, refresh, and a filtered return to the library.
- Add a contract with pasted sample text. Edit it, check status history, and review extraction, summary, and citations. Upload a sample PDF and verify preview and download after refreshing the same tab.
- Add a template with reference text and compare full terms from a contract. Check template search and available downloads.
- Verify owner, editor, and viewer restrictions. Test invitation acceptance, a profile settings save, and workspace changes with an email that belongs to both workspaces.
- At a narrow viewport, check the navigation drawer, focus return, table controls, and access to dialog actions.

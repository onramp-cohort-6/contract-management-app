# Product workflows

Pactly organizes agreements, reference templates, and renewal deadlines. Use sample data in the browser-local demo.

## Account workspace

Register with your email address, confirm the code, and choose your password and first organization's name. Sign in to create more organizations or switch between organizations where you have an active membership. The workspace displays your current membership role from the API.

Use **Members** to view the roster and **Settings** to view organization and profile information. Owners can edit organization settings, change member roles, remove members, and create or revoke invitations. Personal profile editing is unavailable in account mode.

Use **Contracts** to search, filter and sort agreements. Open one to view its **Overview**, **Document** and **History**. Owners and Editors can add and edit metadata, change status and manage tags and notes. Owners can also delete contracts. Viewers have read-only access. Contract PDF uploads and AI workflows remain available in the demo.

If saving a new contract is unconfirmed, reopen **Add contract** in the same tab and select **Retry creation**. If someone else changed a contract while you edited its details, select **Load latest version**. Your entries are kept, and the form names any field you both changed. For agreement text, status changes and deletions, **Reload latest** discards the pending change and fetches the current revision.

Use **Templates** to search, view, preview, and download the organization's reference agreements. Owners and Editors can add and edit templates, and Owners can delete them. Each template holds either a PDF of up to 20 MB or pasted text. If someone else changes a template while you edit it, Pactly keeps your draft open and offers to load the latest version. Comparison with contracts is available only in the demo.

## Demo workspace and roles

The initial workspace is Northstar Studio, signed in as `sarah@northstar.com` (Owner). After signing out, sign in with a current member email and a sample password of at least six characters. Northstar also includes `daniel@northstar.com` (Editor) and `alex@northstar.com` (Viewer). Harbor & Co. starts with a separate owner account, `sarah@harbor.co`. The switcher lists workspaces where the signed-in email has a membership.

Owners manage members, invitations, organization settings, and record deletion. Editors maintain contracts and templates and can run comparisons. Viewers can read and download available documents. Members can edit their own profiles. The role selector previews permitted roles in the current workspace. A pending demo invitation can be accepted from the sign-in screen. It does not send email.

## Manage an account workspace

Any member can view their organization's roster. Owners can change roles, remove memberships, and update the organization's name and description. Owners can demote or remove themselves when another Owner remains. The account workspace refreshes access after either change. A removed member keeps their account and other memberships.

Owners can issue seven-day invitations for Owner, Editor, or Viewer access and inspect their status and expiration in the Invitations tab. Existing users sign in with the matching verified email and choose **Accept invitation**. New recipients choose **I have an invitation** on the sign-in screen, enter the code, and pick a password. They sign in separately after joining the inviting organization. The browser demo uses its own sample data.

After an interrupted create, check the invitation list before making another attempt. A matching record may have come from another request. Review its status and dismiss the attempt when you are ready to continue. Mailpit shows local delivery. If delivery failed, revoke the pending invitation before issuing a replacement.

## Write an account agreement

Owners and Editors can add a contract with tracking details alone or select **Upload or write agreement**. **Upload PDF** reads the text of a PDF into the editor, where it can be checked and changed. Labelled details, such as `Expiry date: 2027-12-31`, fill fields that are still empty. The original PDF is stored with the contract, and members can download it from the Document tab. Scanned PDFs are not supported. Use **Review details** to confirm the metadata, then save. Reopen the Document tab to preview or edit the agreement. **Edit contract** also shows the agreement above the details. Select **Document** there to upload a PDF, write or edit it, then save both together. Viewers can read the document. If a save conflicts with a newer revision, reload the latest contract before making further changes.

## Add and review a demo contract

1. Choose an upload, pasted text, or manual entry. A PDF can be paired with pasted text. The sample agreement is available in the form.
2. Review extracted suggestions and confirm the title, counterparty, dates, value, currency, and terms. Add tags or internal notes as needed.
3. Save the contract and open its detail page. Review metadata, preview or download the source document, and inspect status history. Text-only records download as text.
4. Use Summary, Risk Flags, and Ask AI to review the available text and follow citations. Accepting an edited metadata suggestion applies the reviewed value.

Extraction and analysis are deterministic simulations over the available text. PDF upload does not extract text. Verify any important term against the source.

## Compare with a template

Create a reference template using pasted text, a PDF, or both. Include reference text for comparison. Open a contract's **Comparison** tab or choose **Compare with contract** from the template library. The demo compares recognized provisions, including follow-on conditions and exceptions, and links to contract sources when available. Templates are references for review.

## Find contracts and upcoming deadlines

Search by title or counterparty. The library supports status filters, inclusive expiry ranges, and multiple tags with ANY matching. Sort by title, expiry date, or last updated. Narrow layouts provide sort controls above the cards. Filters, sorting, and pagination survive refresh and the return trip from contract details. The dashboard's **Expiring soon** shortcut shows active contracts due within 30 days.

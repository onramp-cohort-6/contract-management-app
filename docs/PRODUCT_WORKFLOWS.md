# Product workflows

Pactly organizes agreements, reference templates, and renewal deadlines. Use sample data in the browser-local demo.

## Account workspace

Register with your email address, confirm the code, and choose your password and first organization's name. Sign in to create more organizations or switch between organizations where you have an active membership. The workspace displays your current membership role from the API.

Member administration, invitations, and organization settings are available through the API only. Contracts, documents, templates, and AI workflows are available in the demo.

## Demo workspace and roles

The initial workspace is Northstar Studio, signed in as `sarah@northstar.com` (Owner). After signing out, sign in with a current member email and a sample password of at least six characters. Northstar also includes `daniel@northstar.com` (Editor) and `alex@northstar.com` (Viewer). Harbor & Co. starts with a separate owner account, `sarah@harbor.co`. The switcher lists workspaces where the signed-in email has a membership.

Owners manage members, invitations, organization settings, and record deletion. Editors maintain contracts and templates and can run comparisons. Viewers can read and download available documents. Members can edit their own profiles. The role selector previews permitted roles in the current workspace. A pending demo invitation can be accepted from the sign-in screen. It does not send email.

## Manage an organization through the API

Any member can view their organization's member list. Owners can change roles, remove memberships, and update the organization's name and description. Owners can demote or remove themselves when another Owner remains. A removed member loses access to that organization and keeps their account and other memberships. These operations are available through the API. The browser demo still uses its own sample data.

Owners can also email seven-day invitations for Owner, Editor, or Viewer access. Existing users sign in with the matching verified email before accepting. New recipients choose their own password and join the inviting organization during registration. These workflows use the API and SMTP. The browser demo continues to simulate invitations.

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

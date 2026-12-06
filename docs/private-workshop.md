# Private Workshop

Open **Workshop** from the Reso workspace. Use it to plan and prototype a portfolio, a company assistant, or a custom project without sending the brief to an AI provider.

1. Start from a template and enter a project brief. The **Sketch** view shows a pencil-style layout to review before committing to the design.
2. Switch to Design and edit the font, colours, spacing, corner shape and heading size. Reorder or duplicate sections, check desktop and mobile previews, and use Undo or Redo when you change your mind.
3. Add source links and notes or import supported text references from your device. Browser imports are intended for design and planning, not for indexing an organization’s data.
4. Export the project to keep an editable copy, or download the static HTML and implementation guide. Open exported HTML locally if you want to preview it outside Reso. The code is a prototype, not a production agent or an automatically deployed website.

## What stays private

The Workshop keeps the active project in browser memory. There is no automatic upload, account sync, local-storage draft, or server-side project save. Reloading or closing the tab clears the draft. An export saves a file only when you explicitly ask for it. Treat exports like any other file that contains private information.

Public research is optional. It sends only a standalone, confirmed query to the configured search backend, which forwards it to public search services. Do not type private information into that search field. Your brief, notes and local references are not included. Search results are links, not embedded pages. Opening one takes you to that site under its own privacy rules. Operators can set the server-only `RESO_BRAVE_SEARCH_API_KEY` for ranked web results; without it Reso uses best-effort public sources and can fall back to Wikipedia.

The regular Chat/Agent and Company Workspace are separate. They use their configured backend and model provider. Company Workspace deliberately persists approved company documents and enforces membership; use it instead of Workshop only for sources your organization has authorized for that deployment. A Workshop assistant prototype does not grant access to real systems or connector credentials.

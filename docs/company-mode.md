# Deploy a company RAG workspace

Company workspaces live at `/company/`. Create a company, upload its documents, and ask questions against that company’s knowledge. Create a separate deployment in **company mode** before inviting real users or uploading company data. Do not use the personal/demo API or a public quick tunnel for this purpose.

## 1. Set up identity and the company API

1. Create a Supabase Auth project for this deployment. Enable email/password sign-up with email confirmation, configure rate limits and a password policy, and allow exactly your frontend’s `/company/` email redirect URL. For an internal rollout, restrict signups at the identity provider and provision approved users. Use the public publishable/anon key, never the service-role key.
2. Run the API in company mode with an encrypted, persistent data volume. Give the API process a dedicated account and sole read/write access to that directory. Use **one API process/replica** with this SQLite implementation. Put the API and frontend behind HTTPS. Set the reverse proxy to trust only your ingress, limit request size to at most about 2.1 MB on document uploads, and apply request and connection limits.
3. Set the backend variables in its secret store (see `.env.example`):

   | Variable | Value |
   | --- | --- |
   | `RESO_DEPLOYMENT_MODE` | `company` |
   | `RESO_SUPABASE_URL` | The deployment's exact Supabase HTTPS origin |
   | `RESO_SUPABASE_ANON_KEY` | Public key for that same Supabase project |
   | `CORS_ALLOWED_ORIGINS` | Exact allowed frontend origin(s); comma-separated, no wildcard |
   | `RESO_COMPANY_DATA_DIR` | Persistent, access-restricted data directory |
   | `RESO_COMPANY_LLM_BASE_URL` | Approved OpenAI-compatible base URL including its API path (for example, `https://your-approved-provider.example/v1`) |
   | `RESO_COMPANY_LLM_MODEL` | Approved model ID |
   | `RESO_COMPANY_LLM_API_KEY` | Server-only model credential |

   For Docker, `docker compose -f docker-compose.company.yml up --build` starts the isolated app. The example binds the ports to loopback; add a TLS reverse proxy serving your public API and web origins rather than exposing these ports directly. Set frontend build variables below before running the build.
4. Before building the static frontend, set `NEXT_PUBLIC_COMPANY_API_URL` to the company API’s exact HTTPS origin and `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the same identity project. Set `NEXT_PUBLIC_COMPANY_ONLY=true` if this frontend should open directly to the company workspace. Deploy the frontend and open `/company/`. These frontend values are public; never put provider keys, server secrets or privileged Supabase keys into them. The company UI ignores personal URL overrides and does not send account tokens across redirects.

## 2. Build an assistant

1. Confirm your email and sign in. Create a company workspace.
2. Upload approved TXT, Markdown, CSV, JSON (objects or arrays), DOCX, or text-based PDF files, up to 2 MB each. The service indexes extracted text, not the original binaries or scanned-page OCR. Owners can also paste source text and optionally attach an HTTPS reference URL. The API stores that URL for citations; it does not crawl or fetch it. Check which workspace is selected before uploading.
3. Ask a document question and open its cited source, including page numbers when available. The progress stream reports retrieval and generation, then returns the final answer only after checking access again. There is no public-search fallback or tool execution. New workspaces are private to their owner.
4. To share a company, verify the teammate’s identity through your organization, ask for their Reso account ID, and have the owner add that exact ID in **Team access**. No email is sent. Members can ask questions and see document titles; they cannot upload, delete, or manage team access. All members see the same company corpus, so keep different access groups in separate workspaces.
5. An owner can delete a company workspace, removing active indexed documents and team access. Verify the selected workspace before deleting it.
6. Test with two approved accounts: a non-member must not see a workspace or use its known URL, a member must not change owner-controlled settings, and a removed member must lose access on the next request.

## 3. Set answer style and connect a service

Open the company workspace as its owner and choose **Deploy / API access**. Set an optional accent, tone, persona or writing instructions. Keep credentials and sensitive details out of these fields: the configured model receives the style hints, and grounding, citations and access still take priority. The accent is display-only.

To call the assistant from a service, create a workspace key, copy it from the one-time display, and save it in your service's secret manager as `RAG_WORKSPACE_API_KEY`. Use the generated command with the exact company API endpoint. It has this form:

```sh
curl --fail-with-body --request POST "$RAG_COMPANY_ORIGIN/v1/companies/$RAG_WORKSPACE_ID/external/ask" \
  --header "Authorization: Bearer $RAG_WORKSPACE_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{"question":"What does the handbook say about onboarding?"}'
```

The key allows only document-backed questions for that workspace. It cannot change settings, ingest documents, add people or access another company. Issue a different key for each integration, rotate it through your secret manager, and revoke it in the owner UI when no longer needed. Do not add it to a URL, browser bundle, client-side snippet or log. A customer-facing chat widget must call **your** authenticated, rate-limited server, which can use the workspace key without exposing it to the user. Nothing here publishes an unauthenticated widget.

For local answering, run a supported model in Ollama on the same machine as the API, set the provider base to `http://127.0.0.1:11434/v1`, and set the exact installed model. The company API can call an approved OpenAI-compatible provider over HTTPS when configured by the operator, but do not route real company material to an unapproved service. Test the answer and citations with a synthetic document before inviting a team.

## Security and rollout limits

- The server obtains the account ID from the configured identity provider and checks company membership for every company request. Browser session IDs, a supplied workspace ID, and personal provider settings do not grant company access. Strict company mode does not expose legacy chat, personal Studio, MCP, connectors, or legacy document search.
- Access is company-wide, not per document. The operator can access the data volume. Use storage encryption, protected backups, production log retention controls, and a tested restore and deletion procedure. Removing a document from an active workspace removes its indexed text there; it cannot erase prior backups or copies already processed by an external provider.
- Selected document excerpts and the question go to the configured model provider when answering. Obtain company approval for that provider’s processing and retention policy before using real data. AI answers can still be wrong or reflect misleading source content; verify the sources for sensitive decisions.
- Treat this as a single-instance baseline, not an independently audited enterprise service. Before wider rollout, plan identity federation/MFA requirements, security review, audited administration, organization-specific retention, incident response, and multi-instance storage/rate limits if required.
- Do not migrate personal Studio data into a company workspace by copying the legacy databases. Only ingest approved documents into their intended company workspace.

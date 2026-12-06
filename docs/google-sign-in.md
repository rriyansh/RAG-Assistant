# Google sign-in and onboarding

Reso uses Supabase Auth for Google sign-in. Personal mode can still start
without an account. Company mode requires a verified account and checks
workspace membership on the server independently of Google sign-in. Personal
sign-in is not a server-side tenancy boundary: run the personal API only on
a trusted local or private deployment. Use dedicated Company mode for shared
company data.

1. Follow [Supabase's Google OAuth setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).
   Register the Supabase project's exact `https://<project-ref>.supabase.co/auth/v1/callback`
   in the Google OAuth web client, then enter the Google client ID and secret
   in the Supabase Dashboard. Do not place the Google secret or a Supabase
   service-role key in this repo or in frontend build arguments.
2. Set the Supabase Site URL to the actual frontend domain. Allow the exact
   frontend callback URL for Personal sign-in and its Company variant,
   `https://your-reso.example/auth/callback/` and
   `https://your-reso.example/auth/callback/?next=company`.
   Add the matching `http://localhost:3000` URLs only for local testing.
   Avoid broad redirect wildcards on a production Auth project.
3. Configure the frontend build with `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` for that project. These are public settings.
   A company deployment also needs its dedicated company API and the
   matching backend sign-in settings in the [company guide](company-mode.md).
4. Allow the intended Google accounts on the consent screen (or publish it
   if that is appropriate for your deployment), then test with a real
   authorized account. Try personal and Company sign-in separately. Verify
   that an account without membership cannot open a company.

Sign-in uses a proof key created in the browser. Complete the redirect in the
same browser session where you started it. A callback cannot choose an arbitrary
return URL. Email sign-up also returns through the Company callback when
confirmation is enabled. On a public deployment, use HTTPS and dedicated
origin(s) to keep sign-in separate from untrusted websites.

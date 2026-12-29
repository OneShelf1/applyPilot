# ApplyPilot — backend (Node.js + Express + MongoDB)

The **E/N** of the MERN stack: a TypeScript API with email + Google + LinkedIn sign-in, JWT
sessions, strict validation, and the approval gate enforced on the server.

## Run it

```bash
# 1. MongoDB (Docker Desktop must be running), or use MongoDB Atlas and skip this
docker compose up -d

# 2. Configure: copy the example and fill in the secrets (commands to generate them are inside)
cp .env.example .env

# 3. Start the API on http://localhost:4000 (restarts on save)
npm install
npm run dev
```

Then run the frontend (`cd ../frontend && npm run dev`) and open http://localhost:5173.
In development, Vite proxies `/api` to this server.

**Emails in development:** with `SMTP_HOST` empty, verification and password-reset emails are
printed in this server's console. Copy the link from there. For real emails, fill in the
`SMTP_*` settings (e.g. Gmail with an App Password, Brevo, Resend, SES).

## Tests

```bash
npm run test:docker   # against the Docker MongoDB (a throwaway database, dropped afterwards)
npm test              # same tests on an in-memory MongoDB (first run downloads ~900 MB)
```

The tests cover email validation, the password policy, sign-up and verification, account
lockout, JWT tampering, refresh rotation and theft detection, CSRF, password reset, the OAuth
state check, the approval gate, the send queue, real sending vs. sample addresses vs. form hand-off, the mailbox (encrypted password), resume upload, job search (matching, scoring, de-duplication), the AI drafting pipeline, edits and re-checks, resume-read failures and retries, isolation between users, encryption at rest, export and deleting all data. They never use your real Gemini or job-site keys, and nothing is emailed.

## Google and LinkedIn sign-in

The buttons only appear once a provider is configured.

| Provider | Where | Redirect URL to register |
|---|---|---|
| Google | https://console.cloud.google.com/apis/credentials → *OAuth client ID* → *Web application* | `http://localhost:4000/api/auth/google/callback` |
| LinkedIn | https://www.linkedin.com/developers/apps → add product **Sign In with LinkedIn using OpenID Connect** → *Auth* tab | `http://localhost:4000/api/auth/linkedin/callback` |

Put the client ID and secret in `.env` (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`,
`LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET`) and restart. In production, register
`https://YOUR-API-DOMAIN/api/auth/{google|linkedin}/callback` and set `SERVER_URL`/`CLIENT_URL`.

## Security design

| Area | What it does |
|---|---|
| **Email validation** | Strict syntax check, lower-casing, a block on 120k+ disposable domains (including subdomains), a DNS MX check that the domain receives mail, and a required confirmation link (24 h, single use, stored hashed). |
| **Passwords** | 8–128 characters of any kind, except the most common passwords. Hashed with bcrypt (cost 12). |
| **Sign-up** | Says when the email already has an account, so people know to log in. This does show that an email is registered; per-IP and per-email rate limits slow down anyone checking lists. |
| **Login** | The same error for "no such email" and "wrong password", with equal response time (dummy bcrypt). Locks for 15 min after 5 failures. Rate-limited per IP and per email. |
| **JWT access token** | HS256, 15 min, checked for issuer and audience, sent as a `Bearer` token. The app keeps it in memory, never in localStorage. Carries a `tokenVersion`, so a password change or "sign out everywhere" kills it instantly. |
| **Refresh token** | Signed JWT (separate secret) in an `httpOnly` `SameSite=Lax` cookie scoped to `/api/auth`; stored only as a SHA-256 hash. **Rotates on every use.** If a used token is replayed from another browser, the whole session family is revoked (theft detection). |
| **CSRF** | Cookie endpoints check `Origin`. Everything else needs the Bearer header, which browsers never add on their own. |
| **OAuth** | OpenID Connect code flow. A signed `state` cookie (CSRF), a `nonce` (replay), PKCE for Google, and ID tokens verified against the provider's keys. Only provider-verified emails are accepted. Linking to an existing account by email removes any unverified password on that account. No tokens in URLs. |
| **Validation** | Every body, param and query goes through a strict Zod schema. Unknown fields are rejected, so `{"$ne": null}` injection can't reach MongoDB. 100 kB body limit. Errors come back per field. |
| **Data** | Every query is scoped to the signed-in user. The resume/profile is encrypted at rest with AES-256-GCM. `DELETE /api/account` (requires typing `DELETE MY DATA`) removes everything. |
| **Headers** | `helmet`, a CORS allow-list with only `CLIENT_URL`, `x-powered-by` off, global rate limit. |
| **Approval gate** | `src/shared/gate.ts` (the same file the frontend uses) runs on `POST /applications/:id/approve`: no send without `userConfirmed` and `attested`, any unsupported claim blocks it, the daily cap queues extra approvals, and manual sources never send. The send is atomic, so a double click can't send twice. |

## AI, job search and sending email

| Feature | Needs | Without it |
|---|---|---|
| **Read an uploaded resume PDF into the profile** | `GEMINI_API_KEY` | The PDF is still stored (encrypted) and attached to emails; you type your experience into the profile. |
| **Cover letters written by Gemini, then fact-checked** | `GEMINI_API_KEY` and *Preferences → AI provider = Gemini* | Drafts are built from your resume lines as written. |
| **Daily job search: Naukri.com** | `APIFY_TOKEN` from https://console.apify.com/settings/integrations. Read by the Apify actor `valig/naukri-jobs-scraper`, about $0.40 per 1,000 jobs, at most 20 jobs per role and city | Skipped. |
| **Daily job search: Adzuna** | `ADZUNA_APP_ID` + `ADZUNA_APP_KEY` (free at developer.adzuna.com) | Skipped. |
| **Daily job search: Jooble** | `JOOBLE_API_KEY`, free, 100 requests a day. It must be made on https://in.jooble.org/api/about: a key from jooble.org only covers the US | Skipped. |
| **Emailing applications from your own address** | Connect your mailbox in *Settings* (for Gmail: an App Password) | Approving an email application is refused until you connect. |

Get a Gemini API key at https://aistudio.google.com/apikey, put it in `.env` as
`GEMINI_API_KEY=...` and restart. The model is `GEMINI_MODEL` (default `gemini-3.8-flash`).

**How a draft is made (AI on):** Gemini writes the letter and labels every sentence with the resume line
(or the posting) it uses. The server checks each cited line exists on your resume, then a second, separate
Gemini pass checks each sentence against the exact text it cites. Anything unproven is marked *no source*,
and the approval gate blocks sending until you remove or fix it.

**What happens when you approve:**
- *Email, real address* → sent from your mailbox with your resume PDF attached; the message ID is logged.
  If sending fails, the application goes back to *Drafted* and the error is logged.
- *Email, sample address* (`example.com`, `*.example`, `*.test`, …) → recorded only, never emailed.
- *Application form* (Naukri, Adzuna, Jooble) → handed back to you in *Needs manual* with the form link; you submit
  it yourself and click *Mark applied*. ApplyPilot never fills or submits forms.
- Over the daily cap → queued; the server sends queued emails when there's room (checked every minute).

**Editing a draft:** every sentence can be edited. With AI on, the new wording is fact-checked again; if the check
can't run it's marked *not checked*, and approving needs an extra tick from you. When your resume changes, sentences
that cite a changed line are flagged, and approved letters waiting to go out return to *Drafted*.

**If Gemini is busy or slow,** the call is tried once more on `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`).
A resume that couldn't be read shows as failed, with a *Try again* button.

**Sample data:** new accounts start empty. `SEED_DEMO_DATA=true` gives them a made-up resume and jobs (demos only).

**Job search** runs once a day at each user's *search time* (server's local time) and from *Search now* on the
dashboard (at most once a minute). It reads at 1 request per second, keeps postings whose title contains every
word of one of your roles (internships only if you ask), in your locations or remote, above your salary floor,
scores them by how many of your skills they mention (no score if the posting has too little detail), and never adds the
same posting twice. Only jobs in India are searched and shown.
Jobs saved earlier from other countries, Greenhouse or Lever stay in the database but are hidden, unless you have an
application for them.

Postings from these sources don't include an email address, so they are applied to on the employer's site. To email an
application, use *Jobs → Add a job* with the recruiter's address.

## API

```
GET  /api/health
GET  /api/auth/providers
POST /api/auth/register            {name, email, password, acceptTerms}
POST /api/auth/verify-email        {token}             → {accessToken, user} + cookie
POST /api/auth/resend-verification {email}
POST /api/auth/login               {email, password}   → {accessToken, user} + cookie
POST /api/auth/refresh             (cookie)            → {accessToken, user}
POST /api/auth/logout              (cookie)
POST /api/auth/logout-all          (Bearer)
GET  /api/auth/me                  (Bearer)
POST /api/auth/forgot-password     {email}
POST /api/auth/reset-password      {token, password}
POST /api/auth/change-password     {currentPassword?, newPassword}
GET  /api/auth/google  ·  /api/auth/google/callback
GET  /api/auth/linkedin · /api/auth/linkedin/callback

(Bearer required below)
GET    /api/bootstrap                         profile, prefs, jobs, apps, log, sentToday, resumeFile
GET    /api/status                            AI / job sites configured?, mailbox
PUT    /api/profile · PUT /api/preferences
POST   /api/profile/resume                    body: the PDF (Content-Type: application/pdf, ≤ 4 MB)
POST   /api/profile/resume/retry              read the stored PDF again
DELETE /api/profile/resume
GET    /api/mailbox · PUT /api/mailbox {host, port, secure, user, pass, fromName} · DELETE /api/mailbox
POST   /api/mailbox/test                      test email to yourself
POST   /api/jobs                              {title, company, location, description, recipient?, url?} (one of the last two)
POST   /api/sample/clear                      remove made-up sample data
POST   /api/jobs/search                       run the search now
POST   /api/jobs/:id/draft                    → {app, writer: "claude"|"resume", notice?}
PATCH  /api/applications/:id/sentences/:sid   {text}
DELETE /api/applications/:id/sentences/:sid
POST   /api/applications/:id/recheck          fact-check flagged and unchecked sentences again
POST   /api/applications/:id/rewrite          write the letter again (replaces edits)
POST   /api/applications/:id/approve          {userConfirmed: true, attested, acceptUnchecked?} → outcome send | queue | handoff
POST   /api/applications/:id/cancel | reject | restore | mark-applied
GET    /api/export                            everything, as a JSON download
DELETE /api/account                           {confirm: "DELETE MY DATA"}
```

## Not built yet
- **Local AI (Ollama).** The option is shown as "coming soon"; choosing it uses resume-line drafts.
- **Form answers.** AI drafts contain the cover letter only; screening questions on employer forms are yours to answer.

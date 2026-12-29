# ApplyPilot — frontend (React + Vite)

The ApplyPilot job-application assistant: find jobs that fit, draft cover letters where every
sentence cites your resume, and **approve every send yourself**.

Ported from the Next.js version in `OneShelf1/applypilot`, with the same logic, data and screens.

## Stack
- **React 19 + TypeScript**, built with **Vite**
- **Tailwind CSS v4** (`@tailwindcss/vite`), with design tokens in `src/index.css`, plus light and dark mode
- **Motion** (`motion/react`) for page transitions, staggered card reveals, the sliding nav highlight, the animated cap meter, score rings and switches, the spring dialog, and queue cards that move between columns
- **React-Toastify** for notifications, themed with the design tokens (`src/lib/notify.tsx`)
- **React Router 7**, with each page lazy-loaded

## Run
Start the backend first (see `../backend/README.md`). In development, Vite proxies `/api` to it on port 4000.
```bash
npm install
npm run dev        # http://localhost:5173
npm test           # approval-gate tests (Node's built-in test runner)
npm run build      # type-check + production build to dist/
```

## Routes
| Path | Screen |
|---|---|
| `/` | Landing |
| `/signup`, `/login` | Email sign-up/log-in, plus Google and LinkedIn when configured |
| `/verify-email`, `/forgot-password`, `/reset-password`, `/auth/callback` | Email links and the OAuth return page |
| `/onboarding` | Resume upload & profile |
| `/dashboard` | Dashboard |
| `/jobs` | Jobs with fit scores |
| `/drafts/:id` | Draft review (citations, fact-check, approve) |
| `/queue` | Approval queue (kanban) |
| `/activity` | Activity log |
| `/preferences` | Preferences & daily cap |
| `/settings` | Settings, privacy, delete everything |

## Rules the code enforces (`src/lib/gate.ts`)
1. **Human in the loop:** nothing sends without your confirmation on that exact application, plus the "everything is true" checkbox.
2. **Honesty:** a draft with any sentence the fact-checker couldn't trace to your resume can't be approved.
3. **Daily cap:** 10 a day by default. Approvals over the cap wait for tomorrow.
4. **Manual sources** (LinkedIn, Indeed, CAPTCHA forms) are never automated.

## Structure
```
src/
  App.tsx            routes, page transitions, ToastContainer
  lib/               types, sample data, store (actions), gate (rules), notify (toasts)
  components/        ui kit, shell (sidebar/topbar/cap meter), motion helpers, dialog, icons
  pages/             one file per screen
tests/gate.test.ts   approval-gate tests
```

## Auth and data
- `src/lib/auth.tsx`: session state. The access token lives in memory only; the httpOnly refresh cookie restores the session on reload.
- `src/lib/api.ts`: fetch wrapper. Renews an expired token once (shared by parallel requests) and retries the request.
- `src/lib/store.tsx`: loads `/api/bootstrap` after sign-in; every action calls the API, and the server re-checks the approval gate.
- `src/lib/validation.ts`: live checks that mirror the server's (email, password rules, typo suggestions).
- Signed-out visitors to app pages are sent to `/login?next=…`; only same-site `next` paths are honoured.

Production: set `VITE_API_URL` if the API is on another domain (see `.env.example`).

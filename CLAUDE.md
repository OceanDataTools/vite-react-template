# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Start dev server (Vite)
npm run build        # Type-check + production build
npm run test         # Run tests once (Vitest)
npm run lint         # Lint with ESLint
npm run lint:fix     # Auto-fix lint issues
npm run format       # Format with Prettier
npm run format:check # Check formatting (runs in CI)
npm run type-check   # TypeScript check only
```

To run a single test file:

```bash
npx vitest run src/path/to/file.test.tsx
```

## Tech Stack

- **React 19** + **TypeScript 6** built with **Vite 8**
- **Redux Toolkit** for state management
- **React Router DOM 7** for routing
- **React Hook Form** + **Zod** for forms and validation
- **Tailwind CSS 4** + **DaisyUI 5** for styling
- **Vitest** + **Testing Library** for tests

**Requirements:** Node ≥ 22.22.1 (`engines` in `package.json`; `.nvmrc`, CI and the Dockerfile use Node 22). Keep `@types/node` on the same major as that Node.

**Updates on hold** (Dependabot ignores these majors, see `.github/dependabot.yml`):

- **ESLint 10:** waits on `eslint-plugin-react`, which still declares `eslint ^9.7`.
- **TypeScript 7:** waits on `typescript-eslint`, which supports TypeScript `<6.1`.

Remove each ignore once the plugin supports the new major.

## Architecture

### State Management

Feature-based Redux slices live in `src/features/`. Each feature has a slice (reducers + state shape) and a thunks file (async operations). New slices are registered automatically via `combineSlices()` in `src/app/store.ts`.

Always use the pre-typed hooks from `src/app/hooks.ts` — ESLint enforces this and will error on direct imports of `useSelector`/`useDispatch` from `react-redux`.

### Authentication

`fetchWithAuth` in `src/utils/api.tsx` wraps all authenticated API calls. It automatically:

- Attaches the Bearer token from Redux state
- Retries once on 401 using the refresh token (httpOnly cookie via `credentials: "include"`)

On login, `loginThunk` fetches a token then dispatches `fetchUserProfileThunk` — auth state holds both token and user profile separately.

### Optional Auth Features

Self-registration and password reset are turned on and off in the **backend** (`ALLOW_SELF_REGISTER`, `ALLOW_PASSWORD_RESET` plus an email transport), which doesn't register routes for features that are off. On startup `App` dispatches `fetchAuthFeaturesThunk`, which reads the public `GET /api/v1/auth/features` into the `authFeatures` slice. Then:

- `LoginForm` shows the Register / Forgot Password links only for features that are on.
- The `/register`, `/forgot-password` and `/reset-password` routes are wrapped in `RequireFeature`. It renders nothing while the features are loading, so a reset link opened from an email isn't redirected away early. When the feature is off, or the request failed, it redirects to `/login`.

Everything stays hidden unless the backend explicitly reports it as on. There is no frontend env var for these features; don't add one.

`GET /users/available` requires a login unless self-registration is on, so logged-in callers (the profile page) use `checkEmailAvailabilityThunk`, which goes through `fetchWithAuth`.

### Routing & Protection

Routes are defined in `src/routes.ts` with metadata (label, `isPublic`, `required_roles`). `App.tsx` uses three guard components:

- `RequireAuth` — redirects unauthenticated users to `/login`
- `RequireUnAuth` — redirects authenticated users to `/`
- `ProtectedRoute` — checks user roles against `required_roles`

### API Integration

`apiUrl()` in `src/utils/api.tsx` builds full URLs from `VITE_SERVER_API_BASE_URL`. All environment variables are parsed and validated at startup via Zod in `src/config.ts` — add new env vars there.

### Forms

Forms use React Hook Form with Zod resolvers. Async validation (e.g., checking email availability) is done via custom validators inside the schema. See `ProfileForm.tsx` for examples of async validators and `ApiKeyModal.tsx` for modal-form patterns.

### Hooks

`src/hooks/` contains two general-purpose hooks:

- `useToast` — ephemeral toast notifications
- `useLocalStorage` — typed, JSON-serialized state persisted to localStorage (gracefully no-ops if storage is unavailable)

### Styling

Custom theme colors are defined in `src/App.css` using OKLCH. Use DaisyUI utility classes (`btn`, `btn-primary`, `modal`, `navbar`, etc.) and Tailwind for layout. The default theme (`dark` or `light`) comes from `VITE_DEFAULT_THEME`.

## Environment Variables

Defined in `.env` and validated in `src/config.ts`:

| Variable                   | Default            | Purpose              |
| -------------------------- | ------------------ | -------------------- |
| `VITE_SERVER_API_BASE_URL` | `""` (same origin) | Backend API base URL |
| `VITE_DEFAULT_THEME`       | `light`            | UI theme             |

## Pre-commit Hook

Husky runs [lint-staged](https://github.com/lint-staged/lint-staged) on every commit (`.husky/pre-commit`). It runs `eslint --fix` and `prettier --write` on **staged files only** and re-stages the fixes, so the commit contains the formatted code. Config is the `lint-staged` key in `package.json`. The hook is installed by `npm install` and needs Node ≥ 22.22.1. Don't skip it with `--no-verify`.

CI also runs `npm run format:check`, so unformatted code that bypasses the hook still fails the build. To fix locally: `npm run format`.

Repo-wide formatting commits are listed in `.git-blame-ignore-revs`. To have local `git blame` skip them, run once: `git config blame.ignoreRevsFile .git-blame-ignore-revs` (GitHub's blame view uses the file automatically).

## Branching & PR Workflow

This repo is a shared boilerplate/template (`main`) that individual UI projects (e.g. `openrvdas`) branch off of. There are two parallel tracks, mirrored in both `frontend` and `backend`:

```
main                              — shared template baseline
 └─ dev                           — base-improvement integration branch
     └─ issue_NNN                 — base-improvement work → PR → dev

main
 └─ <project> (e.g. openrvdas)    — a project's long-lived branch off main
     └─ <project>_dev (e.g. openrvdas_dev)  — project's integration branch
         └─ issue_NNN              — project-specific work → PR → <project>_dev
```

Issue branches are named `issue_NNN`, where `NNN` is the GitHub issue number zero-padded to 3 digits (e.g. issue #7 → `issue_007`, issue #42 → `issue_042`, issue #123 → `issue_123`).

- **Base/template improvements** (generic, reusable): cut an `issue_NNN` branch from `dev`, PR into `dev`.
- **Project-specific work** (e.g. OpenRVDAS features): cut an `issue_NNN` branch from `<project>_dev` (e.g. `openrvdas_dev`), PR into `<project>_dev`.
- `<project>_dev` merges into `<project>` via PR the same way `dev` merges into `main`.
- Never push issue work directly to `dev`, `<project>_dev`, `main`, or `<project>`.
- All PRs are merged through the GitHub UI (not `git merge`/`gh pr merge` from the CLI).
- Close the linked issue as soon as its PR merges into `dev`/`<project>_dev` — don't wait for the change to reach `main`. GitHub's own `Closes #N` auto-close only fires once the commit lands on the default branch (`main`), and even then isn't fully reliable, so close manually at dev-merge time by default. Exception: leave it open if the issue or PR explicitly says not to close it yet (e.g. it tracks more than just that one PR).
- When `main` gets a new release, open issues to rebase each `<project>` branch and its `<project>_dev` branch against the updated `main`, so projects stay current with base improvements.
- `package-lock.json` is a poor git-merge candidate: git's text-level merge can combine two independently-valid lockfile diffs into a result that's syntactically valid JSON but out of sync with `package.json` (this happened once — see #17). If two open PRs both touch `package-lock.json`, don't merge them back-to-back — after merging the first, rebase the second onto `dev` and re-run `npm install` before merging it.

See `RELEASING.md` for the step-by-step procedure to cut a release of `main` (version bump, tag, GitHub Release).

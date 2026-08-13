# For Lejla

Private romantic web app for Lejla & Hamza to share memories, love letters, and grow a virtual garden together.

## Tech Stack

- **Frontend:** React 18 + TypeScript, Vite, Tailwind CSS, Framer Motion
- **Backend:** Supabase (PostgreSQL + Storage + Realtime) — no API routes, frontend calls Supabase directly
- **PWA:** vite-plugin-pwa (installable, offline precaching, auto-update)
- **Deployment:** GitHub Pages via `gh-pages` package, served under `/lejla/` base path
- **Testing:** Vitest + React Testing Library

## Project Structure

```
src/
  App.tsx                  # Auth check, page routing, dark mode toggle, days-together counter
  main.tsx                 # Entry point, SW registration, global error handlers
  components/
    PasswordGate.tsx       # Password creation & login
    Navigation.tsx         # Bottom tab bar (3 tabs)
    Toast.tsx              # Global toast store (useSyncExternalStore) + container
    ConfirmDialog.tsx      # Delete confirmation modal
  pages/
    Timeline.tsx           # Memory timeline with photos, search, month grouping, lightbox
    Letters.tsx            # Love letters (sealed/opened) with envelope animation
    Garden.tsx             # Virtual flower garden with bloom mechanic + stats
  hooks/
    useLocalStorage.ts     # React hooks (useTimeline, useLetters, useFlowers)
                           # Handles optimistic updates, SWR caching, error reverting
    useNotifications.ts    # Supabase Realtime subscription → browser Notifications
    useDarkMode.ts         # Dark mode with localStorage persistence + meta tag sync
    usePullToRefresh.ts    # Touch-based pull-to-refresh with rubber-banding
  utils/
    storage.ts             # All Supabase CRUD + incremental sync + localStorage/IndexedDB cache
    logger.ts              # Batched logging to Supabase app_logs table + console
    haptic.ts              # navigator.vibrate wrapper
  lib/
    supabase.ts            # Supabase client init + DB types
  types/
    index.ts               # TypeScript interfaces (TimelineEntry, Letter, Flower, Page)
supabase-setup.sql         # Full DB schema for fresh installs (tables, RLS, storage bucket, triggers)
migrations/                # Incremental migrations already applied to the live instance
  001_add_updated_at.sql   # updated_at columns + triggers + indexes
  002_enable_realtime.sql  # Adds content tables to the realtime publication
  003_multi_photos.sql     # photos JSONB array column + backfill from legacy photo column
```

## Key Patterns

- **Optimistic updates:** UI updates instantly, Supabase write happens async. On failure, hooks revert by re-fetching and show an error toast with a retry action.
- **Stale-while-revalidate:** Cached data shown immediately from localStorage, fresh data fetched in background. A syncing dot indicator shows when revalidating.
- **Incremental sync:** Each table has an `updated_at` column maintained by a Postgres trigger. `storage.sync*()` first fetches only `id, updated_at` metadata; if nothing changed since the cached `lastSyncTime`, the cache is returned untouched. Otherwise only delta rows (`.gt('updated_at', lastSyncTime)`) are fetched and merged; cached IDs no longer present are dropped (handles deletes).
- **Photo handling:** Each memory holds up to 10 photos in a `photos` JSONB array (Storage URLs, or base64 as fallback if upload fails). Photos are compressed client-side (max 1200px, JPEG 70% quality) and uploaded to the Supabase Storage `photos` bucket as `{entryId}/{photoId}.jpg` (legacy single photos live at `{entryId}.jpg`; the old `photo` column is kept but no longer written). Timeline list queries exclude photo data — photos lazy-load per card via IntersectionObserver into a scroll-snap carousel and are cached in IndexedDB (`lejla_photos`). Edits clean up Storage files for removed photos; deletes remove the whole `{entryId}/` prefix.
- **Realtime notifications:** `useNotifications` subscribes to INSERT events on all three content tables and fires browser Notifications. Own writes are suppressed via `trackOwnWrite(id)` (a module-level set with a 10s TTL) called by `storage.ts` on every insert.
- **Toasts:** `Toast.tsx` exposes `showToast(msg, onRetry?)` / `showSuccessToast(msg)` backed by a module-level store — callable from anywhere, no context or prop drilling.
- **Dark mode:** Persisted in localStorage (`lejla_theme`), toggled via `dark` class on `<html>`. Also rewrites the `color-scheme` and `theme-color` meta tags so Chrome's auto-dark-mode doesn't double-darken.
- **PWA:** Auto-updating service worker, checks for updates every 30 minutes. Asset URLs (e.g. notification icons) must include the `/lejla/` base path.
- **Logging:** `logger.ts` queues log entries and flushes to the `app_logs` Supabase table every 500ms. All errors also write to `console.error` for devtools visibility.
- **Auth:** Simple shared password stored in `app_settings.password_hash` (plaintext despite the column name — intentional for a private two-person app). Session tracked via localStorage (`lejla_authenticated`).
- **Days-together counter:** Anchored to the relationship start date `2025-09-14`, hardcoded in `App.tsx`.

## Language

The entire UI is in Bosnian (Latin script).

## Commands

```bash
npm run dev        # Start dev server
npm run build      # Type-check + production build
npm test           # Run all tests (vitest)
npm run deploy     # Build + deploy to GitHub Pages (gh-pages branch)
```

## Environment Variables

Copy `.env.example` to `.env`:

```
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

Fallback values are hardcoded in `src/lib/supabase.ts` for the production instance.

## Database Setup

For a fresh install, run `supabase-setup.sql` in the Supabase SQL Editor. It creates:

- `timeline_entries` — memories with optional photos (Storage URL or base64)
- `letters` — love letters with opened/unopened state
- `flowers` — garden flowers with bloom state and type enum
- `app_settings` — password storage
- `app_logs` — error/info logging with user_agent
- `photos` Storage bucket (public) with permissive policies
- `update_updated_at()` trigger function + per-table triggers and indexes

All tables use UUID PKs, RLS enabled with permissive public policies. The live instance was migrated incrementally — the files in `migrations/` have already been applied there; also enable Realtime on the content tables (`002_enable_realtime.sql`).

## Deploying

`npm run deploy` builds and pushes `dist/` to the `gh-pages` branch. This does **not** require the source to be committed/pushed first — it operates on the build output directly. Remember to also `git push` source changes to `master`.

## Testing

93 tests across 7 files covering:

- `storage.test.ts` — CRUD operations, error handling, caching, cache fallback
- `logger.test.ts` — Console output, batched Supabase flush, failure handling
- `useLocalStorage.test.ts` — Optimistic updates, error reverting, mount loading
- `PasswordGate.test.tsx` — Login, creation, validation
- `Timeline.test.tsx` — States, form submission, delete
- `Letters.test.tsx` — States, form submission, open/mark-read
- `Garden.test.tsx` — States, flower type selection, planting, blooming

Test files are excluded from `tsc` build via `tsconfig.json` — Vitest handles their type checking separately.

## Feature Backlog

See `IDEAS.md` — countdown/anniversaries, shared bucket list, daily question, mood check-in, photo gallery, shared playlist, gift wishlist, location memories. Only the days-together counter is done so far.

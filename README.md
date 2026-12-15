# Tend — Educator Growth Studio

Growth, not grading. Tend turns every classroom observation into same-day, evidence-linked growth for preschool educators (ECDA Innovation Sandbox Call 30 · Agape Little Uni).

## Run it locally

Requires Node 20+, pnpm, and Docker Desktop (for local Supabase).

```bash
pnpm install
pnpm db:start            # local Supabase in Docker (ports 55321–55329)
pnpm db:reset            # apply migrations + load the synthetic demo world
pnpm dev                 # http://localhost:3000
```

`.env.local` holds the well-known local Supabase keys and `DEMO_MODE=1`, which adds a **persona switcher** on the sign-in page (synthetic `@demo.tend.sg` accounts only):

| Persona | Role | Lands on |
|---|---|---|
| Sandra Tan | Centre Leader, Punggol | Today |
| Aisha binte Rahman | K1 Preschool Teacher | Home |
| Lee Mei Ling | N1 Educator (中文, 130% text, no plan yet) | Home |
| Farah Ismail | K2 Lead Teacher (Peer Match) | Home |
| Ravi Kumar | N2 Teacher, first year | Home |
| Daniel Koh | HQ L&D | Network |
| Agape IT Admin | Admin | Admin |

### Sign-in: email + password

No email is ever sent. An admin creates each account on the Admin page and gets a one-time **temporary password** to pass on in person; the person must choose their own (≥ 10 characters) at first sign-in. A forgotten password is reset the same way (Admin → People → Reset password). Anyone can change their own under Preferences.

To give the very first admin a password (e.g. a fresh production project): `pnpm user:reset-password admin@your-org.sg`. On a hosted project, set **Auth → Providers → Email → minimum password length** to 10 and keep **sign-ups disabled**.

### AI: Gemini on Google Cloud Vertex AI

Set `GOOGLE_VERTEX_PROJECT` and a service account (see `.env.example`) in `.env.local` and restart. Calls run in `GOOGLE_VERTEX_LOCATION`, Singapore (`asia-southeast1`) by default. Every AI step routes through `lib/ai/gateway.ts`: the model per task is set in `lib/ai/models.ts` (Gemini 3.1 Flash-Lite, the cheapest current Gemini model that handles the work), and you can override all tasks with `AI_MODEL` or one task with e.g. `AI_MODEL_FEEDBACK_WRITE=gemini-3.5-flash`. Speech-to-text sends the audio to the same model (`lib/ai/stt.ts`). Every call is logged to `ai_run` with tokens, cost and region. Check the setup with `pnpm ai:smoke`; it also confirms the model is offered in your region.

**Without credentials, Tend runs fully in offline mode**: deterministic rule-based segmenting, tagging (BM25 over the QTT registry), cited drafting, Tone Guard, coaching cards and coach replies. Drafts are labelled "Drafted offline". Live audio transcription needs Vertex AI; until then leaders type or use keyboard dictation (or the demo dictation button).

> Residency: with the Singapore region, Vertex AI processes prompts and audio in Singapore. Confirm the chosen model is offered there (`pnpm ai:smoke`) before relying on it. The demo uses synthetic data only.

## Run it in Docker

```bash
docker compose --env-file .env.local up -d --build   # http://localhost:3000 (TEND_PORT=8080 to change it)
docker compose --env-file .env.local logs -f
docker compose --env-file .env.local down
```

- **One image per Supabase project.** Next.js writes the `NEXT_PUBLIC_*` values into the bundle during the build, so rebuild to change them. Secrets are read when the container starts and are never in the image. The database is not in the image: apply migrations separately.
- **The env file decides which database you use**, for the build and the container alike. Use the same file for both.
- **A local Supabase (`127.0.0.1`) is not reachable from inside the container**; use a hosted project, or `pnpm dev`.
- **Hosting needs HTTPS** in front of port 3000: browsers only allow the microphone, camera and offline mode on HTTPS (or localhost). The proxy must pass the `Host` and `X-Forwarded-Proto` headers.
- **Scheduled jobs**: `vercel.json` crons only run on Vercel. Elsewhere, set `CRON_SECRET` and call each path from the host's scheduler, on one deployment only: `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/nudges` (also `media-retention` and `catalogue-sync`).
- A new runtime setting must be added to the `environment` list in `compose.yaml`.

## The 5-minute demo path

1. **Aisha** → Home → *Choose what I'd like feedback on* → pick 3.3.4.
2. **Sandra** → Observe → Aisha · K1 story time → pre-brief → *Start* → *Play demo dictation* → ★ → *End*.
3. Review: evidence beside the draft, child names redacted, tap an evidence chip, try typing "failed" (Tone Guard) → *Approve & share*.
4. **Aisha** → *New growth notes* → reflect first → read, agree/add context, 👍, *Tried it*; Learn → Peer Match (Farah); Coach → "my K1s go quiet…".
5. **Sandra** → Reviews → debrief (agenda from Aisha's reflection) → action lands in her IDP; Insights (3.4 gap, 2.1.3 blind spot, learning group); Metrics (7 KPIs, CSV).
6. **Daniel** → Network (groups ≥ 5), Registry, Programmes.

## Tests

```bash
pnpm check      # typecheck + lint + unit/DB tests (Vitest; DB tests run on PGlite with the real migrations)
pnpm e2e        # Playwright against local Supabase: desktop, then phone (resets the DB first)
```

- **Security (RLS) tests** attack every rule: other org/centre, educator-as-leader, direct writes, approval gate, reflect-first, private reflections, append-only audit log.
- **Pipeline tests** cover redaction, segmentation, retrieval, shortlist-only tagging, citation enforcement, Tone Guard and a mocked AI model run.
- **E2E** covers every PRD journey including the full hero journey on desktop and phone, with axe (WCAG 2.2 AA) scans and no-horizontal-scroll checks.

## Architecture

Next.js 15 · TypeScript · Tailwind v4 · shadcn/ui · next-intl (en, 中文, Bahasa Melayu) · Supabase (Postgres + RLS + pgvector + Storage) · Vercel AI SDK.

- `supabase/migrations` — schema, RLS, approval gate & feature functions (all state changes via `SECURITY DEFINER` functions).
- `supabase/seed` — QTT framework (46 indicators), registry, deterministic synthetic world.
- `lib/pipeline` — the 11-step AI pipeline (offline + AI), `lib/coach` — guardrails + coach, `lib/ranking` — pathway formula.
- `app/[locale]/(educator|leader|hq|admin)` — role areas; `app/api` — capture upload, pipeline trigger, coach, media, metrics.

## Known gaps (pilot work)

- Chinese covers the shell, sign-in, levels and core labels; page copy and LNA scenarios are English.
- Malay/Tamil, SSO + MFA, framework upload/compare/re-map, batch review, nudges, ambient recording, Practice Studio and the help assistant are P1.
- Skills Framework codes and course titles are labelled samples pending Agape's data (PRD Q2, Q9). Level descriptors and look-fors are Tend drafts pending curriculum review.

# Multi-tenant architecture decisions

> Context: the original Followloop build was scoped around "one PM, end-to-end."
> The schema, OAuth flow, and Avoma pipeline were already PM-keyed, but the
> trust model, sign-in gate, and operator surface assumed a single user.
> This document records the decisions taken to bring the system to a team of
> ~10 PMs sharing one deployment.

## TL;DR

| Concern | Before | After |
|---|---|---|
| PM data isolation | `pm_id` FK on every table | (unchanged — already correct) |
| Authn | `pm_id` UUID in non-httpOnly cookie, trusted as identity | `session_token` httpOnly cookie validated against `sessions` table |
| Authz | Backend trusted `pm_id` from query/body | Backend ignores client-supplied pm_id; derives from `g.pm_id` set by middleware |
| Sign-in gate | Any Google account | `@fleetpanda.com` only; non-matching addresses are rejected at the OAuth exchange |
| Team visibility | None | `is_admin` flag + `/api/admin/team` roll-up + `/dashboard/admin` UI |
| Style profile / edit lessons | Already per-PM in DB | (unchanged — verified per-PM through pipeline) |
| Defense-in-depth | Single service-role Supabase key | Documented as known gap; RLS is the natural next step |

## What was already multi-tenant

A read of the schema and the Avoma poller shows the data and processing layers
were built per-PM from day one:

- `pms` is a list, not a singleton. `email` is unique; rows are upserted on
  Google sign-in.
- Every dependent table — `oauth_tokens`, `style_samples`, `draft_history`,
  `clients`, `sessions`, `tasks` — has `pm_id UUID NOT NULL REFERENCES pms(id)`.
  `(pm_id, ...)` is the natural shard key throughout.
- `get_credentials_for_pm(pm_id)` refreshes tokens per-PM; encryption is keyed
  on the deployment, not the PM, which is fine for now (rotating per-PM keys
  would only matter if the DB were compromised but the env var weren't).
- The Avoma poller (`jobs/avoma_poller.py`) already does the right thing:
  it identifies *every* `@fleetpanda.com` participant in a meeting via
  transcript speakers + attendees + organizer, then generates and saves a
  separate draft per PM. `extract_context` and `analyze_escalation` are
  computed once per meeting and shared across PMs (cheap), while
  `generate_email` runs per-PM (necessary — each PM has their own style and
  edit lessons).
- Dedup is `(avoma_meeting_id, pm_id)` so a co-attended meeting gets one
  draft per PM, not one draft globally.
- `get_edit_lessons_for_pm(pm_id, limit=5)` runs per-PM. Each PM's
  edit-lesson loop is therefore already isolated.

**Conclusion:** the data plane was not the problem. The control plane
(authn, authz, operator surface) was.

## Decision 1 — Session cookies, not trusted pm_id

### Problem
Every backend endpoint read `pm_id` from query string or JSON body and
trusted it:

```python
@app.route("/api/history", methods=["GET"])
def history():
    pm_id = request.args.get("pm_id")          # any UUID the client sends
    drafts = get_draft_history(pm_id, limit=50)
    return jsonify(drafts)
```

`pm_id` was set as a non-httpOnly cookie purely as a UX hint, but nothing
on the server was distinguishing "the PM whose browser this is" from "the
pm_id this request happens to carry." A PM browsing devtools could read
any colleague's drafts, history, escalation list, tasks, or trigger
Gmail draft writes against another PM's account.

### Decision
- A `sessions` table already exists with `(pm_id, token, expires_at)`.
  At OAuth callback, set `session_token` as an **httpOnly, SameSite=Lax,
  Secure-in-prod** cookie.
- Add a Flask `before_request` middleware:
  - Reads `session_token` from the cookie.
  - Looks up the session row; if missing/expired → 401 (or redirect for
    HTML routes).
  - Loads the PM, attaches `g.pm_id` and `g.is_admin`.
- All endpoints derive `pm_id` from `g.pm_id` — *never* from request
  params. The only remaining `pm_id` in URLs is for admin endpoints,
  which check `g.is_admin` first.
- The existing non-httpOnly `pm_id` cookie stays, but is purely a UI
  hint (e.g. so the frontend can render a name without an extra fetch).
  It carries no authority.

### Why not Bearer tokens
Bearer in `Authorization` header is cleaner for a pure API, but the
frontend is browser-only and same-site. An httpOnly cookie gives strictly
better XSS posture (JS can't read the token) at the cost of having to
think about CSRF — which `SameSite=Lax` mitigates for the operations
this product performs.

### Why not Supabase Auth + RLS
RLS is the right long-term answer (defense-in-depth: even a buggy
endpoint can't leak rows). But Supabase Auth would require swapping out
the Google OAuth flow we already built and re-issuing tokens through
their identity layer. The cookie+middleware approach is a 1-day change;
RLS is tracked as future work (see "Known gaps" below).

## Decision 2 — Domain-gated sign-in

### Problem
The OAuth callback upserts a PM row for *any* Google account that signs in.
There is no allowlist. A leaked OAuth client_id + the public sign-in URL
is enough for someone outside the company to land in the dashboard
(though they'd see an empty dashboard, since the Avoma poller only
generates drafts for `@fleetpanda.com` participants).

### Decision
- Reject any email not ending in `@fleetpanda.com` at
  `_exchange_code` time. Return a 403 with a clear message and do not
  upsert the PM row.
- Allowlist domain is read from `ALLOWED_EMAIL_DOMAIN` env var so the
  build isn't FleetPanda-specific.
- Future: replace domain match with an explicit `invited_pms` table if
  the team ever needs partial-team rollout or contractor access.

## Decision 3 — `is_admin` flag, no role enum (yet)

### Problem
Leadership has no view across PMs. With 10 PMs, the questions
"how many drafts did we save the team this week," "who's at-risk," and
"which PMs haven't onboarded" need answers without DB access.

### Decision
- Add `is_admin BOOLEAN NOT NULL DEFAULT FALSE` to `pms`.
- Seed: the first PM (or whoever runs the migration) flips their own
  row manually.
- Admin endpoints under `/api/admin/*` check `g.is_admin` and return
  cross-PM data. Non-admins get 403.
- Frontend reads `is_admin` from `/api/auth/me` and conditionally
  renders the Admin link in nav + the `/dashboard/admin` route.

### Why not a role enum
A single bool covers the two real personas today (PM, team lead). A
`role` enum (`pm`/`admin`/`owner`) adds work — migration, type plumbing,
UI for promotion — without solving a problem we have yet. If we later
need "manager of a subset of PMs," that's a `pm_groups` table, not an
enum value. Stay simple until the use case is real.

## Decision 4 — Per-PM style profiles and edit lessons stay as-is

### Why this gets its own decision
The product's whole premise is "each PM's drafts sound like *that* PM."
It's worth being explicit that the multi-tenant migration does **not**
change anything about how style or lessons are scoped.

### What's verified
- `get_style_samples(pm_id, ...)` — already per-PM.
- `prompt_builder` pulls style samples for the *current* PM only; there
  is no cross-PM leakage in the prompt assembly.
- `get_edit_lessons_for_pm(pm_id, limit=5)` is called per-PM inside the
  poller loop; each PM's edits only influence their own future drafts.
- `mark_draft_used` and `update_draft_edit_lesson` are keyed on
  `draft_id`, and `draft_history` is keyed on `pm_id` — so a PM can't
  inject a lesson into another PM's loop even with crafted IDs (and the
  new middleware now blocks crafted IDs anyway).
- Internal Slack notes posted to `#internal` are *not* per-PM and
  intentionally so — they're for the team channel. Per-PM Slack DMs
  use the PM's own `slack_user_id`.

### What we added on top
- Lesson visibility: PMs can see the lessons the agent has learned from
  their edits, and dismiss bad ones. (Tracked separately — not part of
  this PR.)

## Decision 5 — Operational sharing where it's cheap, isolation where it matters

The Avoma poller already gets this right; documenting so we don't
regress:

- **Shared per meeting** (1× Anthropic call total for all PMs in the room):
  - `extract_context` — the structured JSON describing the meeting.
  - `analyze_escalation` — risk level + signals.
- **Per PM** (N× Anthropic calls when N PMs co-attend):
  - `generate_email` — style is PM-specific, lessons are PM-specific,
    prior-meeting context is filtered by `pm_id`.
  - `create_gmail_draft` — uses that PM's OAuth credentials.
  - `notify_pm` Slack DM — uses that PM's `slack_user_id`.
  - Internal note generation is run per PM but only the *first* one
    posts to `#internal` (the post is on the meeting, not the PM).

For 10 PMs, the worst-case meeting (everyone in the room) is
1 extract + 1 escalation + 10 generations + 10 Gmail writes per
meeting. At ~5 meetings/PM/day that's well inside Anthropic and Gmail
quotas.

## Decision 6 — Background jobs stay singleton-process

The Avoma poller, edit-detection scheduler, and retention job all run
as daemon threads inside the Flask process. With one Railway dyno this
is fine for 10 PMs. Two Railway dynos would mean two pollers — which
the per-`(avoma_id, pm_id)` dedup makes *safe* (duplicate inserts are
blocked) but *wasteful* (each poller does duplicate Anthropic work
until one wins the insert).

### Decision
- Keep singleton-process for now (10 PMs, 1 dyno is well under load).
- Document the dyno=1 constraint in `architecture.md`.
- If we ever scale to 2+ dynos, the right answer is a separate
  "worker" process with the schedulers, while the web dyno only serves
  HTTP. Not migrating that now.

## Known gaps / future work

Not in this PR, but worth writing down so they aren't forgotten:

1. **Supabase Row-Level Security.** Currently the backend uses the
   service-role key and is the only thing enforcing isolation.
   Enabling RLS with policies like `pm_id = current_setting('app.pm_id')::uuid`
   would prevent a buggy endpoint from leaking rows. Requires either
   per-request `SET LOCAL app.pm_id = ...` or moving to Supabase Auth.
2. **Per-PM lesson management UI.** PMs can't see or dismiss bad
   lessons. The `edit_lesson` JSONB is opaque to them. Build a
   "what I've taught the agent" page.
3. **Quota & abuse limits.** A misbehaving PM (or a compromised account)
   could spam regenerate calls. Add per-PM rate limits on
   `/api/drafts/.../regenerate` and `/api/style-preview`.
4. **Audit log.** Especially for the admin role: who promoted whom,
   who viewed cross-PM data, who triggered manual polls. Today the
   audit story is "look at Railway stdout."
5. **Secret rotation.** The Fernet `TOKEN_ENCRYPTION_KEY` re-encrypts
   refresh tokens. If we ever rotate it, we need a migration that
   re-encrypts every row. Not built; not urgent.
6. **PM offboarding.** Deleting a PM cascades via `ON DELETE CASCADE`,
   but there's no UI for it. Today an admin would do it in Supabase.
7. **2+ dynos / worker split.** See Decision 6.

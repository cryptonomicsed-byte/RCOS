# Data Plan

## Context provenance
- `Alright, now how can we structure it to be universal where it basically comes with everything empty but it has a database that I could log in for my account info so that way I could turn it into an application that I can monetize off of and just host and people can input their own information.` (verbatim build request — the fork ships empty, with account login, for anyone to fill in)
- `Will the fork be basically the same application just empty? Spaces for anyone to fill out with their own input?` / `Yeah, wouldn't that be the best way to do it?` / `just go ahead and do the fork and make it universal.` (prior user statements, confirmed in the parent conversation — same application, empty spaces)
- Source application: the existing personal artifact `assessment-answer-bank` (same workspace) — its code is the fork base. Probed 2026-11-29: `server/src/schema.ts` (282 lines, 13 tables), `server/src/actions.ts` (3,446 lines, ~50 actions), `server/src/seed-data.ts` (932 lines), `client/src/App.tsx` (4,748 lines), migrations 0001–0006.

## Tested sources
### Original artifact source tree (local workspace files)
**Used by**: every action and screen in the fork (copied, then de-personalized)
**Test command**: `grep -n "Justin|Albino|Kissimmee|swibe|binoelgua" server/src/actions.ts client/src/App.tsx server/src/seed-data.ts` plus full reads of schema.ts and all six migrations
**Sample output**: personal data is confined to identifiable places — `SEED_PROFILE`, `RESUME_TEXT`, `SEED_SECTIONS`, `SEED_ANSWERS` in seed-data.ts (Justin's resume, facts, 41 stored answers); name strings in actions.ts (signing label line 908, card title fallback line 614, assistant system prompt line 1299, ~30 description strings); a handful of strings in App.tsx (header initial, download filenames, placeholders, preparedBy default)
**Processing**: copy schema/migrations/actions/client; then (1) delete all personal seed content — profile/resume/sections/answers seeds become empty; the questionnaire TEMPLATE (generic practice questions in 10 formats, authored originals, no personal data) and the public Project Library link inventory stay, because they are the application's structure, not anyone's data; (2) replace every hard-coded owner name with the signed-in account's name, resolved server-side; (3) genericize the assistant system prompt (no person's framing rules — drop the restaurant/AI framing lines entirely); (4) default assistant provider becomes the built-in model (no person's locked writer-model choice).

## Universal additions (new code, no external source)
- **Accounts**: new `accounts` table (name, email unique, salted SHA-256 password hash — plaintext passwords never stored) and `sessions` table (opaque token, account, expiry). Actions: `signUp`, `logIn`, `logOut`, `getAccount`.
- **Per-account data**: `account_id` added to profile, answers, resume_sections, applications, video_takes, onboarding, card_versions, signature_profile, signed_documents, access_log, and settings (composite key). Questions and project_links stay global template content. Every data action takes the session token and is scoped to that account; the client injects the token automatically and gates the whole app behind a sign-in / create-account screen. Signing up creates the account's blank profile and onboarding rows.
- **Plan field**: accounts carry a `plan` column defaulting to `free` — the seam for later monetization; no payment processing is built (none was requested as a working feature, and no payment provider is connected).

## Long-term data behavior
- **Refresh policy**: none — each account's data changes only when that account (or its agents, via the tiered export actions) touches it.
- **Growth**: per-account rows grow independently; template backfill (`seedContent`) inserts only missing global template questions/links, never any account's data.
- **Ordering**: same as the source app (fixed section order, newest-first logs/tracker).
- **Time semantics**: created/updated instants rendered viewer-local; session expiry stored as an instant (30 days).

## Imagery
Imagery not needed: records/questionnaire tool with no visual subjects — same rationale as the source app; practice cards are text-described scenes.

## Rejected approaches
- Shipping the fork with the original owner's data behind a flag — rejected; the request is explicit that it comes with everything empty.
- Rewriting the app from scratch — rejected; the user asked for the same application, emptied. Copy-and-de-personalize preserves every working feature (questionnaire, card, tracker, approval queue, e-signature sealing, assistant).
- Real payment/subscription billing — rejected for this build; no payment provider was named or connected. The `plan` column leaves the monetization seam without fake checkout UI.

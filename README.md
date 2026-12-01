# Assessment Answer Bank — Universal Edition

The empty, multi-user edition of the Assessment Answer Bank: your resume +
questionnaire/answer bank in one app, so any agent can complete full
applications from it.

This fork ships with **no personal data by design**. Every account starts
blank — 0 answers, 0 resume — and fills in its own.

## What's shared

- The 92-question template (Application Basics + practice sections in the
  formats of Traitify, Predictive Index, Criteria, SHL, and Aon — original
  practice items, not any vendor's live item bank)
- The Project Library (23 free project-course links)

## Accounts

Signup/login with salted-hash passwords. Each user's bank is private to that
user. A free-plan field is present; no billing is wired.

## Run it

Bun 1.3+. `bun install`, then build with the scripts in `package.json`
(`build:server`, `build:client`).

## Editions

- Universal (this repo): the empty multi-user edition.
- Personal edition: `Resume-Card` — the same app pre-filled with one owner's
  card and answers.

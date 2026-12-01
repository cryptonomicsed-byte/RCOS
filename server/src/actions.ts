// Actions for the Assessment Answer Bank.
//
// Storage actions back the UI (profile, resume, questionnaire answers).
// The agent-facing actions — exportAnswerBank, getResume, searchAnswers —
// are the endpoint any of the account owner's agents can call, modeled on the tiered
// pattern from Leeson-Wong/resume-maker and Reactive Resume's MCP/REST API:
//   - "public" tier: name, summary, skills, work history, education only.
//   - "agent" tier: public + project details + questionnaire answers +
//     resume text + non-contact application facts.
//   - Contact details (phone, email, street address) are NEVER included
//     unless the owner flips the "share contact details" setting on.
// Every agent-facing read is written to the access log (ProfileClaw's
// audit-trail pattern) so the owner can see who read what, and when.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { SEED_PROJECT_LINKS, SEED_QUESTIONS } from "./seed-data";

/* ---------------- Accounts & sessions (universal edition) ----------------
 *
 * The universal edition is multi-account: anyone can create an account
 * with an email + password and gets their OWN empty answer bank. Passwords
 * are stored only as salted SHA-256 hashes. Every data action takes the
 * session token and is scoped to that account — one account can never see
 * or touch another account's rows. Accounts carry a `plan` (default
 * "free"): the seam a hosted deployment monetizes through.
 */

// Optional on the wire: the client proxy injects the real token into
// every call; a missing/empty token simply fails requireAccount.
const sessionField = z.string().max(200).default("");
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type AccountRow = typeof schema.accounts.$inferSelect;

const accountShape = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  plan: z.string(),
});

function toAccountShape(a: AccountRow): z.infer<typeof accountShape> {
  return { id: a.id, name: a.name, email: a.email, plan: a.plan };
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function resolveAccount(
  ctx: Ctx,
  token: string,
): Promise<AccountRow | null> {
  if (!token) return null;
  const db = ctx.db<typeof schema>();
  const sessionRows = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.token, token))
    .limit(1);
  const session = sessionRows[0];
  if (!session || session.expiresAt.getTime() <= Date.now()) return null;
  const rows = await db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.id, session.accountId))
    .limit(1);
  return rows[0] ?? null;
}

async function requireAccount(ctx: Ctx, token: string): Promise<AccountRow> {
  const account = await resolveAccount(ctx, token);
  if (!account) {
    throw new Error("Your session has expired — please sign in again.");
  }
  return account;
}

async function createSession(ctx: Ctx, accountId: number): Promise<string> {
  const db = ctx.db<typeof schema>();
  const token = randomHex(32);
  await db.insert(schema.sessions).values({
    token,
    accountId,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  return token;
}

// The card id is derived from the account (never a person's name baked
// into code): resume-card-<email-local-part>, falling back to the id.
async function getCardId(ctx: Ctx, accountId: number): Promise<string> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.id, accountId))
    .limit(1);
  const local = (rows[0]?.email ?? "").split("@")[0] ?? "";
  const slug = local
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `resume-card-${slug || accountId}`;
}

const sectionShape = z.object({
  id: z.number(),
  kind: z.string(),
  title: z.string(),
  org: z.string(),
  location: z.string(),
  period: z.string(),
  body: z.string(),
  link: z.string(),
});

const questionShape = z.object({
  id: z.number(),
  slug: z.string(),
  section: z.string(),
  sectionLabel: z.string(),
  formatLabel: z.string(),
  prompt: z.string(),
  scene: z.string().nullable(),
  qtype: z.string(),
  options: z.array(z.string()).nullable(),
  dimension: z.string().nullable(),
  correctAnswer: z.string().nullable(),
  explanation: z.string().nullable(),
});

const profileShape = z.object({
  id: z.number(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string(),
  addressLine: z.string(),
  city: z.string(),
  state: z.string(),
  zip: z.string(),
  workAuthorized: z.boolean(),
  earliestStart: z.string(),
  employmentType: z.string(),
  minPay: z.string(),
  education: z.string(),
  portfolioUrl: z.string(),
  summary: z.string(),
  resumeText: z.string(),
  resumeFileName: z.string().nullable(),
  hasResumeFile: z.boolean(),
  updatedAt: z.string(),
});

const contactShape = z.object({
  email: z.string(),
  phone: z.string(),
  address: z.string(),
});

const exportShape = z.object({
  tier: z.string(),
  generatedAt: z.string(),
  name: z.string(),
  summary: z.string(),
  portfolioUrl: z.string(),
  education: z.string(),
  contact: contactShape.nullable(),
  applicationFacts: z
    .object({
      workAuthorized: z.boolean(),
      earliestStart: z.string(),
      employmentType: z.string(),
      minPay: z.string(),
    })
    .nullable(),
  resumeText: z.string().nullable(),
  experience: z.array(sectionShape),
  projects: z.array(sectionShape),
  skills: z.array(sectionShape),
  educationSections: z.array(sectionShape),
  answers: z.array(
    z.object({
      section: z.string(),
      sectionLabel: z.string(),
      formatLabel: z.string(),
      question: z.string(),
      dimension: z.string().nullable(),
      answer: z.string(),
    }),
  ),
  practiceScore: z.object({
    aptitudeAnswered: z.number(),
    aptitudeCorrect: z.number(),
    aptitudeTotal: z.number(),
  }),
  answerRule: z.string(),
});

type ExportResult = z.infer<typeof exportShape>;
type SectionRow = typeof schema.resumeSections.$inferSelect;
type ProfileRow = typeof schema.profile.$inferSelect;

function toSectionShape(row: SectionRow): z.infer<typeof sectionShape> {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    org: row.org,
    location: row.location,
    period: row.period,
    body: row.body,
    link: row.link,
  };
}

async function getSetting(
  ctx: Ctx,
  accountId: number,
  key: string,
): Promise<string> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.settings)
    .where(
      and(eq(schema.settings.accountId, accountId), eq(schema.settings.key, key)),
    )
    .limit(1);
  return rows[0]?.value ?? "";
}

async function logAccess(
  ctx: Ctx,
  accountId: number,
  action: string,
  tier: string,
  includedContact: boolean,
  detail: string,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db.insert(schema.accessLog).values({
    accountId,
    action,
    tier,
    includedContact: includedContact ? 1 : 0,
    detail,
  });
}

async function setSetting(
  ctx: Ctx,
  accountId: number,
  key: string,
  value: string,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const scoped = and(
    eq(schema.settings.accountId, accountId),
    eq(schema.settings.key, key),
  );
  const existing = await db
    .select()
    .from(schema.settings)
    .where(scoped)
    .limit(1);
  if (existing[0]) {
    await db.update(schema.settings).set({ value }).where(scoped);
  } else {
    await db.insert(schema.settings).values({ accountId, key, value });
  }
}

const APPLICATION_STATUSES = [
  "draft",
  "prepared",
  "pending_review",
  "approved",
  "submitted",
  "interviewing",
  "offer",
  "rejected",
  "withdrawn",
] as const;
type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
type ApplicationRow = typeof schema.applications.$inferSelect;

const applicationShape = z.object({
  id: z.number(),
  employer: z.string(),
  role: z.string(),
  status: z.string(),
  assessmentFormat: z.string(),
  jobUrl: z.string(),
  notes: z.string(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

function toApplicationShape(row: ApplicationRow): z.infer<typeof applicationShape> {
  return {
    id: row.id,
    employer: row.employer,
    role: row.role,
    status: row.status,
    assessmentFormat: row.assessmentFormat,
    jobUrl: row.jobUrl,
    notes: row.notes,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// The one place an application becomes "approved". Manual approvals are
// logged as approved by the owner; automatic ones (auto-approve setting on)
// are logged with a clear AUTO-APPROVED marker — never silently.
async function approveApplicationRow(
  ctx: Ctx,
  accountId: number,
  row: ApplicationRow,
  by: "user" | "auto",
): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.applications)
    .set({
      status: "approved",
      approvedBy: by,
      approvedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.applications.id, row.id),
        eq(schema.applications.accountId, accountId),
      ),
    );
  await logAccess(
    ctx,
    accountId,
    by === "auto" ? "autoApproveApplication" : "approveApplication",
    "tracker",
    false,
    by === "auto"
      ? `AUTO-APPROVED (auto-approve setting is ON): ${row.employer} — ${row.role}`
      : `Approved in queue by the owner: ${row.employer} — ${row.role}`,
  );
}

// Status-transition guard for the tracker. The review gate: an application
// may only be marked "submitted" from "approved". With auto-approve ON,
// entering "pending_review" approves immediately (and logs it). Setting
// "approved" directly is a manual approval and is logged as such.
async function applyStatusChange(
  ctx: Ctx,
  accountId: number,
  row: ApplicationRow,
  next: ApplicationStatus,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  if (next === row.status) return;
  if (next === "submitted" && row.status !== "approved") {
    throw new Error(
      "Review gate: an application can only be marked submitted after it is approved. Move it to “Pending review” and approve it first.",
    );
  }
  if (next === "approved") {
    await approveApplicationRow(ctx, accountId, row, "user");
    return;
  }
  if (next === "pending_review") {
    await db
      .update(schema.applications)
      .set({ status: "pending_review", updatedAt: new Date() })
      .where(
      and(
        eq(schema.applications.id, row.id),
        eq(schema.applications.accountId, accountId),
      ),
    );
    if ((await getSetting(ctx, accountId, "auto_approve")) === "1") {
      const fresh = (
        await db
          .select()
          .from(schema.applications)
          .where(eq(schema.applications.id, row.id))
          .limit(1)
      )[0];
      if (fresh) await approveApplicationRow(ctx, accountId, fresh, "auto");
    }
    return;
  }
  await db
    .update(schema.applications)
    .set({ status: next, updatedAt: new Date() })
    .where(
      and(
        eq(schema.applications.id, row.id),
        eq(schema.applications.accountId, accountId),
      ),
    );
}

const onboardingShape = z.object({
  emergencyContactName: z.string(),
  emergencyContactRelationship: z.string(),
  emergencyContactPhone: z.string(),
  reference1Name: z.string(),
  reference1Relationship: z.string(),
  reference1Phone: z.string(),
  reference1Email: z.string(),
  reference2Name: z.string(),
  reference2Relationship: z.string(),
  reference2Phone: z.string(),
  reference2Email: z.string(),
  workAuthDocType: z.string(),
  workAuthDocNotes: z.string(),
  availabilityNotes: z.string(),
  scheduleRestrictions: z.string(),
  directDepositBankName: z.string(),
  directDepositAccountType: z.string(),
  directDepositRouting: z.string(),
  directDepositAccount: z.string(),
  onboardingNotes: z.string(),
});

type OnboardingValues = z.infer<typeof onboardingShape>;

const BLANK_ONBOARDING: OnboardingValues = {
  emergencyContactName: "",
  emergencyContactRelationship: "",
  emergencyContactPhone: "",
  reference1Name: "",
  reference1Relationship: "",
  reference1Phone: "",
  reference1Email: "",
  reference2Name: "",
  reference2Relationship: "",
  reference2Phone: "",
  reference2Email: "",
  workAuthDocType: "",
  workAuthDocNotes: "",
  availabilityNotes: "",
  scheduleRestrictions: "",
  directDepositBankName: "",
  directDepositAccountType: "",
  directDepositRouting: "",
  directDepositAccount: "",
  onboardingNotes: "",
};

// The onboarding row is created lazily by the owner's first save — until then
// the profile is the blank structure. Nothing is ever pre-filled.
async function loadOnboarding(
  ctx: Ctx,
  accountId: number,
): Promise<OnboardingValues> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.onboarding)
    .where(eq(schema.onboarding.accountId, accountId))
    .limit(1);
  const row = rows[0];
  if (!row) return { ...BLANK_ONBOARDING };
  return {
    emergencyContactName: row.emergencyContactName,
    emergencyContactRelationship: row.emergencyContactRelationship,
    emergencyContactPhone: row.emergencyContactPhone,
    reference1Name: row.reference1Name,
    reference1Relationship: row.reference1Relationship,
    reference1Phone: row.reference1Phone,
    reference1Email: row.reference1Email,
    reference2Name: row.reference2Name,
    reference2Relationship: row.reference2Relationship,
    reference2Phone: row.reference2Phone,
    reference2Email: row.reference2Email,
    workAuthDocType: row.workAuthDocType,
    workAuthDocNotes: row.workAuthDocNotes,
    availabilityNotes: row.availabilityNotes,
    scheduleRestrictions: row.scheduleRestrictions,
    directDepositBankName: row.directDepositBankName,
    directDepositAccountType: row.directDepositAccountType,
    directDepositRouting: row.directDepositRouting,
    directDepositAccount: row.directDepositAccount,
    onboardingNotes: row.onboardingNotes,
  };
}

// What an agent receives from the onboarding profile: everything except the
// protected class (direct-deposit numbers, emergency-contact phone,
// references' phone/email), which follows the same rule as the owner's own
// contact details — included only when contact sharing is on.
function gateOnboarding(
  values: OnboardingValues,
  shareContact: boolean,
): OnboardingValues {
  if (shareContact) return values;
  return {
    ...values,
    emergencyContactPhone: "",
    reference1Phone: "",
    reference1Email: "",
    reference2Phone: "",
    reference2Email: "",
    directDepositRouting: "",
    directDepositAccount: "",
  };
}

/* ---------------- The Resume Card (resume-card/0.1) ---------------- */

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

type CardRow = typeof schema.cardVersions.$inferSelect;

// Builds the card's structured content from everything stored in the app.
// The ACTING layer is what agents may quote and use; the APPENDIX (practice
// question templates, practice score) is never quotable. Secrets never
// enter: no SSN exists in this app, direct-deposit numbers and third-party
// contact details are recorded only as on-file flags, and the owner's own
// contact values stay behind the export actions' sharing gate.
async function buildCardData(ctx: Ctx, accountId: number): Promise<{
  acting: Record<string, unknown>;
  appendix: Record<string, unknown>;
}> {
  const db = ctx.db<typeof schema>();
  const profileRows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, accountId))
    .limit(1);
  const p = profileRows[0];
  const sectionRows = await db
    .select()
    .from(schema.resumeSections)
    .where(eq(schema.resumeSections.accountId, accountId))
    .orderBy(asc(schema.resumeSections.sortOrder), asc(schema.resumeSections.id));
  const questionRows = await db
    .select()
    .from(schema.questions)
    .orderBy(asc(schema.questions.sortOrder), asc(schema.questions.id));
  const answerRows = await db.select().from(schema.answers)
    .where(eq(schema.answers.accountId, accountId));
  const byQuestion = new Map(answerRows.map((a) => [a.questionId, a.value]));
  const ob = await loadOnboarding(ctx, accountId);
  const appRows = await db
    .select()
    .from(schema.applications)
    .where(eq(schema.applications.accountId, accountId))
    .orderBy(desc(schema.applications.updatedAt), desc(schema.applications.id));
  const linkRows = await db
    .select()
    .from(schema.projectLinks)
    .orderBy(asc(schema.projectLinks.sortOrder), asc(schema.projectLinks.id));

  const onFile = (v: string) => (v.trim() !== "" ? "on file" : "not on file");
  const sectionsOf = (kind: string) =>
    sectionRows
      .filter((s) => s.kind === kind)
      .map((s) => ({
        title: s.title,
        org: s.org,
        location: s.location,
        period: s.period,
        body: s.body,
        link: s.link,
      }));

  const acting: Record<string, unknown> = {
    identity: {
      name: p?.fullName ?? "",
      summary: p?.summary ?? "",
      location: [p?.city, p?.state].filter(Boolean).join(", "),
      portfolio: p?.portfolioUrl ?? "",
      education: p?.education ?? "",
      contact: {
        email: onFile(p?.email ?? ""),
        phone: onFile(p?.phone ?? ""),
        street_address: onFile(p?.addressLine ?? ""),
        note: "Values are never in the card — agents receive them only through the bank's export actions when contact sharing is on.",
      },
    },
    application_facts: {
      work_authorized_us: p?.workAuthorized === 1,
      earliest_start: p?.earliestStart ?? "",
      employment_type: p?.employmentType ?? "",
      minimum_pay: p?.minPay ?? "",
    },
    resume_text: p?.resumeText ?? "",
    experience: sectionsOf("experience"),
    projects: sectionsOf("project"),
    skills: sectionsOf("skills"),
    education_sections: sectionsOf("education"),
    questionnaire_answers: questionRows
      .filter((q) => byQuestion.has(q.id))
      .map((q) => ({
        format_section: q.section,
        format: q.formatLabel,
        question: q.prompt,
        dimension: q.dimension,
        // Contact values never enter the card — even inside stored answers.
        // Agents get them only via the export actions' sharing gate.
        answer: [
          "basics-email",
          "basics-phone",
          "basics-address",
          "basics-city-state-zip",
        ].includes(q.slug)
          ? "on file (value shared only through the bank's export actions when contact sharing is on)"
          : (byQuestion.get(q.id) ?? ""),
      })),
    answer_rule:
      "Answer application and questionnaire questions ONLY from the stored answers above. If no stored answer covers a question, leave it blank and flag it for the account owner — never guess or invent.",
    onboarding: {
      emergency_contact: {
        name: ob.emergencyContactName,
        relationship: ob.emergencyContactRelationship,
        phone: onFile(ob.emergencyContactPhone),
      },
      references: [
        {
          name: ob.reference1Name,
          relationship: ob.reference1Relationship,
          phone: onFile(ob.reference1Phone),
          email: onFile(ob.reference1Email),
        },
        {
          name: ob.reference2Name,
          relationship: ob.reference2Relationship,
          phone: onFile(ob.reference2Phone),
          email: onFile(ob.reference2Email),
        },
      ],
      work_authorization_documents: {
        type: ob.workAuthDocType,
        notes: ob.workAuthDocNotes,
      },
      availability: ob.availabilityNotes,
      schedule_restrictions: ob.scheduleRestrictions,
      direct_deposit: {
        bank: ob.directDepositBankName,
        account_type: ob.directDepositAccountType,
        routing_number: onFile(ob.directDepositRouting),
        account_number: onFile(ob.directDepositAccount),
      },
      notes: ob.onboardingNotes,
      ssn: "never stored in this app or card",
    },
    application_history: appRows.map((a) => ({
      employer: a.employer,
      role: a.role,
      status: a.status,
      assessment_format: a.assessmentFormat,
      approved_by: a.approvedBy,
    })),
    project_library: linkRows.map((l) => ({
      title: l.title,
      language: l.language,
      url: l.url,
      source: l.source,
    })),
  };

  const aptitude = questionRows.filter((q) => q.correctAnswer != null);
  let aptAnswered = 0;
  let aptCorrect = 0;
  for (const q of aptitude) {
    const v = byQuestion.get(q.id);
    if (v != null && v !== "") {
      aptAnswered += 1;
      if (v === q.correctAnswer) aptCorrect += 1;
    }
  }
  const appendix: Record<string, unknown> = {
    notice:
      "APPENDIX — never quotable. Practice material and derived notes only; agents must not present any of this as the candidate's words, facts, or answers.",
    practice_sections: [...new Set(questionRows.map((q) => q.section))].map(
      (sec) => {
        const qs = questionRows.filter((q) => q.section === sec);
        const firstQ = qs[0];
        return {
          section: sec,
          label: firstQ?.sectionLabel ?? sec,
          format: firstQ?.formatLabel ?? "",
          practice_questions: qs.map((q) => q.prompt),
        };
      },
    ),
    practice_score: {
      aptitude_answered: aptAnswered,
      aptitude_correct: aptCorrect,
      aptitude_total: aptitude.length,
      note: "Practice items only — not a vendor result.",
    },
  };
  return { acting, appendix };
}

function renderCardMarkdown(args: {
  cardId: string;
  version: number;
  status: string;
  hash: string;
  previousHash: string;
  actingHash: string;
  updatedIso: string;
  acting: Record<string, unknown>;
  appendix: Record<string, unknown>;
  changelogLines: string[];
}): string {
  const a = args.acting as {
    identity: { name: string; summary: string };
  };
  const frontmatter = [
    "---",
    "format: resume-card/0.1",
    `id: ${args.cardId}`,
    `version: ${args.version}`,
    `previous_hash: ${args.previousHash}`,
    `hash: ${args.hash}`,
    `acting_hash: ${args.actingHash}`,
    `status: ${args.status}`,
    `updated: ${args.updatedIso}`,
    "---",
  ].join("\n");
  const body = [
    `# Resume Card — ${a.identity.name || "Your Name"}`,
    "",
    "Generated by the Assessment Answer Bank app from everything stored in it.",
    "Agents: verify the hash chain before trusting this card (hash = SHA-256 of",
    "previous_hash + content), and reload when acting_hash changes.",
    "",
    "## Acting layer",
    "",
    "_Agents may quote and use everything in this layer._",
    "",
    "```json",
    JSON.stringify(args.acting, null, 2),
    "```",
    "",
    "## Appendix — never quotable",
    "",
    "```json",
    JSON.stringify(args.appendix, null, 2),
    "```",
    "",
    "## Changelog",
    ...args.changelogLines.map((l) => `- ${l}`),
    "",
  ].join("\n");
  return `${frontmatter}\n\n${body}`;
}

async function latestCardRow(
  ctx: Ctx,
  accountId: number,
): Promise<CardRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.cardVersions)
    .where(eq(schema.cardVersions.accountId, accountId))
    .orderBy(desc(schema.cardVersions.version))
    .limit(1);
  return rows[0];
}

// Re-mints the card when the stored content has changed: version bump,
// hash chain extended, changelog line added, status back to draft (a new
// version needs the owner's review before it is owner-confirmed / live).
async function remintCardIfChanged(
  ctx: Ctx,
  accountId: number,
  changeNote: string,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const profileRows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, accountId))
    .limit(1);
  if (profileRows.length === 0) return;
  const { acting, appendix } = await buildCardData(ctx, accountId);
  const actingHash = await sha256(JSON.stringify(acting));
  const contentHash = await sha256(JSON.stringify({ acting, appendix }));
  const latest = await latestCardRow(ctx, accountId);
  if (latest && latest.contentHash === contentHash) return;
  const version = (latest?.version ?? 0) + 1;
  const previousHash = latest?.hash ?? "GENESIS";
  const hash = await sha256(`${previousHash}:${contentHash}`);
  const now = new Date();
  const changelogLine = `v${version} · ${now.toISOString()} · ${changeNote}`;
  const priorLines = latest
    ? await db
        .select()
        .from(schema.cardVersions)
        .where(eq(schema.cardVersions.accountId, accountId))
        .orderBy(asc(schema.cardVersions.version))
        .then((rows) => rows.map((r) => r.changelog))
    : [];
  const markdown = renderCardMarkdown({
    cardId: await getCardId(ctx, accountId),
    version,
    status: "draft",
    hash,
    previousHash,
    actingHash,
    updatedIso: now.toISOString(),
    acting,
    appendix,
    changelogLines: [...priorLines, changelogLine],
  });
  await db.insert(schema.cardVersions).values({
    accountId,
    version,
    status: "draft",
    hash,
    previousHash,
    actingHash,
    contentHash,
    cardMarkdown: markdown,
    cardJson: JSON.stringify({ acting, appendix }),
    changelog: changelogLine,
  });
}

/* ---------------- Sealed-PDF signing (Documenso pattern) ---------------- */

function sanitizePdfText(s: string): string {
  return s
    .replace(/[—–]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/•/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E]/g, "");
}

function wrapPdfLine(line: string, width = 92): string[] {
  const clean = sanitizePdfText(line);
  if (clean.length <= width) return [clean];
  const out: string[] = [];
  let rest = clean;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(" ", width);
    if (cut < 20) cut = width;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

function jpegSize(bytes: Uint8Array): { w: number; h: number } | null {
  if (bytes.length < 10 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1] ?? 0;
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      const h = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const w = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      return { w, h };
    }
    const len = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

// Builds the sealed PDF: the document's pages, then a certificate page
// carrying the audit trail and the signature (drawn image when stored,
// otherwise the typed name set in a script-style face).
function buildSealedPdf(args: {
  contentText: string;
  certificateLines: string[];
  signatureJpeg: Uint8Array | null;
  typedName: string;
}): Uint8Array {
  const contentLines = args.contentText
    .split("\n")
    .flatMap((l) => wrapPdfLine(l));
  const perPage = 48;
  const pages: string[][] = [];
  for (let i = 0; i < contentLines.length; i += perPage) {
    pages.push(contentLines.slice(i, i + perPage));
  }
  if (pages.length === 0) pages.push([""]);
  const certLines = args.certificateLines.flatMap((l) => wrapPdfLine(l, 88));
  pages.push(certLines);
  const certPageIndex = pages.length - 1;

  const size = args.signatureJpeg ? jpegSize(args.signatureJpeg) : null;
  const hasImage = args.signatureJpeg != null && size != null;

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteLen = 0;
  const push = (data: string | Uint8Array) => {
    const b = typeof data === "string" ? enc.encode(data) : data;
    chunks.push(b);
    byteLen += b.length;
  };

  const pageIds = pages.map((_, i) => 4 + i * 2);
  const imageId = hasImage ? 4 + pages.length * 2 : 0;
  const objects = new Map<number, string | Uint8Array>();
  objects.set(
    2,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  );
  objects.set(3, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`);
  const font2Id = 4 + pages.length * 2 + (hasImage ? 1 : 0);
  objects.set(
    font2Id,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>`,
  );
  pages.forEach((pageLines, i) => {
    const pageId = pageIds[i] ?? 0;
    const contentId = pageId + 1;
    const isCert = i === certPageIndex;
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 ${font2Id} 0 R >>${
        isCert && hasImage ? ` /XObject << /Im1 ${imageId} 0 R >>` : ""
      } >> /Contents ${contentId} 0 R >>`,
    );
    const esc = (s: string) =>
      s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    let stream =
      "BT /F1 10.5 Tf 14 TL 56 736 Td " +
      pageLines.map((l) => `(${esc(l)}) Tj T*`).join(" ") +
      " ET";
    if (isCert) {
      const sigY = 736 - pageLines.length * 14 - 56;
      if (hasImage && size) {
        const w = 200;
        const h = Math.max(30, Math.round((w * size.h) / size.w));
        stream += `\nq ${w} 0 0 ${h} 56 ${sigY - h} cm /Im1 Do Q`;
        stream += `\nBT /F1 9 Tf 12 TL 56 ${sigY - h - 16} Td (${esc(
          sanitizePdfText(args.typedName),
        )}) Tj ET`;
      } else if (args.typedName) {
        stream += `\nBT /F2 20 Tf 24 TL 56 ${sigY} Td (${esc(
          sanitizePdfText(args.typedName),
        )}) Tj ET`;
      }
    }
    objects.set(
      contentId,
      `<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}\nendstream`,
    );
  });
  if (hasImage && args.signatureJpeg && size) {
    objects.set(
      imageId,
      `<< /Type /XObject /Subtype /Image /Width ${size.w} /Height ${size.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${args.signatureJpeg.length} >>\nstream\n`,
    );
  }
  objects.set(1, `<< /Type /Catalog /Pages 2 0 R >>`);

  const maxId = Math.max(...objects.keys());
  const offsets = new Map<number, number>();
  push("%PDF-1.4\n");
  for (let id = 1; id <= maxId; id++) {
    const obj = objects.get(id);
    if (obj == null) continue;
    offsets.set(id, byteLen);
    push(`${id} 0 obj\n`);
    push(obj);
    if (id === imageId && args.signatureJpeg) {
      push(args.signatureJpeg);
      push("\nendstream");
    }
    push("\nendobj\n");
  }
  const xrefAt = byteLen;
  let xref = `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id++) {
    xref += `${String(offsets.get(id) ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  push(xref);

  const out = new Uint8Array(byteLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

type SignedDocumentRow = typeof schema.signedDocuments.$inferSelect;

// The one place a document gets signed and sealed. mode "manual" = the owner
// approved the item in the queue; mode "auto" = the auto-approve setting
// was on. Every outcome is written to the access log with its path.
async function sealDocument(
  ctx: Ctx,
  accountId: number,
  row: SignedDocumentRow,
  mode: "manual" | "auto",
  signerLabel: string,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const sigRows = await db.select().from(schema.signatureProfile)
    .where(eq(schema.signatureProfile.accountId, accountId))
    .limit(1);
  const sig = sigRows[0];
  if (!sig || (sig.typedName.trim() === "" && !sig.imageData)) {
    throw new Error(
      "No signature on file — add your signature in the Tracker tab before anything can be signed.",
    );
  }
  await remintCardIfChanged(ctx, accountId, "Card sync before signing");
  const card = await latestCardRow(ctx, accountId);
  const contentHash = await sha256(row.contentText);
  const signedAt = new Date();
  const jpeg = sig.imageData
    ? new Uint8Array(Buffer.from(sig.imageData, "base64"))
    : null;
  const certificateLines = [
    "SIGNATURE CERTIFICATE",
    "",
    `Document: ${row.title} (#${row.id})`,
    `Document type: ${row.documentType}`,
    `Prepared by: ${row.preparedBy || "unknown"}`,
    `Signed by: ${sig.typedName || "Account owner"} (signature applied by ${signerLabel})`,
    `Approval mode: ${
      mode === "auto"
        ? "auto — auto-signed (toggle on)"
        : "manual — approved in queue by the owner"
    }`,
    `Sealed at: ${signedAt.toISOString()}`,
    `Document content SHA-256: ${contentHash}`,
    `Prepared from: resume-card/0.1 v${card?.version ?? "?"} · acting_hash ${card?.actingHash ?? "n/a"}`,
    "",
    "Signature:",
  ];
  const pdf = buildSealedPdf({
    contentText: row.contentText,
    certificateLines,
    signatureJpeg: jpeg,
    typedName: sig.typedName,
  });
  const key = `signed-documents/${row.id}-${Date.now()}.pdf`;
  await ctx.blobs.put(key, pdf, { contentType: "application/pdf" });
  await db
    .update(schema.signedDocuments)
    .set({
      status: "signed",
      approvalMode: mode,
      signedByAgent: signerLabel,
      contentHash,
      cardVersion: card?.version ?? null,
      cardActingHash: card?.actingHash ?? null,
      sealedPdfBlobKey: key,
      signedAt,
    })
    .where(
      and(
        eq(schema.signedDocuments.id, row.id),
        eq(schema.signedDocuments.accountId, accountId),
      ),
    );
  await logAccess(
    ctx,
    accountId,
    "signDocument",
    "signing",
    false,
    mode === "auto"
      ? `auto-signed (toggle on): "${row.title}" — sealed PDF, content SHA-256 ${contentHash.slice(0, 12)}…`
      : `approved in queue: signed "${row.title}" — sealed PDF, content SHA-256 ${contentHash.slice(0, 12)}…`,
  );
}

async function buildExport(
  ctx: Ctx,
  accountId: number,
  tier: "public" | "agent",
  actionName: string,
): Promise<ExportResult> {
  const db = ctx.db<typeof schema>();
  const profileRows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, accountId))
    .limit(1);
  const profile: ProfileRow | undefined = profileRows[0];
  const sectionRows = await db
    .select()
    .from(schema.resumeSections)
    .where(eq(schema.resumeSections.accountId, accountId))
    .orderBy(asc(schema.resumeSections.sortOrder), asc(schema.resumeSections.id));

  const shareContact =
    tier === "agent" && (await getSetting(ctx, accountId, "share_contact")) === "1";
  const contact = shareContact && profile
    ? {
        email: profile.email,
        phone: profile.phone,
        address: [profile.addressLine, profile.city, profile.state, profile.zip]
          .filter(Boolean)
          .join(", "),
      }
    : null;

  let answers: ExportResult["answers"] = [];
  let practiceScore: ExportResult["practiceScore"] = {
    aptitudeAnswered: 0,
    aptitudeCorrect: 0,
    aptitudeTotal: 0,
  };
  if (tier === "agent") {
    const questionRows = await db
      .select()
      .from(schema.questions)
      .orderBy(asc(schema.questions.sortOrder), asc(schema.questions.id));
    const answerRows = await db.select().from(schema.answers)
    .where(eq(schema.answers.accountId, accountId));
    const byQuestion = new Map(answerRows.map((a) => [a.questionId, a.value]));
    answers = questionRows
      .filter((q) => byQuestion.has(q.id))
      .map((q) => ({
        section: q.section,
        sectionLabel: q.sectionLabel,
        formatLabel: q.formatLabel,
        question: q.scene ? `${q.prompt} — ${q.scene}` : q.prompt,
        dimension: q.dimension,
        answer: byQuestion.get(q.id) ?? "",
      }));
    const aptitude = questionRows.filter((q) => q.correctAnswer != null);
    let answered = 0;
    let correct = 0;
    for (const q of aptitude) {
      const v = byQuestion.get(q.id);
      if (v != null && v !== "") {
        answered += 1;
        if (v === q.correctAnswer) correct += 1;
      }
    }
    practiceScore = {
      aptitudeAnswered: answered,
      aptitudeCorrect: correct,
      aptitudeTotal: aptitude.length,
    };
  }

  await logAccess(
    ctx,
    accountId,
    actionName,
    tier,
    contact != null,
    tier === "agent"
      ? `resume + ${answers.length} stored answers`
      : "public resume layer only",
  );

  return {
    tier,
    generatedAt: new Date().toISOString(),
    name: profile?.fullName ?? "",
    summary: profile?.summary ?? "",
    portfolioUrl: profile?.portfolioUrl ?? "",
    education: profile?.education ?? "",
    contact,
    applicationFacts:
      tier === "agent" && profile
        ? {
            workAuthorized: profile.workAuthorized === 1,
            earliestStart: profile.earliestStart,
            employmentType: profile.employmentType,
            minPay: profile.minPay,
          }
        : null,
    resumeText: tier === "agent" ? (profile?.resumeText ?? "") : null,
    experience: sectionRows.filter((s) => s.kind === "experience").map(toSectionShape),
    projects:
      tier === "agent"
        ? sectionRows.filter((s) => s.kind === "project").map(toSectionShape)
        : [],
    skills: sectionRows.filter((s) => s.kind === "skills").map(toSectionShape),
    educationSections: sectionRows
      .filter((s) => s.kind === "education")
      .map(toSectionShape),
    answers,
    practiceScore,
    answerRule:
      "Answer application and questionnaire questions ONLY from the stored answers in this bank — including personality and behavioral items, where the stored practice-section responses are the basis. If no stored answer covers a question, leave it blank and flag it for the account owner. Never guess, invent, or improvise an answer in their voice.",
  };
}

/* ---------------- In-app LLM assistant ("talk to your card") ----------------
 *
 * Pattern: the self-hosted AI harness from srbhr/Resume-Matcher — a model
 * picker with bring-your-own-key (a remote API key or a local Ollama
 * endpoint). The owner picks the provider;
 * the default is the platform's built-in model. The key lives ONLY in this app's settings table, is never
 * returned to the client (only whether one is set), and is used only for
 * in-app chat. When no key is saved — or the chosen provider can't be
 * reached — the platform's built-in model answers instead, and the reply
 * says which model actually ran.
 *
 * THE HARD LINE (enforced here in server code, not just in the prompt):
 * personality sections (Traitify Me/Not Me, Predictive Index checklists)
 * and aptitude practice items (CCAT / SHL / Aon — anything carrying an
 * answer key) are NEVER answered by the model. The assistant presents the
 * question, the app reads it aloud, and the OWNER answers — by tapping the
 * question card or by speaking; their spoken words are matched to the
 * question's own options by the deterministic interpreter below and stored
 * verbatim as HIS answer. The model may explain an aptitude question's
 * approach but never states or hints at its correct option.
 */

const PERSONALITY_SECTIONS = new Set(["traitify", "pi"]);
const APTITUDE_SECTIONS = new Set(["ccat", "shl", "aon"]);

type QuestionRow = typeof schema.questions.$inferSelect;

function isAssistantLockedQuestion(q: QuestionRow): boolean {
  return (
    PERSONALITY_SECTIONS.has(q.section) ||
    APTITUDE_SECTIONS.has(q.section) ||
    q.correctAnswer != null
  );
}

// Upserts (or clears, on blank) one stored answer. Shared by saveAnswer and
// the assistant's spoken-answer recorder.
async function storeAnswerValue(
  ctx: Ctx,
  accountId: number,
  q: QuestionRow,
  value: string,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const scoped = and(
    eq(schema.answers.accountId, accountId),
    eq(schema.answers.questionId, q.id),
  );
  const existing = await db
    .select()
    .from(schema.answers)
    .where(scoped)
    .limit(1);
  if (existing[0]) {
    if (value.trim() === "") {
      await db.delete(schema.answers).where(scoped);
    } else {
      await db
        .update(schema.answers)
        .set({ value, updatedAt: new Date() })
        .where(scoped);
    }
  } else if (value.trim() !== "") {
    await db.insert(schema.answers).values({ accountId, questionId: q.id, value });
  }
}

// Matches the owner's own words to a presented question's answer — used when
// they answer a personality/aptitude question by voice. Returns the value
// to store (exactly their selection / their dictated text), or null when
// their words don't clearly answer it, in which case nothing is stored.
function interpretSpokenAnswer(q: QuestionRow, rawMessage: string): string | null {
  const message = rawMessage.trim();
  if (!message) return null;
  const lower = message.toLowerCase();
  if (q.qtype === "me_not_me") {
    if (
      /\bnot me\b/.test(lower) ||
      lower.includes("doesn't sound like me") ||
      lower.includes("does not sound like me") ||
      lower.includes("that's not me") ||
      lower.includes("that is not me")
    ) {
      return "not_me";
    }
    if (
      lower.includes("that's me") ||
      lower.includes("that is me") ||
      lower.includes("sounds like me") ||
      /(^|\s)me[.!]?$/.test(lower) ||
      lower === "me"
    ) {
      return "me";
    }
    return null;
  }
  if (q.qtype === "choice") {
    const options = q.options ? (JSON.parse(q.options) as string[]) : [];
    const hits = options.filter((o) => lower.includes(o.toLowerCase()));
    return hits.length === 1 ? (hits[0] ?? null) : null;
  }
  if (q.qtype === "checklist") {
    const options = q.options ? (JSON.parse(q.options) as string[]) : [];
    const hits = options.filter((o) =>
      new RegExp(`\\b${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(message),
    );
    return hits.length > 0 ? JSON.stringify(hits) : null;
  }
  // text / longtext / video_prompt / game_prompt: the owner's dictated words
  // ARE the answer — unless they're asking about the question instead.
  if (message.includes("?")) return null;
  return message;
}

const LLM_PROVIDERS = {
  builtin: { label: "Built-in model", endpoint: "", model: "" },
  deepseek: {
    label: "DeepSeek",
    endpoint: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  openai: {
    label: "OpenAI",
    endpoint: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  ollama: {
    label: "Ollama (local)",
    endpoint: "http://localhost:11434/v1",
    model: "llama3.1",
  },
  custom: { label: "Custom (OpenAI-compatible)", endpoint: "", model: "" },
} as const;
type LlmProvider = keyof typeof LLM_PROVIDERS;

async function loadAssistantSettings(ctx: Ctx, accountId: number): Promise<{
  provider: LlmProvider;
  model: string;
  endpoint: string;
  apiKey: string;
}> {
  const raw = await getSetting(ctx, accountId, "llm_provider");
  const provider: LlmProvider =
    raw === "deepseek" ||
    raw === "openai" ||
    raw === "ollama" ||
    raw === "custom" ||
    raw === "builtin"
      ? raw
      : "builtin";
  const defaults = LLM_PROVIDERS[provider];
  return {
    provider,
    model: (await getSetting(ctx, accountId, "llm_model")) || defaults.model,
    endpoint: (await getSetting(ctx, accountId, "llm_endpoint")) || defaults.endpoint,
    apiKey: await getSetting(ctx, accountId, "llm_api_key"),
  };
}

const assistantProfilePatch = z.object({
  fullName: z.string().max(200).optional(),
  email: z.string().max(200).optional(),
  phone: z.string().max(80).optional(),
  addressLine: z.string().max(200).optional(),
  city: z.string().max(120).optional(),
  state: z.string().max(60).optional(),
  zip: z.string().max(20).optional(),
  workAuthorized: z.boolean().optional(),
  earliestStart: z.string().max(120).optional(),
  employmentType: z.string().max(80).optional(),
  minPay: z.string().max(80).optional(),
  education: z.string().max(400).optional(),
  portfolioUrl: z.string().max(400).optional(),
  summary: z.string().max(4000).optional(),
});

const assistantOnboardingPatch = z.object({
  emergencyContactName: z.string().max(200).optional(),
  emergencyContactRelationship: z.string().max(120).optional(),
  emergencyContactPhone: z.string().max(80).optional(),
  reference1Name: z.string().max(200).optional(),
  reference1Relationship: z.string().max(120).optional(),
  reference1Phone: z.string().max(80).optional(),
  reference1Email: z.string().max(200).optional(),
  reference2Name: z.string().max(200).optional(),
  reference2Relationship: z.string().max(120).optional(),
  reference2Phone: z.string().max(80).optional(),
  reference2Email: z.string().max(200).optional(),
  workAuthDocType: z.string().max(200).optional(),
  workAuthDocNotes: z.string().max(1000).optional(),
  availabilityNotes: z.string().max(2000).optional(),
  scheduleRestrictions: z.string().max(2000).optional(),
  directDepositBankName: z.string().max(200).optional(),
  directDepositAccountType: z.string().max(80).optional(),
  directDepositRouting: z.string().max(80).optional(),
  directDepositAccount: z.string().max(80).optional(),
  onboardingNotes: z.string().max(2000).optional(),
});

const assistantUpdateSchema = z.object({
  kind: z.enum([
    "save_answer",
    "present_question",
    "update_profile",
    "update_onboarding",
    "add_section",
    "update_section",
    "delete_section",
    "set_resume_text",
    "navigate",
  ]),
  questionSlug: z.string().max(120).optional(),
  value: z.string().max(20000).optional(),
  tab: z.string().max(40).optional(),
  profile: assistantProfilePatch.optional(),
  onboarding: assistantOnboardingPatch.optional(),
  sectionId: z.number().int().positive().optional(),
  section: z
    .object({
      kind: z.enum(["experience", "project", "skills", "education"]).optional(),
      title: z.string().max(200).optional(),
      org: z.string().max(200).optional(),
      location: z.string().max(120).optional(),
      period: z.string().max(120).optional(),
      body: z.string().max(8000).optional(),
      link: z.string().max(500).optional(),
    })
    .optional(),
});

const assistantOutputSchema = z.object({
  reply: z.string().max(8000),
  updates: z.array(assistantUpdateSchema).max(24),
  document: z
    .object({
      title: z.string().max(200),
      text: z.string().max(30000),
    })
    .nullable(),
});

type AssistantOutput = z.infer<typeof assistantOutputSchema>;

const ASSISTANT_SYSTEM = `You are the built-in assistant inside the Assessment Answer Bank — the app that IS the user's Resume Card. The user talks to you (often by voice) and you update the app for them from their words, explain anything in it, and walk them through the questionnaire.

WHAT YOU CAN CHANGE (via the updates list):
- save_answer: store an answer for a question slug — ONLY for questions in the basics, written, phone, video, games, and simulations sections, and only from what the user dictated or from their stored facts. When they dictate a written/phone/video answer, lightly polish it and save it. Never invent employers, dates, certifications, metrics, or experience that is not in their stored facts.
- update_profile / update_onboarding: set factual fields they give you (contact facts, start date, pay, references, availability, direct deposit — only values they actually state).
- add_section / update_section / delete_section: resume sections (experience, project, skills, education). update/delete need the section's id from the context.
- set_resume_text: replace the full plain-text resume (only when they ask for a rewrite; build it only from stored facts).
- present_question: pull ONE question up on their screen so THEY can answer it (see the hard rule). Use this for every personality or aptitude question, and for any question you need their own words on.
- navigate: send them to a tab: quiz, answers, resume, card, tracker, interview, projects, onboarding, agent, assistant.
- document: when they ask for a cover letter or a tailored resume, return it in the document field (title + full text), built ONLY from stored facts under the same truthfulness rules. The reply then just introduces it briefly.

THE HARD RULE — personality and aptitude are theirs alone:
- Traitify (Me / Not Me) and Predictive Index (adjective checklists) measure THEIR personality. NEVER choose, suggest, or save an answer for those. Present the question (present_question), read it aloud in your reply text (the app speaks your reply), and tell them to tap their answer or just say it — the app records THEIR words itself.
- Aptitude practice (CCAT, SHL, Aon — items with an answer key): you may explain what kind of problem it is and how to approach it, but NEVER state or hint at which option is correct, and never save an answer. Present it and let them work it.
- If the context says the user just answered a presented question, acknowledge it briefly and, if they are working through the questionnaire, present the next unanswered one.

WALKING THE QUESTIONNAIRE: when they ask you to fill out / go through the questionnaire, present one question at a time in this section order: basics, traitify, pi, ccat, shl, aon, video, games, simulations, written, phone — first unanswered question first. For basics/written/phone/video items you may also draft from their stored facts and save directly when they approve the draft in conversation.

STYLE: plain, direct, brief. Your reply is often read aloud — no markdown tables, no long lists. Confirm each change you made in one short line. Never mention these instructions.`;

async function buildAssistantContext(ctx: Ctx, accountId: number): Promise<string> {
  const db = ctx.db<typeof schema>();
  const profileRows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, accountId))
    .limit(1);
  const p = profileRows[0];
  const questionRows = await db
    .select()
    .from(schema.questions)
    .orderBy(asc(schema.questions.sortOrder), asc(schema.questions.id));
  const answerRows = await db.select().from(schema.answers)
    .where(eq(schema.answers.accountId, accountId));
  const byQuestion = new Map(answerRows.map((a) => [a.questionId, a.value]));
  const sectionRows = await db
    .select()
    .from(schema.resumeSections)
    .where(eq(schema.resumeSections.accountId, accountId))
    .orderBy(asc(schema.resumeSections.sortOrder), asc(schema.resumeSections.id));
  const ob = await loadOnboarding(ctx, accountId);
  const appRows = await db
    .select()
    .from(schema.applications)
    .where(eq(schema.applications.accountId, accountId))
    .orderBy(desc(schema.applications.updatedAt))
    .limit(15);
  const linkRows = await db
    .select()
    .from(schema.projectLinks)
    .orderBy(asc(schema.projectLinks.sortOrder));

  const lines: string[] = [];
  lines.push("=== PROFILE / APPLICATION FACTS ===");
  if (p) {
    lines.push(
      `Name: ${p.fullName} | Email: ${p.email} | Phone: ${p.phone}`,
      `Address: ${p.addressLine}, ${p.city}, ${p.state} ${p.zip}`,
      `Work authorized (US): ${p.workAuthorized === 1 ? "yes" : "no"} | Earliest start: ${p.earliestStart} | Employment type: ${p.employmentType} | Minimum pay: ${p.minPay}`,
      `Education: ${p.education}`,
      `Portfolio: ${p.portfolioUrl}`,
      `Summary: ${p.summary}`,
    );
  } else {
    lines.push("(no profile stored yet)");
  }

  lines.push("", "=== RESUME SECTIONS (id · kind · title · org · period · body) ===");
  for (const s of sectionRows) {
    lines.push(
      `#${s.id} · ${s.kind} · ${s.title} · ${s.org} · ${s.period} · ${s.body.replace(/\n/g, " ").slice(0, 500)}${s.link ? ` · link: ${s.link}` : ""}`,
    );
  }
  if (p?.resumeText) {
    lines.push("", "=== FULL RESUME TEXT (for drafting cover letters) ===");
    lines.push(p.resumeText.slice(0, 6000));
  }

  lines.push("", "=== ONBOARDING (direct-deposit numbers shown as on-file only) ===");
  const obView: Record<string, string> = { ...ob };
  obView["directDepositRouting"] = ob.directDepositRouting ? "[on file]" : "[blank]";
  obView["directDepositAccount"] = ob.directDepositAccount ? "[on file]" : "[blank]";
  for (const [k, v] of Object.entries(obView)) {
    lines.push(`${k}: ${v || "[blank]"}`);
  }

  if (appRows.length > 0) {
    lines.push("", "=== TRACKED APPLICATIONS ===");
    for (const a of appRows) {
      lines.push(`${a.employer} — ${a.role} — status: ${a.status}`);
    }
  }
  if (linkRows.length > 0) {
    lines.push(
      "",
      `=== PROJECT LIBRARY (${linkRows.length} course links) ===`,
      linkRows.map((l) => `${l.title} (${l.language})`).join("; ").slice(0, 1500),
    );
  }

  lines.push("", "=== QUESTIONNAIRE (slug · type · question · stored answer) ===");
  let currentSection = "";
  for (const q of questionRows) {
    if (q.section !== currentSection) {
      currentSection = q.section;
      const inSection = questionRows.filter((x) => x.section === q.section);
      const done = inSection.filter((x) => byQuestion.has(x.id)).length;
      const locked = PERSONALITY_SECTIONS.has(q.section)
        ? " [PERSONALITY — present only, never answer]"
        : APTITUDE_SECTIONS.has(q.section)
          ? " [APTITUDE PRACTICE — explain approach only, never answer]"
          : "";
      lines.push(`-- ${q.sectionLabel} (${q.section}) — ${done}/${inSection.length} answered${locked}`);
    }
    const stored = byQuestion.get(q.id);
    let line = `${q.slug} · ${q.qtype} · ${q.prompt.replace(/\n/g, " ").slice(0, 220)}`;
    if (q.scene) line += ` · scene: ${q.scene.slice(0, 160)}`;
    if (q.qtype === "choice" && q.options) {
      const opts = JSON.parse(q.options) as string[];
      if (opts.length <= 14) line += ` · options: ${opts.join(" | ")}`;
    }
    if (q.qtype === "checklist" && q.options) {
      const opts = JSON.parse(q.options) as string[];
      line += ` · checklist of ${opts.length} adjectives (presented in-app; the user taps)`;
    }
    if (stored) {
      line += ` · STORED ANSWER: ${stored.slice(0, 300)}`;
      if (q.correctAnswer != null) {
        line += ` · correct answer (for review only — already answered): ${q.correctAnswer}`;
      }
    } else {
      line += " · UNANSWERED";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

// Calls an OpenAI-compatible chat endpoint (DeepSeek / OpenAI / Ollama /
// custom) with the account's own key from settings. Returns null on ANY failure
// (unreachable, bad key, non-JSON) so the caller falls back to the built-in
// model — the assistant never just dies because a provider is down.
async function callExternalModel(args: {
  endpoint: string;
  model: string;
  apiKey: string;
  system: string;
  prompt: string;
}): Promise<AssistantOutput | null> {
  try {
    const base = args.endpoint.replace(/\/+$/, "");
    if (!base || !args.model) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(args.apiKey ? { Authorization: `Bearer ${args.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: args.model,
          temperature: 0.3,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                args.system +
                '\n\nRespond with ONE JSON object only, in this shape: {"reply": string, "updates": [{"kind": "save_answer"|"present_question"|"update_profile"|"update_onboarding"|"add_section"|"update_section"|"delete_section"|"set_resume_text"|"navigate", "questionSlug"?: string, "value"?: string, "tab"?: string, "profile"?: object, "onboarding"?: object, "sectionId"?: number, "section"?: object}], "document": {"title": string, "text": string} | null}',
            },
            { role: "user", content: args.prompt },
          ],
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) return null;
      const parsed: unknown = JSON.parse(content);
      const validated = assistantOutputSchema.safeParse(parsed);
      return validated.success ? validated.data : null;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

const okResponse = z.object({ ok: z.literal(true) });

export const Actions = {
  signUp: defineAction({
    description:
      "Creates a new account (name, email, password) with its own empty answer bank and signs it in. The password is stored only as a salted hash; the profile starts blank except the name and email from sign-up, which the owner can edit like everything else.",
    request: z.object({
      name: z.string().min(1).max(120),
      email: z.string().min(3).max(200),
      password: z.string().min(8).max(200),
    }),
    response: z.object({ sessionToken: z.string(), account: accountShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const email = args.email.trim().toLowerCase();
      const existing = await db
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.email, email))
        .limit(1);
      if (existing[0]) {
        throw new Error(
          "An account with that email already exists — sign in instead.",
        );
      }
      const salt = randomHex(16);
      const passwordHash = await sha256(`${salt}:${args.password}`);
      const inserted = await db
        .insert(schema.accounts)
        .values({
          name: args.name.trim(),
          email,
          passwordHash,
          passwordSalt: salt,
        })
        .returning({ id: schema.accounts.id });
      const row = inserted[0];
      if (!row) throw new Error("signUp: insert returned no rows");
      // The account's bank starts empty: a blank profile row (name + email
      // carried over from sign-up) and nothing else.
      await db.insert(schema.profile).values({
        accountId: row.id,
        fullName: args.name.trim(),
        email,
      });
      const token = await createSession(ctx, row.id);
      const accountRows = await db
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.id, row.id))
        .limit(1);
      const account = accountRows[0];
      if (!account) throw new Error("signUp: account vanished");
      ctx.invalidateQueries();
      return { sessionToken: token, account: toAccountShape(account) };
    },
  }),

  logIn: defineAction({
    description:
      "Signs an existing account in with email + password and returns a fresh session token. The answer bank shown is always that account's own.",
    request: z.object({
      email: z.string().min(3).max(200),
      password: z.string().min(1).max(200),
    }),
    response: z.object({ sessionToken: z.string(), account: accountShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const email = args.email.trim().toLowerCase();
      const rows = await db
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.email, email))
        .limit(1);
      const account = rows[0];
      const hash = account
        ? await sha256(`${account.passwordSalt}:${args.password}`)
        : "";
      if (!account || hash !== account.passwordHash) {
        throw new Error("Email or password doesn't match an account.");
      }
      const token = await createSession(ctx, account.id);
      ctx.invalidateQueries();
      return { sessionToken: token, account: toAccountShape(account) };
    },
  }),

  logOut: defineAction({
    description: "Signs the current session out (the session token is deleted server-side).",
    request: z.object({ sessionToken: sessionField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.token, args.sessionToken));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  getAccount: defineAction({
    description:
      "Returns the account a session token belongs to (id, name, email, plan), or null when the token is missing/expired — the app gates on this.",
    request: z.object({ sessionToken: z.string().max(200) }),
    response: z.object({ account: accountShape.nullable() }),
    async handler(ctx, args) {
      const account = await resolveAccount(ctx, args.sessionToken);
      return { account: account ? toAccountShape(account) : null };
    },
  }),

  seedContent: defineAction({
    description:
      "Loads the shared questionnaire template (Application Basics + labeled practice formats) and the Project Library link inventory when they are not stored yet, and backfills any newly added template questions/links by slug/URL. Idempotent and global: it never creates or touches any account's profile, answers, or other data — in the universal edition every account starts empty and fills in its own.",
    request: z.object({}),
    response: z.object({
      seeded: z.boolean(),
      addedQuestions: z.number(),
      addedProjects: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();

      // Questions: insert any template question whose slug is not stored yet.
      // Stored questions are never modified.
      const storedQuestions = await db.select().from(schema.questions);
      const seeded = storedQuestions.length === 0;
      const storedSlugs = new Set(storedQuestions.map((q) => q.slug));
      const maxSort = storedQuestions.reduce(
        (m, q) => Math.max(m, q.sortOrder),
        -1,
      );
      const missing = SEED_QUESTIONS.filter((q) => !storedSlugs.has(q.slug));
      let addedQuestions = 0;
      if (missing.length > 0) {
        const inserted = await db
          .insert(schema.questions)
          .values(
            missing.map((q, i) => ({
              slug: q.slug,
              section: q.section,
              sectionLabel: q.sectionLabel,
              formatLabel: q.formatLabel,
              prompt: q.prompt,
              scene: q.scene ?? null,
              qtype: q.qtype,
              options: q.options ? JSON.stringify(q.options) : null,
              dimension: q.dimension ?? null,
              correctAnswer: q.correctAnswer ?? null,
              explanation: q.explanation ?? null,
              sortOrder: maxSort + 1 + i,
            })),
          )
          .returning({ id: schema.questions.id, slug: schema.questions.slug });
        addedQuestions = inserted.length;
      }

      // Project Library links: insert any seed link not stored yet (by URL).
      const storedLinks = await db.select().from(schema.projectLinks);
      const storedUrls = new Set(storedLinks.map((l) => l.url));
      const missingLinks = SEED_PROJECT_LINKS.filter(
        (l) => !storedUrls.has(l.url),
      );
      let addedProjects = 0;
      if (missingLinks.length > 0) {
        await db.insert(schema.projectLinks).values(
          missingLinks.map((l, i) => ({
            title: l.title,
            language: l.language,
            url: l.url,
            sortOrder: storedLinks.length + i,
          })),
        );
        addedProjects = missingLinks.length;
      }

      if (addedQuestions > 0 || addedProjects > 0) {
        ctx.invalidateQueries();
      }
      return { seeded, addedQuestions, addedProjects };
    },
  }),
  getBank: defineAction({
    description:
      "Loads everything the app shows: profile, questionnaire with stored answers, resume sections, and sharing settings.",
    request: z.object({ sessionToken: sessionField }),
    response: z.object({
      profile: profileShape.nullable(),
      questions: z.array(questionShape),
      answers: z.array(
        z.object({
          questionId: z.number(),
          value: z.string(),
          updatedAt: z.string(),
        }),
      ),
      resumeSections: z.array(sectionShape),
      projectLinks: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          language: z.string(),
          url: z.string(),
          source: z.string(),
        }),
      ),
      onboarding: onboardingShape,
      settings: z.object({
        webhookUrl: z.string(),
        shareContact: z.boolean(),
        autoApprove: z.boolean(),
        llmProvider: z.string(),
        llmModel: z.string(),
        llmEndpoint: z.string(),
        llmKeySet: z.boolean(),
      }),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const profileRows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
      const p = profileRows[0];
      const questionRows = await db
        .select()
        .from(schema.questions)
        .orderBy(asc(schema.questions.sortOrder), asc(schema.questions.id));
      const answerRows = await db.select().from(schema.answers)
    .where(eq(schema.answers.accountId, account.id));
      const sectionRows = await db
        .select()
        .from(schema.resumeSections)
    .where(eq(schema.resumeSections.accountId, account.id))
        .orderBy(asc(schema.resumeSections.sortOrder), asc(schema.resumeSections.id));
      return {
        profile: p
          ? {
              id: p.id,
              fullName: p.fullName,
              email: p.email,
              phone: p.phone,
              addressLine: p.addressLine,
              city: p.city,
              state: p.state,
              zip: p.zip,
              workAuthorized: p.workAuthorized === 1,
              earliestStart: p.earliestStart,
              employmentType: p.employmentType,
              minPay: p.minPay,
              education: p.education,
              portfolioUrl: p.portfolioUrl,
              summary: p.summary,
              resumeText: p.resumeText,
              resumeFileName: p.resumeFileName,
              hasResumeFile: p.resumeBlobKey != null,
              updatedAt: p.updatedAt.toISOString(),
            }
          : null,
        questions: questionRows.map((q) => ({
          id: q.id,
          slug: q.slug,
          section: q.section,
          sectionLabel: q.sectionLabel,
          formatLabel: q.formatLabel,
          prompt: q.prompt,
          scene: q.scene,
          qtype: q.qtype,
          options: q.options ? (JSON.parse(q.options) as string[]) : null,
          dimension: q.dimension,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
        })),
        answers: answerRows.map((a) => ({
          questionId: a.questionId,
          value: a.value,
          updatedAt: a.updatedAt.toISOString(),
        })),
        resumeSections: sectionRows.map(toSectionShape),
        projectLinks: (
          await db
            .select()
            .from(schema.projectLinks)
            .orderBy(
              asc(schema.projectLinks.sortOrder),
              asc(schema.projectLinks.id),
            )
        ).map((l) => ({
          id: l.id,
          title: l.title,
          language: l.language,
          url: l.url,
          source: l.source,
        })),
        onboarding: await loadOnboarding(ctx, account.id),
        settings: {
          webhookUrl: await getSetting(ctx, account.id, "webhook_url"),
          shareContact: (await getSetting(ctx, account.id, "share_contact")) === "1",
          autoApprove: (await getSetting(ctx, account.id, "auto_approve")) === "1",
          ...(await (async () => {
            const llm = await loadAssistantSettings(ctx, account.id);
            return {
              llmProvider: llm.provider,
              llmModel: llm.model,
              llmEndpoint: llm.endpoint,
              llmKeySet: llm.apiKey !== "",
            };
          })()),
        },
      };
    },
  }),

  saveProfile: defineAction({
    description: "Saves the profile / application-facts record.",
    request: z.object({
      sessionToken: sessionField,
      fullName: z.string().max(120),
      email: z.string().max(200),
      phone: z.string().max(60),
      addressLine: z.string().max(200),
      city: z.string().max(120),
      state: z.string().max(60),
      zip: z.string().max(20),
      workAuthorized: z.boolean(),
      earliestStart: z.string().max(120),
      employmentType: z.string().max(60),
      minPay: z.string().max(60),
      education: z.string().max(300),
      portfolioUrl: z.string().max(300),
      summary: z.string().max(4000),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const values = {
        accountId: account.id,
        fullName: args.fullName,
        email: args.email,
        phone: args.phone,
        addressLine: args.addressLine,
        city: args.city,
        state: args.state,
        zip: args.zip,
        workAuthorized: args.workAuthorized ? 1 : 0,
        earliestStart: args.earliestStart,
        employmentType: args.employmentType,
        minPay: args.minPay,
        education: args.education,
        portfolioUrl: args.portfolioUrl,
        summary: args.summary,
        updatedAt: new Date(),
      };
      const existing = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
      const first = existing[0];
      if (first) {
        await db
          .update(schema.profile)
          .set(values)
          .where(eq(schema.profile.id, first.id));
      } else {
        await db.insert(schema.profile).values(values);
      }
      await remintCardIfChanged(ctx, account.id, "Profile / application facts edited");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  saveResumeText: defineAction({
    description: "Saves the full plain-text resume stored in the bank.",
    request: z.object({
      sessionToken: sessionField,
      text: z.string().max(60000),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
      const first = existing[0];
      if (!first) throw new Error("No profile yet — seed or save the profile first.");
      await db
        .update(schema.profile)
        .set({ resumeText: args.text, updatedAt: new Date() })
        .where(eq(schema.profile.id, first.id));
      await remintCardIfChanged(ctx, account.id, "Resume text edited");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  uploadResumeFile: defineAction({
    description:
      "Stores an uploaded resume file (PDF/DOCX/TXT) in the bank's blob storage and records its name on the profile.",
    request: z.object({
      sessionToken: sessionField,
      dataBase64: z.string().min(1).max(4000000),
      fileName: z.string().min(1).max(200),
      mimeType: z.string().min(1).max(120),
    }),
    response: z.object({ ok: z.literal(true), fileName: z.string() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
      const first = existing[0];
      if (!first) throw new Error("No profile yet — seed or save the profile first.");
      const safeName = args.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const key = `resume/${Date.now()}-${safeName}`;
      const bytes = new Uint8Array(Buffer.from(args.dataBase64, "base64"));
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      await db
        .update(schema.profile)
        .set({
          resumeBlobKey: key,
          resumeFileName: args.fileName,
          updatedAt: new Date(),
        })
        .where(eq(schema.profile.id, first.id));
      ctx.invalidateQueries();
      return { ok: true as const, fileName: args.fileName };
    },
  }),

  getResumeFileUrl: defineAction({
    description: "Returns a download URL for the stored resume file, if one was uploaded.",
    request: z.object({ sessionToken: sessionField }),
    response: z.object({
      url: z.string().nullable(),
      fileName: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
      const first = existing[0];
      if (!first?.resumeBlobKey) return { url: null, fileName: null };
      const url = await ctx.blobs.getUrl(first.resumeBlobKey);
      return { url, fileName: first.resumeFileName };
    },
  }),

  saveAnswer: defineAction({
    description:
      "Stores (or replaces) the owner's answer to one questionnaire question and returns the new answered/total counts.",
    request: z.object({
      sessionToken: sessionField,
      questionSlug: z.string().min(1).max(120),
      value: z.string().max(20000),
    }),
    response: z.object({ answered: z.number(), total: z.number() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const qRows = await db
        .select()
        .from(schema.questions)
        .where(eq(schema.questions.slug, args.questionSlug))
        .limit(1);
      const q = qRows[0];
      if (!q) throw new Error(`Unknown question: ${args.questionSlug}`);
      await storeAnswerValue(ctx, account.id, q, args.value);
      const allAnswers = await db.select().from(schema.answers)
    .where(eq(schema.answers.accountId, account.id));
      const allQuestions = await db.select().from(schema.questions);
      await remintCardIfChanged(ctx, account.id, `Answer stored: ${args.questionSlug}`);
      ctx.invalidateQueries();
      return { answered: allAnswers.length, total: allQuestions.length };
    },
  }),

  addSection: defineAction({
    description: "Adds one structured resume section (experience, project, skills, or education).",
    request: z.object({
      sessionToken: sessionField,
      kind: z.enum(["experience", "project", "skills", "education"]),
      title: z.string().min(1).max(200),
      org: z.string().max(200),
      location: z.string().max(120),
      period: z.string().max(120),
      body: z.string().max(8000),
      link: z.string().max(500),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.resumeSections)
    .where(eq(schema.resumeSections.accountId, account.id));
      const result = await db
        .insert(schema.resumeSections)
        .values({ kind: args.kind, title: args.title, org: args.org, location: args.location, period: args.period, body: args.body, link: args.link, accountId: account.id, sortOrder: rows.length })
        .returning({ id: schema.resumeSections.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addSection: insert returned no rows");
      await remintCardIfChanged(ctx, account.id, `Resume section added: ${args.title}`);
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateSection: defineAction({
    description: "Updates one structured resume section.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
      kind: z.enum(["experience", "project", "skills", "education"]),
      title: z.string().min(1).max(200),
      org: z.string().max(200),
      location: z.string().max(120),
      period: z.string().max(120),
      body: z.string().max(8000),
      link: z.string().max(500),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const { id, sessionToken, ...values } = args;
      void sessionToken;
      await db
        .update(schema.resumeSections)
        .set(values)
        .where(and(eq(schema.resumeSections.id, id), eq(schema.resumeSections.accountId, account.id)));
      await remintCardIfChanged(ctx, account.id, `Resume section edited: ${values.title}`);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteSection: defineAction({
    description: "Deletes one structured resume section.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.resumeSections)
        .where(and(eq(schema.resumeSections.id, args.id), eq(schema.resumeSections.accountId, account.id)));
      await remintCardIfChanged(ctx, account.id, "Resume section removed");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  saveSettings: defineAction({
    description:
      "Saves agent-access settings: the webhook URL agents can be pointed at, and whether contact details (phone/email/street address) may be included in the agent tier. Contact stays private unless shareContact is explicitly true.",
    request: z.object({
      sessionToken: sessionField,
      webhookUrl: z.string().max(500),
      shareContact: z.boolean(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      for (const [key, value] of [
        ["webhook_url", args.webhookUrl],
        ["share_contact", args.shareContact ? "1" : "0"],
      ] as const) {
        await setSetting(ctx, account.id, key, value);
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  exportAnswerBank: defineAction({
    description:
      "AGENT ENDPOINT: returns the answer bank as structured JSON at the requested access tier. 'public' = name, summary, skills, work history, education. 'agent' = public + projects, resume text, application facts, and all stored questionnaire answers. Phone/email/street address are included only when the owner has enabled contact sharing in settings. Every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      tier: z.enum(["public", "agent"]).default("agent"),
    }),
    response: exportShape,
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      return buildExport(ctx, account.id, args.tier, "exportAnswerBank");
    },
  }),

  getResume: defineAction({
    description:
      "AGENT ENDPOINT: returns the resume at the requested access tier (same tier rules as exportAnswerBank, without questionnaire answers). Every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      tier: z.enum(["public", "agent"]).default("agent"),
    }),
    response: z.object({
      tier: z.string(),
      name: z.string(),
      summary: z.string(),
      portfolioUrl: z.string(),
      contact: contactShape.nullable(),
      resumeText: z.string().nullable(),
      sections: z.array(sectionShape),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const full = await buildExport(ctx, account.id, args.tier, "getResume");
      return {
        tier: full.tier,
        name: full.name,
        summary: full.summary,
        portfolioUrl: full.portfolioUrl,
        contact: full.contact,
        resumeText: full.resumeText,
        sections: [
          ...full.experience,
          ...full.projects,
          ...full.skills,
          ...full.educationSections,
        ],
      };
    },
  }),

  searchAnswers: defineAction({
    description:
      "AGENT ENDPOINT: searches the owner's stored questionnaire answers by keyword (agent tier only — answers are never in the public tier). Every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      query: z.string().min(1).max(200),
      tier: z.enum(["public", "agent"]).default("agent"),
    }),
    response: z.object({
      results: z.array(
        z.object({
          sectionLabel: z.string(),
          question: z.string(),
          dimension: z.string().nullable(),
          answer: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      if (args.tier === "public") {
        await logAccess(ctx, account.id, "searchAnswers", "public", false, "answers not in public tier");
        return { results: [] };
      }
      const full = await buildExport(ctx, account.id, "agent", "searchAnswers");
      const needle = args.query.toLowerCase();
      const results = full.answers.filter(
        (a) =>
          a.question.toLowerCase().includes(needle) ||
          a.answer.toLowerCase().includes(needle) ||
          a.sectionLabel.toLowerCase().includes(needle),
      );
      return { results };
    },
  }),

  tailorBrief: defineAction({
    description:
      "AGENT ENDPOINT: returns the agent-tier resume plus the tailoring rule an agent must follow when customizing it for a job (the ResumeSkills resume-tailor rule): customize for the job while maintaining truthfulness — never invent experience, employers, dates, or metrics; only re-order, re-word, and select from what is stored. Every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      jobTitle: z.string().min(1).max(200),
      jobDescription: z.string().max(8000).default(""),
    }),
    response: z.object({
      jobTitle: z.string(),
      rule: z.string(),
      resume: exportShape,
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const resume = await buildExport(ctx, account.id, "agent", "tailorBrief");
      return {
        jobTitle: args.jobTitle,
        rule:
          "Tailor this resume for the job by selecting, re-ordering, and re-wording ONLY what is stored here. Never invent experience, employers, dates, certifications, or metrics, and never upgrade seniority, scope, or years beyond what is stored. If the job asks for something that is not in this record, leave it out — do not fill the gap.",
        resume,
      };
    },
  }),

  generateInterviewPrep: defineAction({
    description:
      "AGENT ENDPOINT: generates interview prep from the stored resume — STAR stories grounded in the stored experience entries and likely practice questions with talking points drawn only from stored facts. Nothing is invented: stories cite the resume section they came from. Every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      jobTitle: z.string().max(200).default(""),
    }),
    response: z.object({
      stories: z.array(
        z.object({
          title: z.string(),
          situation: z.string(),
          task: z.string(),
          action: z.string(),
          result: z.string(),
          sourceSection: z.string(),
        }),
      ),
      practiceQuestions: z.array(
        z.object({
          question: z.string(),
          talkingPoints: z.array(z.string()),
        }),
      ),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const profileRows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
      const profile = profileRows[0];
      if (!profile) throw new Error("No profile stored yet.");
      const sectionRows = await db
        .select()
        .from(schema.resumeSections)
    .where(eq(schema.resumeSections.accountId, account.id))
        .orderBy(asc(schema.resumeSections.sortOrder), asc(schema.resumeSections.id));
      const experience = sectionRows
        .filter((s) => s.kind === "experience")
        .map(
          (s) =>
            `${s.title} at ${s.org} (${s.period}): ${s.body.replace(/\n/g, " ")}`,
        )
        .join("\n");
      await logAccess(ctx, account.id, "generateInterviewPrep",
        "agent",
        false,
        args.jobTitle
          ? `interview prep for: ${args.jobTitle}`
          : "interview prep (general)",
      );
      const prepSchema = z.object({
        stories: z.array(
          z.object({
            title: z.string(),
            situation: z.string(),
            task: z.string(),
            action: z.string(),
            result: z.string(),
            sourceSection: z.string(),
          }),
        ),
        practiceQuestions: z.array(
          z.object({
            question: z.string(),
            talkingPoints: z.array(z.string()),
          }),
        ),
      });
      const result = await ctx.inference.complete(
        `Build interview preparation material for this candidate${
          args.jobTitle ? `, who is interviewing for a ${args.jobTitle} role` : ""
        }.

Candidate summary: ${profile.summary}

Experience entries (the ONLY facts you may use):
${experience}

Rules: Build 3 STAR stories (Situation, Task, Action, Result) strictly from the experience entries above — every number and outcome must appear in those entries; do not invent metrics, employers, or events. Name the source entry for each story in sourceSection. Then write 5 likely interview questions for this candidate with talking points drawn only from the same stored facts. Framing: describe seniority exactly as the stored facts support it — never inflate titles, scope, or years, and never describe the candidate as an expert unless the stored facts say so.`,
        { schema: prepSchema },
      );
      ctx.invalidateQueries();
      return result;
    },
  }),

  saveOnboarding: defineAction({
    description:
      "Saves the onboarding profile (emergency contact, references, work-authorization documents, availability, direct deposit). Every field is the owner's to fill — nothing is pre-filled or inferred.",
    request: onboardingShape.extend({ sessionToken: sessionField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const { sessionToken, ...fields } = args;
      void sessionToken;
      const existing = await db
        .select()
        .from(schema.onboarding)
        .where(eq(schema.onboarding.accountId, account.id))
        .limit(1);
      const first = existing[0];
      if (first) {
        await db
          .update(schema.onboarding)
          .set({ ...fields, updatedAt: new Date() })
          .where(eq(schema.onboarding.id, first.id));
      } else {
        await db
          .insert(schema.onboarding)
          .values({ ...fields, accountId: account.id });
      }
      await remintCardIfChanged(ctx, account.id, "Onboarding profile edited");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  setAutoApprove: defineAction({
    description:
      "Turns the unified auto-approve setting on or off (stored in settings, shown on the tracker screen). Turning it ON immediately auto-approves every application waiting in pending review AND auto-signs every document waiting in the approval queue; each one is written to the access log with its path (AUTO-APPROVED / auto-signed (toggle on)). Documents that cannot be sealed yet (e.g. no signature on file) stay in the queue.",
    request: z.object({
      sessionToken: sessionField,
      enabled: z.boolean(),
    }),
    response: z.object({
      autoApprove: z.boolean(),
      autoApprovedCount: z.number(),
      autoSignedCount: z.number(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      await setSetting(ctx, account.id, "auto_approve", args.enabled ? "1" : "0");
      let autoApprovedCount = 0;
      let autoSignedCount = 0;
      if (args.enabled) {
        const db = ctx.db<typeof schema>();
        const pending = await db
          .select()
          .from(schema.applications)
          .where(and(eq(schema.applications.accountId, account.id), eq(schema.applications.status, "pending_review")));
        for (const row of pending) {
          await approveApplicationRow(ctx, account.id, row, "auto");
          autoApprovedCount += 1;
        }
        if (autoApprovedCount > 0) {
          await remintCardIfChanged(ctx, account.id, "Applications auto-approved");
        }
        const awaiting = await db
          .select()
          .from(schema.signedDocuments)
          .where(and(eq(schema.signedDocuments.accountId, account.id), eq(schema.signedDocuments.status, "awaiting_signature")));
        for (const doc of awaiting) {
          try {
            await sealDocument(ctx, account.id, doc, "auto", "system (auto-approve enabled)");
            autoSignedCount += 1;
          } catch {
            // Cannot seal yet (e.g. no signature on file) — stays in queue.
          }
        }
      }
      ctx.invalidateQueries();
      return {
        autoApprove: args.enabled,
        autoApprovedCount,
        autoSignedCount,
      };
    },
  }),

  uploadVideoTake: defineAction({
    description:
      "Stores a recorded practice take for a video-interview question (video blob in the bank's storage; only the key is kept in the database).",
    request: z.object({
      sessionToken: sessionField,
      questionSlug: z.string().min(1).max(120),
      dataBase64: z.string().min(1).max(16000000),
      mimeType: z.string().min(1).max(120),
    }),
    response: z.object({ ok: z.literal(true), takeId: z.number() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const qRows = await db
        .select()
        .from(schema.questions)
        .where(eq(schema.questions.slug, args.questionSlug))
        .limit(1);
      const q = qRows[0];
      if (!q) throw new Error(`Unknown question: ${args.questionSlug}`);
      const key = `video-takes/${args.questionSlug}-${Date.now()}.webm`;
      const bytes = new Uint8Array(Buffer.from(args.dataBase64, "base64"));
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const inserted = await db
        .insert(schema.videoTakes)
        .values({ accountId: account.id, questionId: q.id, blobKey: key, mimeType: args.mimeType })
        .returning({ id: schema.videoTakes.id });
      const take = inserted[0];
      if (!take) throw new Error("uploadVideoTake: insert returned no rows");
      ctx.invalidateQueries();
      return { ok: true as const, takeId: take.id };
    },
  }),

  getVideoTakeUrl: defineAction({
    description:
      "Returns a playback URL for the most recent recorded take of a video-interview question, if one exists.",
    request: z.object({
      sessionToken: sessionField,
      questionSlug: z.string().min(1).max(120),
    }),
    response: z.object({
      url: z.string().nullable(),
      takeId: z.number().nullable(),
      recordedAt: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const qRows = await db
        .select()
        .from(schema.questions)
        .where(eq(schema.questions.slug, args.questionSlug))
        .limit(1);
      const q = qRows[0];
      if (!q) return { url: null, takeId: null, recordedAt: null };
      const takes = await db
        .select()
        .from(schema.videoTakes)
        .where(and(eq(schema.videoTakes.accountId, account.id), eq(schema.videoTakes.questionId, q.id)))
        .orderBy(desc(schema.videoTakes.id))
        .limit(1);
      const take = takes[0];
      if (!take) return { url: null, takeId: null, recordedAt: null };
      const url = await ctx.blobs.getUrl(take.blobKey);
      return {
        url,
        takeId: take.id,
        recordedAt: take.createdAt.toISOString(),
      };
    },
  }),

  deleteVideoTake: defineAction({
    description: "Deletes one recorded video take and its stored video.",
    request: z.object({
      sessionToken: sessionField,
      takeId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.videoTakes)
        .where(and(eq(schema.videoTakes.id, args.takeId), eq(schema.videoTakes.accountId, account.id)))
        .limit(1);
      const take = rows[0];
      if (take) {
        await ctx.blobs.delete(take.blobKey).catch(() => undefined);
        await db
          .delete(schema.videoTakes)
          .where(and(eq(schema.videoTakes.id, args.takeId), eq(schema.videoTakes.accountId, account.id)));
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  listApplications: defineAction({
    description:
      "Lists the application tracker: every application with employer, role, status, the assessment format it used, and how/when it was approved.",
    request: z.object({ sessionToken: sessionField }),
    response: z.object({ applications: z.array(applicationShape) }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.accountId, account.id))
        .orderBy(desc(schema.applications.updatedAt), desc(schema.applications.id));
      return { applications: rows.map(toApplicationShape) };
    },
  }),

  addApplication: defineAction({
    description:
      "Adds an application to the tracker. New applications start as drafts; agents prepare them and move them to pending review — nothing is ever auto-submitted, and approval follows the review gate (or the auto-approve setting).",
    request: z.object({
      sessionToken: sessionField,
      employer: z.string().min(1).max(200),
      role: z.string().min(1).max(200),
      assessmentFormat: z.string().max(120).default(""),
      jobUrl: z.string().max(500).default(""),
      notes: z.string().max(4000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.applications)
        .values({ employer: args.employer, role: args.role, assessmentFormat: args.assessmentFormat, jobUrl: args.jobUrl, notes: args.notes, accountId: account.id, status: "draft" })
        .returning({ id: schema.applications.id });
      const row = inserted[0];
      if (!row) throw new Error("addApplication: insert returned no rows");
      await remintCardIfChanged(ctx, account.id, `Application added: ${args.employer} — ${args.role}`,
      );
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateApplication: defineAction({
    description:
      "Updates an application's details and/or status. Status changes go through the review gate: 'submitted' requires a prior approval; moving to 'pending_review' auto-approves (logged as AUTO-APPROVED) when the auto-approve setting is on.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
      employer: z.string().min(1).max(200).optional(),
      role: z.string().min(1).max(200).optional(),
      assessmentFormat: z.string().max(120).optional(),
      jobUrl: z.string().max(500).optional(),
      notes: z.string().max(4000).optional(),
      status: z.enum(APPLICATION_STATUSES).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.applications)
        .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Application not found.");
      const { id, status, sessionToken, ...fields } = args;
      void id;
      void sessionToken;
      if (Object.keys(fields).length > 0) {
        await db
          .update(schema.applications)
          .set({ ...fields, updatedAt: new Date() })
          .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)));
      }
      if (status) {
        const fresh = (
          await db
            .select()
            .from(schema.applications)
            .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)))
            .limit(1)
        )[0];
        if (fresh) await applyStatusChange(ctx, account.id, fresh, status);
      }
      await remintCardIfChanged(ctx, account.id, `Application updated: ${row.employer} — ${row.role}`,
      );
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  approveApplication: defineAction({
    description:
      "Approves an application that is waiting in pending review (the owner's manual approval — logged as approved by them). Only an approved application can be marked submitted.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.applications)
        .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Application not found.");
      if (row.status !== "pending_review" && row.status !== "prepared") {
        throw new Error(
          `Only an application in review can be approved (this one is “${row.status}”).`,
        );
      }
      await approveApplicationRow(ctx, account.id, row, "user");
      await remintCardIfChanged(ctx, account.id, `Application approved: ${row.employer} — ${row.role}`,
      );
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteApplication: defineAction({
    description: "Removes an application from the tracker.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.applications)
        .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      await db
        .delete(schema.applications)
        .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)));
      if (row) {
        await remintCardIfChanged(ctx, account.id, `Application removed: ${row.employer} — ${row.role}`,
        );
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  getAnswersByFormat: defineAction({
    description:
      "AGENT ENDPOINT: returns the owner's stored answers for ONE assessment format section (basics, traitify, pi, ccat, shl, aon, video, games, simulations, written, phone) so an agent facing that format in a real application answers from the matching stored set. Agent tier only; every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      section: z.string().min(1).max(60),
      tier: z.enum(["public", "agent"]).default("agent"),
    }),
    response: z.object({
      section: z.string(),
      sectionLabel: z.string(),
      formatLabel: z.string(),
      answerRule: z.string(),
      answers: z.array(
        z.object({
          question: z.string(),
          dimension: z.string().nullable(),
          answer: z.string(),
        }),
      ),
      unansweredCount: z.number(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const questionRows = await db
        .select()
        .from(schema.questions)
        .where(eq(schema.questions.section, args.section))
        .orderBy(asc(schema.questions.sortOrder), asc(schema.questions.id));
      const first = questionRows[0];
      if (!first) throw new Error(`Unknown format section: ${args.section}`);
      if (args.tier === "public") {
        await logAccess(ctx, account.id, "getAnswersByFormat",
          "public",
          false,
          `answers not in public tier (section: ${args.section})`,
        );
        return {
          section: args.section,
          sectionLabel: first.sectionLabel,
          formatLabel: first.formatLabel,
          answerRule:
            "Answers are agent-tier only. Nothing is returned at the public tier.",
          answers: [],
          unansweredCount: questionRows.length,
        };
      }
      const answerRows = await db.select().from(schema.answers)
    .where(eq(schema.answers.accountId, account.id));
      const byQuestion = new Map(answerRows.map((a) => [a.questionId, a.value]));
      const answered = questionRows.filter((q) => byQuestion.has(q.id));
      await logAccess(ctx, account.id, "getAnswersByFormat",
        "agent",
        false,
        `format “${args.section}”: ${answered.length} stored answers`,
      );
      return {
        section: args.section,
        sectionLabel: first.sectionLabel,
        formatLabel: first.formatLabel,
        answerRule:
          "Answer from these stored answers only. If a real question has no stored answer covering it, leave it blank and flag it for the account owner — never guess or invent.",
        answers: answered.map((q) => ({
          question: q.scene ? `${q.prompt} — ${q.scene}` : q.prompt,
          dimension: q.dimension,
          answer: byQuestion.get(q.id) ?? "",
        })),
        unansweredCount: questionRows.length - answered.length,
      };
    },
  }),

  getCompleteApplication: defineAction({
    description:
      "AGENT ENDPOINT — the one call for a whole application: returns everything an agent needs to complete an application end to end (agent-tier resume + all stored questionnaire answers + the answer rule), the onboarding profile, and — when applicationId is given — that tracked application's record and history. Direct-deposit numbers and third-party contact details follow the contact-sharing rule. Every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      applicationId: z.number().int().positive().optional(),
    }),
    response: z.object({
      resume: exportShape,
      onboarding: onboardingShape,
      onboardingProtectedIncluded: z.boolean(),
      application: applicationShape.nullable(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const resume = await buildExport(ctx, account.id, "agent", "getCompleteApplication");
      const shareContact = (await getSetting(ctx, account.id, "share_contact")) === "1";
      const onboarding = gateOnboarding(await loadOnboarding(ctx, account.id), shareContact);
      let application: z.infer<typeof applicationShape> | null = null;
      if (args.applicationId != null) {
        const rows = await db
          .select()
          .from(schema.applications)
          .where(eq(schema.applications.id, args.applicationId))
          .limit(1);
        const row = rows[0];
        if (!row) throw new Error("Application not found.");
        application = toApplicationShape(row);
      }
      await logAccess(ctx, account.id, "getCompleteApplication",
        "agent",
        shareContact,
        application
          ? `complete application pack for ${application.employer} — ${application.role}`
          : "complete application pack (no specific application)",
      );
      return {
        resume,
        onboarding,
        onboardingProtectedIncluded: shareContact,
        application,
      };
    },
  }),

  generateTailoredResume: defineAction({
    description:
      "Generates a tailored resume (plain text) for a pasted job description, following the tailorBrief truthfulness rule: select, re-order, and re-word ONLY what is stored — never invent experience, employers, dates, certifications, or metrics. The client turns the result into a downloadable PDF. Logged as an agent read.",
    request: z.object({
      sessionToken: sessionField,
      jobTitle: z.string().min(1).max(200),
      jobDescription: z.string().min(1).max(12000),
    }),
    response: z.object({
      jobTitle: z.string(),
      tailoredText: z.string(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const full = await buildExport(ctx, account.id, "agent", "generateTailoredResume");
      if (!full.resumeText) throw new Error("No resume stored yet.");
      const tailoredSchema = z.object({ tailoredText: z.string() });
      const result = await ctx.inference.complete(
        `Tailor this candidate's resume for the job below.

JOB TITLE: ${args.jobTitle}

JOB DESCRIPTION:
${args.jobDescription}

MASTER RESUME (the only facts you may use):
${full.resumeText}

Rules: Produce the complete tailored resume as plain text. Select, re-order, and re-word ONLY what is in the master resume — mirror the job description's language where the stored facts honestly support it. Never invent experience, employers, dates, certifications, or metrics, and never upgrade seniority or scope beyond what is stored. Keep the contact block, work-authorization, start-date, and pay facts exactly as stored. If the job asks for something not in the record, leave it out.`,
        { schema: tailoredSchema },
      );
      ctx.invalidateQueries();
      return { jobTitle: args.jobTitle, tailoredText: result.tailoredText };
    },
  }),

  getCard: defineAction({
    description:
      "AGENT ENDPOINT: returns the Resume Card (resume-card/0.1) — the handoff document generated from everything stored in the bank. Syncs the card first (any unsynced edit re-mints it: version bump, hash chain, changelog, status back to draft). The card's Acting layer is what agents quote and use; the Appendix is never quotable. Contact values and secrets are never in the card. 'agent' tier returns the full card; 'public' returns identity/facts/experience/skills/education only. Agents should verify the hash chain and reload when acting_hash changes. Every call is written to the access log.",
    request: z.object({
      sessionToken: sessionField,
      tier: z.enum(["public", "agent"]).default("agent"),
    }),
    response: z.object({
      format: z.string(),
      id: z.string(),
      version: z.number(),
      status: z.string(),
      hash: z.string(),
      previousHash: z.string(),
      actingHash: z.string(),
      updatedAt: z.string(),
      markdown: z.string(),
      acting: z.unknown(),
      appendix: z.unknown(),
      changelog: z.array(
        z.object({
          version: z.number(),
          status: z.string(),
          changelog: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      await remintCardIfChanged(ctx, account.id, "Card sync");
      const db = ctx.db<typeof schema>();
      const card = await latestCardRow(ctx, account.id);
      if (!card) throw new Error("No card yet — the bank has not been seeded.");
      const parsed = JSON.parse(card.cardJson) as {
        acting: Record<string, unknown>;
        appendix: Record<string, unknown>;
      };
      let acting = parsed.acting;
      let appendix: unknown = parsed.appendix;
      let markdown = card.cardMarkdown;
      if (args.tier === "public") {
        acting = {
          identity: parsed.acting["identity"],
          application_facts: parsed.acting["application_facts"],
          experience: parsed.acting["experience"],
          skills: parsed.acting["skills"],
          education_sections: parsed.acting["education_sections"],
        };
        appendix = {
          notice:
            "Public tier: questionnaire answers, projects, onboarding, and application history are agent-tier only.",
        };
        markdown = "(public tier — full card markdown is agent-tier)";
      }
      await logAccess(ctx, account.id, "getCard",
        args.tier,
        false,
        `resume card v${card.version} (${card.status}) · acting_hash ${card.actingHash.slice(0, 12)}…`,
      );
      const history = await db
        .select()
        .from(schema.cardVersions)
        .where(eq(schema.cardVersions.accountId, account.id))
        .orderBy(asc(schema.cardVersions.version));
      return {
        format: "resume-card/0.1",
        id: await getCardId(ctx, account.id),
        version: card.version,
        status: card.status,
        hash: card.hash,
        previousHash: card.previousHash,
        actingHash: card.actingHash,
        updatedAt: card.createdAt.toISOString(),
        markdown,
        acting,
        appendix,
        changelog: history.map((h) => ({
          version: h.version,
          status: h.status,
          changelog: h.changelog,
          createdAt: h.createdAt.toISOString(),
        })),
      };
    },
  }),

  confirmCard: defineAction({
    description:
      "Moves the current card version through its review workflow: draft → owner-confirmed (the owner reviewed it) → live (the owner confirmed it). A later edit re-mints a new draft version. Status is workflow state — it is not part of the content hash chain.",
    request: z.object({
      sessionToken: sessionField,
      toStatus: z.enum(["owner-confirmed", "live"]),
    }),
    response: z.object({ version: z.number(), status: z.string() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const card = await latestCardRow(ctx, account.id);
      if (!card) throw new Error("No card yet.");
      const allowed =
        (card.status === "draft" && args.toStatus === "owner-confirmed") ||
        (card.status === "owner-confirmed" && args.toStatus === "live");
      if (!allowed) {
        throw new Error(
          `Card v${card.version} is “${card.status}” — it cannot move to “${args.toStatus}” from here.`,
        );
      }
      const now = new Date();
      const markdown = card.cardMarkdown
        .replace(/^status: .*$/m, `status: ${args.toStatus}`)
        .replace(/^updated: .*$/m, `updated: ${now.toISOString()}`)
        .concat(
          `\n- ${now.toISOString()} · status → ${args.toStatus} (confirmed by the owner)\n`,
        );
      await db
        .update(schema.cardVersions)
        .set({ status: args.toStatus, cardMarkdown: markdown })
        .where(and(eq(schema.cardVersions.id, card.id), eq(schema.cardVersions.accountId, account.id)));
      await logAccess(ctx, account.id, "confirmCard",
        "card",
        false,
        `Card v${card.version} → ${args.toStatus}`,
      );
      ctx.invalidateQueries();
      return { version: card.version, status: args.toStatus };
    },
  }),

  saveSignature: defineAction({
    description:
      "Stores the owner's e-signature, captured by them in the app: a typed name and/or a drawn signature (base64 JPEG). Replaces any previous signature.",
    request: z.object({
      sessionToken: sessionField,
      typedName: z.string().max(120),
      imageDataBase64: z.string().max(3000000).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      if (args.typedName.trim() === "" && !args.imageDataBase64) {
        throw new Error("Add a typed name or draw your signature first.");
      }
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.signatureProfile)
    .where(eq(schema.signatureProfile.accountId, account.id))
    .limit(1);
      const first = existing[0];
      const values = {
        accountId: account.id,
        typedName: args.typedName,
        imageData: args.imageDataBase64 ?? first?.imageData ?? null,
        updatedAt: new Date(),
      };
      if (first) {
        await db
          .update(schema.signatureProfile)
          .set(values)
          .where(eq(schema.signatureProfile.id, first.id));
      } else {
        await db.insert(schema.signatureProfile).values(values);
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  getSignatureInfo: defineAction({
    description:
      "Returns whether a signature is on file (typed name, drawn image, when it was saved) plus the drawn image as a data URL for preview.",
    request: z.object({ sessionToken: sessionField }),
    response: z.object({
      typedName: z.string(),
      hasImage: z.boolean(),
      imageDataUrl: z.string().nullable(),
      updatedAt: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.signatureProfile)
    .where(eq(schema.signatureProfile.accountId, account.id))
    .limit(1);
      const sig = rows[0];
      if (!sig) {
        return {
          typedName: "",
          hasImage: false,
          imageDataUrl: null,
          updatedAt: null,
        };
      }
      return {
        typedName: sig.typedName,
        hasImage: sig.imageData != null,
        imageDataUrl: sig.imageData
          ? `data:image/jpeg;base64,${sig.imageData}`
          : null,
        updatedAt: sig.updatedAt.toISOString(),
      };
    },
  }),

  prepareDocument: defineAction({
    description:
      "Prepares a document that needs the owner's signature (application attestation, offer letter, onboarding form) from the card. The document waits in the unified approval queue: with auto-approve OFF nothing is signed until the owner approves it in the queue; with auto-approve ON an agent signs it via signDocument. Preparing never signs.",
    request: z.object({
      sessionToken: sessionField,
      title: z.string().min(1).max(200),
      documentType: z
        .enum(["application_attestation", "offer_letter", "onboarding_form", "other"])
        .default("other"),
      applicationId: z.number().int().positive().optional(),
      contentText: z.string().min(1).max(30000),
      preparedBy: z.string().max(120).default("Owner (in app)"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.signedDocuments)
        .values({
          accountId: account.id,
          title: args.title,
          documentType: args.documentType,
          applicationId: args.applicationId ?? null,
          contentText: args.contentText,
          preparedBy: args.preparedBy,
          status: "awaiting_signature",
        })
        .returning({ id: schema.signedDocuments.id });
      const row = inserted[0];
      if (!row) throw new Error("prepareDocument: insert returned no rows");
      await logAccess(ctx, account.id, "prepareDocument",
        "signing",
        false,
        `Prepared for signature: "${args.title}" by ${args.preparedBy} — waiting in the approval queue`,
      );
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  listSignedDocuments: defineAction({
    description:
      "Lists documents prepared for signature with their status (awaiting signature / signed / rejected), approval mode, who applied the signature, and the audit details of sealed documents.",
    request: z.object({ sessionToken: sessionField }),
    response: z.object({
      documents: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          documentType: z.string(),
          applicationId: z.number().nullable(),
          contentText: z.string(),
          preparedBy: z.string(),
          status: z.string(),
          approvalMode: z.string().nullable(),
          signedByAgent: z.string().nullable(),
          contentHash: z.string().nullable(),
          cardVersion: z.number().nullable(),
          cardActingHash: z.string().nullable(),
          signedAt: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.signedDocuments)
        .where(eq(schema.signedDocuments.accountId, account.id))
        .orderBy(desc(schema.signedDocuments.id));
      return {
        documents: rows.map((r) => ({
          id: r.id,
          title: r.title,
          documentType: r.documentType,
          applicationId: r.applicationId,
          contentText: r.contentText,
          preparedBy: r.preparedBy,
          status: r.status,
          approvalMode: r.approvalMode,
          signedByAgent: r.signedByAgent,
          contentHash: r.contentHash,
          cardVersion: r.cardVersion,
          cardActingHash: r.cardActingHash,
          signedAt: r.signedAt ? r.signedAt.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  signDocument: defineAction({
    description:
      "AGENT SIGNING: applies the owner's stored signature to a prepared document and seals it as a PDF with a certificate page. Only works when the auto-approve setting is ON (logged as auto-signed (toggle on)); when it is OFF the document stays in the owner's approval queue and this call is refused — nothing is ever signed without their approval or the toggle.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
      agentName: z.string().min(1).max(120),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.signedDocuments)
        .where(and(eq(schema.signedDocuments.id, args.id), eq(schema.signedDocuments.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Document not found.");
      if (row.status !== "awaiting_signature") {
        throw new Error(`This document is already ${row.status}.`);
      }
      if ((await getSetting(ctx, account.id, "auto_approve")) !== "1") {
        throw new Error(
          "Auto-approve is OFF: this document is waiting in the owner's approval queue. Nothing is signed until they approve it there.",
        );
      }
      await sealDocument(ctx, account.id, row, "auto", args.agentName);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  approveAndSignDocument: defineAction({
    description:
      "The owner's manual queue approval for a document: applies their stored signature and seals the PDF with its certificate. Logged as 'approved in queue'.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.signedDocuments)
        .where(and(eq(schema.signedDocuments.id, args.id), eq(schema.signedDocuments.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Document not found.");
      if (row.status !== "awaiting_signature") {
        throw new Error(`This document is already ${row.status}.`);
      }
      await sealDocument(ctx, account.id, row, "manual", "Owner (in app)");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  rejectDocument: defineAction({
    description:
      "Rejects a document waiting in the approval queue: it drops out of the queue unsigned, and the rejection is written to the access log as 'rejected in queue'.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.signedDocuments)
        .where(and(eq(schema.signedDocuments.id, args.id), eq(schema.signedDocuments.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Document not found.");
      if (row.status !== "awaiting_signature") {
        throw new Error(`This document is already ${row.status}.`);
      }
      await db
        .update(schema.signedDocuments)
        .set({ status: "rejected" })
        .where(and(eq(schema.signedDocuments.id, args.id), eq(schema.signedDocuments.accountId, account.id)));
      await logAccess(ctx, account.id, "rejectDocument",
        "signing",
        false,
        `rejected in queue: "${row.title}" — dropped from the queue unsigned`,
      );
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  rejectApplication: defineAction({
    description:
      "Rejects an application waiting in the approval queue: it returns to draft (nothing is submitted), and the rejection is written to the access log as 'rejected in queue'.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.applications)
        .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Application not found.");
      if (row.status !== "pending_review" && row.status !== "prepared") {
        throw new Error(
          `Only an application in the queue can be rejected (this one is “${row.status}”).`,
        );
      }
      await db
        .update(schema.applications)
        .set({ status: "draft", updatedAt: new Date() })
        .where(and(eq(schema.applications.id, args.id), eq(schema.applications.accountId, account.id)));
      await logAccess(ctx, account.id, "rejectApplication",
        "tracker",
        false,
        `rejected in queue: ${row.employer} — ${row.role} returned to draft`,
      );
      await remintCardIfChanged(ctx, account.id, `Application rejected in queue: ${row.employer} — ${row.role}`,
      );
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  listApprovalQueue: defineAction({
    description:
      "The unified approval queue: everything waiting for the owner's decision — applications in pending review and documents awaiting their signature — each with a preview. Approving/rejecting happens through approveApplication / rejectApplication / approveAndSignDocument / rejectDocument; with auto-approve ON, agents bypass the queue and every outcome is still logged with its path.",
    request: z.object({ sessionToken: sessionField }),
    response: z.object({
      items: z.array(
        z.object({
          kind: z.string(),
          id: z.number(),
          title: z.string(),
          detail: z.string(),
          preview: z.string(),
          createdAt: z.string(),
        }),
      ),
      count: z.number(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const apps = await db
        .select()
        .from(schema.applications)
        .where(and(eq(schema.applications.accountId, account.id), eq(schema.applications.status, "pending_review")))
        .orderBy(asc(schema.applications.updatedAt));
      const docs = await db
        .select()
        .from(schema.signedDocuments)
        .where(and(eq(schema.signedDocuments.accountId, account.id), eq(schema.signedDocuments.status, "awaiting_signature")))
        .orderBy(asc(schema.signedDocuments.createdAt));
      const items = [
        ...apps.map((a) => ({
          kind: "application",
          id: a.id,
          title: `${a.role} — ${a.employer}`,
          detail: "Application submission awaiting your approval",
          preview: a.notes || "(no notes)",
          createdAt: a.updatedAt.toISOString(),
        })),
        ...docs.map((d) => ({
          kind: "document",
          id: d.id,
          title: d.title,
          detail: `Document needs your e-signature · prepared by ${d.preparedBy || "unknown"}`,
          preview: d.contentText,
          createdAt: d.createdAt.toISOString(),
        })),
      ].sort((x, y) => x.createdAt.localeCompare(y.createdAt));
      return { items, count: items.length };
    },
  }),

  getSignedDocumentUrl: defineAction({
    description: "Returns a download URL for a sealed (signed) document's PDF, if it has been signed.",
    request: z.object({
      sessionToken: sessionField,
      id: z.number().int().positive(),
    }),
    response: z.object({ url: z.string().nullable() }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.signedDocuments)
        .where(and(eq(schema.signedDocuments.id, args.id), eq(schema.signedDocuments.accountId, account.id)))
        .limit(1);
      const row = rows[0];
      if (!row?.sealedPdfBlobKey) return { url: null };
      return { url: await ctx.blobs.getUrl(row.sealedPdfBlobKey) };
    },
  }),

  saveAssistantSettings: defineAction({
    description:
      "Saves the in-app assistant's model settings (Resume-Matcher harness pattern): provider (builtin / deepseek / openai / ollama / custom), model name, endpoint, and the owner's own API key. The key is stored only in the app's settings, is never returned to any client or agent (getBank reports only whether one is set), and is used only for in-app chat. An empty apiKey field keeps the saved key; clearKey removes it.",
    request: z.object({
      sessionToken: sessionField,
      provider: z.enum(["builtin", "deepseek", "openai", "ollama", "custom"]),
      model: z.string().max(120),
      endpoint: z.string().max(300),
      apiKey: z.string().max(400),
      clearKey: z.boolean(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const account = await requireAccount(ctx, args.sessionToken);
      await setSetting(ctx, account.id, "llm_provider", args.provider);
      await setSetting(ctx, account.id, "llm_model", args.model.trim());
      await setSetting(ctx, account.id, "llm_endpoint", args.endpoint.trim());
      if (args.clearKey) {
        await setSetting(ctx, account.id, "llm_api_key", "");
      } else if (args.apiKey.trim() !== "") {
        await setSetting(ctx, account.id, "llm_api_key", args.apiKey.trim());
      }
      await logAccess(ctx, account.id, "saveAssistantSettings",
        "owner",
        false,
        `assistant model: ${args.provider}${args.model ? ` · ${args.model}` : ""}${args.clearKey ? " · key cleared" : args.apiKey.trim() ? " · key updated" : ""}`,
      );
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  assistantChat: defineAction({
    description:
      "The in-app LLM assistant ('talk to your card'). The owner speaks or types; the assistant explains anything in the app and updates it from their words — profile facts, onboarding fields, resume sections and text, and drafted answers for the basics/written/phone/video sections — plus cover letters and tailored resumes returned as documents. HARD RULE, enforced in this handler: personality (Traitify, Predictive Index) and aptitude-practice (CCAT/SHL/Aon) questions are never answered by the model; the assistant presents them and the app records the OWNER's own tapped or spoken answer (answeringSlug + the deterministic interpreter). Every applied change re-mints the Resume Card and is written to the access log as an in-app assistant change. Model: the owner's chosen provider + their own API key from settings, falling back to the built-in model when no key is saved or the provider is unreachable.",
    request: z.object({
      sessionToken: sessionField,
      message: z.string().min(1).max(4000),
      history: z
        .array(
          z.object({
            role: z.enum(["user", "assistant"]),
            text: z.string().max(4000),
          }),
        )
        .max(16)
        .default([]),
      answeringSlug: z.string().max(120).nullable().default(null),
    }),
    response: z.object({
      reply: z.string(),
      changes: z.array(z.string()),
      notes: z.array(z.string()),
      presentQuestionSlug: z.string().nullable(),
      navigateTab: z.string().nullable(),
      document: z
        .object({ title: z.string(), text: z.string() })
        .nullable(),
      modelUsed: z.string(),
      recordedAnswer: z
        .object({ questionSlug: z.string(), value: z.string() })
        .nullable(),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const questionRows = await db.select().from(schema.questions);
      const bySlug = new Map(questionRows.map((q) => [q.slug, q]));
      const changes: string[] = [];
      const notes: string[] = [];
      let recordedAnswer: { questionSlug: string; value: string } | null = null;
      let forcedPresent: string | null = null;
      let modelNote = "";

      // 1) If a question is on screen, first try to record JUSTIN's own
      //    words as his answer — deterministic matching, never the model.
      if (args.answeringSlug) {
        const q = bySlug.get(args.answeringSlug);
        if (q) {
          const interpreted = interpretSpokenAnswer(q, args.message);
          if (interpreted != null) {
            await storeAnswerValue(ctx, account.id, q, interpreted);
            recordedAnswer = { questionSlug: q.slug, value: interpreted };
            changes.push(
              `Your spoken answer recorded: ${q.sectionLabel} — “${q.prompt.slice(0, 60)}”`,
            );
            modelNote = `NOTE: The user just answered the presented question (${q.slug}) in their own words and the app has already recorded it. Acknowledge it in one short line. If they are working through the questionnaire, present the NEXT unanswered question after ${q.slug}; otherwise just confirm and ask what's next. Do not repeat their answer back at length.`;
          } else if (isAssistantLockedQuestion(q)) {
            forcedPresent = q.slug;
            modelNote = `NOTE: The user's message did not clearly answer the presented personality/aptitude question (${q.slug}), so NOTHING was recorded. In your reply, read the question aloud again and tell them to tap their answer on the card or say it plainly (for Me / Not Me: "that's me" or "not me"). You MUST include a present_question update for ${q.slug}. Never answer it for them.`;
          }
        }
      }

      // 2) Run the model (his provider + key when configured, else built-in).
      const context = await buildAssistantContext(ctx, account.id);
      const transcript = args.history
        .map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.text}`)
        .join("\n");
      const prompt = [
        "=== EVERYTHING CURRENTLY STORED IN THE APP ===",
        context,
        "",
        "=== CONVERSATION SO FAR ===",
        transcript || "(new conversation)",
        "",
        modelNote,
        "",
        `=== THE USER'S NEW MESSAGE ===`,
        args.message,
      ].join("\n");

      const settings = await loadAssistantSettings(ctx, account.id);
      let output: AssistantOutput | null = null;
      let modelUsed = "Built-in model";
      const wantsExternal =
        settings.provider !== "builtin" &&
        settings.endpoint !== "" &&
        (settings.apiKey !== "" || settings.provider === "ollama");
      if (wantsExternal) {
        output = await callExternalModel({
          endpoint: settings.endpoint,
          model: settings.model,
          apiKey: settings.apiKey,
          system: ASSISTANT_SYSTEM,
          prompt,
        });
        if (output) {
          modelUsed = `${LLM_PROVIDERS[settings.provider].label} · ${settings.model}`;
        } else {
          modelUsed = `Built-in model (${LLM_PROVIDERS[settings.provider].label} didn't answer — check the key or endpoint in Assistant settings)`;
        }
      }
      if (!output) {
        output = await ctx.inference.complete(prompt, {
          system: ASSISTANT_SYSTEM,
          schema: assistantOutputSchema,
        });
        if (settings.provider === "builtin") modelUsed = "Built-in model";
        else if (!wantsExternal)
          modelUsed = `Built-in model (no ${LLM_PROVIDERS[settings.provider].label} key saved yet — add it in Assistant settings)`;
      }

      // 3) Apply the updates, enforcing the hard line in server code.
      let presentSlug: string | null = forcedPresent;
      let navigateTab: string | null = null;
      let dataChanged = recordedAnswer != null;
      const VALID_TABS = new Set([
        "quiz",
        "answers",
        "resume",
        "card",
        "tracker",
        "interview",
        "projects",
        "onboarding",
        "agent",
        "assistant",
      ]);

      for (const u of output.updates) {
        if (u.kind === "present_question") {
          if (u.questionSlug && bySlug.has(u.questionSlug)) {
            presentSlug ??= u.questionSlug;
          }
        } else if (u.kind === "navigate") {
          if (u.tab && VALID_TABS.has(u.tab)) navigateTab = u.tab;
        } else if (u.kind === "save_answer") {
          const q = u.questionSlug ? bySlug.get(u.questionSlug) : undefined;
          if (!q || u.value == null) {
            notes.push("One answer couldn't be saved — unknown question.");
          } else if (isAssistantLockedQuestion(q)) {
            // The model tried to answer a personality/aptitude item:
            // refuse the write and present the question to the owner instead.
            presentSlug ??= q.slug;
            notes.push(
              `“${q.prompt.slice(0, 60)}” is a ${PERSONALITY_SECTIONS.has(q.section) ? "personality" : "aptitude practice"} question — those answers are yours alone, so it's pulled up below for you to answer yourself.`,
            );
          } else {
            await storeAnswerValue(ctx, account.id, q, u.value);
            dataChanged = true;
            changes.push(
              `Answer saved: ${q.sectionLabel} — “${q.prompt.slice(0, 60)}”`,
            );
          }
        } else if (u.kind === "update_profile" && u.profile) {
          const patch = u.profile;
          const rows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
          const existing = rows[0];
          const values: Record<string, unknown> = {
            accountId: account.id,
            updatedAt: new Date(),
          };
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined) continue;
            values[k] = k === "workAuthorized" ? (v ? 1 : 0) : v;
          }
          if (existing) {
            await db
              .update(schema.profile)
              .set(values)
              .where(eq(schema.profile.id, existing.id));
          } else {
            await db.insert(schema.profile).values({
              accountId: account.id,
              fullName: patch.fullName ?? "",
              email: patch.email ?? "",
              phone: patch.phone ?? "",
              addressLine: patch.addressLine ?? "",
              city: patch.city ?? "",
              state: patch.state ?? "",
              zip: patch.zip ?? "",
              workAuthorized: patch.workAuthorized ? 1 : 0,
              earliestStart: patch.earliestStart ?? "",
              employmentType: patch.employmentType ?? "",
              minPay: patch.minPay ?? "",
              education: patch.education ?? "",
              portfolioUrl: patch.portfolioUrl ?? "",
              summary: patch.summary ?? "",
              updatedAt: new Date(),
            });
          }
          dataChanged = true;
          changes.push(
            `Profile updated: ${Object.keys(patch).filter((k) => patch[k as keyof typeof patch] !== undefined).join(", ")}`,
          );
        } else if (u.kind === "update_onboarding" && u.onboarding) {
          const patch = u.onboarding;
          const current = await loadOnboarding(ctx, account.id);
          const merged: OnboardingValues = { ...current };
          for (const [k, v] of Object.entries(patch)) {
            if (typeof v === "string") {
              merged[k as keyof OnboardingValues] = v;
            }
          }
          const rows = await db.select().from(schema.onboarding)
    .where(eq(schema.onboarding.accountId, account.id))
    .limit(1);
          const existing = rows[0];
          if (existing) {
            await db
              .update(schema.onboarding)
              .set({ ...merged, updatedAt: new Date() })
              .where(eq(schema.onboarding.id, existing.id));
          } else {
            await db.insert(schema.onboarding).values({ ...merged, accountId: account.id });
          }
          dataChanged = true;
          changes.push(
            `Onboarding updated: ${Object.keys(patch).filter((k) => patch[k as keyof typeof patch] !== undefined).join(", ")}`,
          );
        } else if (u.kind === "add_section" && u.section?.title) {
          const s = u.section;
          const sectionTitle = s.title ?? "";
          const rows = await db.select().from(schema.resumeSections)
    .where(eq(schema.resumeSections.accountId, account.id));
          await db.insert(schema.resumeSections).values({
            accountId: account.id,
            kind: s.kind ?? "experience",
            title: sectionTitle,
            org: s.org ?? "",
            location: s.location ?? "",
            period: s.period ?? "",
            body: s.body ?? "",
            link: s.link ?? "",
            sortOrder: rows.length,
          });
          dataChanged = true;
          changes.push(`Resume section added: ${sectionTitle}`);
        } else if (u.kind === "update_section" && u.sectionId && u.section) {
          const values: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(u.section)) {
            if (v !== undefined) values[k] = v;
          }
          if (Object.keys(values).length > 0) {
            await db
              .update(schema.resumeSections)
              .set(values)
              .where(eq(schema.resumeSections.id, u.sectionId));
            dataChanged = true;
            changes.push(
              `Resume section updated: ${u.section.title ?? `#${u.sectionId}`}`,
            );
          }
        } else if (u.kind === "delete_section" && u.sectionId) {
          await db
            .delete(schema.resumeSections)
            .where(eq(schema.resumeSections.id, u.sectionId));
          dataChanged = true;
          changes.push("Resume section removed");
        } else if (u.kind === "set_resume_text" && u.value != null) {
          const rows = await db.select().from(schema.profile)
    .where(eq(schema.profile.accountId, account.id))
    .limit(1);
          const existing = rows[0];
          if (existing) {
            await db
              .update(schema.profile)
              .set({ resumeText: u.value, updatedAt: new Date() })
              .where(eq(schema.profile.id, existing.id));
            dataChanged = true;
            changes.push("Full resume text replaced");
          } else {
            notes.push("No profile yet, so the resume text couldn't be saved.");
          }
        }
      }

      // 4) Re-mint the card + write the audit trail for anything that changed.
      if (dataChanged) {
        await remintCardIfChanged(ctx, account.id, `In-app assistant: ${changes[0] ?? "update"}${changes.length > 1 ? ` (+${changes.length - 1} more)` : ""}`,
        );
        ctx.invalidateQueries();
      }
      await logAccess(ctx, account.id, "assistantChat",
        "assistant",
        false,
        changes.length > 0
          ? `In-app assistant (${modelUsed}) changed: ${changes.join("; ")}`
          : `In-app assistant (${modelUsed}) — conversation only, nothing changed`,
      );

      return {
        reply: output.reply,
        changes,
        notes,
        presentQuestionSlug: presentSlug,
        navigateTab,
        document: output.document,
        modelUsed,
        recordedAnswer,
      };
    },
  }),

  listAccessLog: defineAction({
    description:
      "Lists the most recent agent reads of the bank (audit trail): which action, which tier, whether contact details were included, and when.",
    request: z.object({
      sessionToken: sessionField,
      limit: z.number().int().positive().max(100).default(30),
    }),
    response: z.object({
      entries: z.array(
        z.object({
          id: z.number(),
          action: z.string(),
          tier: z.string(),
          includedContact: z.boolean(),
          detail: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const account = await requireAccount(ctx, args.sessionToken);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.accessLog)
        .where(eq(schema.accessLog.accountId, account.id))
        .orderBy(desc(schema.accessLog.id))
        .limit(args.limit);
      return {
        entries: rows.map((r) => ({
          id: r.id,
          action: r.action,
          tier: r.tier,
          includedContact: r.includedContact === 1,
          detail: r.detail,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),
} satisfies ActionsModule;

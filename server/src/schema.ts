// Drizzle schema for the Assessment Answer Bank — Universal edition.
//
// Same data model as the personal edition, made multi-account:
// accounts       — one row per signed-up user (name, email, salted password
//                  hash, plan). Passwords are never stored in plaintext.
// sessions       — opaque login tokens, one row per signed-in session.
// profile        — one row PER ACCOUNT: contact/application facts + resume
// questions      — the shared questionnaire template (global, not per
//                  account: practice formats are the app's structure)
// answers        — one row per (account, question): that account's answer
// resume_sections— structured resume entries, per account
// settings       — key/value per account (webhook URL, assistant model, …)
// Everything else (applications, onboarding, card versions, signature,
// documents, access log, video takes) is likewise scoped by account_id.
// project_links  — the shared Project Library link inventory (global).

import {
integer,
primaryKey,
sqliteTable,
text,
uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const accounts = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().default(""),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  // Monetization seam: every account starts on "free"; a hosted deployment
  // can gate features or raise limits by plan. No billing is built in.
  plan: text("plan").notNull().default("free"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  token: text("token").notNull().unique(),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const profile = sqliteTable("profile", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  fullName: text("full_name").notNull().default(""),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  addressLine: text("address_line").notNull().default(""),
  city: text("city").notNull().default(""),
  state: text("state").notNull().default(""),
  zip: text("zip").notNull().default(""),
  workAuthorized: integer("work_authorized").notNull().default(0),
  earliestStart: text("earliest_start").notNull().default(""),
  employmentType: text("employment_type").notNull().default(""),
  minPay: text("min_pay").notNull().default(""),
  education: text("education").notNull().default(""),
  portfolioUrl: text("portfolio_url").notNull().default(""),
  summary: text("summary").notNull().default(""),
  resumeText: text("resume_text").notNull().default(""),
  resumeBlobKey: text("resume_blob_key"),
  resumeFileName: text("resume_file_name"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const questions = sqliteTable("questions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  section: text("section").notNull(),
  sectionLabel: text("section_label").notNull(),
  formatLabel: text("format_label").notNull().default(""),
  prompt: text("prompt").notNull(),
  scene: text("scene"),
  qtype: text("qtype", {
    enum: [
      "text",
      "longtext",
      "choice",
      "me_not_me",
      "checklist",
      "video_prompt",
      "game_prompt",
    ],
  }).notNull(),
  options: text("options"), // JSON array of strings, or null
  dimension: text("dimension"),
  correctAnswer: text("correct_answer"),
  explanation: text("explanation"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const answers = sqliteTable(
  "answers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id),
    value: text("value").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    uniqueIndex("answers_account_question_idx").on(t.accountId, t.questionId),
  ],
);

export const resumeSections = sqliteTable("resume_sections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  kind: text("kind", {
    enum: ["experience", "project", "skills", "education"],
  }).notNull(),
  title: text("title").notNull(),
  org: text("org").notNull().default(""),
  location: text("location").notNull().default(""),
  period: text("period").notNull().default(""),
  body: text("body").notNull().default(""),
  link: text("link").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const settings = sqliteTable(
  "settings",
  {
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id),
    key: text("key").notNull(),
    value: text("value").notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.key] })],
);

// Application tracker (SelfApply / job-apply-plugin pattern): agents prepare
// applications and stop at "pending_review"; nothing reaches "submitted"
// until the account owner approves it — unless they turn the auto-approve
// setting on, in which case approvals are automatic and logged as such.
export const applications = sqliteTable("applications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  employer: text("employer").notNull(),
  role: text("role").notNull(),
  status: text("status", {
    enum: [
      "draft",
      "prepared",
      "pending_review",
      "approved",
      "submitted",
      "interviewing",
      "offer",
      "rejected",
      "withdrawn",
    ],
  })
    .notNull()
    .default("draft"),
  assessmentFormat: text("assessment_format").notNull().default(""),
  jobUrl: text("job_url").notNull().default(""),
  notes: text("notes").notNull().default(""),
  approvedBy: text("approved_by"), // "user" | "auto" | null
  approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Recorded practice takes for video-interview questions. The video bytes
// live in blob storage; only the key is kept here.
export const videoTakes = sqliteTable("video_takes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  questionId: integer("question_id")
    .notNull()
    .references(() => questions.id),
  blobKey: text("blob_key").notNull(),
  mimeType: text("mime_type").notNull().default("video/webm"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Onboarding profile: the fields onboarding typically asks for, stored so
// agents completing onboarding draw on the same source of truth. STRUCTURE
// ONLY — every field starts blank and is filled by the account owner;
// nothing is ever seeded or pre-filled. Direct-deposit numbers and
// third-party contact details (emergency contact / reference phone &
// email) are treated like the owner's own contact details: agents only
// receive them when contact sharing is on.
export const onboarding = sqliteTable("onboarding", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  emergencyContactName: text("emergency_contact_name").notNull().default(""),
  emergencyContactRelationship: text("emergency_contact_relationship")
    .notNull()
    .default(""),
  emergencyContactPhone: text("emergency_contact_phone").notNull().default(""),
  reference1Name: text("reference1_name").notNull().default(""),
  reference1Relationship: text("reference1_relationship").notNull().default(""),
  reference1Phone: text("reference1_phone").notNull().default(""),
  reference1Email: text("reference1_email").notNull().default(""),
  reference2Name: text("reference2_name").notNull().default(""),
  reference2Relationship: text("reference2_relationship").notNull().default(""),
  reference2Phone: text("reference2_phone").notNull().default(""),
  reference2Email: text("reference2_email").notNull().default(""),
  workAuthDocType: text("work_auth_doc_type").notNull().default(""),
  workAuthDocNotes: text("work_auth_doc_notes").notNull().default(""),
  availabilityNotes: text("availability_notes").notNull().default(""),
  scheduleRestrictions: text("schedule_restrictions").notNull().default(""),
  directDepositBankName: text("direct_deposit_bank_name").notNull().default(""),
  directDepositAccountType: text("direct_deposit_account_type")
    .notNull()
    .default(""),
  directDepositRouting: text("direct_deposit_routing").notNull().default(""),
  directDepositAccount: text("direct_deposit_account").notNull().default(""),
  onboardingNotes: text("onboarding_notes").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Project Library: a link inventory mirrored from
// resumejob/free-project-course — title, language, outbound link only.
// No course content is copied into the app. Shared across accounts: it is
// reference material, not anyone's personal data.
export const projectLinks = sqliteTable("project_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  language: text("language").notNull(),
  url: text("url").notNull().unique(),
  source: text("source").notNull().default("resumejob/free-project-course"),
  sortOrder: integer("sort_order").notNull().default(0),
});

// The Resume Card (resume-card/0.1): generated from everything the account
// has stored. Every edit re-mints it — version bump, SHA-256 hash chain
// (hash commits to previous_hash + content), acting_hash over the Acting
// layer alone. Status workflow: draft → owner-confirmed → live. The card
// NEVER contains secrets (SSN is not stored anywhere in this app;
// direct-deposit numbers stay out — the card records only that they are
// on file) and never contains contact values (those stay behind the
// contact-sharing gate on the export actions).
export const cardVersions = sqliteTable("card_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  version: integer("version").notNull(),
  status: text("status", {
    enum: ["draft", "owner-confirmed", "live"],
  })
    .notNull()
    .default("draft"),
  hash: text("hash").notNull(),
  previousHash: text("previous_hash").notNull(),
  actingHash: text("acting_hash").notNull(),
  contentHash: text("content_hash").notNull(),
  cardMarkdown: text("card_markdown").notNull(),
  cardJson: text("card_json").notNull(),
  changelog: text("changelog").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// The account owner's stored e-signature: a typed name and/or a drawn
// signature (captured once, by the owner, in the app; the drawing is a
// JPEG blob so it can be sealed into PDFs). Applied to documents only
// through the approval queue or the auto-approve setting — never silently.
export const signatureProfile = sqliteTable("signature_profile", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  typedName: text("typed_name").notNull().default(""),
  // Drawn signature as base64 JPEG (kept in the row, not blob storage, so
  // the sealing code can embed the exact bytes into the sealed PDF).
  imageData: text("image_data"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Documents that need the owner's signature (application attestations,
// offer letters, onboarding forms). Prepared from the card; signed only
// via the approval queue (manual) or the auto-approve setting (auto).
// Sealing produces a PDF whose final page is a certificate: what was
// signed, when, by whom, under which approval mode, the document's
// content hash, and the card version + acting_hash it was prepared from
// (Documenso pattern).
export const signedDocuments = sqliteTable("signed_documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  title: text("title").notNull(),
  documentType: text("document_type", {
    enum: ["application_attestation", "offer_letter", "onboarding_form", "other"],
  })
    .notNull()
    .default("other"),
  applicationId: integer("application_id"),
  contentText: text("content_text").notNull(),
  preparedBy: text("prepared_by").notNull().default(""),
  status: text("status", {
    enum: ["awaiting_signature", "signed", "rejected"],
  })
    .notNull()
    .default("awaiting_signature"),
  approvalMode: text("approval_mode"), // "manual" | "auto" | null
  signedByAgent: text("signed_by_agent"),
  contentHash: text("content_hash"),
  cardVersion: integer("card_version"),
  cardActingHash: text("card_acting_hash"),
  sealedPdfBlobKey: text("sealed_pdf_blob_key"),
  signedAt: integer("signed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Audit trail (ProfileClaw pattern): every agent-facing read of an
// account's bank is logged so the owner can see which action read what,
// at which access tier, and whether contact details were included.
export const accessLog = sqliteTable("access_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id")
    .notNull()
    .references(() => accounts.id),
  action: text("action").notNull(),
  tier: text("tier").notNull(),
  includedContact: integer("included_contact").notNull().default(0),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

CREATE TABLE profile (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address_line TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  zip TEXT NOT NULL DEFAULT '',
  work_authorized INTEGER NOT NULL DEFAULT 0,
  earliest_start TEXT NOT NULL DEFAULT '',
  employment_type TEXT NOT NULL DEFAULT '',
  min_pay TEXT NOT NULL DEFAULT '',
  education TEXT NOT NULL DEFAULT '',
  portfolio_url TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  resume_text TEXT NOT NULL DEFAULT '',
  resume_blob_key TEXT,
  resume_file_name TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  section TEXT NOT NULL,
  section_label TEXT NOT NULL,
  format_label TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL,
  scene TEXT,
  qtype TEXT NOT NULL,
  options TEXT,
  dimension TEXT,
  correct_answer TEXT,
  explanation TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  question_id INTEGER NOT NULL REFERENCES questions(id),
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(account_id, question_id)
);
--> statement-breakpoint
CREATE TABLE resume_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  org TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE settings (
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  key TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (account_id, key)
);
--> statement-breakpoint
CREATE TABLE access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  action TEXT NOT NULL,
  tier TEXT NOT NULL,
  included_contact INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  employer TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  assessment_format TEXT NOT NULL DEFAULT '',
  job_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  approved_by TEXT,
  approved_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE video_takes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  question_id INTEGER NOT NULL REFERENCES questions(id),
  blob_key TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'video/webm',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE project_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  language TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT 'resumejob/free-project-course',
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE onboarding (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  emergency_contact_name TEXT NOT NULL DEFAULT '',
  emergency_contact_relationship TEXT NOT NULL DEFAULT '',
  emergency_contact_phone TEXT NOT NULL DEFAULT '',
  reference1_name TEXT NOT NULL DEFAULT '',
  reference1_relationship TEXT NOT NULL DEFAULT '',
  reference1_phone TEXT NOT NULL DEFAULT '',
  reference1_email TEXT NOT NULL DEFAULT '',
  reference2_name TEXT NOT NULL DEFAULT '',
  reference2_relationship TEXT NOT NULL DEFAULT '',
  reference2_phone TEXT NOT NULL DEFAULT '',
  reference2_email TEXT NOT NULL DEFAULT '',
  work_auth_doc_type TEXT NOT NULL DEFAULT '',
  work_auth_doc_notes TEXT NOT NULL DEFAULT '',
  availability_notes TEXT NOT NULL DEFAULT '',
  schedule_restrictions TEXT NOT NULL DEFAULT '',
  direct_deposit_bank_name TEXT NOT NULL DEFAULT '',
  direct_deposit_account_type TEXT NOT NULL DEFAULT '',
  direct_deposit_routing TEXT NOT NULL DEFAULT '',
  direct_deposit_account TEXT NOT NULL DEFAULT '',
  onboarding_notes TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE card_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  hash TEXT NOT NULL,
  previous_hash TEXT NOT NULL,
  acting_hash TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  card_markdown TEXT NOT NULL,
  card_json TEXT NOT NULL,
  changelog TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE signature_profile (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  typed_name TEXT NOT NULL DEFAULT '',
  image_data TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE signed_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  document_type TEXT NOT NULL DEFAULT 'other',
  application_id INTEGER,
  content_text TEXT NOT NULL,
  prepared_by TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'awaiting_signature',
  approval_mode TEXT,
  signed_by_agent TEXT,
  content_hash TEXT,
  card_version INTEGER,
  card_acting_hash TEXT,
  sealed_pdf_blob_key TEXT,
  signed_at INTEGER,
  created_at INTEGER NOT NULL
);

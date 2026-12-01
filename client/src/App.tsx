import {
useEffect,
useMemo,
useRef,
useState,
type PointerEvent as ReactPointerEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
api,
getSessionToken,
setSessionToken,
type ApiResponse,
} from "./api";
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

type Bank = ApiResponse<typeof api, "getBank">;
type Question = Bank["questions"][number];
type Profile = NonNullable<Bank["profile"]>;
type ResumeSection = Bank["resumeSections"][number];

type Tab =
  | "assistant"
  | "quiz"
  | "answers"
  | "resume"
  | "card"
  | "tracker"
  | "interview"
  | "projects"
  | "onboarding"
  | "agent";

const SECTION_ORDER = [
  "basics",
  "traitify",
  "pi",
  "ccat",
  "shl",
  "aon",
  "video",
  "games",
  "simulations",
  "written",
  "phone",
];

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  });
}

function downloadText(filename: string, text: string, mime = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function parseChecklist(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function AuthScreen({
  expired,
  onSignedIn,
}: {
  expired: boolean;
  onSignedIn: (token: string) => void;
}) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const signUp = useMutation({
    mutationFn: async () =>
      await api.signUp({ name: name.trim(), email: email.trim(), password }),
    onSuccess: (r) => onSignedIn(r.sessionToken),
    onError: (e) => setError(e.message),
  });
  const logIn = useMutation({
    mutationFn: async () => await api.logIn({ email: email.trim(), password }),
    onSuccess: (r) => onSignedIn(r.sessionToken),
    onError: (e) => setError(e.message),
  });
  const pending = signUp.isPending || logIn.isPending;

  const submit = () => {
    setError(null);
    if (!email.trim()) {
      setError("Enter your email.");
      return;
    }
    if (mode === "signup") {
      if (!name.trim()) {
        setError("Add your name — your Resume Card is generated from it.");
        return;
      }
      if (password.length < 8) {
        setError("Password needs at least 8 characters.");
        return;
      }
      signUp.mutate();
    } else {
      if (!password) {
        setError("Enter your password.");
        return;
      }
      logIn.mutate();
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div className="mx-auto w-full max-w-md px-4 pb-10 pt-safe">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--dim)]">
          Assessment Answer Bank · Universal
        </p>
        <h1 className="mt-3 text-3xl font-bold leading-tight">
          {mode === "signup"
            ? "Create your account, start with an empty bank."
            : "Welcome back."}
        </h1>
        <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
          One account, one bank: your profile, your resume, and your stored
          answers to every common assessment format — kept server-side,
          readable by your agents, and filled in entirely by you. Nothing is
          pre-filled and nobody else can see your bank.
        </p>
        {expired ? (
          <p className="mt-3 rounded-[var(--radius)] bg-[var(--accent-soft)] px-3 py-2 text-sm font-medium text-[var(--accent)]">
            Your session expired — sign in again to get back to your bank.
          </p>
        ) : null}

        <form
          className="mt-5 space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {mode === "signup" ? (
            <div>
              <label htmlFor="auth-name" className={labelCls}>
                Your name
              </label>
              <input
                id="auth-name"
                {...FIELDS.signUp.name}
                className={`${inputCls} mt-1`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                placeholder="Your full name"
              />
            </div>
          ) : null}
          <div>
            <label htmlFor="auth-email" className={labelCls}>
              Email
            </label>
            <input
              id="auth-email"
              {...FIELDS.signUp.email}
              type="email"
              className={`${inputCls} mt-1`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label htmlFor="auth-password" className={labelCls}>
              Password
            </label>
            <input
              id="auth-password"
              {...FIELDS.signUp.password}
              type="password"
              className={`${inputCls} mt-1`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm font-medium text-[var(--accent)]">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3 font-semibold text-white disabled:opacity-60"
          >
            {pending
              ? "One moment…"
              : mode === "signup"
                ? "Create my empty bank"
                : "Sign in"}
          </button>
          <button
            type="button"
            className="w-full py-2 text-sm font-medium text-[var(--dim)] underline"
            onClick={() => {
              setMode(mode === "signup" ? "login" : "signup");
              setError(null);
            }}
          >
            {mode === "signup"
              ? "Already have an account? Sign in"
              : "New here? Create an account"}
          </button>
        </form>

        <div className="mt-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--dim)]">
            What's inside — all yours, all empty
          </h2>
          <ul className="mt-2 space-y-1.5 text-sm leading-6">
            <li>Profile &amp; application facts — blank until you fill them</li>
            <li>Questionnaire — 10 practice formats, 0 answered</li>
            <li>Resume Card — generated from your data only</li>
            <li>Application tracker + approval queue for agent-prepared applications</li>
            <li>In-app assistant — bring your own model key, or use the built-in one</li>
          </ul>
          <p className="mt-3 font-mono text-[11px] text-[var(--dim)]">
            Free plan · every account's bank is private to that account
          </p>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("quiz");
  const [notice, setNotice] = useState<string | null>(null);
  const seeded = useRef(false);
  const [token, setToken] = useState<string | null>(() => getSessionToken());

  const accountQuery = useQuery({
    queryKey: ["account", token],
    queryFn: () => api.getAccount({ sessionToken: token ?? "" }),
    enabled: token != null,
  });
  const account = accountQuery.data?.account ?? null;
  const signedIn = token != null && account != null;

  const handleSignedIn = (newToken: string) => {
    setSessionToken(newToken);
    setToken(newToken);
    queryClient.invalidateQueries();
  };
  const handleSignOut = () => {
    void api.logOut({}).catch(() => undefined);
    setSessionToken(null);
    setToken(null);
    queryClient.clear();
  };

  const bank = useQuery({
    queryKey: ["bank"],
    queryFn: () => api.getBank({}),
    enabled: signedIn,
  });
  const queue = useQuery({
    queryKey: ["approval-queue"],
    queryFn: () => api.listApprovalQueue({}),
    enabled: signedIn,
  });
  const queueCount = queue.data?.count ?? 0;

  const seed = useMutation({
    mutationFn: () => api.seedContent({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bank"] }),
    onError: (e) => setNotice(e.message),
  });

  // seedContent is idempotent: it loads the shared questionnaire template
  // and Project Library links; later runs only backfill newly added format
  // sections. It never touches an account's own data.
  useEffect(() => {
    if (bank.data && !seeded.current) {
      seeded.current = true;
      seed.mutate();
    }
  }, [bank.data, seed]);

  const answersByQuestion = useMemo(() => {
    const map = new Map<number, string>();
    for (const a of bank.data?.answers ?? []) map.set(a.questionId, a.value);
    return map;
  }, [bank.data]);

  const questions = bank.data?.questions ?? [];
  const answered = bank.data?.answers.length ?? 0;
  const total = questions.length;
  const pct = total > 0 ? Math.round((answered / total) * 100) : 0;

  const firstIncompleteSection = useMemo(() => {
    for (const key of SECTION_ORDER) {
      const qs = questions.filter((q) => q.section === key);
      if (qs.length > 0 && qs.some((q) => !answersByQuestion.get(q.id))) return key;
    }
    return null;
  }, [questions, answersByQuestion]);

  const [expanded, setExpanded] = useState<Set<string>>(new Set(["basics"]));
  useEffect(() => {
    if (firstIncompleteSection) {
      setExpanded((prev) => new Set(prev).add(firstIncompleteSection));
    }
  }, [firstIncompleteSection]);

  const jumpToQuestion = (q: Question) => {
    setTab("quiz");
    setExpanded((prev) => new Set(prev).add(q.section));
    window.setTimeout(() => {
      document
        .getElementById(`q-${q.slug}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  };

  if (token != null && accountQuery.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4 text-[var(--text)]">
        <p className="font-mono text-sm text-[var(--dim)]">Opening your bank…</p>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <AuthScreen
        expired={token != null && accountQuery.isSuccess && account == null}
        onSignedIn={handleSignedIn}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      {/* Status ledger */}
      <header className="border-b-2 border-[var(--text)] bg-[var(--surface)] px-4 pb-4 pt-safe">
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--dim)]">
            Assessment Answer Bank · {account?.name || "Universal"}
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="shrink-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-[11px] uppercase tracking-wide"
          >
            Sign out
          </button>
        </div>
        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-4xl font-bold leading-none tabular-nums">{pct}%</p>
            <p className="mt-1 font-mono text-xs text-[var(--dim)]">
              {answered} of {total} questions answered
            </p>
          </div>
          <div className="text-right font-mono text-[11px] leading-5 text-[var(--dim)]">
            <p>
              RESUME{" "}
              <span className={bank.data?.profile ? "font-semibold text-[var(--done)]" : ""}>
                {bank.data?.profile ? "ON FILE" : "—"}
              </span>
            </p>
            <p>
              AGENT ENDPOINT{" "}
              <span className="font-semibold text-[var(--done)]">LIVE</span>
            </p>
            <p>
              APPROVAL QUEUE{" "}
              <span className={queueCount > 0 ? "font-semibold text-[var(--accent)]" : ""}>
                {queueCount > 0 ? `${queueCount} WAITING` : "CLEAR"}
              </span>
            </p>
            <p>
              CONTACT SHARING{" "}
              <span className="font-semibold">
                {bank.data?.settings.shareContact ? "ON" : "OFF"}
              </span>
            </p>
          </div>
        </div>
        <div
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Questionnaire completion"
        >
          <div
            className="h-full bg-[var(--accent)] transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
        {firstIncompleteSection ? (
          <button
            type="button"
            onClick={() => {
              setTab("quiz");
              setExpanded((prev) => new Set(prev).add(firstIncompleteSection));
              window.setTimeout(() => {
                document
                  .getElementById(`section-${firstIncompleteSection}`)
                  ?.scrollIntoView({ behavior: "smooth" });
              }, 80);
            }}
            className="mt-3 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-semibold text-white"
          >
            Continue questionnaire
          </button>
        ) : total > 0 ? (
          <p className="mt-3 rounded-[var(--radius)] bg-[var(--done-soft)] px-3 py-2 text-center text-sm font-medium text-[var(--done)]">
            Questionnaire complete — every answer is stored in the bank.
          </p>
        ) : null}
      </header>

      {/* Tabs */}
      <nav className="sticky top-0 z-10 flex flex-wrap border-b border-[var(--border)] bg-[var(--bg)] px-2 pt-safe" aria-label="Sections">
        {(
          [
            ["assistant", "Assistant"],
            ["quiz", "Quiz"],
            ["answers", "Answers"],
            ["resume", "Resume"],
            ["card", "Card"],
            ["tracker", "Tracker"],
            ["interview", "Interview"],
            ["projects", "Projects"],
            ["onboarding", "Onboarding"],
            ["agent", "Agent"],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-pressed={tab === key}
            className={`min-w-[24%] flex-1 border-b-2 px-0.5 py-2.5 text-[13px] font-medium sm:min-w-0 ${
              tab === key
                ? "border-[var(--accent)] text-[var(--text)]"
                : "border-transparent text-[var(--dim)]"
            }`}
          >
            {label}
            {key === "tracker" && queueCount > 0 && (
              <span
                className="ml-1 inline-block rounded-full bg-[var(--accent)] px-1.5 py-0 align-middle font-mono text-[10px] font-bold text-white"
                aria-label={`${queueCount} items waiting for your approval`}
              >
                {queueCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-4">
        {notice && (
          <p role="alert" className="mb-4 rounded-[var(--radius)] bg-[var(--accent-soft)] px-3 py-2 text-sm">
            {notice}
            <button type="button" className="ml-2 font-semibold underline" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </p>
        )}

        {bank.isPending || (seed.isPending && !bank.data?.profile) ? (
          <p className="py-10 text-center text-[var(--dim)]">Loading the bank…</p>
        ) : bank.error ? (
          <p className="py-10 text-center text-[var(--dim)]">
            Couldn't load the bank.{" "}
            <button type="button" className="underline" onClick={() => void bank.refetch()}>
              Retry
            </button>
          </p>
        ) : bank.data ? (
          <>
            {tab === "assistant" && (
              <AssistantTab
                bank={bank.data}
                answersByQuestion={answersByQuestion}
                onNavigate={setTab}
                onError={setNotice}
              />
            )}
            {tab === "quiz" && (
              <QuizTab
                bank={bank.data}
                answersByQuestion={answersByQuestion}
                expanded={expanded}
                setExpanded={setExpanded}
                onError={setNotice}
              />
            )}
            {tab === "answers" && (
              <AnswersTab
                bank={bank.data}
                answersByQuestion={answersByQuestion}
                onJump={jumpToQuestion}
              />
            )}
            {tab === "resume" && <ResumeTab bank={bank.data} onError={setNotice} />}
            {tab === "card" && <CardTab onError={setNotice} />}
            {tab === "tracker" && <TrackerTab bank={bank.data} onError={setNotice} />}
            {tab === "interview" && <InterviewTab onError={setNotice} />}
            {tab === "projects" && <ProjectsTab bank={bank.data} />}
            {tab === "onboarding" && (
              <OnboardingTab bank={bank.data} onError={setNotice} />
            )}
            {tab === "agent" && <AgentTab bank={bank.data} onError={setNotice} />}
          </>
        ) : null}
      </main>
    </div>
  );
}

/* ---------------- Questionnaire ---------------- */

function SectionTimer() {
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [running]);
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return (
    <div className="mb-3 flex items-center gap-2 font-mono text-sm">
      <span aria-label="Practice timer">
        ⏱ {mm}:{ss}
      </span>
      <span className="text-xs text-[var(--dim)]">
        (real CCAT pace: ~18 seconds per question)
      </span>
      <button
        type="button"
        className="rounded border border-[var(--border)] px-2 py-0.5 text-xs"
        onClick={() => setRunning((r) => !r)}
      >
        {running ? "Pause" : "Start"}
      </button>
      <button
        type="button"
        className="rounded border border-[var(--border)] px-2 py-0.5 text-xs"
        onClick={() => {
          setRunning(false);
          setSeconds(0);
        }}
      >
        Reset
      </button>
    </div>
  );
}

function QuizTab({
  bank,
  answersByQuestion,
  expanded,
  setExpanded,
  onError,
}: {
  bank: Bank;
  answersByQuestion: Map<number, string>;
  expanded: Set<string>;
  setExpanded: React.Dispatch<React.SetStateAction<Set<string>>>;
  onError: (msg: string) => void;
}) {
  const sections = useMemo(() => {
    const groups = new Map<string, Question[]>();
    for (const q of bank.questions) {
      const list = groups.get(q.section) ?? [];
      list.push(q);
      groups.set(q.section, list);
    }
    return SECTION_ORDER.filter((k) => groups.has(k)).map((k) => ({
      key: k,
      label: groups.get(k)?.[0]?.sectionLabel ?? k,
      format: groups.get(k)?.[0]?.formatLabel ?? "",
      questions: groups.get(k) ?? [],
    }));
  }, [bank.questions]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--dim)]">
        Start with Application Basics — the facts applications ask every
        time, all blank until you fill them in. Every other section is{" "}
        <strong>practice</strong> in the formats real assessments use — no
        vendor publishes its real questions, and personality sections
        have no right or wrong answers. Answer honestly; your answers are
        stored here for you and your agents.
      </p>
      {sections.map((section) => {
        const done = section.questions.filter((q) => answersByQuestion.get(q.id)).length;
        const isOpen = expanded.has(section.key);
        const isPractice = section.key !== "basics";
        return (
          <section
            key={section.key}
            id={`section-${section.key}`}
            className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() =>
                setExpanded((prev) => {
                  const next = new Set(prev);
                  if (next.has(section.key)) next.delete(section.key);
                  else next.add(section.key);
                  return next;
                })
              }
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
            >
              <span>
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  {section.label}
                  {isPractice && (
                    <span className="rounded-sm border border-[var(--accent)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--accent)]">
                      Practice
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-[var(--dim)]">{section.format}</span>
              </span>
              <span className="shrink-0 font-mono text-sm tabular-nums">
                {done}/{section.questions.length}
              </span>
            </button>
            {isOpen && (
              <div className="border-t border-[var(--border)] px-4 py-4">
                {section.key === "ccat" && <SectionTimer />}
                {section.key === "traitify" && (
                  <p className="mb-3 text-sm text-[var(--dim)]">
                    Read each card — a short scene and a word — and tap Me or
                    Not Me. Fast, gut answers are the point. There is no answer
                    key: results are matched to a role profile.
                  </p>
                )}
                {section.key === "pi" && (
                  <p className="mb-3 text-sm text-[var(--dim)]">
                    Two passes over the same 86 adjectives. There is no answer
                    key — the pattern of what you check is the result.
                  </p>
                )}
                {section.key === "video" && (
                  <p className="mb-3 text-sm text-[var(--dim)]">
                    One-way video works like this: the question appears, you
                    get about 30 seconds to think, then the camera records a
                    1–3 minute answer. Write the answer you'd say out loud —
                    that written answer is what your agents prep from — and
                    record a practice take if you want to hear yourself.
                  </p>
                )}
                {section.key === "games" && (
                  <p className="mb-3 text-sm text-[var(--dim)]">
                    Playable mini-games in the style of the real sets. Trait
                    games have no right answers — play the way you naturally
                    would, because the pattern is the measurement. Your result
                    summary is stored as the answer.
                  </p>
                )}
                {section.key === "simulations" && (
                  <p className="mb-3 text-sm text-[var(--dim)]">
                    Work samples make you do a piece of the job: type against
                    the clock, handle a customer chat, triage an inbox. Scores
                    are stored so you can watch them improve.
                  </p>
                )}
                {section.key === "written" && (
                  <p className="mb-3 text-sm text-[var(--dim)]">
                    Open-ended essays from application forms. About 250 words
                    is the common cap when one is given — the counter under
                    each box keeps you honest.
                  </p>
                )}
                {section.key === "phone" && (
                  <p className="mb-3 text-sm text-[var(--dim)]">
                    A recruiter phone screen runs 10–30 minutes and opens
                    with these. Write the spoken version — short, plain, in
                    your own words.
                  </p>
                )}
                <div className="space-y-5">
                  {section.questions.map((q) => (
                    <QuestionCard
                      key={q.id}
                      question={q}
                      value={answersByQuestion.get(q.id)}
                      onError={onError}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function useSaveAnswer(onError: (msg: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { questionSlug: string; value: string }) =>
      api.saveAnswer(vars),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bank"] }),
    onError: (e) => onError(e.message),
  });
}

function QuestionCard({
  question,
  value,
  onError,
}: {
  question: Question;
  value: string | undefined;
  onError: (msg: string) => void;
}) {
  const save = useSaveAnswer(onError);
  const answered = value != null && value !== "";

  return (
    <div id={`q-${question.slug}`} className="scroll-mt-24">
      {question.qtype === "video_prompt" ? (
        <VideoPromptCard
          question={question}
          value={value}
          onError={onError}
          allowCamera={question.section === "video"}
        />
      ) : question.qtype === "game_prompt" ? (
        <GamePromptCard question={question} value={value} onError={onError} />
      ) : question.qtype === "me_not_me" ? (
        <div
          className={`rounded-[var(--radius)] border p-4 text-center ${
            answered
              ? "border-[var(--done)] bg-[var(--done-soft)]"
              : "border-[var(--border)] bg-[var(--surface-alt)]"
          }`}
        >
          {question.scene && <p className="text-sm text-[var(--dim)]">{question.scene}</p>}
          <p className="mt-1 text-2xl font-bold">{question.prompt}</p>
          {question.dimension && (
            <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-[var(--dim)]">
              Big Five · {question.dimension}
            </p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={value === "me"}
              onClick={() => save.mutate({ questionSlug: question.slug, value: "me" })}
              className={`rounded-[var(--radius)] px-4 py-3 font-semibold ${
                value === "me"
                  ? "bg-[var(--done)] text-white"
                  : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              Me
            </button>
            <button
              type="button"
              aria-pressed={value === "not_me"}
              onClick={() => save.mutate({ questionSlug: question.slug, value: "not_me" })}
              className={`rounded-[var(--radius)] px-4 py-3 font-semibold ${
                value === "not_me"
                  ? "bg-[var(--text)] text-[var(--bg)]"
                  : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              Not Me
            </button>
          </div>
        </div>
      ) : question.qtype === "checklist" ? (
        <ChecklistQuestion question={question} value={value} onError={onError} />
      ) : question.qtype === "choice" ? (
        <div>
          <p className="font-medium">{question.prompt}</p>
          {question.dimension && (
            <p className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-[var(--dim)]">
              {question.dimension}
            </p>
          )}
          <div className="mt-2 space-y-2">
            {(question.options ?? []).map((option) => {
              const selected = value === option;
              const isKey = question.correctAnswer === option;
              let cls = "border-[var(--border)] bg-[var(--surface)]";
              if (selected && question.correctAnswer == null) cls = "border-[var(--accent)] bg-[var(--accent-soft)]";
              if (selected && question.correctAnswer != null)
                cls = isKey
                  ? "border-[var(--done)] bg-[var(--done-soft)]"
                  : "border-red-500 bg-red-50 dark:bg-red-950";
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => save.mutate({ questionSlug: question.slug, value: option })}
                  className={`block w-full rounded-[var(--radius)] border px-3 py-2.5 text-left ${cls}`}
                >
                  {option}
                  {selected && question.correctAnswer != null && (
                    <span className="ml-2 font-mono text-xs font-semibold">
                      {isKey ? "✓ correct" : "✗ not quite"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {answered && question.explanation && (
            <p className="mt-2 text-sm text-[var(--dim)]">{question.explanation}</p>
          )}
        </div>
      ) : (
        <TextQuestion question={question} value={value} onError={onError} />
      )}
    </div>
  );
}

function TextQuestion({
  question,
  value,
  onError,
}: {
  question: Question;
  value: string | undefined;
  onError: (msg: string) => void;
}) {
  const save = useSaveAnswer(onError);
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const dirty = draft !== (value ?? "");
  const inputCls =
    "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2";
  return (
    <div>
      <label htmlFor={`input-${question.slug}`} className="font-medium">
        {question.prompt}
      </label>
      {question.qtype === "longtext" ? (
        <textarea
          id={`input-${question.slug}`}
          {...FIELDS.saveAnswer.value}
          rows={3}
          className={`${inputCls} mt-1.5`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      ) : (
        <input
          id={`input-${question.slug}`}
          {...FIELDS.saveAnswer.value}
          className={`${inputCls} mt-1.5`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      )}
      {question.qtype === "longtext" && (
        <p className="mt-1 font-mono text-xs text-[var(--dim)]">
          {draft.trim() === "" ? 0 : draft.trim().split(/\s+/).length} words
          {question.section === "written" &&
            " · ~250 is the common cap on real application essays"}
        </p>
      )}
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      <div className="mt-1.5 flex items-center gap-3">
        <button
          type="button"
          disabled={!dirty || save.isPending}
          onClick={() => {
            if (!draft.trim()) {
              setError("Write an answer first — or clear the saved one by emptying the field and saving.");
              if (value) save.mutate({ questionSlug: question.slug, value: "" });
              return;
            }
            setError(null);
            save.mutate({ questionSlug: question.slug, value: draft });
          }}
          className="rounded-[var(--radius)] bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)] disabled:opacity-40"
        >
          {save.isPending ? "Saving…" : "Save answer"}
        </button>
        {value && !dirty && (
          <span className="font-mono text-xs text-[var(--done)]">STORED ✓</span>
        )}
      </div>
    </div>
  );
}

function ChecklistQuestion({
  question,
  value,
  onError,
}: {
  question: Question;
  value: string | undefined;
  onError: (msg: string) => void;
}) {
  const save = useSaveAnswer(onError);
  const stored = useMemo(() => parseChecklist(value), [value]);
  const [selected, setSelected] = useState<Set<string>>(new Set(stored));
  useEffect(() => {
    setSelected(new Set(stored));
  }, [stored]);
  const dirty =
    selected.size !== stored.length || stored.some((s) => !selected.has(s));
  return (
    <div>
      <p className="font-medium">{question.prompt}</p>
      <p className="mt-0.5 font-mono text-xs text-[var(--dim)]">
        {selected.size} checked
        {value ? " · stored ✓" : ""}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {(question.options ?? []).map((option) => {
          const on = selected.has(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (next.has(option)) next.delete(option);
                  else next.add(option);
                  return next;
                })
              }
              className={`rounded-full border px-2.5 py-1 text-sm ${
                on
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        disabled={!dirty || save.isPending}
        onClick={() =>
          save.mutate({
            questionSlug: question.slug,
            value: JSON.stringify([...selected]),
          })
        }
        className="mt-3 rounded-[var(--radius)] bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)] disabled:opacity-40"
      >
        {save.isPending ? "Saving…" : `Save checklist (${selected.size})`}
      </button>
    </div>
  );
}

/* ---------------- Video & phone prompts ---------------- */

function VideoPromptCard({
  question,
  value,
  onError,
  allowCamera,
}: {
  question: Question;
  value: string | undefined;
  onError: (msg: string) => void;
  allowCamera: boolean;
}) {
  const save = useSaveAnswer(onError);
  const [draft, setDraft] = useState(value ?? "");
  const dirty = draft !== (value ?? "");

  // Prep/answer timer: idle → prep (30s countdown) → answering (counts up).
  const [phase, setPhase] = useState<"idle" | "prep" | "answering">("idle");
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (phase === "idle") return;
    const id = window.setInterval(() => {
      setSeconds((s) => {
        if (phase === "prep") {
          if (s <= 1) {
            setPhase("answering");
            return 0;
          }
          return s - 1;
        }
        return s + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <div>
      <p className="font-medium">{question.prompt}</p>
      {question.dimension && (
        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-[var(--dim)]">
          {question.dimension}
        </p>
      )}
      {question.scene && (
        <p className="mt-1 text-sm text-[var(--dim)]">{question.scene}</p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {phase === "idle" ? (
          <button
            type="button"
            className="rounded border border-[var(--border)] px-2.5 py-1 text-sm"
            onClick={() => {
              setSeconds(30);
              setPhase("prep");
            }}
          >
            ▶ Start prep (30s)
          </button>
        ) : (
          <>
            <span className="font-mono text-sm tabular-nums" aria-live="polite">
              {phase === "prep" ? `Think… ${mm}:${ss}` : `Answering ${mm}:${ss}`}
            </span>
            <button
              type="button"
              className="rounded border border-[var(--border)] px-2.5 py-1 text-sm"
              onClick={() => {
                setPhase("idle");
                setSeconds(0);
              }}
            >
              Stop timer
            </button>
          </>
        )}
        <span className="text-xs text-[var(--dim)]">
          Rehearse out loud against the clock, then save the words below.
        </span>
      </div>

      <label htmlFor={`spoken-${question.slug}`} className="mt-3 block font-mono text-[11px] uppercase tracking-widest text-[var(--dim)]">
        Your spoken answer, written out
      </label>
      <textarea
        id={`spoken-${question.slug}`}
        {...FIELDS.saveAnswer.value}
        rows={4}
        className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
        placeholder="Write it the way you'd say it — short sentences, your own words."
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <p className="mt-1 font-mono text-xs text-[var(--dim)]">
        {draft.trim() === "" ? 0 : draft.trim().split(/\s+/).length} words · at
        speaking pace that's about{" "}
        {Math.max(
          0,
          Math.round(
            ((draft.trim() === "" ? 0 : draft.trim().split(/\s+/).length) / 150) *
              60,
          ),
        )}
        s
      </p>
      <div className="mt-1.5 flex items-center gap-3">
        <button
          type="button"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate({ questionSlug: question.slug, value: draft })}
          className="rounded-[var(--radius)] bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)] disabled:opacity-40"
        >
          {save.isPending ? "Saving…" : "Save spoken answer"}
        </button>
        {value && !dirty && (
          <span className="font-mono text-xs text-[var(--done)]">STORED ✓</span>
        )}
      </div>

      {allowCamera && (
        <VideoRecorder question={question} onError={onError} />
      )}
    </div>
  );
}

function VideoRecorder({
  question,
  onError,
}: {
  question: Question;
  onError: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);

  const take = useQuery({
    queryKey: ["video-take", question.slug],
    queryFn: () => api.getVideoTakeUrl({ questionSlug: question.slug }),
  });

  const stopStream = () => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  };
  useEffect(() => stopStream, [stream]);

  const upload = useMutation({
    mutationFn: async () => {
      const blob = blobRef.current;
      if (!blob) throw new Error("Nothing recorded yet.");
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Couldn't read the recording."));
        reader.readAsDataURL(blob);
      });
      return api.uploadVideoTake({
        questionSlug: question.slug,
        dataBase64: dataUrl.split(",")[1] ?? "",
        mimeType: blob.type || "video/webm",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["video-take", question.slug] });
      setPreviewUrl(null);
      blobRef.current = null;
    },
    onError: (e) => onError(e.message),
  });

  const del = useMutation({
    mutationFn: async (takeId: number) => api.deleteVideoTake({ takeId }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["video-take", question.slug] }),
    onError: (e) => onError(e.message),
  });

  const startCamera = async () => {
    setCamError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera isn't available in this browser view.");
      }
      const s = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      setStream(s);
      if (videoRef.current) videoRef.current.srcObject = s;
    } catch {
      setCamError(
        "Camera/microphone didn't open — permission may be blocked in this view. The written spoken answer above is what your agents use; recording is optional.",
      );
    }
  };

  const startRecording = () => {
    if (!stream) return;
    chunksRef.current = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, {
        type: rec.mimeType || "video/webm",
      });
      blobRef.current = blob;
      setPreviewUrl(URL.createObjectURL(blob));
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
  };

  return (
    <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-3">
      <p className="font-mono text-[11px] uppercase tracking-widest text-[var(--dim)]">
        Practice take (optional)
      </p>
      {camError && <p className="mt-1 text-sm text-[var(--dim)]">{camError}</p>}
      {!stream && !previewUrl && (
        <button
          type="button"
          className="mt-2 rounded border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm"
          onClick={() => void startCamera()}
        >
          Open camera
        </button>
      )}
      {stream && (
        <div className="mt-2">
          <video
            ref={(el) => {
              videoRef.current = el;
              if (el && stream) el.srcObject = stream;
            }}
            autoPlay
            muted
            playsInline
            className="aspect-video w-full rounded bg-black"
          />
          <div className="mt-2 flex gap-2">
            {!recording ? (
              <button
                type="button"
                className="rounded bg-red-600 px-3 py-1.5 text-sm font-semibold text-white"
                onClick={startRecording}
              >
                ● Record take
              </button>
            ) : (
              <button
                type="button"
                className="rounded bg-[var(--text)] px-3 py-1.5 text-sm font-semibold text-[var(--bg)]"
                onClick={() => {
                  recorderRef.current?.stop();
                  setRecording(false);
                }}
              >
                ■ Stop
              </button>
            )}
            <button
              type="button"
              className="rounded border border-[var(--border)] px-3 py-1.5 text-sm"
              onClick={stopStream}
            >
              Close camera
            </button>
          </div>
        </div>
      )}
      {previewUrl && (
        <div className="mt-2">
          <video src={previewUrl} controls playsInline className="aspect-video w-full rounded bg-black" />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={upload.isPending}
              className="rounded-[var(--radius)] bg-[var(--accent)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              onClick={() => upload.mutate()}
            >
              {upload.isPending ? "Saving…" : "Save this take"}
            </button>
            <button
              type="button"
              className="rounded border border-[var(--border)] px-3 py-1.5 text-sm"
              onClick={() => {
                setPreviewUrl(null);
                blobRef.current = null;
              }}
            >
              Discard
            </button>
          </div>
        </div>
      )}
      {upload.isSuccess && (
        <p className="mt-1 font-mono text-xs text-[var(--done)]">TAKE STORED ✓</p>
      )}
      {take.data?.url && (
        <div className="mt-3">
          <p className="text-xs text-[var(--dim)]">
            Latest stored take
            {take.data.recordedAt &&
              ` · ${new Date(take.data.recordedAt).toLocaleString()}`}
          </p>
          <video
            src={take.data.url}
            controls
            playsInline
            className="mt-1 aspect-video w-full rounded bg-black"
          />
          {take.data.takeId != null && (
            <button
              type="button"
              className="mt-1 rounded border border-[var(--border)] px-2 py-1 text-xs"
              onClick={() => {
                const id = take.data?.takeId;
                if (id != null) del.mutate(id);
              }}
            >
              Delete stored take
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Games & simulations ---------------- */

function GamePromptCard({
  question,
  value,
  onError,
}: {
  question: Question;
  value: string | undefined;
  onError: (msg: string) => void;
}) {
  const save = useSaveAnswer(onError);
  const kind = question.dimension ?? "info";
  const finish = (result: string) =>
    save.mutate({ questionSlug: question.slug, value: result });
  return (
    <div>
      <p className="font-medium">{question.prompt}</p>
      {question.scene && (
        <p className="mt-1 text-sm text-[var(--dim)]">{question.scene}</p>
      )}
      <div className="mt-3">
        {kind === "balloon" && <BalloonGame onFinish={finish} saving={save.isPending} />}
        {kind === "digits" && <DigitSpanGame onFinish={finish} saving={save.isPending} />}
        {kind === "stopgo" && <StopGoGame onFinish={finish} saving={save.isPending} />}
        {kind === "typing" && <TypingTest onFinish={finish} saving={save.isPending} />}
        {kind === "chat" && <ChatSim onFinish={finish} saving={save.isPending} />}
        {kind === "info" && (
          <GameNotes question={question} value={value} onError={onError} />
        )}
      </div>
      {value && kind !== "info" && (
        <p className="mt-2 font-mono text-xs text-[var(--done)]">
          LAST RESULT STORED: {value}
        </p>
      )}
    </div>
  );
}

function GameNotes({
  question,
  value,
  onError,
}: {
  question: Question;
  value: string | undefined;
  onError: (msg: string) => void;
}) {
  const save = useSaveAnswer(onError);
  const [draft, setDraft] = useState(value ?? "");
  const dirty = draft !== (value ?? "");
  return (
    <div>
      <label htmlFor={`notes-${question.slug}`} className="font-mono text-[11px] uppercase tracking-widest text-[var(--dim)]">
        Your approach, in your words
      </label>
      <textarea
        id={`notes-${question.slug}`}
        {...FIELDS.saveAnswer.value}
        rows={3}
        className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <div className="mt-1.5 flex items-center gap-3">
        <button
          type="button"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate({ questionSlug: question.slug, value: draft })}
          className="rounded-[var(--radius)] bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)] disabled:opacity-40"
        >
          {save.isPending ? "Saving…" : "Save approach"}
        </button>
        {value && !dirty && (
          <span className="font-mono text-xs text-[var(--done)]">STORED ✓</span>
        )}
      </div>
    </div>
  );
}

function BalloonGame({
  onFinish,
  saving,
}: {
  onFinish: (r: string) => void;
  saving: boolean;
}) {
  const TOTAL = 5;
  const [started, setStarted] = useState(false);
  const [balloon, setBalloon] = useState(1);
  const [pumps, setPumps] = useState(0);
  const [banked, setBanked] = useState(0);
  const [pops, setPops] = useState(0);
  const [totalPumps, setTotalPumps] = useState(0);
  const [done, setDone] = useState(false);
  const threshold = useRef(10);

  const newBalloon = () => {
    threshold.current = 6 + Math.floor(Math.random() * 13); // pops at 6–18 pumps
    setPumps(0);
  };
  const next = (b: number, bk: number, pp: number, tp: number) => {
    if (b >= TOTAL) {
      setDone(true);
      onFinish(
        `Balloon game: banked ${bk} points over ${TOTAL} balloons · ${pp} popped · ${(tp / TOTAL).toFixed(1)} pumps per balloon on average`,
      );
    } else {
      setBalloon(b + 1);
      newBalloon();
    }
  };
  const pump = () => {
    const p = pumps + 1;
    setPumps(p);
    setTotalPumps((t) => t + 1);
    if (p >= threshold.current) {
      const pp = pops + 1;
      setPops(pp);
      next(balloon, banked, pp, totalPumps + 1);
    }
  };
  const bank = () => {
    const bk = banked + pumps * 5;
    setBanked(bk);
    next(balloon, bk, pops, totalPumps);
  };

  if (!started) {
    return (
      <button
        type="button"
        className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white"
        onClick={() => {
          setStarted(true);
          newBalloon();
        }}
      >
        Play — 5 balloons
      </button>
    );
  }
  if (done) {
    return (
      <p className="text-sm">
        Done — banked <strong>{banked}</strong> points, {pops} balloon
        {pops === 1 ? "" : "s"} popped.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => {
            setStarted(false);
            setBalloon(1);
            setBanked(0);
            setPops(0);
            setTotalPumps(0);
            setDone(false);
          }}
        >
          Play again
        </button>
      </p>
    );
  }
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-4 text-center">
      <p className="font-mono text-xs text-[var(--dim)]">
        BALLOON {balloon} OF {TOTAL} · BANKED {banked} PTS
      </p>
      <p className="mt-2 text-5xl" aria-hidden="true">
        {"🎈"}
      </p>
      <p className="mt-1 font-mono text-sm">
        This balloon: {pumps} pumps = {pumps * 5} pts at risk
      </p>
      <div className="mt-3 flex justify-center gap-2">
        <button
          type="button"
          className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white"
          onClick={pump}
        >
          Pump (+5)
        </button>
        <button
          type="button"
          disabled={pumps === 0 || saving}
          className="rounded-[var(--radius)] bg-[var(--text)] px-4 py-2 font-medium text-[var(--bg)] disabled:opacity-40"
          onClick={bank}
        >
          Bank it
        </button>
      </div>
    </div>
  );
}

function DigitSpanGame({
  onFinish,
  saving,
}: {
  onFinish: (r: string) => void;
  saving: boolean;
}) {
  const [phase, setPhase] = useState<"idle" | "show" | "recall" | "done">("idle");
  const [length, setLength] = useState(3);
  const [sequence, setSequence] = useState("");
  const [entry, setEntry] = useState("");
  const [maxSpan, setMaxSpan] = useState(0);
  const [strikes, setStrikes] = useState(0);
  const timer = useRef<number | null>(null);

  const startRound = (len: number) => {
    const seq = Array.from({ length: len }, () =>
      Math.floor(Math.random() * 10),
    ).join("");
    setSequence(seq);
    setEntry("");
    setPhase("show");
    timer.current = window.setTimeout(() => setPhase("recall"), len * 750);
  };
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const submit = () => {
    if (entry === sequence) {
      const newMax = Math.max(maxSpan, length);
      setMaxSpan(newMax);
      setStrikes(0);
      const nextLen = length + 1;
      setLength(nextLen);
      startRound(nextLen);
    } else {
      const s = strikes + 1;
      setStrikes(s);
      if (s >= 2) {
        setPhase("done");
        onFinish(
          `Digit span: longest sequence recalled correctly = ${maxSpan} digits`,
        );
      } else {
        startRound(length);
      }
    }
  };

  if (phase === "idle") {
    return (
      <button
        type="button"
        className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white"
        onClick={() => startRound(3)}
      >
        Start — sequences from 3 digits
      </button>
    );
  }
  if (phase === "done") {
    return (
      <p className="text-sm">
        Done — longest span <strong>{maxSpan} digits</strong>.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => {
            setLength(3);
            setMaxSpan(0);
            setStrikes(0);
            setPhase("idle");
          }}
        >
          Play again
        </button>
      </p>
    );
  }
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-4 text-center">
      {phase === "show" ? (
        <>
          <p className="font-mono text-xs text-[var(--dim)]">MEMORIZE…</p>
          <p className="mt-2 font-mono text-4xl font-bold tracking-[0.3em]">
            {sequence}
          </p>
        </>
      ) : (
        <>
          <label htmlFor="digit-entry" className="font-mono text-xs text-[var(--dim)]">
            TYPE THE {length} DIGITS
          </label>
          <input
            id="digit-entry"
            inputMode="numeric"
            className="mx-auto mt-2 block w-56 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-center font-mono text-2xl tracking-[0.3em]"
            value={entry}
            onChange={(e) => setEntry(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
          />
          <button
            type="button"
            disabled={saving}
            className="mt-3 rounded-[var(--radius)] bg-[var(--text)] px-4 py-2 font-medium text-[var(--bg)] disabled:opacity-40"
            onClick={submit}
          >
            Check
          </button>
          <p className="mt-1 font-mono text-xs text-[var(--dim)]">
            {strikes === 1 ? "One miss — one more try at this length" : ""}
          </p>
        </>
      )}
    </div>
  );
}

function StopGoGame({
  onFinish,
  saving,
}: {
  onFinish: (r: string) => void;
  saving: boolean;
}) {
  const TRIALS = 12;
  const [phase, setPhase] = useState<"idle" | "wait" | "show" | "done">("idle");
  const [trial, setTrial] = useState(0);
  const [stimulus, setStimulus] = useState<"go" | "stop">("go");
  const reactions = useRef<number[]>([]);
  const errors = useRef(0);
  const shownAt = useRef(0);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const scheduleTrial = (n: number) => {
    setTrial(n);
    setPhase("wait");
    const isStop = Math.random() < 0.3;
    timers.current.push(
      window.setTimeout(
        () => {
          setStimulus(isStop ? "stop" : "go");
          shownAt.current = performance.now();
          setPhase("show");
          timers.current.push(
            window.setTimeout(() => {
              // no tap in time: a miss on GO, correct hold on STOP
              if (!isStop) errors.current += 1;
              advance(n);
            }, 1100),
          );
        },
        700 + Math.random() * 1200,
      ),
    );
  };
  const advance = (n: number) => {
    clearTimers();
    if (n >= TRIALS) {
      setPhase("done");
      const avg =
        reactions.current.length > 0
          ? Math.round(
              reactions.current.reduce((a, b) => a + b, 0) /
                reactions.current.length,
            )
          : 0;
      onFinish(
        `Stop/Go: average reaction ${avg} ms over ${reactions.current.length} go signals · ${errors.current} errors (tapped on red or missed green) in ${TRIALS} trials`,
      );
    } else {
      scheduleTrial(n + 1);
    }
  };
  const tap = () => {
    if (phase !== "show") return;
    if (stimulus === "go") {
      reactions.current.push(Math.round(performance.now() - shownAt.current));
    } else {
      errors.current += 1;
    }
    advance(trial);
  };

  if (phase === "idle") {
    return (
      <button
        type="button"
        className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white"
        onClick={() => {
          reactions.current = [];
          errors.current = 0;
          scheduleTrial(1);
        }}
      >
        Start — {TRIALS} signals
      </button>
    );
  }
  if (phase === "done") {
    return (
      <p className="text-sm">
        Done.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => setPhase("idle")}
        >
          Play again
        </button>
      </p>
    );
  }
  return (
    <div>
      <p className="mb-2 font-mono text-xs text-[var(--dim)]">
        SIGNAL {trial} OF {TRIALS} — tap the pad on GREEN only
      </p>
      <button
        type="button"
        aria-label={phase === "show" ? (stimulus === "go" ? "Green — tap!" : "Red — hold!") : "Waiting for signal"}
        onClick={tap}
        className={`flex h-36 w-full items-center justify-center rounded-[var(--radius)] text-2xl font-bold text-white ${
          phase === "show"
            ? stimulus === "go"
              ? "bg-green-600"
              : "bg-red-600"
            : "bg-[var(--surface-alt)] !text-[var(--dim)]"
        }`}
      >
        {phase === "show" ? (stimulus === "go" ? "GO — TAP" : "STOP") : "Wait for it…"}
      </button>
      {saving && <p className="mt-1 text-xs text-[var(--dim)]">Saving result…</p>}
    </div>
  );
}

const TYPING_PASSAGE =
  "The kitchen was already loud when the first tickets came in. Maria called the orders while James worked the grill and kept an eye on the fryer. Every plate had to leave the pass hot, correct, and on time, and the whole line moved like one person when the rush hit.";

function TypingTest({
  onFinish,
  saving,
}: {
  onFinish: (r: string) => void;
  saving: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [left, setLeft] = useState(60);
  const [done, setDone] = useState(false);
  const doneRef = useRef(false);

  const finish = (finalTyped: string, start: number) => {
    if (doneRef.current) return;
    doneRef.current = true;
    setDone(true);
    const minutes = Math.max((Date.now() - start) / 60000, 1 / 60);
    let correct = 0;
    for (let i = 0; i < finalTyped.length; i++) {
      if (finalTyped[i] === TYPING_PASSAGE[i]) correct += 1;
    }
    const gross = Math.round(finalTyped.length / 5 / minutes);
    const accuracy =
      finalTyped.length > 0 ? correct / finalTyped.length : 0;
    const net = Math.round(gross * accuracy);
    onFinish(
      `Typing test (1 min): ${net} net WPM · ${gross} gross WPM · ${Math.round(accuracy * 100)}% accuracy`,
    );
  };

  useEffect(() => {
    if (startedAt == null || done) return;
    const id = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const remaining = 60 - elapsed;
      setLeft(Math.max(remaining, 0));
      if (remaining <= 0) {
        window.clearInterval(id);
        finish(typed, startedAt);
      }
    }, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, done]);

  return (
    <div>
      <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-3 font-mono text-[15px] leading-7">
        {TYPING_PASSAGE.split("").map((ch, i) => (
          <span
            key={i}
            className={
              i < typed.length
                ? typed[i] === ch
                  ? "text-[var(--done)]"
                  : "bg-red-200 text-red-800 dark:bg-red-900"
                : ""
            }
          >
            {ch}
          </span>
        ))}
      </p>
      <div className="mt-2 flex items-center gap-3 font-mono text-sm">
        <span aria-label="Time left">⏱ 0:{String(left).padStart(2, "0")}</span>
        <span className="text-xs text-[var(--dim)]">
          {startedAt == null ? "Clock starts on your first keystroke" : done ? "Finished — result stored" : "Type the passage exactly…"}
        </span>
      </div>
      <label htmlFor="typing-input" className="sr-only">Type the passage here</label>
      <textarea
        id="typing-input"
        rows={3}
        disabled={done}
        className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-[15px]"
        value={typed}
        onChange={(e) => {
          const v = e.target.value.slice(0, TYPING_PASSAGE.length);
          if (startedAt == null && v.length > 0) setStartedAt(Date.now());
          setTyped(v);
          if (v.length >= TYPING_PASSAGE.length && startedAt != null) {
            finish(v, startedAt);
          }
        }}
        onPaste={(e) => e.preventDefault()}
      />
      {done && (
        <button
          type="button"
          className="mt-1 text-sm underline"
          onClick={() => {
            setTyped("");
            setStartedAt(null);
            setLeft(60);
            setDone(false);
            doneRef.current = false;
          }}
        >
          Retake the test
        </button>
      )}
      {saving && <span className="ml-2 text-xs text-[var(--dim)]">Saving…</span>}
    </div>
  );
}

type ChatOption = { text: string; score: number; feedback: string };
type ChatScene = { customer: string; message: string; options: ChatOption[] };

const CHAT_SCENES: ChatScene[] = [
  {
    customer: "Customer 1 · delivery order",
    message:
      "My order was supposed to arrive 20 minutes ago and it's still not here. This is ridiculous.",
    options: [
      {
        text: "I'm sorry for the wait — let me check your order right now and tell you exactly where it is.",
        score: 3,
        feedback: "Best: owns it, acts immediately, promises only information you can actually give.",
      },
      {
        text: "Deliveries are backed up today, please be patient.",
        score: 1,
        feedback: "Weak: true, maybe — but it dismisses them and does nothing.",
      },
      {
        text: "That's the driver's problem, not ours.",
        score: 0,
        feedback: "Never: the customer bought from you, not from the driver.",
      },
    ],
  },
  {
    customer: "Customer 2 · billing",
    message: "I was charged twice for the same meal!",
    options: [
      {
        text: "Charges sometimes show twice but one usually falls off in a few days.",
        score: 1,
        feedback: "Weak: might be true for pending holds, but you're guessing with their money — check first.",
      },
      {
        text: "You need to call your bank about that.",
        score: 0,
        feedback: "Never as a first step: if your system charged twice, your system fixes it.",
      },
      {
        text: "Let me pull up your receipt right now and start the refund for the duplicate charge.",
        score: 3,
        feedback: "Best: verifies, then fixes — in that order, in one message.",
      },
    ],
  },
  {
    customer: "Customer 3 · allergy question",
    message:
      "Does the chicken sandwich have nuts in it? I have a serious allergy.",
    options: [
      {
        text: "I don't think it has nuts, you should be fine.",
        score: 0,
        feedback: "Dangerous: never guess on allergens. A wrong guess here can put someone in hospital.",
      },
      {
        text: "The menu lists the ingredients, you can check there.",
        score: 1,
        feedback: "Weak: allergen info includes cross-contact, which a menu list doesn't answer.",
      },
      {
        text: "Let me check the allergen sheet before you order — and I'll flag that our kitchen is shared, so I can tell you exactly what the risk is.",
        score: 3,
        feedback: "Best: checks the real source and is honest about cross-contact instead of over-promising.",
      },
    ],
  },
];

function ChatSim({
  onFinish,
  saving,
}: {
  onFinish: (r: string) => void;
  saving: boolean;
}) {
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const scene = CHAT_SCENES[step];

  if (done) {
    return (
      <p className="text-sm">
        Simulation complete — scored <strong>{score} of 9</strong> across 3
        customers.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => {
            setStep(0);
            setPicked(null);
            setScore(0);
            setDone(false);
          }}
        >
          Run it again
        </button>
      </p>
    );
  }
  if (!scene) return null;
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-3">
      <p className="font-mono text-xs text-[var(--dim)]">
        {scene.customer.toUpperCase()} · {step + 1} OF {CHAT_SCENES.length}
      </p>
      <p className="mt-2 rounded-[var(--radius)] bg-[var(--surface)] p-3 text-sm">
        💬 {scene.message}
      </p>
      <div className="mt-2 space-y-2">
        {scene.options.map((opt, i) => {
          const isPicked = picked === i;
          return (
            <button
              key={i}
              type="button"
              disabled={picked != null}
              aria-pressed={isPicked}
              onClick={() => {
                setPicked(i);
                setScore((s) => s + opt.score);
              }}
              className={`block w-full rounded-[var(--radius)] border px-3 py-2.5 text-left text-sm ${
                isPicked
                  ? opt.score === 3
                    ? "border-[var(--done)] bg-[var(--done-soft)]"
                    : opt.score === 1
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                      : "border-red-500 bg-red-50 dark:bg-red-950"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {opt.text}
              {isPicked && (
                <span className="mt-1 block text-xs text-[var(--dim)]">
                  {opt.feedback} ({opt.score}/3)
                </span>
              )}
            </button>
          );
        })}
      </div>
      {picked != null && (
        <button
          type="button"
          disabled={saving}
          className="mt-3 rounded-[var(--radius)] bg-[var(--text)] px-4 py-2 text-sm font-medium text-[var(--bg)] disabled:opacity-40"
          onClick={() => {
            if (step + 1 >= CHAT_SCENES.length) {
              setDone(true);
              onFinish(
                `Chat simulation: scored ${score} of 9 across 3 customers (delivery delay, double charge, allergen question)`,
              );
            } else {
              setStep(step + 1);
              setPicked(null);
            }
          }}
        >
          {step + 1 >= CHAT_SCENES.length ? "Finish & store score" : "Next customer"}
        </button>
      )}
    </div>
  );
}

/* ---------------- Answers ---------------- */

function AnswersTab({
  bank,
  answersByQuestion,
  onJump,
}: {
  bank: Bank;
  answersByQuestion: Map<number, string>;
  onJump: (q: Question) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const map = new Map<string, Question[]>();
    for (const q of bank.questions) {
      const list = map.get(q.section) ?? [];
      list.push(q);
      map.set(q.section, list);
    }
    return SECTION_ORDER.filter((k) => map.has(k)).map((k) => ({
      key: k,
      label: map.get(k)?.[0]?.sectionLabel ?? k,
      questions: map.get(k) ?? [],
    }));
  }, [bank.questions]);

  const displayAnswer = (q: Question): string => {
    const v = answersByQuestion.get(q.id);
    if (!v) return "";
    if (q.qtype === "checklist") {
      const items = parseChecklist(v);
      return `${items.length} checked: ${items.join(", ")}`;
    }
    if (q.qtype === "me_not_me") return v === "me" ? "Me" : "Not Me";
    return v;
  };

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="answer-search" className="font-mono text-xs uppercase tracking-widest text-[var(--dim)]">
          Search the bank
        </label>
        <input
          id="answer-search"
          className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
          placeholder="e.g. pay, organized, teamwork…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {groups.map((group) => {
        const visible = group.questions.filter((q) => {
          if (!needle) return true;
          return (
            q.prompt.toLowerCase().includes(needle) ||
            (q.scene ?? "").toLowerCase().includes(needle) ||
            displayAnswer(q).toLowerCase().includes(needle)
          );
        });
        if (visible.length === 0) return null;
        return (
          <section key={group.key}>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
              {group.label}
            </h2>
            <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              {visible.map((q) => {
                const ans = displayAnswer(q);
                return (
                  <li key={q.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {q.prompt}
                        {q.scene && <span className="font-normal text-[var(--dim)]"> — {q.scene}</span>}
                      </p>
                      {ans ? (
                        <p className="mt-0.5 break-words text-sm text-[var(--dim)]">{ans}</p>
                      ) : (
                        <p className="mt-0.5 font-mono text-xs text-[var(--dim)]">NOT ANSWERED YET</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onJump(q)}
                      className="shrink-0 rounded border border-[var(--border)] px-2 py-1 text-xs font-medium"
                    >
                      {ans ? "Edit" : "Answer"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/* ---------------- Resume ---------------- */

const inputCls =
  "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2";
const labelCls = "font-mono text-[11px] uppercase tracking-widest text-[var(--dim)]";

function ProfileForm({ profile, onError }: { profile: Profile; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    fullName: profile.fullName,
    email: profile.email,
    phone: profile.phone,
    addressLine: profile.addressLine,
    city: profile.city,
    state: profile.state,
    zip: profile.zip,
    workAuthorized: profile.workAuthorized,
    earliestStart: profile.earliestStart,
    employmentType: profile.employmentType,
    minPay: profile.minPay,
    education: profile.education,
    portfolioUrl: profile.portfolioUrl,
    summary: profile.summary,
  });
  const save = useMutation({
    mutationFn: async () => api.saveProfile(form),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bank"] }),
    onError: (e) => onError(e.message),
  });
  const field = (key: keyof typeof form, label: string, span = "") => (
    <div className={span}>
      <label htmlFor={`pf-${key}`} className={labelCls}>{label}</label>
      <input
        id={`pf-${key}`}
        className={`${inputCls} mt-1`}
        value={String(form[key])}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </div>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <h2 className="font-semibold">Profile & application facts</h2>
      <p className="mt-0.5 text-xs text-[var(--dim)]">
        Phone, email, and street address stay private — agents never receive
        them unless you turn contact sharing on under Agent Access.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("fullName", "Full name")}
        {field("phone", "Phone")}
        {field("email", "Email", "sm:col-span-2")}
        {field("addressLine", "Street address", "sm:col-span-2")}
        {field("city", "City")}
        <div className="grid grid-cols-2 gap-3">
          {field("state", "State")}
          {field("zip", "ZIP")}
        </div>
        {field("earliestStart", "Earliest start")}
        {field("minPay", "Minimum pay")}
        {field("employmentType", "Employment type")}
        {field("portfolioUrl", "Portfolio URL")}
        {field("education", "Highest education", "sm:col-span-2")}
        <div>
          <label htmlFor="pf-workAuthorized" className={labelCls}>
            Authorized to work in the USA
          </label>
          <select
            id="pf-workAuthorized"
            className={`${inputCls} mt-1`}
            value={form.workAuthorized ? "yes" : "no"}
            onChange={(e) => setForm((f) => ({ ...f, workAuthorized: e.target.value === "yes" }))}
          >
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </div>
      </div>
      <div className="mt-3">
        <label htmlFor="pf-summary" className={labelCls}>Professional summary</label>
        <textarea
          id="pf-summary"
          {...FIELDS.saveProfile.summary}
          rows={5}
          className={`${inputCls} mt-1`}
          value={form.summary}
          onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
        />
      </div>
      <button
        type="submit"
        disabled={save.isPending}
        className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        {save.isPending ? "Saving…" : "Save profile"}
      </button>
      {save.isSuccess && <span className="ml-3 font-mono text-xs text-[var(--done)]">SAVED ✓</span>}
    </form>
  );
}

function ResumeTextEditor({ profile, onError }: { profile: Profile; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(profile.resumeText);
  const [savedTick, setSavedTick] = useState(false);
  const save = useMutation({
    mutationFn: async () => api.saveResumeText({ text }),
    onSuccess: () => {
      setSavedTick(true);
      queryClient.invalidateQueries({ queryKey: ["bank"] });
    },
    onError: (e) => onError(e.message),
  });
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Full resume text</h2>
        <div className="flex gap-2">
          <button type="button" className="rounded border border-[var(--border)] px-2.5 py-1 text-sm" onClick={() => copyText(text)}>
            Copy
          </button>
          <button
            type="button"
            className="rounded border border-[var(--border)] px-2.5 py-1 text-sm"
            onClick={() => downloadText("Resume.txt", text)}
          >
            Download .txt
          </button>
        </div>
      </div>
      <label htmlFor="resume-text" className="sr-only">Full resume text</label>
      <textarea
        id="resume-text"
        {...FIELDS.saveResumeText.text}
        rows={16}
        className={`${inputCls} mt-3 font-mono text-[13px] leading-6`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setSavedTick(false);
        }}
      />
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => save.mutate()}
        className="mt-3 rounded-[var(--radius)] bg-[var(--text)] px-4 py-2 font-medium text-[var(--bg)] disabled:opacity-50"
      >
        {save.isPending ? "Saving…" : "Save resume text"}
      </button>
      {savedTick && <span className="ml-3 font-mono text-xs text-[var(--done)]">SAVED ✓</span>}
    </div>
  );
}

function ResumeFileCard({ profile, onError }: { profile: Profile; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const fileUrl = useQuery({
    queryKey: ["resume-file-url"],
    queryFn: () => api.getResumeFileUrl({}),
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Couldn't read that file."));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(",")[1] ?? "";
      return api.uploadResumeFile({
        dataBase64: base64,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bank"] });
      queryClient.invalidateQueries({ queryKey: ["resume-file-url"] });
    },
    onError: (e) => onError(e.message),
  });
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 className="font-semibold">Resume file</h2>
      {profile.resumeFileName ? (
        <p className="mt-1 text-sm">
          On file: <span className="font-mono">{profile.resumeFileName}</span>
          {fileUrl.data?.url && (
            <>
              {" · "}
              <a className="font-medium text-[var(--accent)] underline" href={fileUrl.data.url} target="_blank" rel="noreferrer">
                Open / download
              </a>
            </>
          )}
        </p>
      ) : (
        <p className="mt-1 text-sm text-[var(--dim)]">
          No file uploaded yet — the full text above is what's stored. Upload
          the PDF or DOCX to keep the file itself here too.
        </p>
      )}
      <label htmlFor="resume-file-input" className={labelCls}>
        Upload a resume file (PDF, DOCX, or TXT, up to ~2 MB)
      </label>
      <input
        id="resume-file-input"
        type="file"
        accept=".pdf,.docx,.txt"
        className="mt-1 block w-full text-sm"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload.mutate(file);
          e.target.value = "";
        }}
      />
      {upload.isPending && <p className="mt-1 text-sm text-[var(--dim)]">Uploading…</p>}
      {upload.isSuccess && <p className="mt-1 font-mono text-xs text-[var(--done)]">FILE STORED ✓</p>}
    </div>
  );
}

const KIND_LABELS: Record<ResumeSection["kind"], string> = {
  experience: "Experience",
  project: "Portfolio projects",
  skills: "Skills",
  education: "Education",
};

function SectionForm({
  initial,
  onDone,
  onError,
}: {
  initial: ResumeSection | null;
  onDone: () => void;
  onError: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    kind: (initial?.kind ?? "experience") as "experience" | "project" | "skills" | "education",
    title: initial?.title ?? "",
    org: initial?.org ?? "",
    location: initial?.location ?? "",
    period: initial?.period ?? "",
    body: initial?.body ?? "",
    link: initial?.link ?? "",
  });
  const [titleError, setTitleError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () =>
      initial
        ? await api.updateSection({ id: initial.id, ...form })
        : await api.addSection(form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bank"] });
      onDone();
    },
    onError: (e) => onError(e.message),
  });
  const field = (key: "title" | "org" | "location" | "period" | "link", label: string) => (
    <div>
      <label htmlFor={`sf-${key}`} className={labelCls}>{label}</label>
      <input
        id={`sf-${key}`}
        className={`${inputCls} mt-1`}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </div>
  );
  return (
    <form
      className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.title.trim()) {
          setTitleError("Give the entry a title first.");
          return;
        }
        setTitleError(null);
        save.mutate();
      }}
    >
      <h3 className="font-semibold">{initial ? "Edit entry" : "Add resume entry"}</h3>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="sf-kind" className={labelCls}>Type</label>
          <select
            id="sf-kind"
            className={`${inputCls} mt-1`}
            value={form.kind}
            onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as typeof f.kind }))}
          >
            <option value="experience">Experience</option>
            <option value="project">Portfolio project</option>
            <option value="skills">Skills</option>
            <option value="education">Education</option>
          </select>
        </div>
        {field("title", "Title")}
        {field("org", "Organization")}
        {field("location", "Location")}
        {field("period", "Period")}
        {field("link", "Link (optional)")}
      </div>
      {titleError && <p className="mt-2 text-sm text-red-600">{titleError}</p>}
      <div className="mt-3">
        <label htmlFor="sf-body" className={labelCls}>Details (one point per line)</label>
        <textarea
          id="sf-body"
          {...FIELDS.addSection.body}
          rows={4}
          className={`${inputCls} mt-1`}
          value={form.body}
          onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
        />
      </div>
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={save.isPending} className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50">
          {save.isPending ? "Saving…" : "Save entry"}
        </button>
        <button type="button" onClick={onDone} className="rounded border border-[var(--border)] px-4 py-2">
          Cancel
        </button>
      </div>
    </form>
  );
}

/* ---------------- Tailored resume export ---------------- */

// Minimal text-only PDF writer (Helvetica, letter pages) so the tailored
// resume downloads as a real PDF without any external service.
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

function textToPdfBlob(text: string): Blob {
  const lines = text.split("\n").flatMap((l) => wrapPdfLine(l));
  const perPage = 48;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += perPage) {
    pages.push(lines.slice(i, i + perPage));
  }
  if (pages.length === 0) pages.push([""]);

  const objects: string[] = [];
  const pageIds: number[] = [];
  // 1 = catalog, 2 = pages, 3 = font; page/content pairs start at 4.
  pages.forEach((_, i) => pageIds.push(4 + i * 2));
  const kids = pageIds.map((id) => `${id} 0 R`).join(" ");
  objects[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objects[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`;
  pages.forEach((pageLines, i) => {
    const pageId = 4 + i * 2;
    const contentId = pageId + 1;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    const esc = (s: string) =>
      s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    const stream =
      "BT /F1 10.5 Tf 14 TL 56 736 Td " +
      pageLines.map((l) => `(${esc(l)}) Tj T*`).join(" ") +
      " ET";
    objects[contentId] =
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function TailorCard({ onError }: { onError: (m: string) => void }) {
  const [jobTitle, setJobTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [result, setResult] = useState<{ jobTitle: string; text: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const generate = useMutation({
    mutationFn: async () =>
      api.generateTailoredResume({ jobTitle: jobTitle.trim(), jobDescription }),
    onSuccess: (data) => setResult({ jobTitle: data.jobTitle, text: data.tailoredText }),
    onError: (e) => onError(e.message),
  });
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 className="font-semibold">Tailor my resume for a job</h2>
      <p className="mt-0.5 text-xs text-[var(--dim)]">
        Paste a job description and the bank tailors your stored resume to it —
        the Resume Matcher / apimyresume pattern, under the truthfulness rule:
        only what's stored gets re-ordered and re-worded, nothing is invented.
        Export it as a PDF when it looks right.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-3">
        <div>
          <label htmlFor="tailor-title" className={labelCls}>Job title</label>
          <input
            id="tailor-title"
            {...FIELDS.generateTailoredResume.jobTitle}
            className={`${inputCls} mt-1`}
            placeholder="e.g. Customer Support Specialist"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="tailor-jd" className={labelCls}>Job description</label>
          <textarea
            id="tailor-jd"
            {...FIELDS.generateTailoredResume.jobDescription}
            rows={6}
            className={`${inputCls} mt-1`}
            placeholder="Paste the full job description here…"
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
          />
        </div>
      </div>
      {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
      <button
        type="button"
        disabled={generate.isPending}
        onClick={() => {
          if (!jobTitle.trim() || !jobDescription.trim()) {
            setFormError("Add the job title and paste the job description first.");
            return;
          }
          setFormError(null);
          generate.mutate();
        }}
        className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        {generate.isPending ? "Tailoring…" : "Generate tailored resume"}
      </button>
      {result && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">Tailored for: {result.jobTitle}</h3>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)]"
                onClick={() =>
                  downloadBlob(
                    `Tailored_Resume_${result.jobTitle.replace(/[^a-zA-Z0-9]+/g, "_")}.pdf`,
                    textToPdfBlob(result.text),
                  )
                }
              >
                Download PDF
              </button>
              <button
                type="button"
                className="rounded border border-[var(--border)] px-3 py-1.5 text-sm"
                onClick={() =>
                  downloadText(
                    `Tailored_Resume_${result.jobTitle.replace(/[^a-zA-Z0-9]+/g, "_")}.txt`,
                    result.text,
                  )
                }
              >
                Download .txt
              </button>
              <button
                type="button"
                className="rounded border border-[var(--border)] px-3 py-1.5 text-sm"
                onClick={() => copyText(result.text)}
              >
                Copy
              </button>
            </div>
          </div>
          <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded bg-[var(--surface-alt)] p-3 font-mono text-[12px] leading-5">
            {result.text}
          </pre>
        </div>
      )}
    </div>
  );
}

function ResumeTab({ bank, onError }: { bank: Bank; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<ResumeSection | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const del = useMutation({
    mutationFn: async (id: number) => api.deleteSection({ id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bank"] }),
    onError: (e) => onError(e.message),
  });
  if (!bank.profile) {
    return <p className="py-8 text-center text-[var(--dim)]">Setting up your resume…</p>;
  }
  const profile = bank.profile;
  return (
    <div className="space-y-4">
      <ProfileForm key={profile.updatedAt} profile={profile} onError={onError} />
      <ResumeTextEditor key={`rt-${profile.id}`} profile={profile} onError={onError} />
      <ResumeFileCard profile={profile} onError={onError} />
      <TailorCard onError={onError} />

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Resume sections</h2>
        {!adding && !editing && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="rounded-[var(--radius)] bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)]"
          >
            + Add entry
          </button>
        )}
      </div>
      {adding && (
        <SectionForm initial={null} onDone={() => setAdding(false)} onError={onError} />
      )}
      {editing && (
        <SectionForm initial={editing} onDone={() => setEditing(null)} onError={onError} />
      )}
      {(Object.keys(KIND_LABELS) as ResumeSection["kind"][]).map((kind) => {
        const rows = bank.resumeSections.filter((s) => s.kind === kind);
        if (rows.length === 0) return null;
        return (
          <section key={kind}>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
              {KIND_LABELS[kind]}
            </h3>
            <div className="mt-2 space-y-2">
              {rows.map((s) => (
                <article key={s.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{s.title}</p>
                      <p className="font-mono text-xs text-[var(--dim)]">
                        {[s.org, s.location, s.period].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button type="button" className="rounded border border-[var(--border)] px-2 py-1 text-xs" onClick={() => { setEditing(s); setAdding(false); }}>
                        Edit
                      </button>
                      {confirmDelete === s.id ? (
                        <button
                          type="button"
                          className="rounded bg-red-600 px-2 py-1 text-xs font-semibold text-white"
                          onClick={() => {
                            del.mutate(s.id);
                            setConfirmDelete(null);
                          }}
                        >
                          Confirm delete
                        </button>
                      ) : (
                        <button type="button" className="rounded border border-[var(--border)] px-2 py-1 text-xs" onClick={() => setConfirmDelete(s.id)}>
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  {s.body && (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--dim)]">
                      {s.body.split("\n").filter(Boolean).map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  )}
                  {s.link && (
                    <a href={s.link} target="_blank" rel="noreferrer" className="mt-2 inline-block break-all font-mono text-xs text-[var(--accent)] underline">
                      {s.link}
                    </a>
                  )}
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ---------------- Resume Card ---------------- */

function CardTab({ onError }: { onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const card = useQuery({
    queryKey: ["card"],
    queryFn: () => api.getCard({ tier: "agent" }),
  });
  const confirm = useMutation({
    mutationFn: async (toStatus: "owner-confirmed" | "live") =>
      api.confirmCard({ toStatus }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card"] });
      queryClient.invalidateQueries({ queryKey: ["access-log"] });
    },
    onError: (e) => onError(e.message),
  });
  const d = card.data;
  const short = (h: string) => `${h.slice(0, 16)}…`;
  return (
    <div className="space-y-4">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Your Resume Card — the handoff</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Everything stored in this app generates one card (resume-card/0.1):
          this is the document any agent receives and fills applications from.
          The <strong>Acting layer</strong> — identity, experience, skills,
          locked facts, stored questionnaire answers, onboarding fields — is
          what agents may quote and use. The <strong>Appendix</strong>{" "}
          (practice questions, practice scores) is never quotable. Every edit
          in the app re-mints the card: version bump, a new link in the
          SHA-256 hash chain, a changelog line, and status back to{" "}
          <em>draft</em> for your review. Secrets never enter the card — no
          SSN is stored anywhere here, and direct-deposit numbers appear only
          as “on file.” Contact values stay behind the sharing gate too.
        </p>
        {card.isPending ? (
          <p className="mt-3 text-sm text-[var(--dim)]">Syncing the card…</p>
        ) : card.error ? (
          <p className="mt-3 text-sm text-[var(--dim)]">
            Couldn't load the card.{" "}
            <button type="button" className="underline" onClick={() => void card.refetch()}>
              Retry
            </button>
          </p>
        ) : d ? (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span
                className={`rounded-sm px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${
                  d.status === "live"
                    ? "bg-[var(--done-soft)] text-[var(--done)]"
                    : d.status === "owner-confirmed"
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "bg-[var(--surface-alt)] text-[var(--dim)]"
                }`}
              >
                {d.status}
              </span>
              <span className="font-mono text-sm">v{d.version}</span>
              <span className="font-mono text-xs text-[var(--dim)]">
                updated {new Date(d.updatedAt).toLocaleString()}
              </span>
            </div>
            <dl className="mt-3 space-y-1 font-mono text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <dt className="w-28 shrink-0 text-[var(--dim)]">hash</dt>
                <dd className="break-all">{short(d.hash)}</dd>
                <button type="button" className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[11px]" onClick={() => copyText(d.hash)}>
                  Copy
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="w-28 shrink-0 text-[var(--dim)]">previous_hash</dt>
                <dd className="break-all">{short(d.previousHash)}</dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="w-28 shrink-0 text-[var(--dim)]">acting_hash</dt>
                <dd className="break-all">{short(d.actingHash)}</dd>
                <button type="button" className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[11px]" onClick={() => copyText(d.actingHash)}>
                  Copy
                </button>
              </div>
            </dl>
            <p className="mt-2 text-xs text-[var(--dim)]">
              Agents verify the chain before trusting the card and reload when
              acting_hash changes.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {d.status === "draft" && (
                <button
                  type="button"
                  disabled={confirm.isPending}
                  onClick={() => confirm.mutate("owner-confirmed")}
                  className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  I've reviewed it — mark owner-confirmed
                </button>
              )}
              {d.status === "owner-confirmed" && (
                <button
                  type="button"
                  disabled={confirm.isPending}
                  onClick={() => confirm.mutate("live")}
                  className="rounded-[var(--radius)] bg-[var(--done)] px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  Confirm — take it live
                </button>
              )}
              {d.status === "live" && (
                <span className="font-mono text-xs text-[var(--done)]">
                  LIVE ✓ — this version is what agents receive
                </span>
              )}
              <button
                type="button"
                className="rounded border border-[var(--border)] px-3 py-2 text-sm"
                onClick={() => downloadText("RESUME.md", d.markdown)}
              >
                Download RESUME.md
              </button>
              <button
                type="button"
                className="rounded border border-[var(--border)] px-3 py-2 text-sm"
                onClick={() =>
                  downloadText(
                    "resume-card.json",
                    JSON.stringify(
                      {
                        format: d.format,
                        id: d.id,
                        version: d.version,
                        status: d.status,
                        hash: d.hash,
                        previous_hash: d.previousHash,
                        acting_hash: d.actingHash,
                        acting: d.acting,
                        appendix: d.appendix,
                      },
                      null,
                      2,
                    ),
                    "application/json",
                  )
                }
              >
                Download card JSON
              </button>
              <button
                type="button"
                className="rounded border border-[var(--border)] px-3 py-2 text-sm"
                onClick={() => void card.refetch()}
              >
                Refresh
              </button>
            </div>
          </>
        ) : null}
      </div>

      {d && (
        <>
          <section>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
              Changelog
            </h3>
            <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              {[...d.changelog].reverse().map((entry) => (
                <li key={entry.version} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                  <span className="font-mono text-xs">
                    <strong>v{entry.version}</strong> · {entry.status} ·{" "}
                    {entry.changelog.replace(/^v\d+ · [^·]+· /, "")}
                  </span>
                  <time className="font-mono text-[11px] text-[var(--dim)]">
                    {new Date(entry.createdAt).toLocaleString()}
                  </time>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
              RESUME.md preview
            </h3>
            <pre className="mt-2 max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 font-mono text-[11px] leading-5">
              {d.markdown}
            </pre>
          </section>
        </>
      )}
    </div>
  );
}

/* ---------------- Application tracker ---------------- */

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  prepared: "Prepared",
  pending_review: "Pending review",
  approved: "Approved",
  submitted: "Submitted",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

const FORMAT_OPTIONS: [string, string][] = [
  ["", "No assessment / not yet"],
  ["basics", "Application form only"],
  ["traitify", "Me / Not Me cards (Traitify-style)"],
  ["pi", "Adjective checklists (PI-style)"],
  ["ccat", "Timed aptitude (CCAT-style)"],
  ["shl", "Reasoning & judgment (SHL-style)"],
  ["aon", "Adaptive aptitude (Aon-style)"],
  ["video", "One-way video interview"],
  ["games", "Game-based assessment"],
  ["simulations", "Work sample / simulation"],
  ["written", "Written essays"],
  ["phone", "Phone screen"],
];

function TrackerTab({ bank, onError }: { bank: Bank; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const apps = useQuery({
    queryKey: ["applications"],
    queryFn: () => api.listApplications({}),
  });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["applications"] });
    queryClient.invalidateQueries({ queryKey: ["bank"] });
    queryClient.invalidateQueries({ queryKey: ["access-log"] });
  };
  const update = useMutation({
    mutationFn: async (vars: Parameters<typeof api.updateApplication>[0]) =>
      api.updateApplication(vars),
    onSuccess: invalidate,
    onError: (e) => onError(e.message),
  });
  const approve = useMutation({
    mutationFn: async (id: number) => api.approveApplication({ id }),
    onSuccess: invalidate,
    onError: (e) => onError(e.message),
  });
  const del = useMutation({
    mutationFn: async (id: number) => api.deleteApplication({ id }),
    onSuccess: invalidate,
    onError: (e) => onError(e.message),
  });
  const setAuto = useMutation({
    mutationFn: async (enabled: boolean) => api.setAutoApprove({ enabled }),
    onSuccess: invalidate,
    onError: (e) => onError(e.message),
  });

  const [confirmAuto, setConfirmAuto] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [form, setForm] = useState({
    employer: "",
    role: "",
    assessmentFormat: "",
    jobUrl: "",
    notes: "",
  });
  const [formError, setFormError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async () => api.addApplication(form),
    onSuccess: () => {
      invalidate();
      setForm({ employer: "", role: "", assessmentFormat: "", jobUrl: "", notes: "" });
    },
    onError: (e) => onError(e.message),
  });

  const list = apps.data?.applications ?? [];
  const waiting = list.filter((a) => a.status === "pending_review").length;
  const autoOn = bank.settings.autoApprove;

  return (
    <div className="space-y-4">
      <ApprovalQueueCard onError={onError} />
      {/* Auto-approve setting — always visible here, never hidden */}
      <div
        className={`rounded-[var(--radius)] border p-4 ${
          autoOn
            ? "border-[var(--accent)] bg-[var(--accent-soft)]"
            : "border-[var(--border)] bg-[var(--surface)]"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-semibold">
              Auto-approve applications: {autoOn ? "ON" : "OFF"}
            </h2>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {autoOn
                ? "The queue is bypassed: applications are approved automatically and documents are signed with your stored signature on request. Every outcome is written to the access log with its path — AUTO-APPROVED, or auto-signed (toggle on)."
                : "Nothing is approved or signed until you approve it in the queue above. Agents prepare applications and documents and stop there — nothing can be marked submitted, and no signature is applied, before your approval."}
            </p>
          </div>
          {autoOn ? (
            <button
              type="button"
              disabled={setAuto.isPending}
              onClick={() => setAuto.mutate(false)}
              className="shrink-0 rounded-[var(--radius)] bg-[var(--text)] px-4 py-2 font-medium text-[var(--bg)] disabled:opacity-50"
            >
              Turn off
            </button>
          ) : confirmAuto ? (
            <span className="flex shrink-0 gap-2">
              <button
                type="button"
                disabled={setAuto.isPending}
                onClick={() => {
                  setAuto.mutate(true);
                  setConfirmAuto(false);
                }}
                className="rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 font-semibold text-white disabled:opacity-50"
              >
                Confirm — turn it on
              </button>
              <button
                type="button"
                className="rounded border border-[var(--border)] px-3 py-2"
                onClick={() => setConfirmAuto(false)}
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="shrink-0 rounded border border-[var(--accent)] px-4 py-2 font-medium text-[var(--accent)]"
              onClick={() => setConfirmAuto(true)}
            >
              Turn on auto-approve…
            </button>
          )}
        </div>
      </div>

      <p className="text-sm text-[var(--dim)]">
        {waiting > 0
          ? `${waiting} application${waiting === 1 ? "" : "s"} waiting for your review.`
          : "Nothing is waiting for review right now."}{" "}
        The flow is the SelfApply / job-apply-plugin pattern: prepare
        everything, stop for review, submit only after approval.{" "}
        <strong>Nothing here ever auto-submits.</strong>
      </p>

      {/* Add application */}
      <form
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!form.employer.trim() || !form.role.trim()) {
            setFormError("Employer and role are both needed.");
            return;
          }
          setFormError(null);
          add.mutate();
        }}
      >
        <h2 className="font-semibold">Add an application</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="app-employer" className={labelCls}>Employer</label>
            <input id="app-employer" {...FIELDS.addApplication.employer} className={`${inputCls} mt-1`} value={form.employer} onChange={(e) => setForm((f) => ({ ...f, employer: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="app-role" className={labelCls}>Role</label>
            <input id="app-role" {...FIELDS.addApplication.role} className={`${inputCls} mt-1`} value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="app-format" className={labelCls}>Assessment format it used</label>
            <select id="app-format" className={`${inputCls} mt-1`} value={form.assessmentFormat} onChange={(e) => setForm((f) => ({ ...f, assessmentFormat: e.target.value }))}>
              {FORMAT_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="app-url" className={labelCls}>Job posting URL (optional)</label>
            <input id="app-url" {...FIELDS.addApplication.jobUrl} className={`${inputCls} mt-1`} value={form.jobUrl} onChange={(e) => setForm((f) => ({ ...f, jobUrl: e.target.value }))} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="app-notes" className={labelCls}>Notes</label>
            <textarea id="app-notes" {...FIELDS.addApplication.notes} rows={2} className={`${inputCls} mt-1`} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
        </div>
        {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
        <button type="submit" disabled={add.isPending} className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50">
          {add.isPending ? "Adding…" : "Add to tracker"}
        </button>
      </form>

      {/* List */}
      {apps.isPending ? (
        <p className="py-6 text-center text-[var(--dim)]">Loading tracker…</p>
      ) : list.length === 0 ? (
        <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
          No applications tracked yet. Add the first one above — or an agent
          adds it when it starts working an application for you.
        </p>
      ) : (
        <div className="space-y-2">
          {list.map((a) => (
            <article key={a.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {a.role} · {a.employer}
                  </p>
                  <p className="font-mono text-xs text-[var(--dim)]">
                    {FORMAT_OPTIONS.find(([v]) => v === a.assessmentFormat)?.[1] ?? a.assessmentFormat}
                    {a.jobUrl && (
                      <>
                        {" · "}
                        <a href={a.jobUrl} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
                          posting
                        </a>
                      </>
                    )}
                  </p>
                  {a.approvedBy && (
                    <p className="mt-0.5 font-mono text-xs">
                      {a.approvedBy === "auto" ? (
                        <span className="font-semibold text-[var(--accent)]">
                          AUTO-APPROVED
                          {a.approvedAt && ` · ${new Date(a.approvedAt).toLocaleString()}`}
                        </span>
                      ) : (
                        <span className="text-[var(--done)]">
                          Approved by you
                          {a.approvedAt && ` · ${new Date(a.approvedAt).toLocaleString()}`}
                        </span>
                      )}
                    </p>
                  )}
                  {a.notes && <p className="mt-1 text-sm text-[var(--dim)]">{a.notes}</p>}
                </div>
                <span
                  className={`shrink-0 rounded-sm px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${
                    a.status === "pending_review"
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : a.status === "approved" || a.status === "offer"
                        ? "bg-[var(--done-soft)] text-[var(--done)]"
                        : "bg-[var(--surface-alt)] text-[var(--dim)]"
                  }`}
                >
                  {STATUS_LABELS[a.status] ?? a.status}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label htmlFor={`status-${a.id}`} className="sr-only">
                  Status for {a.role} at {a.employer}
                </label>
                <select
                  id={`status-${a.id}`}
                  className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm"
                  value={a.status}
                  onChange={(e) =>
                    update.mutate({
                      id: a.id,
                      status: e.target.value as NonNullable<
                        Parameters<typeof api.updateApplication>[0]["status"]
                      >,
                    })
                  }
                >
                  {Object.entries(STATUS_LABELS).map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
                {(a.status === "pending_review" || a.status === "prepared") && (
                  <button
                    type="button"
                    disabled={approve.isPending}
                    onClick={() => approve.mutate(a.id)}
                    className="rounded-[var(--radius)] bg-[var(--done)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    ✓ Approve
                  </button>
                )}
                {a.status === "approved" && (
                  <button
                    type="button"
                    disabled={update.isPending}
                    onClick={() => update.mutate({ id: a.id, status: "submitted" })}
                    className="rounded-[var(--radius)] bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)] disabled:opacity-50"
                  >
                    Mark submitted
                  </button>
                )}
                {confirmDelete === a.id ? (
                  <button
                    type="button"
                    className="rounded bg-red-600 px-2.5 py-1.5 text-sm font-semibold text-white"
                    onClick={() => {
                      del.mutate(a.id);
                      setConfirmDelete(null);
                    }}
                  >
                    Confirm delete
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rounded border border-[var(--border)] px-2.5 py-1.5 text-sm"
                    onClick={() => setConfirmDelete(a.id)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <DocumentsCard bank={bank} onError={onError} />
    </div>
  );
}

/* ---------------- Approval queue & signing ---------------- */

function ApprovalQueueCard({ onError }: { onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const queue = useQuery({
    queryKey: ["approval-queue"],
    queryFn: () => api.listApprovalQueue({}),
  });
  const [confirmReject, setConfirmReject] = useState<string | null>(null);
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["approval-queue"] });
    queryClient.invalidateQueries({ queryKey: ["applications"] });
    queryClient.invalidateQueries({ queryKey: ["signed-documents"] });
    queryClient.invalidateQueries({ queryKey: ["access-log"] });
    queryClient.invalidateQueries({ queryKey: ["card"] });
  };
  const act = useMutation({
    mutationFn: async (vars: { kind: string; id: number; action: "approve" | "reject" }) => {
      if (vars.kind === "application") {
        return vars.action === "approve"
          ? await api.approveApplication({ id: vars.id })
          : await api.rejectApplication({ id: vars.id });
      }
      return vars.action === "approve"
        ? await api.approveAndSignDocument({ id: vars.id })
        : await api.rejectDocument({ id: vars.id });
    },
    onSuccess: invalidate,
    onError: (e) => onError(e.message),
  });
  const items = queue.data?.items ?? [];
  return (
    <div className="rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Approval queue</h2>
        <span
          className={`rounded-full px-2 py-0.5 font-mono text-xs font-bold ${
            items.length > 0
              ? "bg-[var(--accent)] text-white"
              : "bg-[var(--done-soft)] text-[var(--done)]"
          }`}
        >
          {items.length} waiting
        </span>
      </div>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        Everything that needs your decision sits here — application
        submissions and documents needing your e-signature. Approving a
        document applies your stored signature and seals it as a PDF.
        Rejecting drops the item from the queue. Every outcome is logged
        with its path: approved in queue, rejected in queue, or auto-signed
        (toggle on).
      </p>
      {queue.isPending ? (
        <p className="mt-2 text-sm text-[var(--dim)]">Loading queue…</p>
      ) : items.length === 0 ? (
        <p className="mt-2 font-mono text-xs text-[var(--done)]">
          QUEUE CLEAR — nothing is waiting on you.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((item) => {
            const key = `${item.kind}-${item.id}`;
            return (
              <li key={key} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-3">
                <p className="font-semibold">
                  {item.kind === "document" ? "✍️ " : "📋 "}
                  {item.title}
                </p>
                <p className="font-mono text-xs text-[var(--dim)]">{item.detail}</p>
                <details className="mt-1">
                  <summary className="cursor-pointer text-sm font-medium">
                    Preview
                  </summary>
                  <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap rounded bg-[var(--surface)] p-2 font-mono text-[11px] leading-5">
                    {item.preview}
                  </pre>
                </details>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={act.isPending}
                    onClick={() => act.mutate({ kind: item.kind, id: item.id, action: "approve" })}
                    className="rounded-[var(--radius)] bg-[var(--done)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    ✓ Approve{item.kind === "document" ? " & sign" : ""}
                  </button>
                  {confirmReject === key ? (
                    <button
                      type="button"
                      disabled={act.isPending}
                      onClick={() => {
                        act.mutate({ kind: item.kind, id: item.id, action: "reject" });
                        setConfirmReject(null);
                      }}
                      className="rounded bg-red-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      Confirm reject
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="rounded border border-[var(--border)] px-3 py-1.5 text-sm"
                      onClick={() => setConfirmReject(key)}
                    >
                      Reject
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SignatureCard({ onError }: { onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const info = useQuery({
    queryKey: ["signature-info"],
    queryFn: () => api.getSignatureInfo({}),
  });
  const [typedName, setTypedName] = useState("");
  const [hasDrawn, setHasDrawn] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (info.data?.typedName) setTypedName(info.data.typedName);
  }, [info.data?.typedName]);

  const paint = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;
    ctx2d.fillStyle = "#ffffff";
    ctx2d.fillRect(0, 0, canvas.width, canvas.height);
    ctx2d.strokeStyle = "#17181c";
    ctx2d.lineWidth = 2.5;
    ctx2d.lineCap = "round";
    ctx2d.lineJoin = "round";
  };
  useEffect(paint, []);

  const pos = (e: ReactPointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const save = useMutation({
    mutationFn: async () => {
      const canvas = canvasRef.current;
      const imageDataBase64 =
        hasDrawn && canvas
          ? (canvas.toDataURL("image/jpeg", 0.92).split(",")[1] ?? undefined)
          : undefined;
      return api.saveSignature({ typedName: typedName.trim(), imageDataBase64 });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["signature-info"] });
      setHasDrawn(false);
    },
    onError: (e) => onError(e.message),
  });

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 className="font-semibold">Your e-signature</h2>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        Captured once, by you, here. It's applied to a document only when
        you approve that document in the queue — or automatically when
        auto-approve is on. Every signing seals the PDF with a certificate
        page (what was signed, when, by whom, under which approval mode).
      </p>
      {info.data && (info.data.typedName || info.data.hasImage) ? (
        <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-white p-3">
          {info.data.imageDataUrl ? (
            <img src={info.data.imageDataUrl} alt="Your stored signature" className="max-h-24" />
          ) : (
            <p className="font-serif text-2xl italic text-neutral-800">{info.data.typedName}</p>
          )}
          <p className="mt-1 font-mono text-[11px] text-[var(--dim)]">
            ON FILE{info.data.updatedAt && ` · saved ${new Date(info.data.updatedAt).toLocaleString()}`}
            {info.data.typedName && ` · typed name: ${info.data.typedName}`}
          </p>
        </div>
      ) : (
        <p className="mt-2 font-mono text-xs text-[var(--dim)]">
          NO SIGNATURE ON FILE YET — nothing can be signed until you add one.
        </p>
      )}
      <div className="mt-3">
        <label htmlFor="sig-typed" className={labelCls}>
          Typed name (as it should appear under the signature)
        </label>
        <input
          id="sig-typed"
          {...FIELDS.saveSignature.typedName}
          className={`${inputCls} mt-1`}
          placeholder="Your full name"
          value={typedName}
          onChange={(e) => setTypedName(e.target.value)}
        />
      </div>
      <div className="mt-3">
        <span className={labelCls} id="sig-draw-label">
          Draw your signature
        </span>
        <canvas
          ref={canvasRef}
          width={480}
          height={160}
          aria-labelledby="sig-draw-label"
          className="mt-1 block w-full touch-none rounded-[var(--radius)] border border-[var(--border)] bg-white"
          onPointerDown={(e) => {
            e.preventDefault();
            drawing.current = true;
            last.current = pos(e);
            setHasDrawn(true);
          }}
          onPointerMove={(e) => {
            if (!drawing.current || !last.current) return;
            const canvas = canvasRef.current;
            const ctx2d = canvas?.getContext("2d");
            if (!ctx2d) return;
            const p = pos(e);
            ctx2d.beginPath();
            ctx2d.moveTo(last.current.x, last.current.y);
            ctx2d.lineTo(p.x, p.y);
            ctx2d.stroke();
            last.current = p;
          }}
          onPointerUp={() => {
            drawing.current = false;
            last.current = null;
          }}
          onPointerLeave={() => {
            drawing.current = false;
            last.current = null;
          }}
        />
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            className="rounded border border-[var(--border)] px-3 py-1.5 text-sm"
            onClick={() => {
              paint();
              setHasDrawn(false);
            }}
          >
            Clear drawing
          </button>
          <button
            type="button"
            disabled={save.isPending || (typedName.trim() === "" && !hasDrawn && !info.data?.hasImage)}
            onClick={() => save.mutate()}
            className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : "Save signature"}
          </button>
          {save.isSuccess && (
            <span className="self-center font-mono text-xs text-[var(--done)]">SAVED ✓</span>
          )}
        </div>
      </div>
    </div>
  );
}

const DOC_TYPE_LABELS: Record<string, string> = {
  application_attestation: "Application attestation",
  offer_letter: "Offer letter",
  onboarding_form: "Onboarding form",
  other: "Other document",
};

function DocumentsCard({
  bank,
  onError,
}: {
  bank: Bank;
  onError: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const docs = useQuery({
    queryKey: ["signed-documents"],
    queryFn: () => api.listSignedDocuments({}),
  });
  const apps = useQuery({
    queryKey: ["applications"],
    queryFn: () => api.listApplications({}),
  });
  const [form, setForm] = useState({
    title: "",
    documentType: "application_attestation" as
      | "application_attestation"
      | "offer_letter"
      | "onboarding_form"
      | "other",
    applicationId: "",
    contentText: "",
  });
  const [formError, setFormError] = useState<string | null>(null);
  const prepare = useMutation({
    mutationFn: async () =>
      api.prepareDocument({
        title: form.title.trim(),
        documentType: form.documentType,
        applicationId: form.applicationId ? Number(form.applicationId) : undefined,
        contentText: form.contentText,
        preparedBy: "Owner (in app)",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["signed-documents"] });
      queryClient.invalidateQueries({ queryKey: ["approval-queue"] });
      queryClient.invalidateQueries({ queryKey: ["access-log"] });
      setForm({ title: "", documentType: "application_attestation", applicationId: "", contentText: "" });
    },
    onError: (e) => onError(e.message),
  });
  const openPdf = useMutation({
    mutationFn: async (id: number) => api.getSignedDocumentUrl({ id }),
    onSuccess: (data) => {
      if (data.url) window.open(data.url, "_blank");
      else onError("That document has no sealed PDF yet.");
    },
    onError: (e) => onError(e.message),
  });

  const attestationTemplate = () => {
    const name = bank.profile?.fullName ?? "";
    setForm((f) => ({
      ...f,
      contentText:
        `APPLICATION ATTESTATION\n\nI, ${name}, certify that the information provided in my application is true, complete, and correct to the best of my knowledge. I understand that false or misleading information may result in disqualification or termination.\n\nI authorize the employer to verify the information provided, and I understand that my stored answers in the Assessment Answer Bank are the source of the information submitted.\n\nName: ${name}\nDate: ${new Date().toLocaleDateString()}\n\nSignature: ______________________________`,
    }));
  };

  return (
    <div className="space-y-4">
      <SignatureCard onError={onError} />
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Prepare a document for signing</h2>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          Agents prepare documents from your card the same way. Preparing
          never signs — the document lands in the approval queue above.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="doc-title" className={labelCls}>Document title</label>
            <input id="doc-title" {...FIELDS.prepareDocument.title} className={`${inputCls} mt-1`} placeholder="e.g. Attestation — Cheddar's application" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="doc-type" className={labelCls}>Type</label>
            <select id="doc-type" className={`${inputCls} mt-1`} value={form.documentType} onChange={(e) => setForm((f) => ({ ...f, documentType: e.target.value as typeof f.documentType }))}>
              {Object.entries(DOC_TYPE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="doc-app" className={labelCls}>For application (optional)</label>
            <select id="doc-app" className={`${inputCls} mt-1`} value={form.applicationId} onChange={(e) => setForm((f) => ({ ...f, applicationId: e.target.value }))}>
              <option value="">Not tied to a tracked application</option>
              {(apps.data?.applications ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.role} — {a.employer}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="doc-content" className={labelCls}>Document text</label>
            <textarea id="doc-content" {...FIELDS.prepareDocument.contentText} rows={8} className={`${inputCls} mt-1 font-mono text-[13px] leading-6`} value={form.contentText} onChange={(e) => setForm((f) => ({ ...f, contentText: e.target.value }))} />
            <button type="button" className="mt-1 text-sm underline" onClick={attestationTemplate}>
              Insert attestation template
            </button>
          </div>
        </div>
        {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
        <button
          type="button"
          disabled={prepare.isPending}
          onClick={() => {
            if (!form.title.trim() || !form.contentText.trim()) {
              setFormError("Give the document a title and its text first.");
              return;
            }
            setFormError(null);
            prepare.mutate();
          }}
          className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {prepare.isPending ? "Preparing…" : "Prepare — send to queue"}
        </button>
      </div>

      <div>
        <h2 className="text-lg font-semibold">Documents</h2>
        {docs.isPending ? (
          <p className="py-4 text-[var(--dim)]">Loading documents…</p>
        ) : (docs.data?.documents ?? []).length === 0 ? (
          <p className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
            No documents yet. When an application or onboarding step needs
            your signature, the document is prepared here and waits in the
            queue.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {(docs.data?.documents ?? []).map((doc) => (
              <article key={doc.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{doc.title}</p>
                    <p className="font-mono text-xs text-[var(--dim)]">
                      {DOC_TYPE_LABELS[doc.documentType] ?? doc.documentType} ·
                      prepared by {doc.preparedBy} ·{" "}
                      {new Date(doc.createdAt).toLocaleString()}
                    </p>
                    {doc.status === "signed" && (
                      <p className="mt-0.5 font-mono text-xs text-[var(--dim)]">
                        {doc.approvalMode === "auto"
                          ? "auto-signed (toggle on)"
                          : "approved in queue"}{" "}
                        · by {doc.signedByAgent}
                        {doc.signedAt && ` · ${new Date(doc.signedAt).toLocaleString()}`}
                        {doc.contentHash && (
                          <> · content SHA-256 {doc.contentHash.slice(0, 12)}…</>
                        )}
                        {doc.cardVersion != null && (
                          <> · from card v{doc.cardVersion}</>
                        )}
                      </p>
                    )}
                    {doc.status === "rejected" && (
                      <p className="mt-0.5 font-mono text-xs text-red-600">
                        rejected in queue — never signed
                      </p>
                    )}
                    {doc.status === "awaiting_signature" && (
                      <p className="mt-0.5 font-mono text-xs text-[var(--accent)]">
                        waiting in the approval queue
                      </p>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-sm px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${
                      doc.status === "signed"
                        ? "bg-[var(--done-soft)] text-[var(--done)]"
                        : doc.status === "rejected"
                          ? "bg-red-100 text-red-700 dark:bg-red-950"
                          : "bg-[var(--accent-soft)] text-[var(--accent)]"
                    }`}
                  >
                    {doc.status === "signed"
                      ? "Signed & sealed"
                      : doc.status === "rejected"
                        ? "Rejected"
                        : "Awaiting signature"}
                  </span>
                </div>
                {doc.status === "signed" && (
                  <button
                    type="button"
                    disabled={openPdf.isPending}
                    onClick={() => openPdf.mutate(doc.id)}
                    className="mt-2 rounded-[var(--radius)] bg-[var(--text)] px-3 py-1.5 text-sm font-medium text-[var(--bg)] disabled:opacity-50"
                  >
                    Open sealed PDF
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Interview prep ---------------- */

const INTERVIEW_BANK: { category: string; blurb: string; items: { q: string; star: string }[] }[] = [
  {
    category: "Any role — the classics",
    blurb: "These show up everywhere. Each one gets a STAR answer: Situation, Task, Action, Result.",
    items: [
      { q: "Tell me about yourself.", star: "Not a STAR — present, one line of past, why this role. Your stored phone/video answer is the base." },
      { q: "What's your greatest strength?", star: "Pick one with a real story behind it: the rush you held together, the new hire you trained to full speed in two weeks." },
      { q: "What's a weakness you're working on?", star: "A real one with a system attached: what it cost, what you changed, what's different now." },
      { q: "Tell me about a time you failed.", star: "S: the shift or order that went wrong. T: your part. A: what you did in the moment. R: the fix and the habit that stuck." },
      { q: "Why should we hire you?", star: "Two or three concrete points, each with a one-line proof. End on what you'd do in the first weeks." },
      { q: "Where do you see yourself in a few years?", star: "Honest and role-shaped: deeper in this work, trusted with more — training, lead shifts, harder tickets." },
    ],
  },
  {
    category: "Customer support roles",
    blurb: "Drawn from support hiring patterns — de-escalation, systems, and volume.",
    items: [
      { q: "Tell me about a difficult customer and how you handled it.", star: "S: who and what went wrong. A: listen first, own what's yours, offer what you can actually do. R: how it ended." },
      { q: "How do you handle a customer when you don't know the answer?", star: "Never guess: say what you do know, check the real source, give a time you'll follow up — then follow up." },
      { q: "How do you prioritize when chats/tickets pile up?", star: "Urgency × impact: safety and money first, then oldest waiting, quick wins between long ones. Give a real rush example." },
      { q: "Tell me about a time you calmed someone down.", star: "Voice low, let them finish, name the problem back to them, one clear next step. Kitchen counters count." },
      { q: "What support tools have you used?", star: "Answer only from what's stored — your real stack is in the resume's skills and AI-support sections." },
    ],
  },
  {
    category: "Kitchen & culinary roles",
    blurb: "Line-focused: stations, tickets, food safety, training.",
    items: [
      { q: "How do you handle a rush when tickets stack up?", star: "S: the volume. A: call backs, batch similar items, communicate times honestly. R: ticket times and no comps/remakes." },
      { q: "Tell me about a food-safety issue you caught.", star: "Temps, cross-contact, labeling — what you spotted, what you pulled, what you changed so it stays caught." },
      { q: "How do you train a new cook?", star: "Show, watch, correct, release — build it from a training example in your stored resume sections." },
      { q: "A station partner is falling behind mid-service. What do you do?", star: "Help first, talk later: jump the station, rebalance, debrief after service — matches your stored situational-judgment answers." },
      { q: "How do you keep quality consistent across a long shift?", star: "Temps, tasting, station resets, labeling — systems, not memory." },
    ],
  },
  {
    category: "AI / tech support roles",
    blurb: "Answer from your stored projects and real tools — honest limits, nothing padded.",
    items: [
      { q: "Tell me about a project you built.", star: "Lead with your strongest stored project: the problem, your part, the stack, what it does today." },
      { q: "How do you troubleshoot something you've never seen?", star: "Reproduce, isolate, read the error, check the docs, change one thing at a time — with a real example from your agent work." },
      { q: "How do you explain a technical thing to a non-technical person?", star: "Analogy from their world, no jargon, check understanding — the way you'd train a new hire." },
      { q: "What AI tools do you actually use day to day?", star: "Only what's stored in the resume's tools/workflows sections — named tools, named workflows, nothing padded." },
    ],
  },
];

function InterviewTab({ onError }: { onError: (m: string) => void }) {
  return (
    <div className="space-y-4">
      <InterviewPrepCard onError={onError} />
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Practice question bank</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Common interview questions by role type — the pattern from
          resumejob/interview-questions and awesome-interviews, pointed at
          your roles. Each carries the STAR shape to build the answer in;
          the raw material is your stored resume, nothing invented.
        </p>
      </div>
      {INTERVIEW_BANK.map((cat) => (
        <section key={cat.category}>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
            {cat.category}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--dim)]">{cat.blurb}</p>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
            {cat.items.map((item) => (
              <li key={item.q} className="px-3 py-2.5">
                <p className="text-sm font-medium">{item.q}</p>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wide">STAR · </span>
                  {item.star}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ---------------- Project Library ---------------- */

function ProjectsTab({ bank }: { bank: Bank }) {
  const groups = useMemo(() => {
    const map = new Map<string, Bank["projectLinks"]>();
    for (const l of bank.projectLinks) {
      const list = map.get(l.language) ?? [];
      list.push(l);
      map.set(l.language, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [bank.projectLinks]);
  return (
    <div className="space-y-5">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Project Library</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Free hands-on project courses, mirrored as a link inventory from{" "}
          <a
            href="https://github.com/resumejob/free-project-course"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--accent)] underline"
          >
            resumejob/free-project-course
          </a>{" "}
          on GitHub — titles and links only, no course content copied. Pull a
          project from here when you (or an agent) are building portfolio
          proof; the repo holds the full A–Z list.
        </p>
      </div>
      {groups.map(([language, links]) => (
        <section key={language}>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
            {language}
          </h3>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
            {links.map((l) => (
              <li key={l.id} className="px-3 py-2.5">
                <a
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-medium text-[var(--accent)] underline"
                >
                  {l.title}
                </a>
                <p className="font-mono text-[11px] text-[var(--dim)]">
                  From {l.source}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {bank.projectLinks.length === 0 && (
        <p className="text-sm text-[var(--dim)]">
          The library is still loading its first sync — check back in a moment.
        </p>
      )}
    </div>
  );
}

/* ---------------- Onboarding ---------------- */

function OnboardingTab({ bank, onError }: { bank: Bank; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(bank.onboarding);
  const save = useMutation({
    mutationFn: async () => api.saveOnboarding(form),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bank"] }),
    onError: (e) => onError(e.message),
  });
  const field = (
    key: keyof typeof form,
    label: string,
    opts?: { span?: boolean; placeholder?: string },
  ) => (
    <div className={opts?.span ? "sm:col-span-2" : ""}>
      <label htmlFor={`ob-${key}`} className={labelCls}>{label}</label>
      <input
        id={`ob-${key}`}
        className={`${inputCls} mt-1`}
        placeholder={opts?.placeholder ?? ""}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </div>
  );
  const filled = Object.values(form).filter((v) => v.trim() !== "").length;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Onboarding profile</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          The fields onboarding usually asks for, kept in the same source of
          truth your agents draw on. Every field starts blank and is yours to
          fill — nothing here is guessed or pre-filled. {filled} of{" "}
          {Object.keys(form).length} fields filled.
        </p>
        <p className="mt-2 text-sm text-[var(--dim)]">
          Protected like your contact details: direct-deposit numbers, your
          emergency contact's phone, and your references' phone/email are
          only shared with agents when contact sharing is ON under Agent
          Access. Everything else here is agent-tier.
        </p>
      </div>

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-semibold">Emergency contact</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field("emergencyContactName", "Name")}
          {field("emergencyContactRelationship", "Relationship")}
          {field("emergencyContactPhone", "Phone (protected)")}
        </div>
      </section>

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-semibold">References</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field("reference1Name", "Reference 1 — name")}
          {field("reference1Relationship", "Reference 1 — relationship")}
          {field("reference1Phone", "Reference 1 — phone (protected)")}
          {field("reference1Email", "Reference 1 — email (protected)")}
          {field("reference2Name", "Reference 2 — name")}
          {field("reference2Relationship", "Reference 2 — relationship")}
          {field("reference2Phone", "Reference 2 — phone (protected)")}
          {field("reference2Email", "Reference 2 — email (protected)")}
        </div>
      </section>

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-semibold">Work authorization documents</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field("workAuthDocType", "Document type (e.g. US passport, or license + SS card)")}
          {field("workAuthDocNotes", "Notes (expiry, name as printed…)", { span: true })}
        </div>
      </section>

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-semibold">Availability</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field("availabilityNotes", "Availability", { span: true, placeholder: "Days/hours you can work…" })}
          {field("scheduleRestrictions", "Schedule restrictions", { span: true })}
        </div>
      </section>

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-semibold">Direct deposit (protected)</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field("directDepositBankName", "Bank name")}
          {field("directDepositAccountType", "Account type (checking/savings)")}
          {field("directDepositRouting", "Routing number (protected)")}
          {field("directDepositAccount", "Account number (protected)")}
        </div>
      </section>

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-semibold">Anything else onboarding asks</h3>
        <div className="mt-3">
          <label htmlFor="ob-onboardingNotes" className={labelCls}>Notes</label>
          <textarea
            id="ob-onboardingNotes"
            {...FIELDS.saveOnboarding.onboardingNotes}
            rows={3}
            className={`${inputCls} mt-1`}
            value={form.onboardingNotes}
            onChange={(e) => setForm((f) => ({ ...f, onboardingNotes: e.target.value }))}
          />
        </div>
        <button
          type="submit"
          disabled={save.isPending}
          className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {save.isPending ? "Saving…" : "Save onboarding profile"}
        </button>
        {save.isSuccess && (
          <span className="ml-3 font-mono text-xs text-[var(--done)]">SAVED ✓</span>
        )}
      </section>
    </form>
  );
}

/* ---------------- Agent Access ---------------- */

const PRACTICE_SOURCES: [string, string][] = [
  ["Traitify-style practice (ophyaI)", "https://ophyai.com/traitify-assessment"],
  ["Predictive Index practice (JobTestPrep)", "https://www.jobtestprep.com/free-pi-behavioral-assessment-practice-test"],
  ["Predictive Index practice (PracticeTestGeeks)", "https://practicetestgeeks.com/free-predictive-index-assessment-questions-and-answers"],
  ["CCAT practice (JobTestPrep)", "https://www.jobtestprep.com/free-ccat-practice-test"],
  ["CBST practice (Intellect Council)", "https://www.intellectcouncil.org/practice-tests/criteria-basic-skills-test"],
  ["SHL practice (AssessmentPrep)", "https://practice.assessmentprep.com/free-shl-practice-test-sample-questions-answers/"],
  ["Aon G.A.T.E. guide (WikiJob)", "https://www.wikijob.co.uk/aptitude-tests/test-providers/aon-g-a-t-e-assessment-test"],
  ["Aon practice (Psychometric Success)", "https://psychometric-success.com/aptitude-tests/test-types/aon-assessment-test"],
  ["Video interview practice, HireVue-style (PrepClubs)", "https://prepclubs.com/free-practice-tests/hirevue/video-interview-practice"],
  ["Video interview practice (Benchkithq)", "https://benchkithq.com/gameprep/interview-practice"],
  ["Jobma pre-recorded interview formats (official help)", "https://testing.jobma.com/help-center/candidates/interviews/prerecorded-interview-formats"],
  ["Willo one-way interview guide (official)", "https://support.willo.video/article/64-5-easy-steps-to-your-interview"],
  ["Pymetrics game practice (GameTestPrep)", "https://www.gametestprep.com/assessments/pymetrics"],
  ["Criteria Cognify games guide (official)", "https://criteria.helpdocs.io/article/iksj5h2ms9-cognify"],
  ["TestGorilla job simulations", "https://www.testgorilla.com/job-simulations/"],
  ["Harver chat assessment (official knowledge base)", "https://knowledge.harver.com/hc/en-us/articles/14893154712849-Chat-Proficiency-Assessment"],
  ["Inbox exercise practice (Practice Aptitude Tests)", "https://www.practiceaptitudetests.com/tools/inbox-challenge/"],
];

/* ---------------- In-app assistant ("talk to your card") ---------------- */

type ChatMsg = {
  role: "user" | "assistant";
  text: string;
  changes?: string[];
  notes?: string[];
  document?: { title: string; text: string } | null;
  presentSlug?: string | null;
  modelUsed?: string;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function speakText(text: string): void {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const clean = text.replace(/[*_#`>]/g, "").slice(0, 700);
  if (!clean.trim()) return;
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(clean));
}

const LLM_PROVIDER_OPTIONS = [
  { value: "builtin", label: "Built-in model (default — no key needed)", model: "", endpoint: "" },
  { value: "deepseek", label: "DeepSeek", model: "deepseek-chat", endpoint: "https://api.deepseek.com/v1" },
  { value: "openai", label: "OpenAI", model: "gpt-4o-mini", endpoint: "https://api.openai.com/v1" },
  { value: "ollama", label: "Ollama (local)", model: "llama3.1", endpoint: "http://localhost:11434/v1" },
  { value: "custom", label: "Custom (OpenAI-compatible)", model: "", endpoint: "" },
] as const;

function AssistantTab({
  bank,
  answersByQuestion,
  onNavigate,
  onError,
}: {
  bank: Bank;
  answersByQuestion: Map<number, string>;
  onNavigate: (tab: Tab) => void;
  onError: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: "assistant",
      text: "I'm built into your card — talk to me and I'll update the app for you. I can fill in your facts, onboarding, and resume from your words, draft your written answers, write cover letters, and walk you through the whole questionnaire one question at a time. For the personality and aptitude-practice questions I'll read each one aloud and record YOUR answer — those stay yours alone.",
    },
  ]);
  const [input, setInput] = useState("");
  const [presentingSlug, setPresentingSlug] = useState<string | null>(null);
  const [voiceOut, setVoiceOut] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const spokenCountRef = useRef(1); // greeting is message 0; don't auto-speak it
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const [provider, setProvider] = useState(bank.settings.llmProvider);
  const [model, setModel] = useState(bank.settings.llmModel);
  const [endpoint, setEndpoint] = useState(bank.settings.llmEndpoint);
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);

  const saveModelSettings = useMutation({
    mutationFn: async () =>
      api.saveAssistantSettings({
        provider: provider as "builtin" | "deepseek" | "openai" | "ollama" | "custom",
        model,
        endpoint,
        apiKey,
        clearKey,
      }),
    onSuccess: () => {
      setApiKey("");
      setClearKey(false);
      queryClient.invalidateQueries({ queryKey: ["bank"] });
    },
    onError: (e) => onError(e.message),
  });

  const presentedQuestion = presentingSlug
    ? bank.questions.find((q) => q.slug === presentingSlug)
    : undefined;
  const presentedAnswered = presentedQuestion
    ? answersByQuestion.get(presentedQuestion.id) != null &&
      answersByQuestion.get(presentedQuestion.id) !== ""
    : false;

  const chat = useMutation({
    mutationFn: async (vars: {
      message: string;
      history: { role: "user" | "assistant"; text: string }[];
      answeringSlug: string | null;
    }) => api.assistantChat(vars),
    onSuccess: (res) => {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: res.reply,
          changes: res.changes,
          notes: res.notes,
          document: res.document,
          presentSlug: res.presentQuestionSlug,
          modelUsed: res.modelUsed,
        },
      ]);
      if (res.presentQuestionSlug) setPresentingSlug(res.presentQuestionSlug);
      if (res.navigateTab) {
        const t = res.navigateTab as Tab;
        if (
          ["assistant", "quiz", "answers", "resume", "card", "tracker", "interview", "projects", "onboarding", "agent"].includes(t)
        ) {
          window.setTimeout(() => onNavigate(t), 600);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["bank"] });
    },
    onError: (e) => onError(e.message),
  });

  const send = (raw: string) => {
    const text = raw.trim();
    if (!text || chat.isPending) return;
    const history = messages.slice(-10).map((m) => ({ role: m.role, text: m.text }));
    const answeringSlug =
      presentingSlug && presentedQuestion && !presentedAnswered
        ? presentingSlug
        : null;
    setMessages((prev) => [...prev, { role: "user", text }]);
    setInput("");
    chat.mutate({ message: text, history, answeringSlug });
  };

  // Speak new assistant replies when voice-out is on.
  useEffect(() => {
    if (messages.length > spokenCountRef.current) {
      const fresh = messages.slice(spokenCountRef.current);
      spokenCountRef.current = messages.length;
      if (voiceOut) {
        const last = fresh.filter((m) => m.role === "assistant").pop();
        if (last) speakText(last.text);
      }
    }
  }, [messages, voiceOut]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, chat.isPending]);

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onError("Voice input isn't supported in this browser — you can type instead.");
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (e) => {
      let transcript = "";
      for (let i = 0; i < e.results.length; i++) {
        const result = e.results[i];
        const alt = result?.[0];
        if (alt) transcript += alt.transcript;
      }
      if (transcript.trim()) {
        setInput((prev) => (prev ? `${prev} ${transcript.trim()}` : transcript.trim()));
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const providerInfo = LLM_PROVIDER_OPTIONS.find((o) => o.value === provider);
  const effectiveModel =
    bank.settings.llmProvider === "builtin"
      ? "Built-in model"
      : bank.settings.llmKeySet || bank.settings.llmProvider === "ollama"
        ? `${bank.settings.llmProvider} · ${bank.settings.llmModel}`
        : `${bank.settings.llmProvider} selected — no key saved yet, so the built-in model answers until you add one below`;

  const quickPrompts = [
    "Walk me through the whole questionnaire, one question at a time",
    "What's still missing or blank in my bank?",
    "I want to dictate updates to my resume",
    "Write me a cover letter — ask me which job",
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Talk to your card</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Speak or type and the assistant updates the app for you — facts,
          onboarding, resume, drafted answers, cover letters. Every change it
          makes re-mints your card and is written to the access log.{" "}
          <strong>Personality and aptitude-practice questions are the one
          exception:</strong> it reads those aloud and records{" "}
          <em>your</em> answer — it never picks one for you.
        </p>
        <p className="mt-2 font-mono text-xs text-[var(--dim)]">
          ANSWERING WITH: {effectiveModel}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {quickPrompts.map((q) => (
            <button
              key={q}
              type="button"
              disabled={chat.isPending}
              onClick={() => send(q)}
              className="rounded-full border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-1.5 text-sm disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation */}
      <div className="space-y-3" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i}>
            <div
              className={`rounded-[var(--radius)] border p-3 ${
                m.role === "user"
                  ? "border-[var(--border)] bg-[var(--surface-alt)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <p className="font-mono text-[10px] uppercase tracking-widest text-[var(--dim)]">
                {m.role === "user" ? "You" : `Assistant${m.modelUsed ? ` · ${m.modelUsed}` : ""}`}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{m.text}</p>
              {m.role === "assistant" && (
                <button
                  type="button"
                  className="mt-2 rounded border border-[var(--border)] px-2 py-0.5 text-xs"
                  onClick={() => speakText(m.text)}
                >
                  🔊 Listen
                </button>
              )}
              {m.changes && m.changes.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-[var(--border)] pt-2">
                  {m.changes.map((c, j) => (
                    <li key={j} className="text-sm font-medium text-[var(--done)]">
                      ✓ {c}
                    </li>
                  ))}
                </ul>
              )}
              {m.notes && m.notes.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {m.notes.map((n, j) => (
                    <li key={j} className="rounded bg-[var(--accent-soft)] px-2 py-1 text-sm">
                      {n}
                    </li>
                  ))}
                </ul>
              )}
              {m.document && (
                <div className="mt-3 rounded border border-[var(--border)] bg-[var(--surface-alt)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{m.document.title}</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-sm"
                        onClick={() => copyText(m.document?.text ?? "")}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-sm"
                        onClick={() =>
                          downloadText(
                            `${(m.document?.title ?? "document").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.txt`,
                            m.document?.text ?? "",
                          )
                        }
                      >
                        Download
                      </button>
                    </div>
                  </div>
                  <pre className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap font-sans text-sm leading-relaxed">
                    {m.document.text}
                  </pre>
                </div>
              )}
            </div>
            {m.presentSlug &&
              (() => {
                const q = bank.questions.find((x) => x.slug === m.presentSlug);
                if (!q) return null;
                const val = answersByQuestion.get(q.id);
                const done = val != null && val !== "";
                return (
                  <div className="mt-2 rounded-[var(--radius)] border-2 border-[var(--accent)] p-3">
                    <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-[var(--dim)]">
                      Your question — answer it here, tap it, or just say your answer in the chat
                    </p>
                    <QuestionCard question={q} value={val} onError={onError} />
                    {done && (
                      <button
                        type="button"
                        disabled={chat.isPending}
                        onClick={() => send("I answered that one — next question, please.")}
                        className="mt-3 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-semibold text-white disabled:opacity-50"
                      >
                        Stored ✓ — next question
                      </button>
                    )}
                  </div>
                );
              })()}
          </div>
        ))}
        {chat.isPending && (
          <p className="font-mono text-sm text-[var(--dim)]">Assistant is working…</p>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
        <label htmlFor="assistant-input" className={labelCls}>
          {presentedQuestion && !presentedAnswered
            ? `Answering: “${presentedQuestion.prompt.slice(0, 80)}” — speak or type YOUR answer, or ask about anything else`
            : "Tell the assistant what to update"}
        </label>
        <textarea
          id="assistant-input"
          {...FIELDS.assistantChat.message}
          rows={3}
          className={`${inputCls} mt-1.5`}
          placeholder="e.g. “My earliest start date is as soon as possible” or “Walk me through the questionnaire”"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={chat.isPending || !input.trim()}
            onClick={() => send(input)}
            className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {chat.isPending ? "Working…" : "Send"}
          </button>
          <button
            type="button"
            aria-pressed={listening}
            onClick={toggleListening}
            className={`rounded-[var(--radius)] border px-3 py-2 font-medium ${
              listening
                ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                : "border-[var(--border)]"
            }`}
          >
            🎙 {listening ? "Listening… tap to stop" : "Speak"}
          </button>
          <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--accent)]"
              checked={voiceOut}
              onChange={(e) => setVoiceOut(e.target.checked)}
            />
            Read replies aloud
          </label>
        </div>
      </div>

      {/* Model settings */}
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Assistant model</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Bring your own model, the way the Resume Matcher harness works:
          pick a provider and paste your own API key, or point it at a local
          Ollama. The built-in model is the default and needs no key.
          Your key is stored only in this app, never shown again, and used
          only for this chat.
        </p>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="llm-provider" className={labelCls}>
              Provider
            </label>
            <select
              id="llm-provider"
              className={`${inputCls} mt-1`}
              value={provider}
              onChange={(e) => {
                const next = e.target.value;
                setProvider(next);
                const info = LLM_PROVIDER_OPTIONS.find((o) => o.value === next);
                if (info) {
                  setModel(info.model);
                  setEndpoint(info.endpoint);
                }
              }}
            >
              {LLM_PROVIDER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {provider !== "builtin" && (
            <>
              <div>
                <label htmlFor="llm-model" className={labelCls}>
                  Model name
                </label>
                <input
                  id="llm-model"
                  {...FIELDS.saveAssistantSettings.model}
                  className={`${inputCls} mt-1 font-mono text-sm`}
                  placeholder={providerInfo?.model ?? "model name"}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="llm-endpoint" className={labelCls}>
                  Endpoint (API base URL)
                </label>
                <input
                  id="llm-endpoint"
                  {...FIELDS.saveAssistantSettings.endpoint}
                  className={`${inputCls} mt-1 font-mono text-sm`}
                  placeholder={providerInfo?.endpoint ?? "https://…/v1"}
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                />
              </div>
              {provider !== "ollama" && (
                <div>
                  <label htmlFor="llm-key" className={labelCls}>
                    API key{" "}
                    {bank.settings.llmKeySet && !clearKey
                      ? "— one is saved; leave blank to keep it"
                      : ""}
                  </label>
                  <input
                    id="llm-key"
                    type="password"
                    autoComplete="off"
                    {...FIELDS.saveAssistantSettings.apiKey}
                    className={`${inputCls} mt-1 font-mono text-sm`}
                    placeholder={bank.settings.llmKeySet ? "•••••••• (saved)" : "Paste your key"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                  {bank.settings.llmKeySet && (
                    <label className="mt-2 flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-[var(--accent)]"
                        checked={clearKey}
                        onChange={(e) => setClearKey(e.target.checked)}
                      />
                      Remove the saved key
                    </label>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <button
          type="button"
          disabled={saveModelSettings.isPending}
          onClick={() => saveModelSettings.mutate()}
          className="mt-3 rounded-[var(--radius)] bg-[var(--text)] px-4 py-2 font-semibold text-[var(--bg)] disabled:opacity-50"
        >
          {saveModelSettings.isPending ? "Saving…" : "Save model settings"}
        </button>
        {saveModelSettings.isSuccess && (
          <span className="ml-3 font-mono text-xs text-[var(--done)]">SAVED ✓</span>
        )}
      </div>
    </div>
  );
}

function AgentTab({ bank, onError }: { bank: Bank; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [webhookUrl, setWebhookUrl] = useState(bank.settings.webhookUrl);
  const [shareContact, setShareContact] = useState(bank.settings.shareContact);
  const [previewTier, setPreviewTier] = useState<"public" | "agent">("agent");

  const saveSettings = useMutation({
    mutationFn: async () => api.saveSettings({ webhookUrl, shareContact }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bank"] }),
    onError: (e) => onError(e.message),
  });

  const preview = useQuery({
    queryKey: ["export-preview", previewTier],
    queryFn: () => api.exportAnswerBank({ tier: previewTier }),
    staleTime: 60000,
  });
  const accessLog = useQuery({
    queryKey: ["access-log"],
    queryFn: () => api.listAccessLog({ limit: 30 }),
  });

  const previewJson = preview.data ? JSON.stringify(preview.data, null, 2) : "";

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">How agents read this bank</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          This app is the single source of truth for the whole application
          process — form, screening questions, questionnaires, onboarding —
          for <strong>any</strong> of your agents, not just one. Agents reach
          it through these published actions (the MCP/REST-style endpoint
          pattern from Reactive Resume and resume-maker), and the webhook URL
          below is where they can be notified of updates. Access is tiered:
          the <strong>public</strong> layer is name, summary, skills, work
          history, and education. The <strong>agent</strong> layer adds
          projects, the full resume text, application facts, every stored
          questionnaire answer, and the onboarding profile. Phone, email,
          street address — and direct-deposit numbers — are{" "}
          <strong>never</strong> sent unless you turn contact sharing on
          below. Every agent read is logged at the bottom of this page.
        </p>
        <p className="mt-2 text-sm text-[var(--dim)]">
          <strong>The answer rule every agent follows:</strong> answer only
          from stored answers — including personality and behavioral items,
          where the stored practice-section responses are the basis. If no
          stored answer covers a question, the agent leaves it blank and
          flags it for you. It never guesses or invents in your voice.
        </p>
        <pre className="mt-3 overflow-x-auto rounded bg-[var(--surface-alt)] p-3 font-mono text-xs leading-6">
{`ACTIONS (agent endpoint — same for every agent)
getCard          { tier: "public" | "agent" }
  → the Resume Card (resume-card/0.1): markdown +
    acting layer + hashes + changelog. Verify the
    hash chain; reload when acting_hash changes
getCompleteApplication { applicationId? }
  → ONE call for a whole application: agent-tier
    resume + all stored answers + answer rule +
    onboarding profile + the tracked application
getAnswersByFormat { section, tier: "agent" }
  → stored answers for ONE format (video, games,
    phone, written…) when that format shows up
exportAnswerBank { tier: "public" | "agent" }
  → resume + facts + all stored answers
getResume        { tier: "public" | "agent" }
  → resume only, same tier rules
searchAnswers    { query: string, tier: "agent" }
  → matching questions + your stored answers
tailorBrief      { jobTitle, jobDescription? }
  → agent-tier resume + the truthfulness rule
generateTailoredResume { jobTitle, jobDescription }
  → tailored resume text under the same rule
generateInterviewPrep { jobTitle? }
  → STAR stories + practice questions built only
    from the stored resume
TRACKER + SIGNING (agents prepare, you approve)
addApplication / updateApplication
  → applications stop at "pending_review"
prepareDocument { title, documentType, contentText }
  → documents stop in the approval queue
signDocument     { id, agentName }
  → seals the PDF ONLY when auto-approve is ON;
    otherwise refused — the queue decides
listApprovalQueue { }
  → everything waiting for your decision
IN-APP ASSISTANT (you talk to the card)
assistantChat { message, history?, answeringSlug? }
  → the built-in LLM (your model + key in Assistant
    settings; built-in model by default): updates the
    bank from your words — facts, onboarding, resume,
    drafted answers, cover letters. Personality and
    aptitude-practice answers are recorded from
    YOU ONLY (tapped or spoken) — never the model.
    Every change re-mints the card + hits this log`}
        </pre>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Sharing settings</h2>
        <div className="mt-3">
          <label htmlFor="webhook-url" className={labelCls}>
            Webhook URL (optional — where agents can be notified of updates)
          </label>
          <input
            id="webhook-url"
            {...FIELDS.saveSettings.webhookUrl}
            className={`${inputCls} mt-1 font-mono text-sm`}
            placeholder="https://…"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
          />
        </div>
        <label className="mt-3 flex min-h-9 cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--accent)]"
            checked={shareContact}
            onChange={(e) => setShareContact(e.target.checked)}
          />
          <span>
            <strong>Share contact details with agents</strong> — include phone,
            email, and street address in the agent tier. Off by default; your
            agents work from the resume and answers without them.
          </span>
        </label>
        <button
          type="button"
          disabled={saveSettings.isPending}
          onClick={() => saveSettings.mutate()}
          className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {saveSettings.isPending ? "Saving…" : "Save settings"}
        </button>
        {saveSettings.isSuccess && (
          <span className="ml-3 font-mono text-xs text-[var(--done)]">SAVED ✓</span>
        )}
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Live export preview</h2>
          <div className="flex gap-2">
            <div className="flex overflow-hidden rounded border border-[var(--border)]" role="group" aria-label="Preview tier">
              {(["public", "agent"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={previewTier === t}
                  onClick={() => setPreviewTier(t)}
                  className={`px-2.5 py-1 font-mono text-xs uppercase ${
                    previewTier === t ? "bg-[var(--text)] text-[var(--bg)]" : ""
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <button type="button" className="rounded border border-[var(--border)] px-2.5 py-1 text-sm" onClick={() => void preview.refetch()}>
              Refresh
            </button>
            <button
              type="button"
              className="rounded border border-[var(--border)] px-2.5 py-1 text-sm"
              disabled={!previewJson}
              onClick={() => copyText(previewJson)}
            >
              Copy JSON
            </button>
            <button
              type="button"
              className="rounded border border-[var(--border)] px-2.5 py-1 text-sm"
              disabled={!previewJson}
              onClick={() => downloadText(`answer-bank-${previewTier}.json`, previewJson, "application/json")}
            >
              Download
            </button>
          </div>
        </div>
        <p className="mt-1 text-xs text-[var(--dim)]">
          This is exactly what an agent receives at the {previewTier} tier.
          Refreshing the preview is itself an agent read — it appears in the
          access log below.
        </p>
        {preview.isPending ? (
          <p className="mt-3 text-sm text-[var(--dim)]">Loading preview…</p>
        ) : preview.error ? (
          <p className="mt-3 text-sm text-red-600">Preview failed to load.</p>
        ) : (
          <pre className="mt-3 max-h-96 overflow-auto rounded bg-[var(--surface-alt)] p-3 font-mono text-[11px] leading-5">
            {previewJson}
          </pre>
        )}
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">Access log</h2>
        <p className="mt-0.5 text-xs text-[var(--dim)]">
          Every read of your profile by an agent action, newest first.
        </p>
        {accessLog.isPending ? (
          <p className="mt-2 text-sm text-[var(--dim)]">Loading…</p>
        ) : accessLog.data && accessLog.data.entries.length > 0 ? (
          <ul className="mt-2 divide-y divide-[var(--border)] font-mono text-xs">
            {accessLog.data.entries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <span>
                  <strong>{entry.action}</strong> · tier {entry.tier}
                  {entry.includedContact && (
                    <span className="text-[var(--accent)]"> · CONTACT INCLUDED</span>
                  )}
                  <span className="block text-[var(--dim)]">{entry.detail}</span>
                </span>
                <time className="text-[var(--dim)]">
                  {new Date(entry.createdAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">No agent reads logged yet.</p>
        )}
        <button
          type="button"
          className="mt-2 rounded border border-[var(--border)] px-2.5 py-1 text-sm"
          onClick={() => void accessLog.refetch()}
        >
          Refresh log
        </button>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-semibold">About the practice sections</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          No assessment vendor publishes its live questions — real Traitify,
          Predictive Index, Criteria, SHL, and Aon tests are proprietary and
          randomized per candidate. The sections in this bank are original
          practice items written in those public formats — text cards,
          checklists, timed aptitude, one-way video, game-based, work
          samples, written essays, and phone screens — modeled on these free
          practice sources:
        </p>
        <ul className="mt-2 space-y-1 text-sm">
          {PRACTICE_SOURCES.map(([label, url]) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ---------------- Interview prep ---------------- */

type PrepResult = ApiResponse<typeof api, "generateInterviewPrep">;

function InterviewPrepCard({ onError }: { onError: (m: string) => void }) {
  const [jobTitle, setJobTitle] = useState("");
  const [prep, setPrep] = useState<PrepResult | null>(null);
  const generate = useMutation({
    mutationFn: async () => api.generateInterviewPrep({ jobTitle: jobTitle.trim() }),
    onSuccess: (data) => setPrep(data),
    onError: (e) => onError(e.message),
  });
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 className="font-semibold">Interview prep from your resume</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Generates STAR stories and practice questions using only what's stored
        in this bank — the same truthfulness rule your agents follow when
        tailoring: never invent experience or metrics.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <div className="flex-1">
          <label htmlFor="prep-job-title" className={labelCls}>
            Job title (optional)
          </label>
          <input
            id="prep-job-title"
            {...FIELDS.generateInterviewPrep.jobTitle}
            className={`${inputCls} mt-1`}
            placeholder="e.g. Customer Support Specialist"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
          />
        </div>
        <button
          type="button"
          disabled={generate.isPending}
          onClick={() => generate.mutate()}
          className="self-end rounded-[var(--radius)] bg-[var(--text)] px-4 py-2 font-medium text-[var(--bg)] disabled:opacity-50"
        >
          {generate.isPending ? "Generating…" : "Generate prep"}
        </button>
      </div>
      {prep && (
        <div className="mt-4 space-y-4">
          <div>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
              STAR stories
            </h3>
            <div className="mt-2 space-y-3">
              {prep.stories.map((story, i) => (
                <article key={i} className="rounded-[var(--radius)] border border-[var(--border)] p-3">
                  <p className="font-semibold">{story.title}</p>
                  <dl className="mt-1 space-y-1 text-sm">
                    <div><dt className="inline font-mono text-xs font-semibold">S — </dt><dd className="inline">{story.situation}</dd></div>
                    <div><dt className="inline font-mono text-xs font-semibold">T — </dt><dd className="inline">{story.task}</dd></div>
                    <div><dt className="inline font-mono text-xs font-semibold">A — </dt><dd className="inline">{story.action}</dd></div>
                    <div><dt className="inline font-mono text-xs font-semibold">R — </dt><dd className="inline">{story.result}</dd></div>
                  </dl>
                  <p className="mt-1 font-mono text-[11px] text-[var(--dim)]">
                    From: {story.sourceSection}
                  </p>
                </article>
              ))}
            </div>
          </div>
          <div>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--dim)]">
              Practice questions
            </h3>
            <ul className="mt-2 space-y-3">
              {prep.practiceQuestions.map((q, i) => (
                <li key={i} className="rounded-[var(--radius)] border border-[var(--border)] p-3">
                  <p className="font-medium">{q.question}</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-[var(--dim)]">
                    {q.talkingPoints.map((point, j) => (
                      <li key={j}>{point}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

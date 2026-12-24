// Data contract between the local server (which reads the vault) and the React UI.

export type Step = {
  id: string; // "<note path>:<line>"
  path: string; // vault-relative path of the goal note that holds this step
  line: number; // 0-based line index inside that note
  raw: string; // exact line content, used to detect concurrent edits before writing
  text: string; // display text (date markers and wikilink brackets removed)
  section?: string; // nearest heading above the step
  indent: number;
  done: boolean;
  cancelled: boolean;
  inReview: boolean; // "- [/]": submitted, waiting for someone else's approval
  lockedUntil?: string; // "🔒 YYYY-MM-DD": cannot be done before this date
  doneDate?: string; // "✅ YYYY-MM-DD"
  pinned?: string; // "📅 YYYY-MM-DD": fixed-date step, outside the daily pace
  date?: string; // effective date: done date, pinned date or projected date
  minutes?: number; // "⏱ 40min": overrides the goal's duration for this step
};

export type ShortcutKind = 'url' | 'vscode' | 'pasta';

/** Quick-access link declared in the goal's frontmatter ("atalhos"). */
export type Shortcut = {
  label: string;
  kind: ShortcutKind;
  target: string; // URL, or absolute folder path ("~" already expanded)
};

/** A goal feeding hours into a tracker (frontmatter "contribui"). */
export type Contribution = {
  trackerId: string;
  hours?: number; // undefined = not estimated yet
};

export type GoalStatus = 'ativa' | 'planejada' | 'rascunho' | 'pausada' | 'concluida';

export type Goal = {
  id: string; // same as path
  name: string;
  area: string;
  path: string;
  folder: string; // goal folder ("" when the goal note sits at the vault root)
  color: string;
  description?: string; // intro block of the note, markdown
  summary?: string; // first paragraph of the description, markdown (cards)
  status: GoalStatus;
  start?: string;
  pace?: number; // steps per active day (may be fractional, e.g. 0.5)
  duration: number; // minutes one step takes (frontmatter "duracao", default 60)
  postponed: string[]; // days the flow was skipped (frontmatter "adiado")
  days: number[]; // active weekdays, 0 = Sunday
  deadline?: string; // "prazo": hard external deadline
  plannedEnd?: string; // baseline end (frontmatter fim_planejado or computed from start)
  projectedEnd?: string; // end date if every daily step is done from today on
  delayDays?: number; // projectedEnd - plannedEnd (positive = late)
  total: number;
  doneCount: number;
  steps: Step[];
  notes: string[]; // paths of notes linked to this goal
  shortcuts: Shortcut[];
  contributes: Contribution[];
};

/** Where a tracker's hours come from: a goal (confirmed when concluded) or a manual entry line. */
export type TrackerSource = {
  kind: 'meta' | 'lancamento';
  label: string;
  hours?: number;
  confirmed: boolean;
  status: 'confirmado' | 'analise' | 'previsto' | 'bloqueado';
  date?: string; // goal projected end, or entry done date
  goalId?: string;
  step?: Step; // manual entries are checkbox lines, toggled like steps
};

/** Accumulates hours from several sources up to a target, without daily steps (tipo: contador). */
export type Tracker = {
  id: string;
  name: string;
  tag: string; // short label for goal chips (frontmatter "sigla")
  path: string;
  color: string;
  target: number;
  unit: string;
  deadline?: string;
  description?: string;
  confirmed: number;
  inReview: number;
  projected: number; // confirmed + in review + expected
  sources: TrackerSource[];
};

export type Note = {
  path: string;
  name: string;
  folder: string;
  created: number; // epoch ms
  modified: number;
  goals: string[]; // goal ids
  kind?: string; // frontmatter "tipo"
  score?: number; // frontmatter "nota" (e.g. mock exam result)
  date?: string; // frontmatter "data"
};

/** Timed commitment that is not a task but takes room on the day clock ("tipo: agenda" note). */
export type Appointment = {
  id: string;
  path: string;
  line: number;
  raw: string;
  date: string; // YYYY-MM-DD
  start: number; // minutes since midnight
  minutes: number;
  text: string;
};

/** One timed focus block, logged by the stopwatch into the "tipo: foco" note. */
export type FocusSession = {
  date: string;
  time: string; // HH:MM it started
  minutes: number;
  result: 'arvore' | 'murcha' | 'livre'; // tree planted, tree withered (gave up a pomodoro), plain time
  goal: string;
  label: string;
};

export type FocusLog = {
  sessions: FocusSession[];
  days: { date: string; kind: 'completo' | 'livre' }[]; // days with everything done, or with nothing scheduled
  streak: number; // consecutive complete days up to today (or yesterday, while today is open)
  best: number;
  completedToday: boolean;
  burns: string[]; // past days left unfinished since the first record: the fire escaped and burned the forest
};

export type VaultState = {
  today: string;
  vaultName: string;
  goals: Goal[];
  notes: Note[];
  trackers: Tracker[];
  reminders: Step[]; // dated checkboxes from "tipo: lembretes" notes
  appointments: Appointment[]; // from "tipo: agenda" notes
  focus: FocusLog; // from the "tipo: foco" note
  generatedAt: number;
};

export type ServerEvent = { state: VaultState; added: string[] };

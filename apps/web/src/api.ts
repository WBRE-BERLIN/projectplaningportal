/** Thin wrapper around fetch for the same-origin Laravel API (session cookie + CSRF header). */

export class ApiError extends Error {
  constructor(
    public status: number,
    /** Machine-readable reason, e.g. "invalid_credentials" or "last_admin". */
    public code: string,
    public fields: Record<string, string[]> = {},
  ) {
    super(code);
  }
}

function xsrfToken(): string {
  const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

/** The version of the schedule on screen. Sent with changes to tasks so the server can refuse one made on an outdated state. */
let baseVersion: number | null = null;
export function setBaseVersion(version: number | null): void {
  baseVersion = version;
}

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'X-XSRF-TOKEN': xsrfToken() } : {}),
      ...(method === 'PATCH' && path.startsWith('/tasks/') && baseVersion !== null ? { 'X-Takto-Base-Version': String(baseVersion) } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 204) return undefined as T;

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = (data ?? {}) as { message?: string; errors?: Record<string, string[]> };
    const fields = payload.errors ?? {};
    const firstFieldCode = Object.values(fields)[0]?.[0];
    throw new ApiError(response.status, firstFieldCode ?? payload.message ?? 'unknown', fields);
  }
  return data as T;
}

export type Role = 'admin' | 'planner' | 'editor' | 'viewer' | 'trade';

export interface Session {
  user: { id: string; name: string; email: string; has_password: boolean; has_microsoft: boolean; notify_by_email: boolean };
  auth_method: 'password' | 'microsoft' | null;
  current_organization_id: string | null;
  organizations: { id: string; name: string; role: Role; is_external: boolean; selectable: boolean }[];
}

export interface InvitationInfo {
  organization: string;
  email: string;
  role: Role;
  is_external: boolean;
  expires_at: string;
  account_exists: boolean;
  password_allowed: boolean;
  microsoft_available: boolean;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  is_external: boolean;
  sign_in: ('microsoft' | 'password')[];
  is_self: boolean;
}

export interface PendingInvitation {
  id: string;
  email: string;
  role: Role;
  is_external: boolean;
  expires_at: string;
}

export type TaskKind = 'task' | 'group' | 'milestone';

export type Project = {
  id: string;
  name: string;
  number: string | null;
  /** `YYYY-MM-DD` */
  start_date: string;
  /** `variant_of`: the live schedule this one is a variant (draft) of. */
  schedules: { id: string; name: string; variant_of: string | null; description: string | null }[];
} & ProjectCalendar;

export interface Closure {
  id: string;
  name: string;
  /** First and last closed day, `YYYY-MM-DD`. */
  start_date: string;
  end_date: string;
  /** "pause": no work. "info": only a note in the calendar. */
  kind: 'pause' | 'info';
}

/** The work calendar of a project. */
export interface ProjectCalendar {
  /** Region whose public holidays are closed, e.g. `DE-BE`. Null: none. */
  holiday_region: string | null;
  /** ISO weekdays that are worked, 1 = Monday … 7 = Sunday. */
  working_weekdays: number[];
  closures: Closure[];
}

export interface Trade {
  id: string;
  name: string;
  /** Number of the colour in the UI kit, 1 … 8. */
  color: number;
  /** The waiting time that usually follows work of this trade, as a suggestion; null: none. */
  waiting_name: string | null;
  waiting_days: number | null;
}

export interface Task {
  id: string;
  parent_id: string | null;
  kind: TaskKind;
  name: string;
  /** Order among the siblings below the same parent. */
  position: number;
  /** "Start no earlier than", `YYYY-MM-DD`. Null: as early as possible. Groups have none. */
  start_date: string | null;
  /** Working days; 0 for milestones, null for groups. */
  duration_days: number | null;
  is_contractual: boolean;
  /** A waiting time (drying, curing): takes time, but no trade works on it. */
  is_waiting: boolean;
  /** Groups have none. */
  trade_id: string | null;
  /** 0–100 as reported. Groups: see `ScheduleData.progress`. */
  progress_percent: number;
  /** Milestones: a colour of their own, 1 to 8. */
  color: number | null;
  /** The milestone that ends the project. */
  is_end: boolean;
  workers: number | null;
  /** Work steps of a task, acceptance criteria of a milestone. */
  steps: Step[];
  /** The sequence that placed this task. */
  sequence_id: string | null;
}

/** FS = Ende-Anfang (EA), SS = Anfang-Anfang (AA), FF = Ende-Ende (EE), SF = Anfang-Ende (AE). */
export interface Step {
  text: string;
  done?: boolean;
}

export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';

export interface Dependency {
  id: string;
  predecessor_id: string;
  successor_id: string;
  type: DependencyType;
  /** Working days, may be negative. */
  lag_days: number;
}

/** What the scheduling engine on the server calculated for one entry. */
export interface ComputedTask {
  early_start: string | null;
  early_finish: string | null;
  late_start: string | null;
  late_finish: string | null;
  total_float_days: number | null;
  free_float_days: number | null;
  /** True when there is no float left (zero or negative). */
  critical: boolean;
  /** Contractual milestones only: working days after the contractual date; 0 when it is kept. */
  deadline_overrun_days: number | null;
}

export interface ScheduleData {
  id: string;
  name: string;
  variant_of: string | null;
  version: number;
  project: { id: string; name: string; number: string | null; start_date: string } & ProjectCalendar;
  /** The work calendar in the shape the scheduling engine takes. */
  calendar: { workingWeekdays: number[]; nonWorkingDates: string[]; holidayRegion: string | null };
  tasks: Task[];
  dependencies: Dependency[];
  /** Progress of every entry in percent; a group's follows from what is below it. */
  progress: Record<string, number>;
  baselines: BaselineInfo[];
  /** Comparison with one baseline (the one asked for, else the newest). Null: there is none. */
  baseline: (BaselineInfo & { finish_variance_days: number | null; tasks: Record<string, BaselineTask | undefined> }) | null;
  /** What the signed-in member may do in this schedule. */
  access: { can_plan: boolean; can_edit: boolean; progress: { scope: 'all' | 'trade' | 'none'; trade_id: string | null } };
  computed: { ok: boolean; errors: { code: string }[]; project_finish: string | null; tasks: Record<string, ComputedTask> };
}

export interface BaselineInfo {
  id: string;
  name: string;
  /** Day it was frozen, `YYYY-MM-DD`. */
  created_at: string;
  project_finish: string | null;
}

export interface BaselineTask {
  early_start: string | null;
  early_finish: string | null;
  /** Working days the entry now finishes after its baseline; negative: before. Null: nothing to compare. */
  finish_variance_days: number | null;
}

/** An external member in the sharing dialog of a project. */
export interface ProjectShare {
  membership_id: string;
  name: string;
  email: string;
  role: Role;
  has_access: boolean;
  trade_id: string | null;
}

/** Sends a form with files (multipart) to the API; errors as in `api`. */
export async function upload<T>(path: string, form: FormData): Promise<T> {
  const response = await fetch('/api' + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-XSRF-TOKEN': xsrfToken() },
    body: form,
  });
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = (data ?? {}) as { message?: string; errors?: Record<string, string[]> };
    const fields = payload.errors ?? {};
    const firstFieldCode = Object.values(fields)[0]?.[0];
    // The web server refuses a request that is too large before the app sees it.
    throw new ApiError(response.status, response.status === 413 ? 'upload_too_large' : (firstFieldCode ?? payload.message ?? 'unknown'), fields);
  }
  return data as T;
}

export type DisruptionReason = 'weather' | 'material' | 'staff' | 'predecessor' | 'planning' | 'rework' | 'other';
/** `finished`: a company says its work is done; it counts as complete once a planner confirms. */
export type ReportState = 'on_track' | 'delay' | 'disruption' | 'finished';

/** A file attached to an entry; the file itself is at `/api/task-files/{id}`. */
export interface TaskFile {
  id: string;
  task_id: string;
  name: string;
  mime: string;
  /** Bytes. */
  size: number;
  author: string | null;
  created_at: string;
}

/** A message from the site about one task. */
export interface StatusReport {
  id: string;
  task_id: string;
  /** Null: the account no longer exists. */
  author: string | null;
  user_id: string | null;
  text: string | null;
  reason: DisruptionReason | null;
  state: ReportState | null;
  /** Progress reported with this message, if any. */
  progress_percent: number | null;
  /** ISO 8601 with time. */
  created_at: string;
  /** Ids of the photos; the image is at `/api/report-photos/{id}`. */
  photos: string[];
}

export type TicketKind = 'task' | 'rework' | 'defect';
export type TicketStatus = 'open' | 'in_progress' | 'done';

export interface Ticket {
  id: string;
  task_id: string | null;
  trade_id: string | null;
  kind: TicketKind;
  title: string;
  description: string | null;
  status: TicketStatus;
  /** `YYYY-MM-DD` */
  due_date: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  type: 'report.created' | 'ticket.assigned' | 'ticket.done' | 'deadline.violated' | (string & {});
  data: {
    project_name?: string;
    actor_name?: string;
    task_id?: string;
    task_name?: string;
    reason?: DisruptionReason | null;
    ticket_id?: string;
    ticket_title?: string;
    days?: number;
  };
  project_id: string | null;
  read: boolean;
  /** ISO 8601 with time. */
  created_at: string;
}

/** A saved state of a schedule (Planungsstand). */
export interface PlanVersion {
  id: string;
  name: string | null;
  is_auto: boolean;
  author: string | null;
  task_count: number;
  created_at: string;
}

export interface SequenceItem {
  id: string;
  name: string;
  trade_id: string | null;
  duration_days: number;
  /** Working days after the start of the sequence, for packages without a predecessor. */
  offset_days: number;
  lane: number;
  is_waiting: boolean;
  steps: Step[];
}

/** A reusable run of work packages (Gewerkesequenz). */
export interface Sequence {
  id: string;
  name: string;
  default_duration: number;
  items: SequenceItem[];
  links: { id: string; predecessor_id: string; successor_id: string; type: DependencyType; lag_days: number }[];
}

/** One entry of a bulk create: `ref` names it for parents and links of the same request. */
export interface NewEntry {
  ref: string;
  /** A ref of this request, the id of an existing group, or null for the top level. */
  parent: string | null;
  kind: TaskKind;
  name: string;
  start_date?: string | null;
  duration_days?: number;
  is_contractual?: boolean;
  is_waiting?: boolean;
  trade_id?: string | null;
  color?: number | null;
  workers?: number | null;
  steps?: Step[];
}

export interface NewLink {
  predecessor: string;
  successor: string;
  type?: DependencyType;
  lag_days?: number;
}

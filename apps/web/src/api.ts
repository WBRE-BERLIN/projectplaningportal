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

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'X-XSRF-TOKEN': xsrfToken() } : {}),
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
  user: { id: string; name: string; email: string; has_password: boolean; has_microsoft: boolean };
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

export interface Project {
  id: string;
  name: string;
  number: string | null;
  /** `YYYY-MM-DD` */
  start_date: string;
  schedules: { id: string; name: string }[];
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
}

/** FS = Ende-Anfang (EA), SS = Anfang-Anfang (AA), FF = Ende-Ende (EE), SF = Anfang-Ende (AE). */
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
  critical: boolean;
}

export interface ScheduleData {
  id: string;
  name: string;
  version: number;
  project: { id: string; name: string; number: string | null; start_date: string };
  tasks: Task[];
  dependencies: Dependency[];
  computed: { ok: boolean; errors: { code: string }[]; project_finish: string | null; tasks: Record<string, ComputedTask> };
}

export type Sprint = { id: string; name: string; start: string; end: string };
export type Item = {
  id: string;
  title: string;
  description: string;
  criteria: string;
  state: string;
  kind: string;
  owned: boolean;
  critical: boolean;
  closed: boolean;
  offerable: boolean;
  warnings: string[];
  effort: number | null;
  revision?: number;
  links?: string[];
  ownerName?: string;
  assignee_email?: string | null;
  remaining?: number | null;
  childIds?: string[];
  children?: Array<{
    id: string;
    title: string;
    state: string;
    ownerName?: string;
    remaining: number | null;
  }>;
};
export type Profile = { role: string; tracks: string[]; enabled: boolean };
export type Dev = {
  configured?: boolean;
  held?: number;
  localHours?: number;
  storyCount?: number;
  profile?: Profile;
  mapped?: boolean;
  capacityConflict?: boolean;
  adoWork?: { tasks: number; hours: number; missing: number } | null;
  assignedItems?: number;
  assignedHours?: number;
  id: string;
  name: string;
  email?: string;
  role: string;
  team: string;
  skills: string[];
  learning_goals: string[];
  support: string | null;
  net: number | null;
  gross: number;
  leave: number;
  plan: {
    scheduled?: string;
    source?: string;
    work: number | null;
    leave: string[];
    holidays: string[];
    asof: string;
  };
};
export type Pick = Dev & {
  basis?: string;
  examples?: Array<{ text: string; source: string; date: string }>;
  matched?: string[];
  stream?: string;
  balance: number | null;
  growth: string[];
  gaps: string[];
  reasons: string[];
  learner: boolean;
  evidence: { text: string; date: string; source: string };
};
export type Result = {
  suggestions?: Record<string, string[]>;
  contacts?: string[];
  technologies?: Record<string, string>;
  exclusions?: Record<string, Array<{ name: string; reason: string }>>;
  alternatives?: Record<string, Pick[]>;
  groups?: Record<string, Pick[]>;
  notes?: string[];
  assigned?: boolean;
  summary: string;
  outcome: string;
  skills: string[];
  steps: string;
  question: string;
  picks: Pick[];
  others: Pick[];
};
export type Offer = {
  status?: string;
  title?: string;
  stream?: string;
  basis?: string;
  matched?: string[];
  expires?: string;
  messages?: Array<{ action: string; text: string; at: string }>;
  ref: string;
  name: string;
  recipient: string;
  at: string;
  key: string;
  effort: number;
  deadline: string;
  note: string;
  snapshot: Pick;
};
export type Board = {
  history?: Offer[];
  settings?: { target?: number; frontend: string; backend: string };
  configRevision?: number;
  mode: string;
  today: string;
  s: Sprint;
  options: Sprint[];
  items: Item[];
  people: Dev[];
  offers: Offer[];
  days: string[];
  release: string | null;
  project: string;
  projects: { id: string; name: string; organization: string; team: string }[];
};
export type Week = {
  start: string;
  end: string;
  entries: { date: string; text: string; hours: number | null }[];
};
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const project =
    typeof window !== "undefined"
      ? window.localStorage.getItem("projectpilot.project")
      : "";
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    path.startsWith("analysis/") || path.startsWith("local-response/") ? 120000 : 45000,
  );
  try {
    const r = await fetch(
      "http://127.0.0.1:8000/" + path,
      data
        ? {
            signal: controller.signal,
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              ...(project ? { "X-Project": project } : {}),
            },
            body: JSON.stringify(data),
          }
        : {
            signal: controller.signal,
            cache: "no-store",
            credentials: "include",
            headers: project ? { "X-Project": project } : undefined,
          },
    );
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw Error(
        typeof e.detail === "string"
          ? e.detail
          : (e.detail?.[0]?.msg ??
              "Service unavailable. Check database and retry."),
      );
    }
    return await r.json();
  } catch (error) {
    if (controller.signal.aborted)
      throw new Error(
        "Request timed out. The server may still be processing. Refresh before retrying.",
      );
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
export async function deleteApi<T>(path: string): Promise<T> {
  const project =
    typeof window !== "undefined"
      ? window.localStorage.getItem("projectpilot.project")
      : "";
  const r = await fetch("http://127.0.0.1:8000/" + path, {
    method: "DELETE",
    credentials: "include",
    headers: project ? { "X-Project": project } : undefined,
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw Error(
      typeof e.detail === "string" ? e.detail : "Unable to delete chat.",
    );
  }
  return await r.json();
}
export const hrs = (h: number | null) => (h == null ? "Unknown" : h + "h");
export const fmt = (x: string) =>
  x
    ? new Date(x + "T12:00").toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
    : "Unknown";

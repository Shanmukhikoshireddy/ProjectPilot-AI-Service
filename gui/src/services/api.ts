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
};
export type Dev = {
  id: string;
  name: string;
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
  balance: number | null;
  growth: string[];
  gaps: string[];
  reasons: string[];
  learner: boolean;
  evidence: { text: string; date: string; source: string };
};
export type Result = {
  summary: string;
  outcome: string;
  skills: string[];
  steps: string;
  question: string;
  picks: Pick[];
  others: Pick[];
};
export type Offer = {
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
  const project = typeof window !== "undefined" ? window.localStorage.getItem("projectpilot.project") : "";
  const r = await fetch(
    "http://127.0.0.1:8000/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(project ? { "X-Project": project } : {}) },
          body: JSON.stringify(data),
        }
      : { cache: "no-store", headers: project ? { "X-Project": project } : undefined },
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
  return r.json();
}
export const hrs = (h: number | null) => (h == null ? "Unknown" : h + "h");
export const fmt = (x: string) =>
  x
    ? new Date(x + "T12:00").toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
    : "Unknown";

"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  BookOpen,
  BriefcaseBusiness,
  Clock3,
  Compass,
  LogOut,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { api, hrs } from "../services/api";
import type { AuthUser } from "./Login";
import DeveloperOffers, { Requirements, useOffers } from "./DeveloperOffers";
import ProjectChat from "./ProjectChat";
import { ThemeToggle } from "./ThemeProvider";
import "./developer-workspace.css";

type Task = {
  id: string;
  title: string;
  state: string;
  hours: number;
};

type Story = {
  id: string;
  title: string;
  state: string;
  kind?: string;
  description?: string;
  criteria?: string;
  children: Task[];
  assigned_hours: number;
};

type Work = {
  stories: Story[];
  project?: string;
  sprint?: string;
  options?: { id: string; name: string }[];
};

export default function DeveloperView({ user }: { user: AuthUser }) {
  const [tab, setTab] = useState<"work" | "offers" | "chat">("work");
  const [work, setWork] = useState<Work>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sprintId, setSprintId] = useState("all");
  const [status, setStatus] = useState("All");
  const offers = useOffers();

  async function load() {
    try {
      setError("");
      setWork(await api<Work>("developer/work?sid=" + encodeURIComponent(sprintId)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load your work.");
    }
  }

  useEffect(() => {
    void load();
  }, [sprintId]);

  async function updateHours(
    input: HTMLInputElement,
    taskId: string,
    previous: number,
  ) {
    const value = Number(input.value);
    if (!input.value || !Number.isFinite(value) || value < 0 || value > 200) {
      input.value = String(previous);
      setError("Task hours must be between 0 and 200.");
      return;
    }
    if (value === previous) return;

    input.disabled = true;
    setBusy(true);
    try {
      await api(`developer/tasks/${taskId}/hours`, { hours: value });
      await load();
    } catch (e) {
      input.value = String(previous);
      setError(e instanceof Error ? e.message : "Unable to update task hours.");
    } finally {
      input.disabled = false;
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await api("auth/logout", {});
    } finally {
      location.reload();
    }
  }

  const stories = (work?.stories ?? []).filter(story => status === "All" || story.state === status);
  const statuses = [...new Set((work?.stories ?? []).map(story => story.state))].sort();
  const tasks = stories.flatMap((story) => story.children);
  const assignedHours = tasks.reduce((sum, task) => sum + (task.hours || 0), 0);
  const completedTasks = tasks.filter((task) =>
    ["closed", "done", "completed"].includes(task.state.toLowerCase()),
  ).length;

  return (
    <div className="developer-layout">
      <aside className="developer-sidebar">
        <div className="developer-brand">
          <span className="developer-brand-mark">◈</span>
          <strong>ProjectPilot</strong>
          <span className="developer-brand-ai">AI</span>
        </div>

        <p className="developer-nav-label">WORKSPACE</p>
        <nav className="developer-nav" aria-label="Developer workspace">
          <button
            type="button"
            className={tab === "work" ? "active" : ""}
            onClick={() => { setTab("work"); void load(); }}
          >
            <BriefcaseBusiness size={19} />
            <span>My work</span>
          </button>
          <button
            type="button"
            className={tab === "offers" ? "active" : ""}
            onClick={() => setTab("offers")}
          >
            <Bell size={19} />
            <span>Offers</span>
            {offers.pending > 0 && (
              <span className="developer-badge">{offers.pending}</span>
            )}
          </button>
          <button
            type="button"
            className={tab === "chat" ? "active" : ""}
            onClick={() => setTab("chat")}
          >
            <MessageSquare size={19} />
            <span>Ask Pilot</span>
          </button>
        </nav>

        <div className="developer-source">
          <ShieldCheck size={18} />
          <div>
            <strong>Connected to Azure</strong>
            <small>Company data and assigned work</small>
          </div>
        </div>

        <div className="developer-profile">
          <div className="developer-avatar">
            <UserRound size={19} />
          </div>
          <div className="developer-profile-copy">
            <strong>{user.name}</strong>
            <small>Developer account</small>
          </div>
        </div>
        <ThemeToggle />
        <button type="button" className="developer-logout" onClick={signOut}>
          <LogOut size={17} />
          Log out
        </button>
      </aside>

      <main className="developer-main" key={tab}>
        <header className="developer-topbar">
          <div>
            <div className="developer-breadcrumb">
              Workspace <span>/</span> {tab === "chat" ? "Ask Pilot" : tab === "offers" ? "Offers" : "My work"}
            </div>
            <h1>{tab === "chat" ? "Ask Pilot" : tab === "offers" ? "Offers" : "My work"}</h1>
            <p>
              {tab === "chat"
                ? "Ask about your project, assigned work, and implementation approaches."
                : `${work?.project ?? "Thermal AI"} - ${work?.sprint ?? "Current sprint"}`}
            </p>
          </div>
          <button
            type="button"
            className="developer-refresh"
            aria-label="Refresh"
            disabled={busy}
            onClick={() => {
              void load();
              void offers.refresh();
            }}
          >
            <RefreshCw size={18} />
          </button>
        </header>

        {tab === "chat" ? (
          <ProjectChat />
        ) : tab === "offers" ? (
          <section className="developer-stories">
            <DeveloperOffers inbox={offers} onAccepted={async () => {
              setSprintId("all");
              setStatus("All");
              setTab("work");
              if (sprintId === "all") await load();
            }} />
          </section>
        ) : (
          <>
            {error && <div className="developer-error">{error}</div>}
            <div className="developer-filters">
              <label>Sprint<select aria-label="Work sprint" value={sprintId} onChange={event => { setSprintId(event.target.value); setStatus("All"); }}>
                <option value="all">All sprints and backlog</option>
                {work?.options?.map(sprint => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
              </select></label>
              <label>Story status<select aria-label="Story status" value={status} onChange={event => setStatus(event.target.value)}>
                <option value="All">All statuses</option>
                {statuses.map(value => <option key={value}>{value}</option>)}
              </select></label>
            </div>
            <section className="developer-summary" aria-label="Work summary">
              <div>
                <BriefcaseBusiness size={19} />
                <strong>{stories.length}</strong>
                <span>User stories</span>
              </div>
              <div>
                <Clock3 size={19} />
                <strong>{hrs(assignedHours)}</strong>
                <span>Assigned hours</span>
              </div>
              <div>
                <Compass size={19} />
                <strong>{completedTasks}/{tasks.length || 0}</strong>
                <span>Tasks completed</span>
              </div>
            </section>

            {!stories.length ? (
              <section className="developer-empty">
                <BookOpen size={28} />
                <h2>No assigned work yet</h2>
                <p>Assigned user stories and offers will appear here.</p>
              </section>
            ) : (
              <section className="developer-stories">
                {stories.map((story) => (
                  <article className="developer-story" key={story.id}>
                    <div className="developer-story-heading">
                      <div>
                        <span className="developer-story-id">#{story.id}</span>
                        <h2>{story.title}</h2>
                      </div>
                      <span className="developer-state">{story.state}</span>
                    </div>
                    <details className="developer-requirements">
                      <summary>Story requirements and acceptance criteria</summary>
                      <Requirements
                        info={{
                          description: story.description,
                          criteria: story.criteria,
                          tasks: story.children,
                        }}
                      />
                    </details>
                    <div className="developer-task-heading">
                      <span>Assigned tasks</span>
                      <span>Hours</span>
                    </div>
                    {story.children.length ? (
                      story.children.map((task) => (
                        <div className="developer-task" key={task.id}>
                          <div>
                            <strong>{task.title}</strong>
                            <small>{task.state}</small>
                          </div>
                          <input
                            aria-label={`Hours for ${task.title}`}
                            type="number"
                            min="0"
                            max="200"
                            step="1"
                            defaultValue={task.hours}
                            onBlur={(event) =>
                              void updateHours(event.currentTarget, task.id, task.hours)
                            }
                          />
                        </div>
                      ))
                    ) : (
                      <p className="developer-muted">No child tasks are assigned.</p>
                    )}
                  </article>
                ))}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

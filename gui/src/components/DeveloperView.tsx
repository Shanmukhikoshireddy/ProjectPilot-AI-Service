"use client";

import {
  Compass,
  ChevronRight,
  Bell,
  BookOpen,
  BriefcaseBusiness,
  Clock3,
  ChevronDown,
  Search,
  CheckCircle2,
  LogOut,
  MessageSquare,
  RefreshCw,
  UserRound,
} from "lucide-react";
import WorkspaceLoading, { Spinner } from "./WorkspaceLoading";
import { useEffect, useState, useRef } from "react";
import { api, hrs } from "../services/api";
import DeveloperOffers, { Requirements, useOffers } from "./DeveloperOffers";
import type { AuthUser } from "./Login";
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
  const [query, setQuery] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const done = (t: Task) =>
    ["closed", "done", "completed"].includes(t.state.toLowerCase());
  const offers = useOffers();

  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const currentSprint = useRef(sprintId);
  async function load() {
    if (currentSprint.current !== sprintId) return;
    const seq = ++sequence.current;
    setLoading(true);
    setError("");
    try {
      const next = await api<Work>(
        "developer/work?sid=" + encodeURIComponent(sprintId),
      );
      if (seq === sequence.current) setWork(next);
    } catch (e) {
      if (seq === sequence.current)
        setError(e instanceof Error ? e.message : "Unable to load your work.");
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }
  function selectSprint(id: string) {
    if (id === sprintId) return;
    currentSprint.current = id;
    sequence.current++;
    setWork(undefined);
    setLoading(true);
    setError("");
    setSprintId(id);
  }
  useEffect(() => {
    const start = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(start);
      sequence.current++;
    };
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

  const stories = (work?.stories ?? []).filter(
    (story) =>
      (status === "All" || story.state === status) &&
      (!openOnly || story.children.some((t) => !done(t))) &&
      [story, ...story.children].some((x) =>
        ("#" + x.id + " " + x.title)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
  );
  const statuses = [
    ...new Set((work?.stories ?? []).map((story) => story.state)),
  ].sort();
  const tasks = stories.flatMap((story) => story.children);
  const assignedHours = tasks.reduce((sum, task) => sum + (task.hours || 0), 0);
  const completedTasks = tasks.filter(done).length;
  const percent = tasks.length
    ? Math.round((100 * completedTasks) / tasks.length)
    : 0;
  const clear = () => {
    setQuery("");
    setOpenOnly(false);
    setStatus("All");
  };

  return (
    <div className="developer-layout">
      <aside className="developer-sidebar">
        <div className="brand">
          <span>
            <Compass size={26} />
          </span>
          ProjectPilot <em>AI</em>
        </div>
        <small>WORKSPACE</small>
        <nav className="developer-nav" aria-label="Developer workspace">
          <button
            type="button"
            aria-label="My work"
            className={tab === "work" ? "active" : ""}
            onClick={() => {
              if (tab !== "work" && !loading) void load();
              setTab("work");
            }}
          >
            <BriefcaseBusiness size={19} />
            <span>My work</span>
          </button>
          <button
            type="button"
            aria-label="Offers"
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
            aria-label="Ask Pilot"
            className={tab === "chat" ? "active" : ""}
            onClick={() => setTab("chat")}
          >
            <MessageSquare size={19} />
            <span>Ask Pilot</span>
          </button>
        </nav>

        <div className="developer-profile">
          <div className="developer-avatar">
            <UserRound size={19} />
          </div>
          <div className="developer-profile-copy">
            <strong>{user.name}</strong>
            <small>Developer account</small>
          </div>
        </div>
        <button
          type="button"
          aria-label="Log out"
          className="developer-logout"
          onClick={signOut}
        >
          <LogOut size={17} />
          Log out
        </button>
      </aside>

      <main className="developer-main" key={tab}>
        <header>
          <div className="flex">
            Workspace <ChevronRight />
            <strong>
              {tab === "work"
                ? "My work"
                : tab === "chat"
                  ? "Ask Pilot"
                  : "Offers"}
            </strong>
          </div>
          <div className="workspace-header-actions">
            <ThemeToggle />
            <button
              type="button"
              className="developer-refresh"
              aria-label="Refresh"
              disabled={busy || (tab === "work" && loading)}
              onClick={() => {
                void load();
                void offers.refresh();
              }}
            >
              <RefreshCw size={18} />
            </button>
          </div>
        </header>
        <div className="content">
          <div className="devIntro">
            <h1>
              {tab === "chat"
                ? "Ask Pilot"
                : tab === "offers"
                  ? "Offers"
                  : "Welcome, " + user.name.split(" ")[0]}
            </h1>
            <p>
              {tab === "chat"
                ? "Ask about your project, assigned work, and implementation approaches."
                : tab === "offers"
                  ? "All sprints · Review your offers"
                  : [
                      work?.project,
                      sprintId === "all"
                        ? "All sprints and backlog"
                        : work?.sprint,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
            </p>
          </div>

          {tab === "chat" ? (
            <ProjectChat />
          ) : tab === "offers" ? (
            <section className="developer-stories">
              <DeveloperOffers
                inbox={offers}
                onAccepted={async () => {
                  selectSprint("all");
                  clear();
                  setTab("work");
                  if (sprintId === "all") await load();
                }}
              />
            </section>
          ) : (
            <>
              {error && (
                <div role="alert" className="developer-error">
                  {error} <button onClick={() => void load()}>Retry</button>
                </div>
              )}
              {!work ? (
                loading ? (
                  <WorkspaceLoading label="Loading your stories and tasks…" />
                ) : null
              ) : (
                <>
                  {(loading || busy) && (
                    <div className="ppRefresh" role="status">
                      <Spinner />
                      {busy ? "Saving hours…" : "Refreshing work…"}
                    </div>
                  )}
                  {offers.pending > 0 && (
                    <button
                      className="reviewOffers"
                      onClick={() => setTab("offers")}
                    >
                      <Bell size={16} />
                      Review pending offers ({offers.pending}) →
                    </button>
                  )}
                  <div className="developer-filters">
                    <label>
                      Find work
                      <div className="taskSearch">
                        <Search size={16} />
                        <input
                          type="search"
                          value={query}
                          placeholder="Story, task or ID"
                          onChange={(e) => setQuery(e.target.value)}
                        />
                      </div>
                    </label>
                    <label>
                      Sprint
                      <select
                        disabled={busy}
                        aria-label="Work sprint"
                        value={sprintId}
                        onChange={(event) => {
                          selectSprint(event.target.value);
                          setStatus("All");
                        }}
                      >
                        <option value="all">All sprints and backlog</option>
                        {work?.options?.map((sprint) => (
                          <option key={sprint.id} value={sprint.id}>
                            {sprint.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Story status
                      <select
                        aria-label="Story status"
                        value={status}
                        onChange={(event) => setStatus(event.target.value)}
                      >
                        <option value="All">All statuses</option>
                        {statuses.map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <section
                    className="developer-summary"
                    aria-label="Work summary"
                  >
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
                      <CheckCircle2 size={19} />
                      <strong>
                        {completedTasks}/{tasks.length || 0}
                      </strong>
                      <span>Tasks completed</span>
                      <b
                        className="taskRing"
                        style={{
                          background:
                            "conic-gradient(var(--accent) " +
                            percent +
                            "%,var(--line) 0)",
                        }}
                      >
                        <i>{tasks.length ? percent + "%" : "—"}</i>
                      </b>
                    </div>
                  </section>

                  <div className="taskBar">
                    <h2>My stories</h2>
                    <button
                      aria-pressed={openOnly}
                      onClick={() => setOpenOnly(!openOnly)}
                    >
                      With open tasks
                    </button>
                    {(query || openOnly || status !== "All") && (
                      <button onClick={clear}>Clear filters</button>
                    )}
                  </div>
                  {!stories.length ? (
                    <section className="developer-empty">
                      <BookOpen size={28} />
                      <h2>No matching stories</h2>
                      <p>Try a different sprint or clear your filters.</p>
                    </section>
                  ) : (
                    <section className="developer-stories storyList">
                      {stories.map((story) => (
                        <details className="developer-story" key={story.id}>
                          <summary className="developer-story-heading">
                            <div>
                              <span className="developer-story-id">
                                #{story.id}
                              </span>
                              <h2>{story.title}</h2>
                            </div>
                            <span className="taskCount">
                              {story.children.length
                                ? `${story.children.filter(done).length}/${story.children.length} tasks done`
                                : "No tasks"}
                            </span>
                            <span
                              className="developer-state"
                              data-status={story.state.toLowerCase()}
                            >
                              {story.state}
                            </span>
                            <ChevronDown size={18} />
                          </summary>
                          <details className="developer-requirements">
                            <summary>
                              Story requirements and acceptance criteria
                            </summary>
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
                            story.children
                              .filter((t) => !openOnly || !done(t))
                              .map((task) => (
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
                                      void updateHours(
                                        event.currentTarget,
                                        task.id,
                                        task.hours,
                                      )
                                    }
                                  />
                                </div>
                              ))
                          ) : (
                            <p className="developer-muted">
                              No child tasks are assigned.
                            </p>
                          )}
                        </details>
                      ))}
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

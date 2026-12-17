"use client";
import { useEffect, useState } from "react";
import {
  Bell,
  BriefcaseBusiness,
  Compass,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Clock3,
  ListChecks,
  BookOpen,
  ArrowRight,
} from "lucide-react";
import { api, hrs } from "../services/api";
import type { AuthUser } from "./Login";
import DeveloperOffers, { useOffers, Requirements } from "./DeveloperOffers";
import "./developer-workspace.css";

type Story = {
  id: string;
  title: string;
  state: string;
  kind: string;
  description: string;
  criteria: string;
  assigned_hours: number;
  children: { id: string; title: string; state: string; hours: number }[];
};
type Work = { stories: Story[]; project: string; sprint: string };
export default function DeveloperView({ user }: { user: AuthUser }) {
  const inbox = useOffers();
  const [offers, show] = useState(false);
  const [work, setWork] = useState<Work>();
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(true);
  async function load() {
    setBusy(true);
    fail("");
    try {
      setWork(await api<Work>("developer/work"));
    } catch (e) {
      fail(e instanceof Error ? e.message : "Unable to refresh work.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    const sync = () => show(location.hash === "#offers");
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function go(next: boolean) {
    show(next);
    location.hash = next ? "offers" : "work";
    window.scrollTo(0, 0);
    void inbox.refresh();
  }
  async function update(id: string, input: HTMLInputElement, old: number) {
    if (!input.value || !input.checkValidity()) {
      input.value = String(old);
      fail("Enter an estimate between 0 and 200 hours.");
      return;
    }
    if (Number(input.value) === old) return;
    input.disabled = true;
    try {
      await api("developer/tasks/" + id + "/hours", {
        hours: Number(input.value),
      });
      await load();
    } catch (e) {
      input.value = String(old);
      fail(e instanceof Error ? e.message : "Could not save hours.");
    } finally {
      input.disabled = false;
    }
  }
  const stories = work?.stories ?? [];
  return (
    <div className="ppdev">
      <div className="rail">
        <div className="logo">
          <Compass />
          ProjectPilot <small>AI</small>
        </div>
        <div className="eyebrow">Developer workspace</div>
        <div
          className="tabs"
          role="navigation"
          aria-label="Developer workspace"
        >
          <button
            aria-current={!offers ? "page" : undefined}
            onClick={() => go(false)}
          >
            <BriefcaseBusiness /> My work
          </button>
          <button
            aria-current={offers ? "page" : undefined}
            onClick={() => go(true)}
          >
            <Bell /> Offers {!!inbox.pending && <b>{inbox.pending}</b>}
          </button>
        </div>
        <div className="profile">
          <div className="line">
            <ShieldCheck /> Azure · Read only
          </div>
          <strong>{user.name}</strong>
          <small>{user.email}</small>
        </div>
        <button
          className="exit"
          onClick={async () => {
            await api("auth/logout", {});
            location.hash = "";
            location.reload();
          }}
        >
          <LogOut /> Log out
        </button>
      </div>
      <div role="main" className="desk">
        <div className="bar">
          <div>
            <div className="eyebrow">
              {work?.project || "Developer workspace"} ·{" "}
              {offers ? "All sprints" : work?.sprint || "Current sprint"}
            </div>
            <h1>{offers ? "My offers" : "My work"}</h1>
          </div>
          <button
            onClick={() => {
              void inbox.refresh();
              if (!offers) void load();
            }}
            disabled={!offers && busy}
          >
            <RefreshCw /> Refresh
          </button>
        </div>
        {inbox.error && <p role="alert">{inbox.error}</p>}
        {offers ? (
          <DeveloperOffers inbox={inbox} />
        ) : (
          <>
            {!!inbox.pending && (
              <div className="banner" role="status">
                <Bell />
                <strong>
                  {inbox.pending}{" "}
                  {inbox.pending === 1 ? "offer needs" : "offers need"} your
                  response
                </strong>
                <button onClick={() => go(true)}>
                  View offers <ArrowRight />
                </button>
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            {work && (
              <div className="metrics">
                <div>
                  <BookOpen />
                  <span>Assigned stories</span>
                  <strong>{stories.length}</strong>
                </div>
                <div>
                  <Clock3 />
                  <span>Task hours</span>
                  <strong>
                    {hrs(stories.reduce((n, s) => n + s.assigned_hours, 0))}
                  </strong>
                </div>
                <div>
                  <ListChecks />
                  <span>Assigned tasks</span>
                  <strong>
                    {stories.reduce((n, s) => n + s.children.length, 0)}
                  </strong>
                </div>
              </div>
            )}
            <h2>Assigned work</h2>
            {busy && !work && <p>Loading your work…</p>}
            {work && !stories.length && (
              <p className="sheet">No work assigned in this sprint.</p>
            )}
            {stories.map((s) => (
              <div className="sheet" key={s.id}>
                <div className="bar">
                  <div className="eyebrow">
                    {s.kind} #{s.id} · {s.state}
                  </div>
                  <b className="pill">{hrs(s.assigned_hours)} assigned</b>
                </div>
                <h2>{s.title}</h2>
                <details>
                  <summary>Story details and acceptance criteria</summary>
                  <Requirements info={s} />
                </details>
                {!!s.children.length && <h3>Your tasks</h3>}
                {s.children.map((c) => (
                  <div className="task" key={c.id}>
                    <div>
                      <small>
                        #{c.id} · {c.state}
                      </small>
                      <strong>{c.title}</strong>
                    </div>
                    <label>
                      Hours
                      <input
                        type="number"
                        min="0"
                        max="200"
                        step="any"
                        key={c.hours}
                        defaultValue={c.hours}
                        onBlur={(e) =>
                          void update(c.id, e.currentTarget, c.hours)
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

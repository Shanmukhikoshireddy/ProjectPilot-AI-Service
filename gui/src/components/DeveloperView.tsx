"use client";
import { useEffect, useState } from "react";
import { BriefcaseBusiness, Compass, LogOut, MessageSquare, RefreshCw, ShieldCheck, UserRound } from "lucide-react";
import { api, hrs } from "../services/api";
import { AuthUser } from "./Login";
import ProjectChat from "./ProjectChat";

type Child = { id: string; title: string; state: string; ownerName?: string; hours: number };
type Story = { id: string; title: string; state: string; children: Child[]; assigned_hours: number };

export default function DeveloperView({ user }: { user: AuthUser }) {
  const [stories, setStories] = useState<Story[]>([]), [tab, setTab] = useState<"work" | "chat">("work"), [error, setError] = useState(""), [loading, setLoading] = useState(false);
  async function load() { setLoading(true); setError(""); try { setStories((await api<{ stories: Story[] }>("developer/work")).stories); } catch (e) { setError(e instanceof Error ? e.message : "Unable to load assigned work"); } finally { setLoading(false); } }
  useEffect(() => { void load(); }, []);
  async function update(id: string, value: string) { await api(`developer/tasks/${id}/hours`, { hours: Number(value) }); await load(); }
  async function signOut() { await api("auth/logout", {}); location.reload(); }
  const total = stories.reduce((sum, story) => sum + story.assigned_hours, 0);
  return <div className="developer-layout">
    <aside className="developer-sidebar">
      <div className="brand"><span><Compass size={24} /></span>ProjectPilot <em>AI</em></div>
      <small>DEVELOPER WORKSPACE</small>
      <nav>
        <button className={tab === "work" ? "active" : ""} onClick={() => setTab("work")}><BriefcaseBusiness /><span>My work</span></button>
        <button className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")}><MessageSquare /><span>Ask Pilot</span></button>
      </nav>
      <div className="developer-source"><ShieldCheck /> Azure · read only<small>Assigned work is shown from the selected project</small></div>
      <footer className="developer-profile">
        <div className="profile-heading"><div className="profile-avatar"><UserRound /></div><strong>{user.name || user.email}<small>Developer account</small></strong></div>
        <small className="profile-email">{user.email}</small>
        <button className="logout-button" onClick={() => void signOut()}><LogOut /> Log out</button>
      </footer>
    </aside>
    <main className="developer-main">
      {tab === "chat" ? <><header className="developer-topbar"><div><div className="breadcrumb">Workspace <span>›</span> Ask Pilot</div><h1>Ask Pilot</h1><p>Private project assistant for your work and project knowledge</p></div></header><ProjectChat /></> : <><header className="developer-topbar"><div><div className="breadcrumb">Workspace <span>›</span> My work</div><h1>My assigned work</h1><p>Thermal AI · Your user stories and assigned tasks</p></div><button className="refresh-button" onClick={() => void load()} disabled={loading}><RefreshCw /> Refresh</button></header>
      <section className="developer-summary"><div><small>ASSIGNED STORIES</small><strong>{stories.length}</strong></div><div><small>COMMITTED HOURS</small><strong>{hrs(total)}</strong></div><div><small>EDITABLE TASK HOURS</small><strong>{stories.reduce((sum, story) => sum + story.children.length, 0)}</strong></div></section>
      {error && <div className="pad rose">{error}</div>}
      {!stories.length && !error && <section className="panel pad">No assigned user stories or tasks yet.</section>}
      <div className="developer-stories">{stories.map(story => <article className="panel developer-story" key={story.id}>
        <div className="story-heading"><div><small>USER STORY · #{story.id} · {story.state}</small><h2>{story.title}</h2></div><strong>{hrs(story.assigned_hours)} assigned</strong></div>
        <div className="task-list"><div className="task-label">CHILD TASKS</div>{story.children.length ? story.children.map(task => <div className="task-row" key={task.id}><div><strong>#{task.id}</strong> {task.title}<small>{task.state}</small></div><label>Hours<input type="number" min="0" max="200" step="1" defaultValue={task.hours} onBlur={e => void update(task.id, e.target.value)} /></label></div>) : <p className="muted">No child tasks assigned to you under this story.</p>}</div>
      </article>)}</div></>}
    </main>
  </div>;
}

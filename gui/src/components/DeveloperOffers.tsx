"use client";

import WorkspaceLoading from "./WorkspaceLoading";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Check, Clock3, Layers } from "lucide-react";
import { api, hrs } from "../services/api";

type Info = {
  project?: string;
  sprint?: string;
  manager?: string;
  description?: string;
  criteria?: string;
  tasks?: { id: string; state: string; title: string }[];
};

type Entry = {
  details?: Info;
  changed?: boolean;
  at: string;
  sid: string;
  ref: string;
  key: string;
  status: string;
  title?: string;
  note?: string;
  stream?: string;
  deadline?: string;
  effort?: number;
  expires?: string;
  messages?: Array<{ action: string; text: string }>;
};

export function useOffers() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++generation.current;
    try {
      const next = await api<Entry[]>("developer/offers");
      if (seq === generation.current) {
        setRows(next);
        setError("");
      }
    } catch (e) {
      if (seq === generation.current) {
        setError(e instanceof Error ? e.message : "Unable to refresh offers.");
      }
    } finally {
      if (seq === generation.current) setLoaded(true);
    }
  }, []);
  useEffect(() => {
    const start=window.setTimeout(()=>void refresh(),0);
    const poll = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(poll);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return { rows, error, loaded, refresh, pending: rows.filter((o) => o.status === "Pending").length };
}

export function Requirements({ info }: { info: Info }) {
  const criteria = (info.criteria || "").trim();
  const items = criteria
    .split(/(?:^|\s+)(?:\d{1,2}[.)]|[•])\s+/)
    .filter(Boolean);
  return (
    <div className="requirements">
      <h3>Description</h3>
      <p>{info.description || "No description recorded."}</p>
      <h3>Acceptance criteria</h3>
      {items.length > 1 ? <ol>{items.map((item, i) => <li key={i}>{item}</li>)}</ol> : <p>{criteria || "No criteria recorded."}</p>}
      {!!info.tasks?.length && <><h3>Related tasks</h3>{info.tasks.map((task) => <p key={task.id}>#{task.id} - {task.title} - {task.state}</p>)}</>}
    </div>
  );
}

const date = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function OfferCard({ o, refresh, onAccepted }: { o: Entry; refresh: () => Promise<void>; onAccepted?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const waiting = ["Pending", "Clarification"].includes(o.status);
  async function send(action: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const path = encodeURIComponent(o.sid) + "/" + encodeURIComponent(o.ref);
      await api("local-response/" + path, { action, message: text.trim() });
      setText("");
      await refresh();
      if (action === "Accept") await onAccepted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh and retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="sheet offer-card">
      <div className="bar"><div className="eyebrow">User story #{o.key} - Offered {date(o.at)}</div><b className="pill" data-status={o.status}>{o.status}</b></div>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Processing your response and checking Azure. Please wait…</p>}
      <h2>{o.title || `User story #${o.key}`}</h2>
      <small>{[o.details?.project, o.details?.sprint, o.details?.manager && `Offered by ${o.details.manager}`].filter(Boolean).join(" - ")}</small>
      <div className="facts">
        <div><Layers /> Responsibility<strong>{o.stream || "Development"}</strong></div>
        <div><Clock3 /> Estimated effort<strong>{hrs(o.effort ?? null)}</strong></div>
        <div><CalendarDays /> Work due<strong>{o.deadline && date(o.deadline + "T12:00:00")}</strong></div>
      </div>
      {o.note && <div className="note"><strong>Manager's note</strong><p>{o.note}</p></div>}
      {o.changed && <p role="alert">The Azure story changed since this offer. Confirm scope with the manager before accepting.</p>}
      {o.details ? <Requirements info={o.details} /> : <p role="alert">Story details are not available yet. Refresh the offers list.</p>}
      {!!o.messages?.length && <><h3>Conversation</h3>{o.messages.map((message, i) => <p className="note" key={i}><b>{message.action}</b> {message.text}</p>)}</>}
      {waiting && <div className="decision">
        <h3>Your response</h3>
        {o.expires && <p>Respond by {new Date(o.expires).toLocaleString()} or the work deadline, whichever comes first.</p>}
        {o.status === "Clarification" && <p>Waiting for the manager's reply.</p>}
        <label>Message<textarea placeholder="Required to decline or ask a question" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="line">
          {o.status === "Pending" && <><button className="solid" disabled={busy || !!o.changed} onClick={() => void send("Accept")}><Check /> Accept offer</button><button disabled={busy || !text.trim()} onClick={() => void send("Ask")}>Ask for clarification</button></>}
          <button className="danger" disabled={busy || !text.trim()} onClick={() => void send("Decline")}>Decline</button>
        </div>
      </div>}
    </article>
  );
}

export default function DeveloperOffers({ inbox, onAccepted }: { inbox: ReturnType<typeof useOffers>; onAccepted?: () => Promise<void> }) {
  const [filter, setFilter] = useState("All");
  if(!inbox.loaded) return <WorkspaceLoading label="Loading offers…" />;
  const shown = inbox.rows.filter((o) => filter === "All" || o.status === filter);
  return <>
    <div className="bar"><p role="status">{inbox.pending} awaiting your response</p><select aria-label="Filter offers" value={filter} onChange={(e) => setFilter(e.target.value)}>{["All", "Pending", "Clarification", "Accepted", "Declined", "Completed", "Cancelled", "Expired"].map((item) => <option key={item}>{item === "All" ? "All offers" : item}</option>)}</select></div>
    {inbox.error && <p role="alert">{inbox.error}</p>}
    {!shown.length && !inbox.error ? <p className="sheet">No offers in this view.</p> : shown.map((offer) => <OfferCard key={offer.ref + offer.status} o={offer} refresh={inbox.refresh} onAccepted={onAccepted} />)}
  </>;
}

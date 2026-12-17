"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { LockKeyhole, Clock3, CalendarDays, Layers, Check } from "lucide-react";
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
      if (seq === generation.current)
        setError(e instanceof Error ? e.message : "Refresh offers.");
    } finally {
      if (seq === generation.current) setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const poll = () => {
      if (!document.hidden) void refresh();
    };
    const interval = window.setInterval(poll, 30000);
    window.addEventListener("focus", poll);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", poll);
    };
  }, [refresh]);
  return {
    rows,
    error,
    loaded,
    refresh,
    pending: rows.filter((o) => o.status === "Pending").length,
  };
}

export function Requirements({ info }: { info: Info }) {
  const items = (info.criteria || "")
    .trim()
    .split(/(?:^|\s+)(?:\d{1,2}[.)]|[•])\s+/)
    .filter(Boolean);
  return (
    <div className="requirements">
      <h3>Description</h3>
      <p>{info.description || "No description recorded."}</p>
      <h3>Acceptance criteria</h3>
      {items.length > 1 ? (
        <ol>
          {items.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ol>
      ) : (
        <p>{info.criteria || "No criteria recorded."}</p>
      )}
      {!!info.tasks?.length && (
        <>
          <h3>Related tasks</h3>
          {info.tasks.map((t) => (
            <p key={t.id}>
              #{t.id} · {t.title} · {t.state}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
const date = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
function OfferCard({ o, refresh }: { o: Entry; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  async function send(action: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const path = encodeURIComponent(o.sid) + "/" + encodeURIComponent(o.ref);
      if (action === "Open")
        await api("developer/offers/" + path + "/open", { code: text.trim() });
      else
        await api("local-response/" + path, { action, message: text.trim() });
      setText("");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh and retry.");
    } finally {
      setBusy(false);
    }
  }
  const waiting = ["Pending", "Clarification"].includes(o.status);
  return (
    <div className="sheet">
      <div className="bar">
        <div className="eyebrow">
          User story #{o.key} · Offered {date(o.at)}
        </div>
        <b className="pill" data-status={o.status}>
          {o.status}
        </b>
      </div>
      {error && <p role="alert">{error}</p>}
      {!o.title ? (
        <div className="locked">
          <LockKeyhole />
          <div>
            <h2>Review your private offer</h2>
            <p>
              Use the code in the email for story #{o.key} to see the
              requirements, hours and deadline.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send("Open");
              }}
            >
              <label>
                Private offer code
                <input
                  type="password"
                  autoComplete="off"
                  required
                  value={text}
                  placeholder="Paste your code"
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <button className="solid" disabled={busy || !text.trim()}>
                {busy ? "Opening…" : "Open offer"}
              </button>
            </form>
            <small>
              Missing the email? Ask your manager to send a new code.
            </small>
          </div>
        </div>
      ) : (
        <>
          <h2>{o.title}</h2>
          <small>
            {[
              o.details?.project,
              o.details?.sprint,
              o.details?.manager && "Offered by " + o.details.manager,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
          <div className="facts">
            <div>
              <Layers /> Responsibility<strong>{o.stream}</strong>
            </div>
            <div>
              <Clock3 /> Estimated effort
              <strong>{hrs(o.effort ?? null)}</strong>
            </div>
            <div>
              <CalendarDays /> Work due
              <strong>{o.deadline && date(o.deadline + "T12:00:00")}</strong>
            </div>
          </div>
          {o.note && (
            <div className="note">
              <strong>Manager’s note</strong>
              <p>{o.note}</p>
            </div>
          )}
          {o.changed && (
            <p role="alert">
              The Azure story has changed since this offer. Confirm scope with
              the manager before accepting.
            </p>
          )}
          {o.details ? (
            <Requirements info={o.details} />
          ) : (
            <p role="alert">
              Story details unavailable. Sign out and reopen with your code to
              retry, or ask the manager for details.
            </p>
          )}
          {!!o.messages?.length && <h3>Conversation</h3>}
          {o.messages?.map((m, i) => (
            <p className="note" key={i}>
              <b>{m.action}</b> {m.text}
            </p>
          ))}
          {waiting && (
            <div className="decision">
              <h3>Your response</h3>
              {o.expires && (
                <p>
                  Respond by {new Date(o.expires).toLocaleString()} (local time)
                  or the work deadline, whichever comes first.
                </p>
              )}
              {o.status === "Clarification" && (
                <p>Waiting for the manager’s reply.</p>
              )}
              <label>
                Message
                <textarea
                  placeholder="Required to decline or ask a question"
                  maxLength={500}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <div className="line">
                {o.status === "Pending" && (
                  <>
                    <button
                      className="solid"
                      disabled={busy || o.changed}
                      onClick={() => void send("Accept")}
                    >
                      <Check /> Accept offer
                    </button>
                    <button
                      disabled={busy || !text.trim()}
                      onClick={() => void send("Ask")}
                    >
                      Ask for clarification
                    </button>
                  </>
                )}
                <button
                  className="danger"
                  disabled={busy || !text.trim()}
                  onClick={() => void send("Decline")}
                >
                  Decline
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function DeveloperOffers({
  inbox,
}: {
  inbox: ReturnType<typeof useOffers>;
}) {
  const [filter, setFilter] = useState("All");
  const shown = inbox.rows.filter(
    (o) => filter === "All" || o.status === filter,
  );
  return (
    <>
      <div className="bar">
        <p role="status">{inbox.pending} awaiting your response</p>
        <select
          aria-label="Filter offers"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {[
            "All",
            "Pending",
            "Clarification",
            "Accepted",
            "Declined",
            "Completed",
            "Cancelled",
            "Expired",
          ].map((f) => (
            <option key={f} value={f}>
              {f === "All" ? "All offers" : f}
            </option>
          ))}
        </select>
      </div>
      {!inbox.loaded ? (
        <p>Loading offers…</p>
      ) : (
        !shown.length &&
        !inbox.error && <p className="sheet">No offers in this view.</p>
      )}
      {shown.map((o) => (
        <OfferCard
          key={o.ref + o.status + !!o.title}
          o={o}
          refresh={inbox.refresh}
        />
      ))}
    </>
  );
}

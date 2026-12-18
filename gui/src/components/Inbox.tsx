import React, { useEffect, useRef, useState } from "react";
import { Board, api, hrs } from "../services/api";
export default function Inbox({
  b,
  run,
  refresh,
  busy,
}: {
  b: Board;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [person, setPerson] = useState("");
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    const update = () => {
      if (!document.hidden && !["TEXTAREA", "INPUT"].includes(document.activeElement?.tagName || "")) {
        void refreshRef.current().catch(() => {});
      }
    };
    const timer = window.setInterval(update, 30000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);
  const history = [...(b.history || [])].reverse();
  const people = new Map(history.map((o) => [o.recipient, o.name]));
  const rows = history.filter((o) => !person || o.recipient === person);
  return (
    <>
      <article className="panel pad stack">
        <h3>Offers and commitments</h3>
        <label>
          Developer
          <select value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Manager · All offers</option>
            {[...people].map(([id, name]) => (
              <option key={id} value={id}>
                My workspace · {name}
              </option>
            ))}
          </select>
        </label>
        <small>
          Track offers, developer replies and accepted work. Updates refresh automatically.
        </small>
        <strong role="status">
          {
            rows.filter((o) =>
              person ? o.status === "Pending" : o.status === "Clarification",
            ).length
          }{" "}
          awaiting your response
        </strong>
        <button disabled={busy} onClick={() => run(refresh)}>
          Refresh inbox
        </button>
      </article>
      {!rows.length && (
        <article className="panel pad">No offers in this sprint.</article>
      )}
      {rows.map((o) => {
        const actions = o.status === "Clarification"
            ? ["Reply", "Cancel"]
            : o.status === "Pending"
              ? ["Cancel"]
              : o.status === "Accepted"
                ? ["Complete"]
                : [];
        return (
          <article key={o.ref + person + o.status} className="panel pad stack manager-offer-card">
            <div className="between">
              <strong>
                {o.name} · {o.stream}
              </strong>
              <span className="offer-status" data-status={o.status}>{o.status}</span>
            </div>
            <h3>
              #{o.key} · {o.title}
            </h3>
            <div className="offer-meta"><span><small>Estimated effort</small><strong>{hrs(o.effort)}</strong></span><span><small>Due date</small><strong>{o.deadline}</strong></span>{o.basis && <span><small>Basis</small>{o.basis}</span>}{!!o.matched?.length && <span>{o.matched.join(", ")}</span>}</div>
            <small>
              Offered {new Date(o.at).toLocaleString()}{" "}
              {["Pending", "Clarification"].includes(o.status || "") &&
                o.expires &&
                " · Respond by " +
                  new Date(o.expires).toLocaleString() +
                  " or the work deadline, whichever comes first."}
            </small>
            {o.note && <div className="offer-note"><small>Manager note</small>{o.note}</div>}
            {o.messages?.map((m, i) => (
              <div key={i}>
                {new Date(m.at).toLocaleString()} · {m.action} {m.text}
              </div>
            ))}
            {actions.length > 0 && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  const action = (
                    (e.nativeEvent as SubmitEvent)
                      .submitter as HTMLButtonElement
                  )?.value;
                  if (!action) return;
                  void run(async () => {
                    await api("local-response/" + b.s.id + "/" + o.ref, {
                      action,
                      message: data.get("message") || "",
                      code: data.get("code") || "",
                    });
                    await refresh();
                  });
                }}
              >
                <label>
                  Message · required for clarification, reply or decline
                  <textarea name="message" maxLength={500} />
                </label>
                <div className="actions">
                  {actions.map((a) => (
                    <button
                      key={a}
                      disabled={busy}
                      value={a}
                      className={
                        a === "Accept" || a === "Reply" ? "primary" : ""
                      }
                    >
                      {a === "Ask"
                        ? "Request clarification"
                        : a === "Complete"
                          ? "Mark complete and release hours"
                          : a === "Cancel"
                            ? "Cancel offer"
                            : a}
                    </button>
                  ))}
                </div>
              </form>
            )}
          </article>
        );
      })}
    </>
  );
}

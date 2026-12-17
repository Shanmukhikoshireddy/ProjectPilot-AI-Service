import React, { useState } from "react";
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
  const history = [...(b.history || [])].reverse();
  const people = new Map(history.map((o) => [o.recipient, o.name]));
  const rows = history.filter((o) => !person || o.recipient === person);
  return (
    <>
      <article className="panel pad stack">
        <h3>Offers and commitments</h3>
        <label>
          Local workspace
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
          Shared local demo. Refresh to see replies. Only share this screen with
          trusted participants. Azure stays unchanged.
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
        const actions = person
          ? o.status === "Pending"
            ? ["Accept", "Ask", "Decline"]
            : o.status === "Clarification"
              ? ["Decline"]
              : []
          : o.status === "Clarification"
            ? ["Reply", "Cancel"]
            : o.status === "Pending"
              ? ["Cancel"]
              : o.status === "Accepted"
                ? ["Complete"]
                : [];
        return (
          <article key={o.ref + person + o.status} className="panel pad stack">
            <div className="between">
              <strong>
                {o.name} · {o.stream}
              </strong>
              <span className="tag green">{o.status}</span>
            </div>
            <h3>
              #{o.key} · {o.title}
            </h3>
            <div>
              {hrs(o.effort)} · Due {o.deadline} · {o.basis} ·{" "}
              {o.matched?.join(", ")}
            </div>
            <small>
              Offered {new Date(o.at).toLocaleString()}{" "}
              {["Pending", "Clarification"].includes(o.status || "") &&
                o.expires &&
                " · Respond by " +
                  new Date(o.expires).toLocaleString() +
                  " or the work deadline, whichever comes first."}
            </small>
            <div>{o.note}</div>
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
                {person && (
                  <label>
                    Private response code
                    <input
                      required
                      name="code"
                      type="password"
                      autoComplete="off"
                    />
                  </label>
                )}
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

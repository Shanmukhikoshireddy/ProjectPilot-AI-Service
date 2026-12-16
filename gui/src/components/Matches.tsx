import React from "react";
import { Send, Sparkles } from "lucide-react";
import { Pick, Result, hrs, Board } from "../services/api";
export function Avatar({ name }: { name: string }) {
  return (
    <span
      className={
        "avatar " + ["purple", "green", "amber", "blue"][name.charCodeAt(0) % 4]
      }
    >
      {name
        .split(" ")
        .map((n) => n[0])
        .join("")}
    </span>
  );
}
export default function Matches({
  r,
  b,
  offer,
  disabled,
}: {
  r: Result;
  b: Board;
  offer: (p: Pick) => void;
  disabled: boolean;
}) {
  if (r.groups) {
    const all = [...r.picks, ...r.others];
    const technical = all.filter((d) => d.stream);
    const ready = technical.filter((d) => !d.reasons.length);
    return (
      <section className="stack pop" aria-label="Experience comparison">
        <article className="panel pad">
          <h3>{r.summary}</h3>
          <p>
            {r.assigned
              ? "Already assigned. Use these matches for support or review."
              : "Review candidates with the team before assignment."}
          </p>
          <strong>
            {technical.length} experience matches · {ready.length} pass planning
            checks
          </strong>
          {!!r.contacts?.length && (
            <p>Requirements contact · {r.contacts.join(", ")}</p>
          )}
          <p>
            {r.skills.join(" · ") ||
              "Confirm functional requirements with the team."}
          </p>
          {r.notes?.map((n) => (
            <p key={n}>{n}</p>
          ))}
          {technical.some((d) => d.reasons.includes("Confirm effort")) && (
            <p>Enter confirmed hours above and run again to check capacity.</p>
          )}
          {technical.some((d) => d.net == null) && (
            <p>
              Confirm commitments in Team workload. Unknown capacity stays
              unconfirmed.
            </p>
          )}
          <small>
            Technical fit is a provisional score out of 100. Up to three matches
            per workstream. Hours apply to the full effort entered above. A past
            assignment alone does not prove proficiency.
          </small>
        </article>
        {Object.entries(r.groups).map(([stream, rows]) => (
          <section key={stream}>
            <h3>
              {stream} · {rows.length} {r.technologies?.[stream] || ""}
            </h3>
            {!rows.length && (
              <p>No matching work recorded for this workstream.</p>
            )}
            <div className="cards">
              {rows.map((d) => (
                <article key={d.id} className="panel pad">
                  <strong>{d.name}</strong>
                  <small>
                    {d.profile?.role || d.role} · {d.profile?.tracks.join(", ")}
                  </small>
                  <strong>Technical fit · {d.score}/100</strong>
                  <p>{d.matched?.join(" · ") || "Similar description only"}</p>
                  <strong>
                    {d.net == null
                      ? "Availability unknown"
                      : hrs(d.net) + " free"}
                  </strong>
                  {d.balance != null && (
                    <span> · {hrs(d.balance)} after work</span>
                  )}
                  <p>
                    {d.reasons.join(" · ") ||
                      "Planning checks passed. Review with manager."}
                  </p>
                  <details>
                    <summary>Review evidence</summary>
                    {(d.examples || [d.evidence]).map((e, i) => (
                      <div key={i}>
                        <small>
                          {e.source} · {e.date}
                        </small>
                        <p style={{ overflowWrap: "anywhere" }}>{e.text}</p>
                      </div>
                    ))}
                    {!!d.gaps.length && (
                      <p>Check coverage of {d.gaps.join(", ")}</p>
                    )}
                  </details>
                </article>
              ))}
            </div>
            <details className="panel pad">
              <summary>Review exclusions · {stream}</summary>
              {r.exclusions?.[stream]?.map((p, i) => (
                <p key={i}>
                  {p.name} · {p.reason}
                </p>
              ))}
            </details>
          </section>
        ))}
        <details className="panel pad">
          <summary>All team members · {all.length}</summary>
          {all.map((d) => (
            <p key={d.id}>
              {d.name} · {d.stream || "No confirmed match"} ·{" "}
              {d.reasons.join(", ") || "Planning checks passed"}
            </p>
          ))}
        </details>
      </section>
    );
  }
  function card(d: Pick, i: number, top: boolean) {
    return (
      <article key={d.id} className="panel pad pop">
        <div className="flex">
          <Avatar name={d.name} />
          <div className="grow">
            <strong>
              {top && !d.reasons.length && "#" + (i + 1) + " · "}
              {d.name}
            </strong>
            <small>{d.role}</small>
          </div>
          <span className={"tag " + (d.learner ? "purple" : "green")}>
            {d.learner
              ? "Growth fit"
              : d.gaps.length
                ? "Transferable"
                : "Direct fit"}
          </span>
        </div>
        <p>{d.evidence.text.split(". ")[0]}</p>
        <strong>
          {hrs(d.net)} available ·{" "}
          {d.balance == null
            ? "Projection unknown"
            : d.balance < 0
              ? hrs(-d.balance) + " shortfall"
              : hrs(d.balance) + " projected remaining"}
        </strong>
        <p>
          {d.reasons.join(" · ") ||
            "Confirm interest" +
              (d.gaps.length ? " and coverage of " + d.gaps.join(", ") : "")}
        </p>
        <details>
          <summary>Evidence & calculation</summary>
          <p>
            {d.evidence.source} · {d.evidence.date}
            <br />
            {d.evidence.text}
          </p>
          <p>
            Skills · {d.skills.join(", ")}
            <br />
            Gaps to verify · {d.gaps.join(", ") || "None identified"}
            <br />
            Aligned goals · {d.growth.join(", ") || "None identified"}
            {d.learner && " · Support " + (d.support || "unknown")}
          </p>
          <p>
            {hrs(d.gross)} gross − {hrs(d.leave)} off − {hrs(d.plan.work)}{" "}
            committed. {d.plan.source || "Sprint commitments"} ·{" "}
            {d.plan.scheduled || "Undated"}. Deduct in full unless starting
            after the deadline.{" "}
            {b.offers.filter((o) => o.recipient === d.id).length} pending
            offers, no hours reserved.
          </p>
        </details>
        {top && !d.reasons.length && (
          <button
            className="primary"
            disabled={disabled}
            onClick={() => offer(d)}
          >
            <Send />
            Offer story
          </button>
        )}
      </article>
    );
  }
  return (
    <div className="stack pop">
      <article className="pad panel">
        <h3>
          <Sparkles /> {r.summary}
        </h3>
        <p>Expected outcome · {r.outcome}</p>
        <strong>
          Suggested skills · {r.skills.join(", ") || "Confirm with team"}
        </strong>
        <p>
          {r.steps} {r.question}
        </p>
      </article>
      <h3>Recommended owners · {r.picks.length}</h3>
      {!r.picks.length && (
        <p>
          {r.others.length
            ? "Check the constraints below."
            : "No sufficiently relevant experience found."}
        </p>
      )}
      <div className="cards">{r.picks.map((d, i) => card(d, i, true))}</div>
      {r.others.length > 0 && (
        <details>
          <summary>
            Other candidates and constraints · {r.others.length}
          </summary>
          <div className="cards">
            {r.others.map((d, i) => card(d, i, false))}
          </div>
        </details>
      )}
    </div>
  );
}

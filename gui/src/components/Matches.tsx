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
          <summary>Other candidates and constraints · {r.others.length}</summary>
          <div className="cards">{r.others.map((d, i) => card(d, i, false))}</div>
        </details>
      )}
    </div>
  );
}

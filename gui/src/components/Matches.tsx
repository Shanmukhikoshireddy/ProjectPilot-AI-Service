import React from "react";
import { Send, Sparkles } from "lucide-react";
import { Pick, Result, hrs, Board } from "../services/api";
function Why({
  d,
  stream,
}: {
  d: Pick & {
    sharedEvidence?: { ref: number; term: string };
    explanation?: { ref: number; link: string };
  };
  stream: string;
}) {
  const refs = d.examples || [];
  const ai = d.explanation;
  const topics = d.matched?.join(", ");
  return (
    <div className="ppWhy">
      <strong>
        <Sparkles size={15} />
        Why recommended?
      </strong>
      <p>
        {!refs.length
          ? "The configured role matches " +
            stream +
            ". No similar work was found. Confirm hands-on experience before offering."
          : (d.basis === "Transferable skills"
              ? "Related skills may transfer to " + stream
              : "The " +
                stream +
                " match draws on " +
                refs.length +
                " record" +
                (refs.length === 1 ? "" : "s")) +
            (topics
              ? " covering " + topics + "."
              : ". Check the examples for a direct connection to this story.")}
      </p>
      {!ai && d.sharedEvidence && (
        <p>
          Evidence [{d.sharedEvidence.ref}] mentions {d.sharedEvidence.term},
          which this story also calls for. Confirm the scope with the developer.
        </p>
      )}
      {ai && (
        <>
          <p>{ai.link}</p>
          <small>Cohere · Evidence [{ai.ref}] · Check against the source</small>
        </>
      )}
      {!!d.gaps.length && (
        <p>
          <b>Verify</b> · {d.gaps.join(", ")}
        </p>
      )}
    </div>
  );
}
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
  blockedBy,
  owner,
  itemId,
  disabled,
}: {
  r: Result;
  b: Board;
  offer: (p: Pick) => void;
  blockedBy?: string;
  owner?: string;
  itemId?: string;
  disabled: boolean;
}) {
  if (r.groups) {
    const same = (name: string) =>
      !!owner && name.trim().toLowerCase() === owner.trim().toLowerCase();
    const cards = (candidates: Pick[], stream: string) => (
      <div className="cards">
        {candidates.map((d) => {
          const active = b.history?.find(
            (o) =>
              o.key === itemId &&
              o.stream === stream &&
              ["Pending", "Accepted", "Clarification"].includes(o.status || ""),
          );
          const reason = active
            ? "Already offered or accepted. See Offers."
            : blockedBy ||
              d.reasons
                .map((reason) =>
                  reason === "Confirm effort"
                    ? "Enter hours above and click Analyze and recommend again."
                    : reason.replace(
                        "Confirm project inclusion in Team workload",
                        "Confirm inclusion in Team configuration",
                      ),
                )
                .join(" · ") ||
              (disabled ? "Check the story and planning deadline." : "");
          return (
            <article key={d.id} className="panel pad">
              <strong>{d.name}</strong>
              <small>
                {d.profile?.role || d.role} · {d.profile?.tracks.join(", ")}
              </small>
              <p className="tag green">{d.basis}</p>
              <Why d={d} stream={stream} />
              <strong>
                {d.net == null ? "Availability unknown" : hrs(d.net) + " free"}
              </strong>
              {d.balance != null && <span> · {hrs(d.balance)} after work</span>}
              <div style={{ margin: "16px 0", display: "grid", gap: 8 }}>
                <button
                  type="button"
                  className="primary"
                  disabled={!!reason}
                  aria-label={`Send offer to ${d.name} for ${stream}`}
                  onClick={() => offer({ ...d, stream })}
                >
                  <Send /> Send offer
                </button>
                <small>
                  {reason || "Review hours and add a note before sending."}
                </small>
                {!active &&
                  !blockedBy &&
                  d.reasons.includes("Confirm effort") && (
                    <a
                      className="link"
                      href="#offer-hours"
                      onClick={() =>
                        document.getElementById("offer-hours")?.focus()
                      }
                    >
                      Enter hours
                    </a>
                  )}
              </div>
              <small>
                {d.storyCount ?? 0} recorded stories · {d.held ?? 0}h reserved ·{" "}
                {d.localHours ?? 0}h accepted
              </small>
              {d.net != null && d.balance != null && d.balance >= 0 && (
                <small>
                  Fits the entered hours ·{" "}
                  {(d.storyCount ?? 0) < (b.settings?.target ?? 3)
                    ? "Below flexible story target"
                    : "At or above flexible target"}
                </small>
              )}
              {d.mapped === false && (
                <small>ProjectPilot only · Azure link unverified</small>
              )}
              <details>
                <summary>Review evidence</summary>
                {(d.examples?.length ? d.examples : [d.evidence]).map(
                  (e, i) => (
                    <div key={i}>
                      <small>
                        [{i + 1}] {e.source} {e.date && "· " + e.date}
                      </small>
                      <p style={{ overflowWrap: "anywhere" }}>{e.text}</p>
                    </div>
                  ),
                )}
                {!!d.gaps.length && (
                  <p>Check coverage of {d.gaps.join(", ")}</p>
                )}
              </details>
            </article>
          );
        })}
      </div>
    );
    const all = [...r.picks, ...r.others];
    const technical = all.filter((d) => d.stream);
    const ready = technical.filter((d) => !d.reasons.length);
    return (
      <section className="stack pop" aria-label="Experience comparison">
        <article className="panel pad">
          <h3>{r.summary}</h3>
          <p>
            {r.assigned
              ? "Current Azure owner · " +
                (owner || "Name unavailable") +
                ". Suggestions are for support or review only."
              : "Review candidates with the team before assignment."}
          </p>
          {r.assigned &&
            owner &&
            Object.entries(r.groups).map(([stream, rows]) => {
              const shown = rows.filter((d) => same(d.name));
              const other = (r.alternatives?.[stream] ?? []).filter((d) =>
                same(d.name),
              );
              const excluded = (r.exclusions?.[stream] ?? []).filter((d) =>
                same(d.name),
              );
              const d = shown[0] || other[0];
              return (
                <p key={stream}>
                  <strong>{stream} · </strong>
                  {shown.length + other.length + excluded.length !== 1
                    ? "Owner could not be uniquely matched by name. Check team configuration."
                    : d
                      ? [
                          shown.length
                            ? "Shown below"
                            : "Other eligible members · three suggestions shown",
                          d.basis,
                          d.matched?.join(", "),
                          d.net == null
                            ? "Availability unknown"
                            : hrs(d.net) + " free",
                          (d.storyCount ?? 0) + " recorded stories",
                          ...d.reasons,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : excluded[0].reason}
                </p>
              );
            })}
          <strong>
            {technical.length} potential contributors · {ready.length} pass
            planning checks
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
            Suggestions consider experience, role, commitments and a flexible
            target of {b.settings?.target ?? 3} stories. Enter hours for one
            responsibility at a time. Review gaps before offering work.
            Developer sanity checks are separate from QA.
          </small>
        </article>
        {Object.entries(r.groups).map(([stream, rows]) => (
          <section key={stream}>
            <h3>
              {stream} · {rows.length} {r.technologies?.[stream] || ""}
            </h3>
            {!rows.length && (
              <p>
                No eligible project members for this responsibility. Review
                roles and project inclusion.
              </p>
            )}
            {cards(rows, stream)}
            {!!r.alternatives?.[stream]?.length && (
              <details className="panel pad">
                <summary>
                  Other eligible members · {r.alternatives[stream].length}
                </summary>
                {cards(r.alternatives[stream], stream)}
              </details>
            )}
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
          <summary>Included team members · {all.length}</summary>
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
            <strong>{d.name}</strong>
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

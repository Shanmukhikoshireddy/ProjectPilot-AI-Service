// src/components/Matches.tsx
import { Send, Sparkles } from "lucide-react";

// src/services/api.ts
var hrs = (h) => h == null ? "Unknown" : h + "h";

// src/components/Matches.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function Avatar({ name }) {
  return /* @__PURE__ */ jsx(
    "span",
    {
      className: "avatar " + ["purple", "green", "amber", "blue"][name.charCodeAt(0) % 4],
      children: name.split(" ").map((n) => n[0]).join("")
    }
  );
}
function Matches({
  r,
  b,
  offer,
  disabled
}) {
  if (r.groups) {
    const all = [...r.picks, ...r.others];
    const technical = all.filter((d) => d.stream);
    const ready = technical.filter((d) => !d.reasons.length);
    return /* @__PURE__ */ jsxs("section", { className: "stack pop", "aria-label": "Experience comparison", children: [
      /* @__PURE__ */ jsxs("article", { className: "panel pad", children: [
        /* @__PURE__ */ jsx("h3", { children: r.summary }),
        /* @__PURE__ */ jsx("p", { children: r.assigned ? "Already assigned. Use these matches for support or review." : "Review candidates with the team before assignment." }),
        /* @__PURE__ */ jsxs("strong", { children: [
          technical.length,
          " experience matches \xB7 ",
          ready.length,
          " pass planning checks"
        ] }),
        !!r.contacts?.length && /* @__PURE__ */ jsxs("p", { children: [
          "Requirements contact \xB7 ",
          r.contacts.join(", ")
        ] }),
        /* @__PURE__ */ jsx("p", { children: r.skills.join(" \xB7 ") || "Confirm functional requirements with the team." }),
        r.notes?.map((n) => /* @__PURE__ */ jsx("p", { children: n }, n)),
        technical.some((d) => d.reasons.includes("Confirm effort")) && /* @__PURE__ */ jsx("p", { children: "Enter confirmed hours above and run again to check capacity." }),
        technical.some((d) => d.net == null) && /* @__PURE__ */ jsx("p", { children: "Confirm commitments in Team workload. Unknown capacity stays unconfirmed." }),
        /* @__PURE__ */ jsx("small", { children: "Technical fit is a provisional score out of 100. Up to three matches per workstream. Hours apply to the full effort entered above. A past assignment alone does not prove proficiency." })
      ] }),
      Object.entries(r.groups).map(([stream, rows]) => /* @__PURE__ */ jsxs("section", { children: [
        /* @__PURE__ */ jsxs("h3", { children: [
          stream,
          " \xB7 ",
          rows.length,
          " ",
          r.technologies?.[stream] || ""
        ] }),
        !rows.length && /* @__PURE__ */ jsx("p", { children: "No matching work recorded for this workstream." }),
        /* @__PURE__ */ jsx("div", { className: "cards", children: rows.map((d) => /* @__PURE__ */ jsxs("article", { className: "panel pad", children: [
          /* @__PURE__ */ jsx("strong", { children: d.name }),
          /* @__PURE__ */ jsxs("small", { children: [
            d.profile?.role || d.role,
            " \xB7 ",
            d.profile?.tracks.join(", ")
          ] }),
          /* @__PURE__ */ jsxs("strong", { children: [
            "Technical fit \xB7 ",
            d.score,
            "/100"
          ] }),
          /* @__PURE__ */ jsx("p", { children: d.matched?.join(" \xB7 ") || "Similar description only" }),
          /* @__PURE__ */ jsx("strong", { children: d.net == null ? "Availability unknown" : hrs(d.net) + " free" }),
          d.balance != null && /* @__PURE__ */ jsxs("span", { children: [
            " \xB7 ",
            hrs(d.balance),
            " after work"
          ] }),
          /* @__PURE__ */ jsx("p", { children: d.reasons.join(" \xB7 ") || "Planning checks passed. Review with manager." }),
          /* @__PURE__ */ jsxs("details", { children: [
            /* @__PURE__ */ jsx("summary", { children: "Review evidence" }),
            (d.examples || [d.evidence]).map((e, i) => /* @__PURE__ */ jsxs("div", { children: [
              /* @__PURE__ */ jsxs("small", { children: [
                e.source,
                " \xB7 ",
                e.date
              ] }),
              /* @__PURE__ */ jsx("p", { style: { overflowWrap: "anywhere" }, children: e.text })
            ] }, i)),
            !!d.gaps.length && /* @__PURE__ */ jsxs("p", { children: [
              "Check coverage of ",
              d.gaps.join(", ")
            ] })
          ] })
        ] }, d.id)) }),
        /* @__PURE__ */ jsxs("details", { className: "panel pad", children: [
          /* @__PURE__ */ jsxs("summary", { children: [
            "Review exclusions \xB7 ",
            stream
          ] }),
          r.exclusions?.[stream]?.map((p, i) => /* @__PURE__ */ jsxs("p", { children: [
            p.name,
            " \xB7 ",
            p.reason
          ] }, i))
        ] })
      ] }, stream)),
      /* @__PURE__ */ jsxs("details", { className: "panel pad", children: [
        /* @__PURE__ */ jsxs("summary", { children: [
          "All team members \xB7 ",
          all.length
        ] }),
        all.map((d) => /* @__PURE__ */ jsxs("p", { children: [
          d.name,
          " \xB7 ",
          d.stream || "No confirmed match",
          " \xB7",
          " ",
          d.reasons.join(", ") || "Planning checks passed"
        ] }, d.id))
      ] })
    ] });
  }
  function card(d, i, top) {
    return /* @__PURE__ */ jsxs("article", { className: "panel pad pop", children: [
      /* @__PURE__ */ jsxs("div", { className: "flex", children: [
        /* @__PURE__ */ jsx(Avatar, { name: d.name }),
        /* @__PURE__ */ jsxs("div", { className: "grow", children: [
          /* @__PURE__ */ jsxs("strong", { children: [
            top && !d.reasons.length && "#" + (i + 1) + " \xB7 ",
            d.name
          ] }),
          /* @__PURE__ */ jsx("small", { children: d.role })
        ] }),
        /* @__PURE__ */ jsx("span", { className: "tag " + (d.learner ? "purple" : "green"), children: d.learner ? "Growth fit" : d.gaps.length ? "Transferable" : "Direct fit" })
      ] }),
      /* @__PURE__ */ jsx("p", { children: d.evidence.text.split(". ")[0] }),
      /* @__PURE__ */ jsxs("strong", { children: [
        hrs(d.net),
        " available \xB7",
        " ",
        d.balance == null ? "Projection unknown" : d.balance < 0 ? hrs(-d.balance) + " shortfall" : hrs(d.balance) + " projected remaining"
      ] }),
      /* @__PURE__ */ jsx("p", { children: d.reasons.join(" \xB7 ") || "Confirm interest" + (d.gaps.length ? " and coverage of " + d.gaps.join(", ") : "") }),
      /* @__PURE__ */ jsxs("details", { children: [
        /* @__PURE__ */ jsx("summary", { children: "Evidence & calculation" }),
        /* @__PURE__ */ jsxs("p", { children: [
          d.evidence.source,
          " \xB7 ",
          d.evidence.date,
          /* @__PURE__ */ jsx("br", {}),
          d.evidence.text
        ] }),
        /* @__PURE__ */ jsxs("p", { children: [
          "Skills \xB7 ",
          d.skills.join(", "),
          /* @__PURE__ */ jsx("br", {}),
          "Gaps to verify \xB7 ",
          d.gaps.join(", ") || "None identified",
          /* @__PURE__ */ jsx("br", {}),
          "Aligned goals \xB7 ",
          d.growth.join(", ") || "None identified",
          d.learner && " \xB7 Support " + (d.support || "unknown")
        ] }),
        /* @__PURE__ */ jsxs("p", { children: [
          hrs(d.gross),
          " gross \u2212 ",
          hrs(d.leave),
          " off \u2212 ",
          hrs(d.plan.work),
          " ",
          "committed. ",
          d.plan.source || "Sprint commitments",
          " \xB7",
          " ",
          d.plan.scheduled || "Undated",
          ". Deduct in full unless starting after the deadline.",
          " ",
          b.offers.filter((o) => o.recipient === d.id).length,
          " pending offers, no hours reserved."
        ] })
      ] }),
      top && !d.reasons.length && /* @__PURE__ */ jsxs(
        "button",
        {
          className: "primary",
          disabled,
          onClick: () => offer(d),
          children: [
            /* @__PURE__ */ jsx(Send, {}),
            "Offer story"
          ]
        }
      )
    ] }, d.id);
  }
  return /* @__PURE__ */ jsxs("div", { className: "stack pop", children: [
    /* @__PURE__ */ jsxs("article", { className: "pad panel", children: [
      /* @__PURE__ */ jsxs("h3", { children: [
        /* @__PURE__ */ jsx(Sparkles, {}),
        " ",
        r.summary
      ] }),
      /* @__PURE__ */ jsxs("p", { children: [
        "Expected outcome \xB7 ",
        r.outcome
      ] }),
      /* @__PURE__ */ jsxs("strong", { children: [
        "Suggested skills \xB7 ",
        r.skills.join(", ") || "Confirm with team"
      ] }),
      /* @__PURE__ */ jsxs("p", { children: [
        r.steps,
        " ",
        r.question
      ] })
    ] }),
    /* @__PURE__ */ jsxs("h3", { children: [
      "Recommended owners \xB7 ",
      r.picks.length
    ] }),
    !r.picks.length && /* @__PURE__ */ jsx("p", { children: r.others.length ? "Check the constraints below." : "No sufficiently relevant experience found." }),
    /* @__PURE__ */ jsx("div", { className: "cards", children: r.picks.map((d, i) => card(d, i, true)) }),
    r.others.length > 0 && /* @__PURE__ */ jsxs("details", { children: [
      /* @__PURE__ */ jsxs("summary", { children: [
        "Other candidates and constraints \xB7 ",
        r.others.length
      ] }),
      /* @__PURE__ */ jsx("div", { className: "cards", children: r.others.map((d, i) => card(d, i, false)) })
    ] })
  ] });
}
export {
  Avatar,
  Matches as default
};

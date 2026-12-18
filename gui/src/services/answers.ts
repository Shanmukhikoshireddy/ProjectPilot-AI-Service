import type { Result } from "./api";
export function staffingAnswer(r: Result, question: string) {
  const all = [...r.picks, ...r.others];
  const count = all.filter((p) => p.stream).length;
  const ready = all.filter((p) => p.stream && !p.reasons.length).length;
  if (
    /exclu|left out|why (not|were)|not selected|not recommended/i.test(question)
  ) {
    const lines = [
      all.length +
        " reviewed · " +
        (all.length - count) +
        " without a match · " +
        (count - ready) +
        " matched but still need checks.",
    ];
    for (const [stream, rows] of Object.entries(r.alternatives || {})) {
      if (rows.length)
        lines.push(
          stream + " · Also eligible · " + rows.map((d) => d.name).join(", "),
        );
    }
    for (const [stream, rows] of Object.entries(r.exclusions || {})) {
      const counts = new Map<string, number>();
      for (const row of rows)
        counts.set(row.reason, (counts.get(row.reason) || 0) + 1);
      lines.push(
        stream +
          " · " +
          ([...counts]
            .map(([reason, n]) => reason + " (" + n + ")")
            .join(", ") || "No exclusions"),
      );
    }
    const checks = all.filter((d) => d.stream && d.reasons.length);
    if (checks.length)
      lines.push(
        "Planning checks · " +
          [...new Set(checks.flatMap((d) => d.reasons))].join(", "),
      );
    lines.push(
      "Each workstream is counted separately. See Review exclusions for individual reasons.",
    );
    return lines.join("\n");
  }
  return [
    r.assigned
      ? "Already assigned. These are potential support options."
      : "Review candidates before assignment.",
    ready
      ? ready + " people pass planning checks in at least one workstream."
      : "No one has passed all planning checks.",
    ...Object.entries(r.groups || {}).map(
      ([stream, rows]) =>
        stream +
        "\n" +
        (rows
          .map(
            (d) =>
              d.name +
              " · " +
              (d.matched?.join(", ") || d.basis || "Review evidence") +
              " · " +
              (d.reasons.join(", ") || "Capacity fits"),
          )
          .join("\n") || "No matching evidence"),
    ),
  ].join("\n\n");
}

import React, { useState } from "react";
import { Board, Profile, api } from "../services/api";

export default function TeamConfiguration({
  b,
  suggestions,
  refresh,
  run,
}: {
  b: Board;
  suggestions?: Record<string, string[]>;
  refresh: () => Promise<void>;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Record<string, Profile>>({});
  const [settings, setSettings] = useState(b.settings!);
  const [saving, setSaving] = useState(false);
  const roles = ["Developer", "QA", "Product Owner", "Unconfirmed"];
  const options = [
    "Frontend",
    "Python",
    "Java",
    "AI/ML",
    "React",
    "Angular",
    "DevOps",
  ];
  const [filter, setFilter] = useState("All");
  const included = b.people.filter(
    (d) => (draft[d.id] || d.profile)?.enabled,
  ).length;
  const profiles = Object.fromEntries(
    b.people
      .filter((d) => d.profile && d.mapped !== undefined)
      .map((d) => [d.id, draft[d.id] || d.profile]),
  );
  const changed =
    b.people.some(
      (d) =>
        draft[d.id] &&
        JSON.stringify(draft[d.id]) !== JSON.stringify(d.profile),
    ) ||
    (settings.target ?? 3) !== (b.settings?.target ?? 3) ||
    settings.backend !== b.settings?.backend ||
    settings.frontend !== b.settings?.frontend;
  return (
    <section className="panel pad stack">
      <h3>
        {included} included · {b.people.length - included}{" "}
        excluded
      </h3>
      <p>
        Project defaults apply when the work item leaves the technology open.
        Python and Java enable backend matching. Developer sanity checks remain
        part of development.
      </p>
      <div className="actions">
        <label>
          Stories per person · flexible target
          <input
            type="number"
            min={1}
            max={100}
            value={settings.target ?? 3}
            onChange={(e) =>
              setSettings({ ...settings, target: Number(e.target.value) })
            }
          />
        </label>
        <label>
          Show members
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            {["All", "Included", "Excluded", ...roles].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {(["backend", "frontend"] as const).map((k) => (
          <label key={k}>
            {k === "backend" ? "Backend" : "Frontend"} technology
            <select
              value={settings[k]}
              onChange={(e) =>
                setSettings({ ...settings, [k]: e.target.value })
              }
            >
              <option value="">Unconfirmed</option>
              {(k === "backend"
                ? ["Python", "Java"]
                : ["React", "Angular"]
              ).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p>
        Suggestions use repeated experience descriptions from the last analysis.
        Check the evidence before selecting a specialization. Save before
        leaving this page.
      </p>
      <div style={{ maxHeight: "52vh", overflowY: "auto" }}>
        {b.people.map((d) => {
          const p = draft[d.id] || d.profile;
          if (
            filter !== "All" &&
            filter !== (p?.enabled ? "Included" : "Excluded") &&
            filter !== p?.role
          )
            return null;
          if (!p || d.mapped === undefined)
            return <p key={d.id}>{d.name} · Verify employee identity first</p>;
          const edit = (fields: Partial<Profile>) =>
            setDraft({ ...draft, [d.id]: { ...p, ...fields } });
          return (
            <fieldset
              key={d.id}
              style={{
                border: "1px solid #dce5e6",
                borderRadius: 12,
                padding: 14,
                marginBottom: 12,
              }}
            >
              <legend>
                <strong>{d.name}</strong> ·{" "}
                {d.mapped
                  ? "Azure verified"
                  : "Directory identity · Azure link unverified"}
              </legend>
              <div className="actions">
                <label>
                  Project role
                  <select
                    value={p.role}
                    onChange={(e) => edit({ role: e.target.value, tracks: [] })}
                  >
                    {roles.map((role) => (
                      <option key={role}>{role}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    style={{ width: 18, height: 18 }}
                    checked={p.enabled}
                    onChange={(e) => edit({ enabled: e.target.checked })}
                  />{" "}
                  Include in project
                </label>
              </div>
              {p.role === "Developer" && (
                <>
                  <div
                    style={{
                      display: "flex",
                      gap: 14,
                      flexWrap: "wrap",
                      marginTop: 10,
                    }}
                  >
                    {options.map((t) => (
                      <label
                        key={t}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                        }}
                      >
                        <input
                          type="checkbox"
                          style={{ width: 16, height: 16 }}
                          checked={p.tracks.includes(t)}
                          onChange={(e) => {
                            const tracks = e.target.checked
                              ? [...p.tracks, t]
                              : p.tracks.filter(
                                  (x) =>
                                    x !== t &&
                                    !(
                                      t === "Frontend" &&
                                      ["React", "Angular"].includes(x)
                                    ),
                                );
                            if (
                              e.target.checked &&
                              ["React", "Angular"].includes(t) &&
                              !tracks.includes("Frontend")
                            )
                              tracks.push("Frontend");
                            edit({ tracks });
                          }}
                        />
                        {t}
                      </label>
                    ))}
                  </div>
                  {!!suggestions?.[d.id]?.length && (
                    <small>
                      Review suggestions · {suggestions[d.id].join(", ")}
                    </small>
                  )}
                </>
              )}
            </fieldset>
          );
        })}
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={
            (!changed &&
              !b.people.some(
                (d) =>
                  d.profile?.enabled && !d.configured && d.mapped !== undefined,
              )) ||
            saving ||
            (settings.target ?? 3) < 1 ||
            (settings.target ?? 3) > 100
          }
          onClick={() =>
            run(async () => {
              setSaving(true);
            try {
              await api("team-config", {
                profiles,
                settings,
                revision: b.configRevision,
              });
              await refresh();
              } finally { setSaving(false); }
            })
          }
        >
          Confirm and save team
        </button>
        <button
          disabled={!changed || saving}
          onClick={() => {
            setDraft({});
            setSettings(b.settings!);
          }}
        >
          Discard edits
        </button>
      </div>
      <small>
        {saving
          ? "Saving team…"
          : changed
            ? "Unsaved changes"
            : "Azure DevOps and company employee records remain unchanged."}
      </small>
    </section>
  );
}

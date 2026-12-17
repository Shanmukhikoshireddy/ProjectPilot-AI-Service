"use client";
import React, { useEffect, useState } from "react";
import { Modal, Drawer } from "antd";
import {
  LayoutGrid,
  Layers,
  Users,
  Send,
  Sparkles,
  RefreshCw,
  ChevronRight,
  Search,
  Plus,
  ArrowLeft,
  Check,
  Compass,
  ShieldCheck,
  CalendarDays,
  MessageSquare,
  ArrowUpRight,
} from "lucide-react";
import {
  api,
  Board,
  Item,
  Dev,
  Pick,
  Result,
  Week,
  hrs,
  fmt,
} from "../src/services/api";
import Overview, { Row } from "../src/components/Overview";
import Inbox from "../src/components/Inbox";
import TeamConfiguration from "../src/components/TeamConfiguration";
import { staffingAnswer } from "../src/services/answers";
import Matches, { Avatar } from "../src/components/Matches";
const titles = [
  "Overview",
  "Work items",
  "Team workload",
  "Offers",
  "Ask Pilot",
];
const questions = [
  "Which issues threaten delivery?",
  "Why is this item flagged?",
  "Who can take this item?",
  "Why were others excluded?",
  "Which offers are pending?",
];
export default function Workspace() {
  const [b, board] = useState<Board>(),
    [page, P] = useState(0),
    [busy, B] = useState(false),
    [err, E] = useState(""),
    [stamp, T] = useState(""),
    [filter, F] = useState("All"),
    [search, S] = useState(""),
    [id, I] = useState(""),
    [detail, D] = useState(false),
    [eff, H] = useState(""),
    [end, J] = useState(""),
    [r, R] = useState<Result>(),
    [modal, M] = useState(""),
    [candidate, C] = useState<Pick>(),
    [person, U] = useState<Dev>(),
    [weeks, W] = useState<Week[]>([]),
    [answer, A] = useState(""),
    [inbox, N] = useState(""),
    [notice, Z] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  async function run(fn: () => Promise<void>) {
    B(true);
    E("");
    try {
      await fn();
    } catch (e) {
      E(e instanceof Error ? e.message : "Request failed");
    } finally {
      B(false);
    }
  }
  function clear() {
    R(undefined);
    A("");
  }
  function select(x: Item, v = b!) {
    I(x.id);
    H(v.mode === "azure" ? "" : String(x.effort ?? ""));
    J(
      v.release && v.release < v.s.end && v.release >= v.s.start
        ? v.release
        : v.s.end,
    );
    clear();
  }
  async function refresh(sid = b?.s.id || "", key = id) {
    clear();
    const v = await api<Board>("workspace?sid=" + encodeURIComponent(sid));
    board(v);
    T(
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    );
    M("");
    const x = v.items.find((y) => y.id === key) || v.items[0];
    if (x) select(x, v);
    else I("");
  }
  useEffect(() => {
    void run(() => refresh());
  }, []);
  function go(i: number, f = "All") {
    P(i);
    F(f);
    S("");
    D(false);
    Z("");
    window.scrollTo(0, 0);
  }
  function open(x: Item) {
    go(1);
    if (id !== x.id) select(x);
    D(true);
  }
  const error = err && (
    <div role="alert" className="pad rose">
      {err} · Displayed data may be stale.{" "}
      <button onClick={() => run(() => refresh())}>Refresh</button>
    </div>
  );
  if (!b)
    return (
      <main className="pad">{error || "Connecting to ProjectPilot…"}</main>
    );
  const x = b.items.find((z) => z.id === id),
    sid = b.s.id,
    path = sid + "/" + id;
  const payload = {
    deadline: end || null,
    effort: eff ? Number(eff) : null,
    revision: x?.revision,
  };
  const included = b.people.filter((d) => d.profile?.enabled !== false);
  const pending = b.offers.find((o) => o.key === id);
  const matching = (s: string) =>
    s.toLowerCase().includes(search.toLowerCase());
  const offerRows = b.offers.filter((o) => !inbox || o.recipient === inbox);
  const fields = (
    <div className="actions">
      <label>
        Planning deadline
        <input
          type="date"
          min={b.s.start}
          max={b.s.end}
          value={end}
          onChange={(e) => {
            J(e.target.value);
            clear();
          }}
        />
      </label>
      <label>
        {b.mode === "azure"
          ? "Hours for one responsibility"
          : "Confirmed effort (h)"}
        <input
          type="number"
          min=".25"
          step=".25"
          placeholder="Unknown"
          value={eff}
          onChange={(e) => {
            H(e.target.value);
            clear();
          }}
        />
      </label>
    </div>
  );
  async function analyzeItem() {
    setAnalyzing(true);
    try {
      return await api<Result>("analysis/" + path, payload);
    } finally {
      setAnalyzing(false);
    }
  }
  async function ask(text: string) {
    A("");
    const q = text.toLowerCase();
    let reply =
      "I support sprint risks, pending offers and staffing for the selected item. Try a suggested question.";
    if (/offer/.test(q))
      reply =
        b!.offers
          .map(
            (o) =>
              "#" + o.key + " · " + o.name + " · " + (o.status || "Pending"),
          )
          .join("\n") || "No pending offers.";
    else if (/risk|threat|critical|flag/.test(q))
      reply =
        b!.items
          .filter(
            (i) =>
              (!q.includes("flag") || i.id === id) &&
              (!q.includes("critical") || i.critical) &&
              i.warnings.length,
          )
          .map((i) => "#" + i.id + " " + i.title + "\n" + i.warnings.join(" "))
          .join("\n\n") || "No matching warning.";
    else if (x && /why|who|time|recommend|excluded/.test(q)) {
      const res = await analyzeItem();
      if (res.groups) {
        R(res);
        A(text + "\n\n" + staffingAnswer(res, q));
        return;
      }
      R(res);
      reply =
        "For #" +
        id +
        " · " +
        x.title +
        "\n\n" +
        ([...res.picks, ...res.others]
          .map(
            (d) =>
              d.name +
              " · " +
              hrs(d.net) +
              " available · " +
              (d.reasons.join(", ") ||
                hrs(d.balance) + " projected remaining") +
              "\n" +
              d.evidence.source +
              " · " +
              d.evidence.text,
          )
          .join("\n\n") || "No relevant evidence.");
    }
    A(text + "\n\n" + reply);
  }
  function submit(fn: (data: FormData) => Promise<void>) {
    return (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      void run(() => fn(data));
    };
  }
  return (
    <div inert={busy} aria-busy={busy}>
      {busy && (
        <div className="loading" role="status">
          {analyzing ? "Checking experience and capacity…" : "Working…"}
        </div>
      )}
      <aside>
        <div className="brand">
          <span>
            <Compass size={26} />
          </span>
          ProjectPilot <em>AI</em>
        </div>
        <small>WORKSPACE</small>
        <nav>
          {[LayoutGrid, Layers, Users, Send, MessageSquare].map((Icon, i) => (
            <button
              aria-label={titles[i]}
              key={i}
              className={page === i ? "active" : ""}
              onClick={() => go(i)}
            >
              <Icon />
              <span>{titles[i]}</span>
              {i === 3 && b.offers.length > 0 && <b>{b.offers.length}</b>}
            </button>
          ))}
        </nav>
        <footer>
          <div className="source">
            <ShieldCheck />{" "}
            {b.mode === "demo" ? "Demo workspace" : "Azure · read only"}
            <small>
              {b.mode === "demo"
                ? "Simulated developer data"
                : "Confirm team membership and capacity"}
            </small>
          </div>
          <div className="flex">
            <Avatar name="Delivery Manager" />
            <strong>
              Delivery manager<small>Local workspace</small>
            </strong>
          </div>
        </footer>
      </aside>
      <main>
        <header>
          <div className="flex">
            Workspace <ChevronRight /> <strong>{titles[page]}</strong>
          </div>
          <div className="flex">
            <span className="tag green">
              {b.mode === "demo"
                ? "● Demo data"
                : "Live Azure work items · Company data"}
            </span>
            <button className="link" onClick={() => go(4)}>
              <Sparkles />
              Ask Pilot
            </button>
          </div>
        </header>
        <div className="content">
          {!modal && error}
          {notice && (
            <div className="pad green" role="status">
              <Check /> {notice} <button onClick={() => Z("")}>Dismiss</button>
            </div>
          )}
          <div className="between heading">
            <div>
              <h1>{page === 0 ? "Sprint overview" : titles[page]}</h1>
              <small>
                {b.mode === "demo" ? "Demo date" : "Planning date"} ·{" "}
                {fmt(b.today)}, {b.today.slice(0, 4)}　 ·　Updated {stamp}
              </small>
            </div>
            <div className="flex">
              {b.mode === "azure" && b.projects.length > 0 && (
                <select
                  aria-label="Project"
                  value={b.project}
                  onChange={(e) => {
                    window.localStorage.setItem(
                      "projectpilot.project",
                      e.target.value,
                    );
                    go(page);
                    run(() => refresh("", ""));
                  }}
                >
                  {b.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.team}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Sprint"
                value={sid}
                onChange={(e) => {
                  go(page);
                  run(() => refresh(e.target.value, ""));
                }}
              >
                {b.options.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button aria-label="Refresh" onClick={() => run(() => refresh())}>
                <RefreshCw />
              </button>
              {b.mode === "demo" && (
                <button className="primary" onClick={() => M("New work item")}>
                  <Plus />
                  New item
                </button>
              )}
            </div>
          </div>
          <div key={page + sid + detail} className="stack pop">
            {page === 0 && (
              <Overview
                b={{ ...b, people: included }}
                open={open}
                go={go}
                release={() => M("Release date")}
              />
            )}
            {(page === 2 || (page === 1 && !detail)) && (
              <div className="actions">
                <Search />
                <input
                  className="grow"
                  aria-label="Search"
                  placeholder={
                    page === 1
                      ? "Search by title or ID"
                      : "Search by name, team or skill"
                  }
                  value={search}
                  onChange={(e) => S(e.target.value)}
                />
                <select
                  aria-label="Filter"
                  value={filter}
                  onChange={(e) => F(e.target.value)}
                >
                  {(page === 1
                    ? ["All", "At risk", "Unassigned"]
                    : ["All", "8h+", "Limited", "Overloaded", "Unknown"]
                  ).map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </div>
            )}
            {page === 1 &&
              (!detail || !x ? (
                <section className="panel list">
                  {b.items
                    .filter(
                      (i) =>
                        matching(i.title + i.id) &&
                        (filter === "All" ||
                          (filter === "At risk"
                            ? i.warnings.length
                            : !i.closed && !i.owned)),
                    )
                    .map((i) => (
                      <Row key={i.id} x={i} open={open} />
                    ))}
                </section>
              ) : (
                <>
                  <button className="link" onClick={() => D(false)}>
                    <ArrowLeft />
                    All work items
                  </button>
                  <section className="panel pad stack">
                    <small>
                      {x.kind} #{id} · {x.state} ·{" "}
                      {x.owned ? "Assigned" : "Unassigned"}
                    </small>
                    <h2>{x.title}</h2>
                    <div>{x.description}</div>
                    <div>
                      Acceptance criteria · {x.criteria || "Not provided"}
                    </div>
                    {b.history
                      ?.filter(
                        (o) =>
                          o.key === id &&
                          ["Accepted", "Pending", "Clarification"].includes(
                            o.status || "",
                          ),
                      )
                      .map((o) => (
                        <p key={o.ref}>
                          ProjectPilot · {o.stream} · {o.name} · {o.status} ·{" "}
                          {o.effort}h
                        </p>
                      ))}
                    {x.ownerName && <strong>Assigned to {x.ownerName}</strong>}
                    {!!x.childIds?.length && (
                      <details>
                        <summary>
                          Child work items · {x.childIds.length}
                        </summary>
                        {x.children?.map((c) => (
                          <p key={c.id}>
                            #{c.id} · {c.title} · {c.state} ·{" "}
                            {c.ownerName || "Owner unconfirmed"} ·{" "}
                            {hrs(c.remaining)} remaining
                          </p>
                        ))}
                        {x.childIds
                          .filter((k) => !x.children?.some((c) => c.id === k))
                          .map((k) => (
                            <p key={k}>
                              #{k} · Outside current sprint view or unavailable
                            </p>
                          ))}
                      </details>
                    )}
                    {!!x.links?.length && (
                      <small>
                        Parent links ·{" "}
                        {
                          x.links.filter((t) => t.endsWith("Hierarchy-Reverse"))
                            .length
                        }{" "}
                        · Development links ·{" "}
                        {x.links.filter((t) => t === "ArtifactLink").length}
                      </small>
                    )}
                    {x.warnings.length > 0 && (
                      <div className="amber pad">{x.warnings.join(" ")}</div>
                    )}
                    {fields}
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          clear();
                          R(await analyzeItem());
                        })
                      }
                    >
                      <Sparkles />
                      Analyze and recommend
                    </button>
                    {b.mode === "azure"
                      ? "Azure stays read-only. Local offers require an open unassigned story or bug and confirmed capacity."
                      : pending
                        ? "Pending offer · " + pending.name
                        : !x.offerable
                          ? "Offers disabled for owned, closed or unsupported items."
                          : null}
                  </section>
                  {r && (
                    <Matches
                      itemId={id}
                      b={b}
                      r={r}
                      disabled={
                        busy ||
                        !x.offerable ||
                        (b.mode === "demo" && !!pending) ||
                        !end ||
                        end < b.today
                      }
                      offer={(d) => {
                        C(d);
                        M("Offer story");
                      }}
                    />
                  )}
                </>
              ))}
            {page === 2 && (
              <>
                {b.mode === "azure" && b.settings && (
                  <TeamConfiguration
                    key={b.project + "/" + b.configRevision}
                    b={b}
                    suggestions={r?.suggestions}
                    refresh={async () => {
                      await refresh();
                      Z(
                        "Team saved in ProjectPilot. Reopen configuration to edit.",
                      );
                    }}
                    run={run}
                  />
                )}
                <small>
                  Planning through sprint end · 8h per weekday ·{" "}
                  {b.mode === "azure"
                    ? "Pending offers reserve hours until answered or expired."
                    : "Simulation only. No reservations."}
                </small>
                <div className="panel list">
                  {included
                    .filter(
                      (d) =>
                        matching([d.name, d.team, ...d.skills].join(" ")) &&
                        (filter === "All" ||
                          filter ===
                            (d.net == null
                              ? "Unknown"
                              : d.net < 0
                                ? "Overloaded"
                                : d.net < 8
                                  ? "Limited"
                                  : "8h+")),
                    )
                    .map((d) => (
                      <button
                        key={d.id}
                        className="row"
                        onClick={() =>
                          run(async () => {
                            W(await api("weeks/" + d.id));
                            U(d);
                            M("plan");
                          })
                        }
                      >
                        <Avatar name={d.name} />
                        <span className="grow">
                          <strong>{d.name}</strong>
                          <small>
                            {d.team} · {d.profile?.role || d.role} ·{" "}
                            {d.profile?.tracks.join(", ")}
                            {d.adoWork && (
                              <span>
                                {" "}
                                · {d.adoWork.tasks} open tasks ·{" "}
                                {d.adoWork.hours}h recorded ·{" "}
                                {d.adoWork.missing} missing estimates
                              </span>
                            )}
                            {d.capacityConflict && (
                              <span> · Recheck commitment hours</span>
                            )}
                          </small>
                        </span>
                        <small>
                          {hrs(d.gross)} gross · {hrs(d.leave)} off ·{" "}
                          {hrs(d.plan.work)} committed ·{" "}
                          {b.offers.filter((o) => o.recipient === d.id).length}{" "}
                          pending{" "}
                          {b.mode === "azure" && (
                            <span>
                              {" "}
                              · {d.held}h reserved · {d.localHours}h accepted ·{" "}
                              {d.storyCount} recorded stories
                            </span>
                          )}
                        </small>
                        <span
                          className={
                            "tag " +
                            (d.net != null && d.net < 0 ? "rose" : "green")
                          }
                        >
                          {hrs(d.net)}{" "}
                          {d.net != null && d.net < 0
                            ? "overload"
                            : "available"}
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                </div>
              </>
            )}
            {page === 3 && b.mode === "azure" && (
              <Inbox
                key={b.project + sid}
                b={b}
                run={run}
                refresh={() => refresh()}
                busy={busy}
              />
            )}
            {page === 3 && b.mode === "demo" && (
              <>
                <select
                  aria-label="Inbox"
                  value={inbox}
                  onChange={(e) => N(e.target.value)}
                >
                  <option value="">Manager · All offers</option>
                  {b.people.map((d) => (
                    <option key={d.id} value={d.id}>
                      Simulated inbox · {d.name}
                    </option>
                  ))}
                </select>
                <p>
                  Internal simulation only. Nobody is contacted and no hours are
                  reserved.
                </p>
                {!offerRows.length && (
                  <section className="panel pad">
                    No pending offers in this view.
                  </section>
                )}
                {offerRows.map((o) => (
                  <article className="panel pad" key={o.ref}>
                    <div className="between">
                      <h3>{o.name}</h3>
                      <span className="tag amber">Pending</span>
                    </div>
                    <p>
                      Simulation {o.ref} · {new Date(o.at).toLocaleString()}
                    </p>
                    {(!inbox || b.mode === "demo") && (
                      <>
                        #{o.key} · {b.items.find((i) => i.id === o.key)?.title}{" "}
                        · {hrs(o.effort)} · {o.deadline}
                        <p>{o.note}</p>
                        <details>
                          <summary>Evidence at offer time</summary>
                          {o.snapshot.evidence.text}
                        </details>
                      </>
                    )}
                  </article>
                ))}
              </>
            )}
            {page === 4 && (
              <section className="panel pad stack">
                <h3>
                  <Sparkles /> Guided Q&A
                </h3>
                <small>
                  Rule-based answers for this sprint and the selected work item.
                </small>
                <select
                  aria-label="Work item"
                  value={id}
                  onChange={(e) =>
                    select(b.items.find((i) => i.id === e.target.value)!)
                  }
                >
                  {b.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      #{i.id} · {i.title}
                    </option>
                  ))}
                </select>
                {fields}
                <div className="actions">
                  {questions.map((q) => (
                    <button key={q} onClick={() => run(() => ask(q))}>
                      {q}
                    </button>
                  ))}
                </div>
                <form
                  className="flex"
                  onSubmit={submit(async (data) =>
                    ask(String(data.get("question"))),
                  )}
                >
                  <input
                    className="grow"
                    required
                    aria-label="Question"
                    name="question"
                    placeholder="Ask about risks, staffing or pending offers"
                  />
                  <button className="primary">Ask</button>
                </form>
                {answer && (
                  <div
                    className="green pad pop"
                    style={{ whiteSpace: "pre-wrap" }}
                  >
                    {answer}
                  </div>
                )}
                {x && (
                  <button className="link" onClick={() => open(x)}>
                    Open #{id}
                    <ArrowUpRight />
                  </button>
                )}
              </section>
            )}
          </div>
        </div>
      </main>
      <Modal
        title={modal}
        open={!!modal && modal !== "plan"}
        onCancel={() => !busy && M("")}
        footer={null}
        destroyOnHidden
      >
        {error}
        {modal === "New work item" && (
          <form
            className="stack"
            onSubmit={submit(async (data) => {
              const k = await api<string>(
                "manual/" + sid,
                Object.fromEntries(data),
              );
              await refresh(sid, k);
              go(1);
              D(true);
            })}
          >
            <label>
              Type
              <select name="kind">
                <option>Story</option>
                <option>Bug</option>
              </select>
            </label>
            <label>
              Title
              <input required name="title" minLength={3} maxLength={200} />
            </label>
            <label>
              Description
              <textarea
                required
                minLength={4}
                name="description"
                maxLength={2500}
              />
            </label>
            <label>
              Acceptance criteria
              <textarea name="criteria" maxLength={1000} />
            </label>
            <button disabled={busy} className="primary">
              Save and open
            </button>
          </form>
        )}
        {modal === "Release date" && (
          <form
            className="stack"
            onSubmit={submit(async (data) => {
              await api("release/" + sid, {
                deadline: data.get("day") || null,
              });
              await refresh();
            })}
          >
            <label>
              Confirmed release date
              <input type="date" name="day" defaultValue={b.release || ""} />
            </label>
            <button disabled={busy} className="primary">
              Save date
            </button>
          </form>
        )}
        {modal === "Offer story" && candidate && (
          <form
            className="stack"
            onSubmit={submit(async (data) => {
              if (b.mode === "azure") {
                const result = await api<{ code: string }>(
                  "local-offer/" + path,
                  {
                    ...payload,
                    recipient: candidate.id,
                    stream: candidate.stream,
                    note: data.get("note"),
                    responseHours: Number(data.get("responseHours")),
                  },
                );
                M("");
                go(3);
                Z(
                  "Offer saved. Share this private code only with " +
                    candidate.name +
                    " before leaving this page · " +
                    result.code,
                );
                await refresh();
                return;
              }
              await api("offer/" + path, {
                ...payload,
                recipient: candidate.id,
                note: data.get("note"),
              });
              M("");
              go(3);
              N("");
              Z("Offer recorded in ProjectPilot. Azure DevOps is unchanged.");
              await refresh();
            })}
          >
            <p>
              #{id} · {x?.title}
              <br />
              {candidate.name} · {eff}h · {end}
            </p>
            <label>
              Optional note
              <textarea name="note" maxLength={500} />
            </label>
            <small>
              {b.mode === "azure" ? (
                <label>
                  {candidate.stream} · Local reservation · {candidate.balance}h
                  left after offer. Response window in hours
                  <input
                    name="responseHours"
                    type="number"
                    min={1}
                    max={168}
                    defaultValue={24}
                    required
                  />
                </label>
              ) : (
                "Simulated offer only. No assignment or capacity change."
              )}
            </small>
            <button disabled={busy} className="primary">
              {b.mode === "azure"
                ? "Send to local inbox"
                : "Record pending offer"}
            </button>
          </form>
        )}
      </Modal>
      <Drawer
        open={modal === "plan"}
        onClose={() => !busy && M("")}
        title={person?.name}
        destroyOnHidden
      >
        {error}
        {person && (
          <form
            className="stack"
            onSubmit={submit(async (data) => {
              await api("plan/" + sid + "/" + person.id, {
                scheduled: data.get("scheduled") || null,
                source: data.get("source"),
                work: data.get("work") === "" ? null : Number(data.get("work")),
                leave: data.getAll("leave"),
                holidays: data.getAll("holidays"),
              });
              await refresh();
            })}
          >
            <strong>{person.skills.join(", ")}</strong>Learning ·{" "}
            {person.learning_goals.join(", ")}
            <div>
              {hrs(person.gross)} gross − {hrs(person.leave)} off −{" "}
              {hrs(person.plan.work)} committed{" "}
              {b.mode === "azure" && (
                <span>
                  − {person.held}h reserved − {person.localHours}h accepted
                </span>
              )}{" "}
              = {hrs(person.net)} available
            </div>
            <label>
              Commitment reference
              <input
                name="source"
                maxLength={100}
                defaultValue={person.plan.source || "Manager confirmation"}
              />
            </label>
            <label>
              Commitments begin
              <select
                name="scheduled"
                defaultValue={person.plan.scheduled || ""}
              >
                <option value="">Undated · deduct in full</option>
                {b.days.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label>
              Outstanding commitments excluding local offers (h)
              <input
                type="number"
                step=".01"
                min="0"
                name="work"
                defaultValue={person.plan.work ?? ""}
              />
            </label>
            <small>
              Blank hours mean unknown. Undated commitments take priority over
              new work. Select full days off below.
            </small>
            {(["leave", "holidays"] as const).map((k) => (
              <details key={k}>
                <summary>{k}</summary>
                {b.days.map((day) => (
                  <label key={day}>
                    <input
                      type="checkbox"
                      name={k}
                      value={day}
                      defaultChecked={person.plan[k].includes(day)}
                    />{" "}
                    {day}
                  </label>
                ))}
              </details>
            ))}
            <button className="primary" disabled={busy}>
              Save capacity
            </button>
            <h3>Weekly work history</h3>
            {weeks.map((w) => (
              <details key={w.start}>
                <summary>
                  {w.start} – {w.end}
                </summary>
                {w.entries.map((e) => (
                  <p key={e.date}>
                    {e.date} ·{" "}
                    {e.hours == null ? "Hours not evaluated" : `${e.hours}h`}
                    <br />
                    {e.text}
                  </p>
                ))}
              </details>
            ))}
          </form>
        )}
      </Drawer>
    </div>
  );
}

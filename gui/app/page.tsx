"use client";
import WorkspaceLoading, { Spinner } from "../src/components/WorkspaceLoading";
import React, { useEffect, useState } from "react";
import { Modal, Drawer } from "antd";
import {
  Files,
  Settings,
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
  CalendarDays,
  MessageSquare,
  ArrowUpRight,
  LogOut,
  FileUp,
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
import Login, { AuthUser } from "../src/components/Login";
import DeveloperView from "../src/components/DeveloperView";
import { ThemeToggle } from "../src/components/ThemeProvider";
import { Clock3, CircleAlert, UserCheck, Gauge } from "lucide-react";
import ProjectChat from "../src/components/ProjectChat";
const titles = [
  "Overview",
  "Work items",
  "Team workload",
  "Offers",
  "Ask Pilot",
  "Project documents",
  "Team configuration",
];
const questions = [
  "Which issues threaten delivery?",
  "Why is this item flagged?",
  "Who can take this item?",
  "Why were others excluded?",
  "Which offers are pending?",
];
function groupHistory(rows: Week[]) {
  const periods = new Map<string,Week>();
  for (const row of rows) {
    const key = JSON.stringify([row.start,row.end]);
    const existing = periods.get(key);
    if (existing) existing.entries.push(...row.entries);
    else periods.set(key, {...row, entries:[...row.entries]});
  }
  return Array.from(periods.values()).sort((a,b)=>b.start.localeCompare(a.start));
}

function Workspace() {
  const [b, board] = useState<Board>(),
    [page, P] = useState(0),
    [busy, B] = useState(false),
    [err, E] = useState(""),
    [stamp, T] = useState(""),
    [filter, F] = useState("All"),
    [search, S] = useState(""),
    [id, I] = useState(""),
    [detail, D] = useState(false),
    [detailFrom, setDetailFrom] = useState<number | null>(null),
    [returnToOverview, setReturnToOverview] = useState(false),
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
  const projectFilter = "New & unassigned · All sprints + backlog";
  const projectView = page === 1 && filter === projectFilter;
  async function refresh(sid = b?.s.id || "", key = id, wide = projectView) {
    clear();
    const v = await api<Board & {backlog?: Item[]}>("workspace?sid=" + encodeURIComponent(sid) + (wide ? "&backlog_view=true" : ""));
    if (wide && !Array.isArray(v.backlog)) {
      throw new Error("The backend does not support the all-project backlog yet. Restart the ProjectPilot backend and refresh.");
    }
    board(v);
    T(
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    );
    M("");
    const list = wide ? v.backlog ?? [] : v.items;
    const x = list.find((y) => y.id === key) || list[0];
    if (x) select(x, v);
    else I("");
  }
  useEffect(() => {
    const start = window.setTimeout(() => void run(() => refresh()), 0);
    return () => window.clearTimeout(start);
  }, []);
  function go(i: number, f = "All") {
    const leavingOverview = page === 0 && i !== 0;
    P(i);
    F(f);
    S("");
    D(false);
    setDetailFrom(null);
    setReturnToOverview(leavingOverview);
    Z("");
    window.scrollTo(0, 0);
  }
  function open(x: Item) {
    const origin = page;
    go(1, page === 1 ? filter : "All");
    if (id !== x.id) select(x);
    setDetailFrom(origin);
    D(true);
  }
  async function managerLogout() {
    await api("auth/logout", {});
    location.reload();
  }
  const error = err && (
    <div role="alert" className="pad rose">
      {err} · Displayed data may be stale.{" "}
      <button onClick={() => run(() => refresh())}>Refresh</button>
    </div>
  );
  if (!b)
    return (
      error || <WorkspaceLoading full label="Loading manager workspace…" />
    );
  const visibleItems = projectView ? (b as Board & {backlog?: Item[]}).backlog ?? [] : b.items;
  const x = visibleItems.find((z) => z.id === id),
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
  const visibleTeam = page!==2 ? [] : included
    .filter(
      (d) =>
        matching([d.name, d.team, ...d.skills, ...(d.profile?.tracks ?? [])].join(" ")) &&
        (filter === "All" ||
          filter ===
            (d.net == null
              ? "Unknown"
              : d.net < 0
                ? "Overloaded"
                : d.net < 8
                  ? "Limited"
                  : "8h+")),
    );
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
          id="offer-hours"
          placeholder="Enter hours"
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
          <Spinner />{analyzing ? "Checking experience and capacity…" : "Working…"}
        </div>
      )}
      <aside className="manager-sidebar">
        <div className="brand">
          <span>
            <Compass size={26} />
          </span>
          ProjectPilot <em>AI</em>
        </div>
        <small>WORKSPACE</small>
        <nav>
          {(b.mode === "azure" && b.settings ? [0, 1, 2, 6, 3, 4, 5] : [0, 1, 2, 3, 4]).map(i => {
            const Icon = [LayoutGrid, Layers, Users, Send, MessageSquare, Files, Settings][i];
            return (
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
          );})}
        </nav>
        <footer>
          <div className="manager-card">
            <div className="flex">
            <Avatar name="Pawan Pulivarthi" />
            <strong>
              Pawan Pulivarthi<small>Manager account</small>
            </strong>
            </div>
            <button className="logout-button" onClick={() => void managerLogout()}>
              <LogOut /> Log out
            </button>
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
            <ThemeToggle />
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
                    run(() => refresh("", "", false));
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
                  go(page, filter);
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
                  disabled={busy}
                  style={{maxWidth:"100%", width:"auto"}}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next === projectFilter) {
                      void run(async () => {
                        await refresh(sid, "", true);
                        F(next);
                      });
                    } else F(next);
                  }}
                >
                  {(page === 1
                    ? ["All", "At risk", "Unassigned", ...(b.mode === "azure" ? [projectFilter] : [])]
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
                  {projectView && <p className="pad">All project iterations and backlog · Planning capacity in {b.s.name}. Azure iteration stays unchanged.
                    {!visibleItems.some(i => matching(i.title + i.id)) && " No matching New, unassigned user stories."}</p>}
                  {visibleItems
                    .filter(
                      (i) =>
                        i.kind.toLowerCase() !== "task" &&
                        matching(i.title + i.id) &&
                        (projectView
                          ? i.kind.toLowerCase() === "user story" && i.state.toLowerCase() === "new" && !i.owned
                          : filter === "All" ||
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
                  <button
                    className="back-button"
                    onClick={() => {
                      if (detailFrom === 0) go(0);
                      else D(false);
                    }}
                  >
                    <ArrowLeft />
                    {detailFrom === 0 ? "Back to overview" : "All work items"}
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
                    {b.mode === "azure" && x.offerable && !eff && (
                      <small>Enter estimated hours for one person before sending an offer. You can still preview matches.</small>
                    )}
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
                      ? "Only New, unassigned User Stories with confirmed capacity can receive local offers. Azure assignment writeback is opt-in."
                      : pending
                        ? "Pending offer · " + pending.name
                        : !x.offerable
                          ? "Offers disabled for owned, closed or unsupported items."
                          : null}
                  </section>
                  {projectView && <p>Azure iteration · {(x as Item & {iterationPath?:string}).iterationPath} · Local planning sprint · {b.s.name}</p>}
                  {r && (
                    <Matches
                      owner={x.ownerName}
                      blockedBy={x.owned ? "Already assigned. These matches are for support or review."
                        : !x.offerable ? "Choose a New, unassigned User Story."
                        : !end || end < b.today ? "Choose a current or future deadline in the planning sprint."
                        : busy ? "Checking availability…" : ""}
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
            {page === 1 && !detail && returnToOverview && (
              <button className="back-button" onClick={() => go(0)}>
                <ArrowLeft />
                Back to overview
              </button>
            )}
                {page === 6 && b.mode === "azure" && b.settings && (
                  <TeamConfiguration
                    key={b.project + "/" + b.configRevision}
                    b={b}
                    suggestions={r?.suggestions}
                    refresh={async () => {
                      await refresh();
                      Z(
                        "Team saved in ProjectPilot.",
                      );
                    }}
                    run={run}
                  />
                )}
            {page === 2 && (
              <>
                <section className="pp-roster">
                  <div className="pp-totals">
                    {[
                      {icon:Users, name:"People shown", value:visibleTeam.length},
                      {icon:Clock3,name:"Available hours",value:hrs(Number(visibleTeam.reduce((n,d)=>n+Math.max(0,d.net??0),0).toFixed(2)))},
                      {icon:UserCheck,name:"8h or more free",value:visibleTeam.filter(d=>(d.net??0)>=8).length},
                      {icon:CircleAlert,name:"Overloaded",value:visibleTeam.filter(d=>d.net!=null && d.net<0).length}
                    ].map(({icon:Icon,name,value})=><div key={name}><Icon size={19}/><span>{name}</span><strong>{value}</strong></div>)}
                  </div>
                  <div className="pp-caption"><b><Gauge size={17}/> Sprint capacity</b><small>{visibleTeam.filter(d=>d.net==null).length} unknown · {b.mode==="azure"?"Pending offers reserve hours":"Simulation only"}</small></div>
                  {!visibleTeam.length && <div className="panel pad">No team members match these filters.</div>}
                  {visibleTeam
                    .map((d) => (
                      <button
                        key={d.id}
                        className="pp-person"
                        onClick={() =>
                          run(async () => {
                            W(groupHistory(await api<Week[]>("weeks/" + d.id)));
                            U(d);
                            M("plan");
                          })
                        }
                      >
                        <span className="pp-id"><Avatar name={d.name}/><span><strong>{d.name}</strong>
                          <small>{d.profile?.role || d.role} · {d.profile?.tracks.join(", ") || d.team}</small></span></span>
                        <span className="pp-load">
                          <span><b>{hrs(d.plan.work)} assigned</b> of {hrs(d.gross)} gross</span>
                          <span className="pp-meter" aria-hidden="true">{d.net!=null && <i style={{width:Math.max(0,Math.min(100,100*(1-d.net/Math.max(1,d.gross-d.leave))))+'%'}}/>}</span>
                          <small>{d.assignedItems??0} items · {hrs(d.leave)} off · {d.storyCount??0} stories</small>
                        </span>
                        <span className="pp-offers"><b>{b.offers.filter(o=>o.recipient===d.id).length} pending</b>
                          <small>{d.held??0}h reserved · {d.localHours??0}h accepted</small></span>
                        <span className="pp-free" data-state={d.net==null?'unknown':d.net<0?'over':d.net<8?'low':'free'}>
                          {d.net==null?'Unknown':d.net<0?hrs(-d.net)+' over':hrs(d.net)+(d.adoWork?.missing?' free (est.)':' free')}
                        </span><ChevronRight size={17}/>
                        {d.capacityConflict && <small className="pp-warning">Review commitment hours</small>}
                      </button>
                    ))}
                </section>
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
              <>
              <ProjectChat canObserve />
              <details className="panel pad stack">
                <summary>Guided Q&amp;A · Sprint and work items</summary>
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
                  {b.items.filter((i) => i.kind.toLowerCase() !== "task").map((i) => (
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
              </details>
              </>
            )}
            {page === 5 && <ProjectChat canUpload documentsOnly />}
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
                const result = await api<{ code?: string; delivery: string }>(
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
                  "Offer saved for " + candidate.name + ". " + result.delivery +
                  (result.code ? ". Share this code privately with the recipient · " + result.code : ". Check Offers for their reply."),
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
                ? "Send offer and notify"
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
            className="stack workload-form"
            onSubmit={submit(async (data) => {
              await api("plan/" + sid + "/" + person.id, {
                leave: data.getAll("leave"),
                holidays: data.getAll("holidays"),
              });
              await refresh();
            })}
          >
            <strong>{person.skills.join(", ")}</strong>Learning ·{" "}
            {person.learning_goals?.join(", ") || "None recorded"}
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
            <div className="workload-days-label">
              Days off and holidays
            </div>
            <small>
              Capacity is calculated from approved work, offers, 8-hour working
              days, leave, Sundays, second Saturdays, and public holidays.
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
            <div className="stack workload-drawer">
            <div className="panel pad workload-capacity-card">
              <strong>{person.role}</strong>
              <p>Capacity is calculated from 8h working days. Sundays, the second Saturday, and configured public holidays are excluded.</p>
              <h3>{hrs(person.net)} available</h3>
              <p>{hrs(person.gross)} sprint capacity − {hrs(person.leave)} leave − {hrs(person.plan.work)} assigned − {hrs((person.held??0)+(person.localHours??0))} in offers = {hrs(person.net)} remaining</p>
            </div>
            <div className="panel pad workload-info-card">
              <h3>Assigned work</h3>
              {!!person.adoWork?.missing && <p>
                ProjectPilot used default hours for {person.adoWork.missing} {person.adoWork.missing===1?"item":"items"} without a valid estimate.
                Confirm remaining hours before planning more work.
              </p>}
              <p>{person.assignedItems ?? 0} items · {hrs(person.assignedHours ?? person.plan.work)} committed</p>
              {b.items.filter((item) => item.kind.toLowerCase() !== "task" && item.assignee_email && (person as Dev & { email?: string }).email && item.assignee_email.toLowerCase() === (person as Dev & { email: string }).email.toLowerCase()).map((item) => (
                <p key={item.id}>#{item.id} · {item.title} · {item.remaining == null ? "No Azure estimate" : `${item.remaining}h`}</p>
              ))}
            </div>
            <div className="panel pad workload-info-card workload-offers-card">
              <h3>Pending offers</h3>
              <p>{b.offers.filter((o) => o.recipient === person.id).length} pending stories</p>
            </div>
            <h3 className="workload-history-title">Approved work history</h3>
            {weeks.length ? weeks.map((w) => (
              <details key={JSON.stringify([person.id,w.start,w.end])}>
                <summary>{w.start}{w.end !== w.start && " – " + w.end} · {w.entries.length} {w.entries.length===1?"entry":"entries"}</summary>
                {w.entries.map((e,i) => <p key={e.date+"-"+i}>{e.date} · {e.text}</p>)}
              </details>
            )) : <small>No approved history found.</small>}
          </div>
          </form>
        )}
      </Drawer>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const start = window.setTimeout(() => {
      void api<AuthUser>("auth/me").then(value => { if(live) setUser(value); })
        .catch(() => { if(live) setUser(null); });
    },0);
    return () => { live=false; window.clearTimeout(start); };
  }, []);
  if (user === undefined) return <WorkspaceLoading full label="Checking sign-in…" />;
  if (!user) return <Login onLogin={setUser} />;
  return user.role === "developer" ? <DeveloperView user={user} /> : <Workspace />;
}

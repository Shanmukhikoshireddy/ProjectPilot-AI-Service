import React from "react";
import { PieChart, Pie, Cell } from "recharts";
import {
  ArrowRight,
  ChevronRight,
  Layers,
  ShieldAlert,
  UserRoundX,
  Send,
  CalendarDays,
  Flag,
  Pencil,
  Bug,
  BookOpen,
  Clock3,
} from "lucide-react";
import { Board, Item, fmt } from "../services/api";
export function Row({ x, open }: { x: Item; open: (x: Item) => void }) {
  return (
    <button className="row" onClick={() => open(x)}>
      <span className={"tile " + (x.kind === "Bug" ? "rose" : "blue")}>
        {x.kind === "Bug" ? <Bug /> : <BookOpen />}
      </span>
      <span className="grow">
        <strong>{x.title}</strong>
        <small>
          #{x.id}　·　{x.state}　·　{x.owned ? "Assigned" : "Unassigned"}
        </small>
      </span>
      <span
        className={
          "tag " +
          (x.closed
            ? "green"
            : x.critical
              ? "rose"
              : x.warnings.length
                ? "amber"
                : "gray")
        }
      >
        {x.closed
          ? "Closed"
          : x.critical
            ? "Critical"
            : x.warnings.length
              ? "At risk"
              : "Open"}
      </span>
      <ChevronRight size={15} />
    </button>
  );
}
export default function Overview({
  b,
  open,
  go,
  release,
}: {
  b: Board;
  open: (x: Item) => void;
  go: (i: number, f?: string) => void;
  release: () => void;
}) {
  const risks = b.items
    .filter((x) => x.warnings.length)
    .sort((a, b) => Number(b.critical) - Number(a.critical));
  const done = b.items.filter((x) => x.closed).length,
    pct = Math.round((100 * done) / (b.items.length || 1));
  const groups = [
    "Available · 8h+",
    "Limited · under 8h",
    "Overloaded",
    "Unknown",
  ].map((name, i) => ({
    name,
    value: b.people.filter(
      (p) => (p.net == null ? 3 : p.net < 0 ? 2 : p.net < 8 ? 1 : 0) === i,
    ).length,
    fill: ["#0f9382", "#efaf43", "#e46770", "#becad8"][i],
  }));
  return (
    <>
      <section className="hero">
        <svg
          className="waves"
          viewBox="0 0 800 180"
          preserveAspectRatio="none"
          aria-hidden
        >
          {Array.from({ length: 30 }, (_, i) => (
            <path
              key={i}
              d={
                "M 0 " +
                (170 + 4 * i) +
                " C 310 " +
                (190 - 9 * i) +
                " 530 " +
                (220 + 9 * i) +
                " 810 " +
                (-55 + 6 * i)
              }
            />
          ))}
        </svg>
        <div>
          <div className="flex">
            <h2>{b.s.name}</h2>
            <span className="live">
              ●　
              {!b.s.end
                ? "Undated"
                : b.s.start > b.today
                  ? "Upcoming"
                  : b.s.end < b.today
                    ? "Ended"
                    : "In progress"}
            </span>
          </div>
          <p>
            <CalendarDays /> {fmt(b.s.start)} – {fmt(b.s.end)},{" "}
            {b.s.end.slice(0, 4)}　 <Clock3 /> {b.s.end ? b.days.length : "?"}{" "}
            workdays left
          </p>
          <button className="bare" onClick={release}>
            <Flag />{" "}
            {b.release ? "Release · " + fmt(b.release) : "Set release date"}{" "}
            <Pencil size={13} />
          </button>
        </div>
        <div className="progress">
          <div className="between">
            Sprint completion <b>{pct}%</b>
          </div>
          <div className="track">
            <i style={{ width: pct + "%" }} />
          </div>
          {done} of {b.items.length} work items closed
        </div>
      </section>
      <div className="stats">
        {[Layers, ShieldAlert, UserRoundX, Send].map((Icon, i) => (
          <button
            key={i}
            className="panel stat"
            onClick={() =>
              go(i === 3 ? 3 : 1, ["All", "At risk", "Unassigned", ""][i])
            }
          >
            <div className="between">
              <span
                className={"tile " + ["blue", "rose", "amber", "purple"][i]}
              >
                <Icon />
              </span>
              <ChevronRight size={15} />
            </div>
            <b>
              {
                [
                  b.items.length,
                  risks.length,
                  b.items.filter((x) => !x.closed && !x.owned).length,
                  b.offers.length,
                ][i]
              }
            </b>
            {
              [
                "Work items",
                "Items at risk",
                "Unassigned items",
                "Pending offers",
              ][i]
            }
          </button>
        ))}
      </div>
      <div className="split">
        <section className="panel">
          <div className="pad between">
            <h3>Needs attention</h3>
            <button className="link" onClick={() => go(1, "At risk")}>
              View all <ArrowRight />
            </button>
          </div>
          {risks.slice(0, 5).map((x) => (
            <Row key={x.id} x={x} open={open} />
          ))}
          {!risks.length && (
            <p className="pad">No items triggered the configured risk rules.</p>
          )}
        </section>
        <section className="panel pad">
          <div className="between">
            <h3>Team capacity</h3>
            <button className="link" onClick={() => go(2)}>
              Planner <ArrowRight />
            </button>
          </div>
          <div className="ring">
            <PieChart width={150} height={150}>
              <Pie
                data={groups}
                dataKey="value"
                innerRadius={55}
                outerRadius={69}
                startAngle={90}
                endAngle={-270}
                paddingAngle={2}
                isAnimationActive={false}
              >
                {groups.map((g) => (
                  <Cell key={g.name} fill={g.fill} />
                ))}
              </Pie>
            </PieChart>
            <div>
              <b>{b.people.length}</b>
              <small>Developers</small>
            </div>
          </div>
          {groups.map((g) => (
            <div key={g.name} className="legend between">
              <span>
                <i style={{ background: g.fill }} />
                {g.name}
              </span>
              <strong>{g.value}</strong>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

import "./team.css";
import {Users,UserCheck,UserMinus,Search,SlidersHorizontal,Check,Save} from "lucide-react";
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
  const [search,setSearch] = useState("");
  const visible = b.people.filter(d=>{
    const profile=draft[d.id] || d.profile;
    return (filter==="All" || filter===(profile?.enabled?"Included":"Excluded") || filter===profile?.role)
      && [d.name,profile?.role,...(profile?.tracks??[])].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  });
  const target=settings.target??3;
  const invalid=!Number.isInteger(target)||target<1||target>100;
  return (
    <section className="tc" aria-label="Team configuration">
      <div className="tc-stats">
        {[
          {label:"All members",value:b.people.length,type:"All",Icon:Users},
          {label:"Included",value:included,type:"Included",Icon:UserCheck},
          {label:"Excluded",value:b.people.length-included,type:"Excluded",Icon:UserMinus}
        ].map(({label,value,type,Icon})=><button key={type} aria-pressed={filter===type} onClick={()=>{setFilter(type);setSearch("")}}>
          <Icon size={20}/><span>{label}</span><b>{value}</b>
        </button>)}
      </div>
      <div className="tc-box">
        <h3><SlidersHorizontal size={18}/> Planning defaults</h3>
        <p>Use these technologies when a story leaves the choice open.</p>
        <div className="tc-settings">
          <label>Stories per person · flexible
            <input type="number" min={1} max={100} step={1} value={target||""} aria-invalid={invalid}
              onChange={e=>setSettings({...settings,target:Number(e.target.value)})}/>
          </label>
          {(["backend","frontend"] as const).map(key=><label key={key}>
            {key==="backend"?"Backend":"Frontend"}
            <select value={settings[key]} onChange={e=>setSettings({...settings,[key]:e.target.value})}>
              <option value="">Unconfirmed</option>
              {(key==="backend"?["Python","Java"]:["React","Angular"]).map(t=><option key={t}>{t}</option>)}
            </select>
          </label>)}
        </div>
        {invalid && <small role="alert">Choose a whole number from 1 to 100.</small>}
      </div>
      <div className="tc-tools"><h3>Members <small>{visible.length}</small></h3>
        <div><Search size={16}/><input type="search" aria-label="Search members" value={search} placeholder="Search name, role or skill" onChange={e=>setSearch(e.target.value)}/></div>
        <select aria-label="Show members" value={filter} onChange={e=>setFilter(e.target.value)}>
          {["All","Included","Excluded",...roles].map(r=><option key={r} value={r}>{r==="All"?"All members":r}</option>)}
        </select>
      </div>
      {!visible.length && <div className="tc-box">No matching members. <button className="link" onClick={()=>{setSearch("");setFilter("All")}}>Reset filters</button></div>}
      {visible.map(d=>{
        const p=draft[d.id]||d.profile;
        if(!p||d.mapped===undefined) return <div key={d.id} className="tc-box">{d.name} · Verify employee identity first</div>;
        const edit=(fields:Partial<Profile>)=>setDraft({...draft,[d.id]:{...p,...fields}});
        return <article className="tc-box tc-person" key={d.id} aria-label={d.name}>
          <div className="tc-line">
            <div className="tc-id"><b aria-hidden="true">{d.name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase()}</b>
              <div><strong>{d.name}</strong><small>{d.mapped?"Azure verified":"Directory member · Azure link unverified"}</small></div>
            </div>
            <select aria-label={"Project role for "+d.name} value={p.role} onChange={e=>edit({role:e.target.value,tracks:[]})}>
              {roles.map(r=><option key={r}>{r}</option>)}
            </select>
            <button role="switch" aria-label={"Include "+d.name+" in project"} aria-checked={p.enabled} onClick={()=>edit({enabled:!p.enabled})}>
              {p.enabled?"Included":"Excluded"}<i/>
            </button>
          </div>
          {p.role==="Developer" && <div className="tc-skills">
            {options.map(t=>{
              const active=p.tracks.includes(t);
              return <button key={t} aria-pressed={active} onClick={()=>{
                const tracks=active?p.tracks.filter(x=>x!==t && !(t==="Frontend" && ["React","Angular"].includes(x))):[...p.tracks,t];
                if(!active && ["React","Angular"].includes(t) && !tracks.includes("Frontend")) tracks.push("Frontend");
                edit({tracks});
              }}>{active && <Check size={14}/>}{t}</button>
            })}
          </div>}
          {p.role==="Developer" && !!suggestions?.[d.id]?.length && <small>Review suggestions from recent analysis · {suggestions[d.id].join(", ")}</small>}
        </article>
      })}
      <div className="tc-box tc-save">
        <small role="status">{saving?"Saving…":changed?"Unsaved changes":"Changes apply only to ProjectPilot."}</small>
        <button disabled={!changed||saving} onClick={()=>{setDraft({});setSettings(b.settings!)}}>Discard edits</button>
        <button className="primary" disabled={saving||invalid||(!changed&&!b.people.some(d=>d.profile?.enabled&&!d.configured&&d.mapped!==undefined))}
          onClick={()=>run(async()=>{
            setSaving(true);
            try {
              await api("team-config",{profiles,settings,revision:b.configRevision});
              await refresh();
            } finally {setSaving(false)}
          })}><Save size={16}/>Save team</button>
      </div>
    </section>
  );
}

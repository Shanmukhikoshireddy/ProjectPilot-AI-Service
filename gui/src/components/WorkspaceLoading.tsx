"use client";
import { useEffect, useState } from "react";
import "./workspace-loading.css";

export function Spinner() {
  return <span aria-hidden="true" className="ppSpin" />;
}

export default function WorkspaceLoading({ label, full=false }: {label:string; full?:boolean}) {
  const [slow,setSlow]=useState(false);
  useEffect(()=>{
    const id=window.setTimeout(()=>setSlow(true),6000);
    return ()=>window.clearTimeout(id);
  },[]);
  return <div className={full?"ppLoad ppFull":"ppLoad"} role="status" aria-live="polite">
    <div className="ppWait"><Spinner/><strong>{label}</strong></div>
    {slow && <small>This is taking longer than usual. Your request is still running.</small>}
    <div className="ppSkeleton" aria-hidden="true"><i/><i/><i/><i/><i/></div>
  </div>;
}

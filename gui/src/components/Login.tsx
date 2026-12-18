"use client";
import "./developer-workspace.css";
import { Spinner } from "./WorkspaceLoading";
import { Compass, Eye, EyeOff, Layers, Users, Sparkles } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { api } from "../services/api";
import { ThemeToggle } from "./ThemeProvider";
export type AuthUser = { email: string; name: string; role: "manager" | "developer" };
type Mode = "signin" | "signup" | "forgot" | "reset";
export default function Login({ onLogin }: { onLogin: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => { const t = new URLSearchParams(window.location.hash.slice(1)).get("reset"); if(t){setToken(t);setMode("reset");window.history.replaceState(null,"",window.location.pathname + window.location.search);} }, []);
  function change(next: Mode) { setMode(next); setError(""); setNotice(""); setPassword(""); setShow(false); }
  async function submit(e: FormEvent) {
    e.preventDefault(); if(busy)return; setBusy(true); setError(""); setNotice("");
    try {
      if(mode === "forgot") { await api("auth/forgot-password", {email}); setNotice("If an eligible account exists, a reset link will be sent to your email."); }
      else if(mode === "reset") { await api("auth/reset-password", {token,password}); change("signin"); setNotice("Password updated. Please sign in."); }
      else { if(mode === "signup") await api("auth/signup", {email,password,name}); onLogin(await api<AuthUser>("auth/login", {email,password})); }
    } catch(err) { setError(err instanceof Error ? err.message : "Unable to complete request"); } finally {setBusy(false);}
  }
  return <div className="ppdev sign auth-redesign">
    <div className="auth-visual">
      <div className="auth-brand"><Compass/> ProjectPilot <span>AI</span></div>
      <div className="auth-hero">
        <small>DELIVERY WORKSPACE</small>
        <h1>Plan smarter.<br/>Deliver together.</h1>
        <p>See what needs attention, check team capacity and agree on the next assignment.</p>
        <div className="auth-art">
          <div><Layers/><strong>Work items</strong><span>Review stories and risks</span></div>
          <div><Users/><strong>Team capacity</strong><span>Check available hours</span></div>
          <div><Sparkles/><strong>Ask Pilot</strong><span>Explore project details</span></div>
        </div>
      </div>
      <div className="auth-foot">ProjectPilot AI &nbsp; / &nbsp; Delivery planning</div>
    </div>
    <div className="auth-form-side"><div className="auth-theme"><ThemeToggle/></div><form className="sheet" onSubmit={submit}>
      <div className="auth-brand auth-mobile-brand"><Compass/> ProjectPilot <span>AI</span></div>
      <h1>{({signin:"Welcome back",signup:"Create your account",forgot:"Forgot password?",reset:"Set a new password"})[mode]}</h1>
      <p>{mode === "signup" ? "Create a developer account with your work email." : mode === "forgot" ? "Enter your email to request a reset link." : mode === "reset" ? "Choose a new password for your account." : "Sign in to your delivery workspace."}</p>
      {(mode === "signin" || mode === "signup") && <div className="auth-tabs"><button type="button" disabled={busy} aria-pressed={mode === "signin"} onClick={()=>change("signin")}>Sign in</button><button type="button" disabled={busy} aria-pressed={mode === "signup"} onClick={()=>change("signup")}>Sign up</button></div>}
      {mode === "signup" && <label>Full name<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required maxLength={120}/></label>}
      {mode !== "reset" && <label>Work email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} placeholder="you@company.com"/></label>}
      {mode !== "forgot" && <label>Password<div className="auth-password"><input type={show?"text":"password"} autoComplete={mode === "signin"?"current-password":"new-password"} value={password} onChange={e=>setPassword(e.target.value)} required minLength={mode === "signin"?1:12} maxLength={200}/><button type="button" onClick={()=>setShow(!show)} aria-label={show?"Hide password":"Show password"}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>}
      {mode === "signin" && <button className="link auth-forgot" type="button" disabled={busy} onClick={()=>change("forgot")}>Forgot password?</button>}
      {error && <div role="alert" className="pad rose">{error}</div>}{notice && <div role="status" className="pad green">{notice}</div>}
      <button className="solid" disabled={busy} type="submit">{busy?<><Spinner/>{mode==="signin"?"Signing in…":"Please wait…"}</>:({signin:"Sign in",signup:"Create account",forgot:"Send reset link",reset:"Reset password"})[mode]}</button>
      {(mode === "forgot" || mode === "reset") && <button className="link" type="button" disabled={busy} onClick={()=>change("signin")}>Back to sign in</button>}
    </form></div></div>;
}

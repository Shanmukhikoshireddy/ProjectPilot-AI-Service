"use client";
import { FormEvent, useState } from "react";
import { api } from "../services/api";

export type AuthUser = { email: string; name: string; role: "manager" | "developer" };

export default function Login({ onLogin }: { onLogin: (user: AuthUser) => void }) {
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      if (signup) await api("auth/signup", { email, password, name });
      const user = await api<AuthUser>("auth/login", { email, password });
      onLogin(user);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to sign in"); }
  }
  return <main className="auth-shell"><form className="auth-card" onSubmit={submit}>
    <div className="brand">ProjectPilot <em>AI</em></div>
    <h1>{signup ? "Create developer account" : "Welcome back"}</h1>
    <p>{signup ? "Use your company email and choose your password." : "Sign in to continue to your workspace."}</p>
    {signup && <label>Name<input value={name} onChange={e => setName(e.target.value)} required /></label>}
    <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
    <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
    {error && <div className="pad rose">{error}</div>}
    <button className="primary" type="submit">{signup ? "Create account" : "Sign in"}</button>
    <button className="link" type="button" onClick={() => setSignup(!signup)}>{signup ? "Already have an account? Sign in" : "Create developer account"}</button>
  </form></main>;
}

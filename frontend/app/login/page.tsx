"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { apiBaseUrl } from "../../lib/apiBase";

export default function LoginPage() {
  const router = useRouter();
  const apiOrigin = apiBaseUrl().replace(/\/api\/?$/, "");
  const [email, setEmail] = useState("admin@example.com");
  const [password, setPassword] = useState("admin123");
  const [result, setResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setResult(null);

    try {
      const response = await fetch(`${apiOrigin}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body?.error?.message || `Login failed (${response.status})`);
      }
      if (typeof body.token === "string") {
        sessionStorage.setItem("gd_token", body.token);
      }
      setResult(`Signed in as ${body.user?.email ?? email}.`);
      router.push("/books");
    } catch (err: unknown) {
      setResult(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid">
      <section className="card">
        <h1 style={{ marginTop: 0 }}>Login</h1>
        <p className="p">
          The seeded demo admin is admin@example.com / admin123. Change that password before this
          system holds real company records. New accounts need a password of at least 12 characters.
        </p>
        <form onSubmit={onSubmit}>
          <div className="field">
            <label>Email</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <div className="field">
            <label>Password</label>
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" />
          </div>
          <div className="btnRow" style={{ marginTop: 14 }}>
            <button className="btn btnPrimary" type="submit" disabled={loading}>
              {loading ? "Signing in…" : "Login"}
            </button>
          </div>
        </form>
        {result ? <p className="p" style={{ marginTop: 12 }}>{result}</p> : null}
      </section>
    </div>
  );
}

import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { AuthConfig } from "@meknovia/shared";
import { api } from "../../lib/api.js";
import { Button, Panel, Spinner } from "../../components/ui.js";
import { useAuthStore } from "../../state/auth.js";

export function Login() {
  const navigate = useNavigate();
  const { login, loginMfa, loading, error } = useAuthStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  // Only offer "Forgot password?" when the server can really send email.
  const cfg = useQuery({ queryKey: ["auth-config"], queryFn: () => api.get<AuthConfig>("/auth/config"), staleTime: 60_000 });

  /** Where to go after signing in: only paths inside the app, never another site. */
  const nextPath = () => {
    const n = new URLSearchParams(window.location.search).get("next") ?? "";
    return /^\/app(\/[A-Za-z0-9/_-]*)?$/.test(n) ? n : "/app";
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const challenge = await login(email, password);
      if (challenge) {
        setMfaToken(challenge.mfaToken);
        setPassword("");
        return;
      }
      navigate(nextPath());
    } catch {
      /* error shown via store */
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!mfaToken) return;
    try {
      await loginMfa(mfaToken, code);
      navigate(nextPath());
    } catch {
      /* error shown via store; an expired challenge needs a fresh password step */
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-bg-main px-4 py-12">
      <Panel className="w-full max-w-sm p-8">
        {mfaToken ? (
          <>
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-accent-primary/10 text-accent-text">
              <ShieldCheck size={18} />
            </div>
            <h1 className="mb-1 text-xl font-semibold">Two-factor check</h1>
            <p className="mb-6 text-sm text-text-secondary">
              {useRecovery ? "Enter one of your recovery codes. Each code works once." : "Enter the 6-digit code from your authenticator app."}
            </p>
            <form onSubmit={submitCode} className="space-y-4">
              <Field label={useRecovery ? "Recovery code" : "Authentication code"}>
                <input
                  required
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="input font-mono tracking-widest"
                  inputMode={useRecovery ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  pattern={useRecovery ? "[A-Za-z0-9]{4}-[A-Za-z0-9]{4}" : "\\d{6}"}
                  maxLength={useRecovery ? 9 : 6}
                  placeholder={useRecovery ? "xxxx-xxxx" : "123456"}
                />
              </Field>
              {error && <p role="alert" className="text-sm text-error">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? <Spinner /> : "Verify and log in"}
              </Button>
            </form>
            <div className="mt-6 flex justify-between text-sm">
              <button type="button" className="text-accent-text hover:underline" onClick={() => { setUseRecovery((v) => !v); setCode(""); }}>
                {useRecovery ? "Use authenticator code" : "Use a recovery code"}
              </button>
              <button type="button" className="text-text-secondary hover:underline" onClick={() => { setMfaToken(null); setCode(""); }}>
                Start over
              </button>
            </div>
          </>
        ) : (
          <>
            <h1 className="mb-1 text-xl font-semibold">Welcome back</h1>
            <p className="mb-6 text-sm text-text-secondary">Log in to your Meknovia workspace.</p>
            <form onSubmit={submit} className="space-y-4">
              <Field label="Email">
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input" autoComplete="email" />
              </Field>
              <Field label="Password">
                <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="input" autoComplete="current-password" />
                {cfg.data?.passwordReset && (
                  <Link to="/forgot-password" className="mt-1.5 inline-block text-xs text-accent-text hover:underline">Forgot password?</Link>
                )}
              </Field>
              {error && <p role="alert" className="text-sm text-error">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? <Spinner /> : "Log in"}
              </Button>
            </form>
            <p className="mt-6 text-center text-sm text-text-secondary">
              No account?{" "}
              <Link to="/register" className="text-accent-text hover:underline">
                Create one
              </Link>
            </p>
          </>
        )}
      </Panel>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-text-secondary">{label}</span>
      {children}
    </label>
  );
}

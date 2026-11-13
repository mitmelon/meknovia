import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, MailCheck, TriangleAlert } from "lucide-react";
import { api, ApiError } from "../../lib/api.js";
import { Button, Panel, Spinner } from "../../components/ui.js";
import { Field } from "./Login.js";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-bg-main px-4 py-12">
      <Panel className="w-full max-w-sm p-8">{children}</Panel>
    </div>
  );
}
const msg = (e: unknown) => (e instanceof ApiError ? e.message : e ? "Something went wrong. Try again." : null);

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const send = useMutation({ mutationFn: () => api.post("/auth/password/forgot", { email }) });
  return (
    <Shell>
      {send.isSuccess ? (
        <>
          <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-accent-primary/10 text-accent-text"><MailCheck size={18} /></div>
          <h1 className="mb-1 text-xl font-semibold">Check your email</h1>
          <p className="mb-6 text-sm text-text-secondary">If an account exists for that address, a reset link is on its way. It works once and expires in 30 minutes.</p>
          <Link to="/login" className="text-sm text-accent-text hover:underline">Back to log in</Link>
        </>
      ) : (
        <>
          <h1 className="mb-1 text-xl font-semibold">Reset your password</h1>
          <p className="mb-6 text-sm text-text-secondary">Enter your email and we'll send you a link to choose a new password.</p>
          <form onSubmit={(e) => { e.preventDefault(); send.mutate(); }} className="space-y-4">
            <Field label="Email">
              <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className="input" autoComplete="email" />
            </Field>
            {send.error && <p role="alert" className="text-sm text-error">{msg(send.error)}</p>}
            <Button type="submit" className="w-full" disabled={send.isPending}>{send.isPending ? <Spinner /> : "Send reset link"}</Button>
          </form>
          <p className="mt-6 text-center text-sm text-text-secondary"><Link to="/login" className="text-accent-text hover:underline">Back to log in</Link></p>
        </>
      )}
    </Shell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const reset = useMutation({ mutationFn: () => api.post("/auth/password/reset", { token, newPassword: pw }) });
  const mismatch = again.length > 0 && pw !== again;
  if (!token) {
    return (
      <Shell>
        <h1 className="mb-1 text-xl font-semibold">Link incomplete</h1>
        <p className="mb-6 text-sm text-text-secondary">This page needs the link from your email. <Link to="/forgot-password" className="text-accent-text hover:underline">Ask for a new one</Link>.</p>
      </Shell>
    );
  }
  if (reset.isSuccess) {
    return (
      <Shell>
        <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-accent-primary/10 text-accent-text"><CheckCircle2 size={18} /></div>
        <h1 className="mb-1 text-xl font-semibold">Password changed</h1>
        <p className="mb-6 text-sm text-text-secondary">You've been signed out everywhere. Log in with your new password.</p>
        <Button className="w-full" onClick={() => navigate("/login")}>Log in</Button>
      </Shell>
    );
  }
  return (
    <Shell>
      <h1 className="mb-1 text-xl font-semibold">Choose a new password</h1>
      <p className="mb-6 text-sm text-text-secondary">At least 10 characters.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (!mismatch) reset.mutate(); }} className="space-y-4">
        <Field label="New password"><input type="password" required minLength={10} autoFocus value={pw} onChange={(e) => setPw(e.target.value)} className="input" autoComplete="new-password" /></Field>
        <Field label="Repeat it"><input type="password" required value={again} onChange={(e) => setAgain(e.target.value)} className="input" autoComplete="new-password" /></Field>
        {mismatch && <p role="alert" className="text-sm text-error">The two passwords don't match.</p>}
        {reset.error && <p role="alert" className="text-sm text-error">{msg(reset.error)}</p>}
        <Button type="submit" className="w-full" disabled={reset.isPending || mismatch}>{reset.isPending ? <Spinner /> : "Change password"}</Button>
      </form>
    </Shell>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const fired = useRef(false);
  const verify = useMutation({ mutationFn: () => api.post("/auth/email/verify", { token }) });
  useEffect(() => {
    // Once only: React strict mode would otherwise spend the single-use link twice.
    if (token && !fired.current) {
      fired.current = true;
      verify.mutate();
    }
  }, [token, verify]);
  return (
    <Shell>
      {verify.isSuccess ? (
        <>
          <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-accent-primary/10 text-accent-text"><CheckCircle2 size={18} /></div>
          <h1 className="mb-1 text-xl font-semibold">Email confirmed</h1>
          <p className="mb-6 text-sm text-text-secondary">Thanks. Your address is verified.</p>
          <Link to="/app" className="text-sm text-accent-text hover:underline">Go to your projects</Link>
        </>
      ) : !token || verify.isError ? (
        <>
          <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-error/10 text-error"><TriangleAlert size={18} /></div>
          <h1 className="mb-1 text-xl font-semibold">Couldn't confirm</h1>
          <p className="mb-6 text-sm text-text-secondary">{token ? msg(verify.error) : "This page needs the link from your email."} You can ask for a new one in Settings.</p>
          <Link to="/app/settings/account" className="text-sm text-accent-text hover:underline">Open Settings</Link>
        </>
      ) : (
        <div className="flex items-center gap-2 text-sm text-text-secondary"><Spinner /> Confirming your email…</div>
      )}
    </Shell>
  );
}

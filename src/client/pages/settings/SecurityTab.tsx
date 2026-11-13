import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ShieldOff } from "lucide-react";
import type { AuditEvent, SecurityStatus } from "@meknovia/shared";
import { timeAgo } from "../../lib/format.js";
import { api } from "../../lib/api.js";
import { Badge, Button, Spinner } from "../../components/ui.js";
import { Group, Note, Page, Row } from "./kit.js";

export function SecurityTab() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["security"], queryFn: () => api.get<SecurityStatus>("/auth/security") });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["security"] });
    qc.invalidateQueries({ queryKey: ["security-activity"] });
  };
  return (
    <Page title="Security" intro="Protect your account and the keys and projects inside it.">
      <PasswordGroup onChanged={refresh} />
      {status.isLoading ? <Spinner /> : status.data && <TwoFactor status={status.data} refresh={refresh} />}
      {status.data && <Sessions status={status.data} refresh={refresh} />}
      <Activity />
    </Page>
  );
}

function PasswordGroup({ onChanged }: { onChanged(): void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const change = useMutation({
    mutationFn: () => api.post("/auth/password", { currentPassword: current, newPassword: next }),
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setConfirm("");
      onChanged();
    },
  });
  const mismatch = confirm.length > 0 && next !== confirm;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!mismatch && next.length >= 10) change.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Group title="Password" footer="Changing your password signs out your other devices.">
        <Row label="Current password"><input type="password" aria-label="Current password" required value={current} onChange={(e) => setCurrent(e.target.value)} className="input w-64" autoComplete="current-password" /></Row>
        <Row label="New password" hint="At least 10 characters."><input type="password" aria-label="New password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} className="input w-64" autoComplete="new-password" /></Row>
        <Row label="Confirm new password"><input type="password" aria-label="Confirm new password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} className="input w-64" autoComplete="new-password" aria-invalid={mismatch} /></Row>
      </Group>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={change.isPending || mismatch || next.length < 10 || !current}>{change.isPending ? <Spinner /> : "Update password"}</Button>
        {mismatch ? <p className="text-xs text-error">Passwords don't match</p> : <Note error={change.error} ok={change.isSuccess ? "Password changed." : null} />}
      </div>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone(): void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="anim-rise rounded-xl border border-warning/30 bg-warning/5 p-4">
      <p className="mb-3 text-sm text-text-secondary">Save these recovery codes somewhere safe. Each one works once if you lose your authenticator app. They won't be shown again.</p>
      <ul className="mb-4 grid grid-cols-2 gap-1.5 font-mono text-sm sm:grid-cols-5" aria-label="Recovery codes">
        {codes.map((c) => <li key={c} className="rounded-lg bg-bg-main px-2 py-1.5 text-center">{c}</li>)}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(codes.join("\n")); setCopied(true); }}>
          {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy codes"}
        </Button>
        <Button size="sm" onClick={onDone}>I've saved them</Button>
      </div>
    </div>
  );
}

function TwoFactor({ status, refresh }: { status: SecurityStatus; refresh(): void }) {
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"idle" | "disable" | "regenerate">("idle");

  const begin = useMutation({
    mutationFn: () => api.post<{ secret: string; otpauthUrl: string; qrDataUrl: string }>("/auth/2fa/setup"),
    onSuccess: (d) => setSetup(d),
  });
  const confirm = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>("/auth/2fa/confirm", { code: code.trim() }),
    onSuccess: (d) => {
      setCodes(d.recoveryCodes);
      setSetup(null);
      setCode("");
      refresh();
    },
  });
  const disable = useMutation({
    mutationFn: () => api.post("/auth/2fa/disable", { password, code: code.trim() }),
    onSuccess: () => {
      setMode("idle");
      setPassword("");
      setCode("");
      refresh();
    },
  });
  const regenerate = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>("/auth/2fa/recovery-codes", { code: code.trim() }),
    onSuccess: (d) => {
      setCodes(d.recoveryCodes);
      setMode("idle");
      setCode("");
      refresh();
    },
  });

  return (
    <div className="space-y-3">
      <Group title="Two-factor authentication" footer="Use an authenticator app such as Google Authenticator, 1Password or Aegis.">
        <Row label="Authenticator app" hint={status.totpEnabled ? `${status.recoveryCodesRemaining} recovery codes left` : "Ask for a code when you sign in."}>
          {status.totpEnabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
        </Row>
      </Group>

      {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}

      {!codes && !status.totpEnabled && !setup && (
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={() => begin.mutate()} disabled={begin.isPending}>{begin.isPending ? <Spinner /> : "Set up two-factor"}</Button>
          <Note error={begin.error} />
        </div>
      )}

      {setup && (
        <form className="anim-rise flex flex-col gap-5 rounded-xl border border-border-subtle/70 bg-bg-panel p-4 sm:flex-row" onSubmit={(e) => { e.preventDefault(); confirm.mutate(); }}>
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={180} height={180} className="h-[180px] w-[180px] shrink-0 rounded-lg bg-white p-1" />
          <div className="min-w-0 flex-1 space-y-3">
            <p className="text-sm text-text-secondary">Scan the code with your authenticator app, or enter this key by hand:</p>
            <code className="block break-all rounded-lg bg-bg-main px-2.5 py-1.5 font-mono text-xs">{setup.secret}</code>
            <label className="block text-xs font-medium text-text-secondary">Code from the app
              <input required value={code} onChange={(e) => setCode(e.target.value)} className="input mt-1.5 w-40 font-mono tracking-widest" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" aria-label="Code from the app" />
            </label>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" disabled={confirm.isPending}>{confirm.isPending ? <Spinner /> : "Turn on"}</Button>
              <Button size="sm" variant="ghost" onClick={() => { setSetup(null); setCode(""); }}>Cancel</Button>
              <Note error={confirm.error} />
            </div>
          </div>
        </form>
      )}

      {!codes && status.totpEnabled && mode === "idle" && (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setMode("regenerate")}>New recovery codes</Button>
          <Button size="sm" variant="danger" onClick={() => setMode("disable")}><ShieldOff size={13} /> Turn off</Button>
        </div>
      )}

      {status.totpEnabled && mode !== "idle" && (
        <form className="anim-rise space-y-3 rounded-xl border border-border-subtle/70 bg-bg-panel p-4" onSubmit={(e) => { e.preventDefault(); (mode === "disable" ? disable : regenerate).mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            {mode === "disable" && (
              <label className="block text-xs font-medium text-text-secondary">Password
                <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="input mt-1.5" autoComplete="current-password" aria-label="Password" />
              </label>
            )}
            <label className="block text-xs font-medium text-text-secondary">Authenticator or recovery code
              <input required value={code} onChange={(e) => setCode(e.target.value)} className="input mt-1.5 font-mono" autoComplete="one-time-code" maxLength={9} aria-label="Authenticator or recovery code" />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" variant={mode === "disable" ? "danger" : "primary"} disabled={disable.isPending || regenerate.isPending}>{mode === "disable" ? "Turn off 2FA" : "Generate codes"}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setMode("idle"); setCode(""); setPassword(""); disable.reset(); regenerate.reset(); }}>Cancel</Button>
            <Note error={disable.error ?? regenerate.error} />
          </div>
        </form>
      )}
    </div>
  );
}

function Sessions({ status, refresh }: { status: SecurityStatus; refresh(): void }) {
  const revoke = useMutation({ mutationFn: () => api.post<{ ended: number }>("/auth/sessions/revoke-others"), onSuccess: refresh });
  const others = Math.max(0, status.activeSessions - 1);
  return (
    <Group title="Where you're signed in">
      <Row
        label={`${status.activeSessions} active session${status.activeSessions === 1 ? "" : "s"}`}
        hint={status.passwordChangedAt ? `Password last changed ${new Date(status.passwordChangedAt).toLocaleDateString()}` : "This device is one of them."}
      >
        <div className="flex items-center gap-3">
          <Note error={revoke.error} ok={revoke.isSuccess ? `Signed out ${revoke.data.ended} other session${revoke.data.ended === 1 ? "" : "s"}` : null} />
          <Button size="sm" variant="secondary" disabled={others === 0 || revoke.isPending} onClick={() => revoke.mutate()}>Sign out other devices</Button>
        </div>
      </Row>
    </Group>
  );
}

function Activity() {
  const q = useQuery({ queryKey: ["security-activity"], queryFn: () => api.get<AuditEvent[]>("/auth/activity") });
  return (
    <Group title="Recent security activity" footer="Sign-ins, failed attempts and changes to your account, kept for 400 days. If you see something you don't recognise, change your password and sign out other devices.">
      {q.isLoading ? (
        <Row label={<Spinner />} />
      ) : !q.data?.length ? (
        <Row label="Nothing yet" />
      ) : (
        q.data.slice(0, 12).map((e) => (
          <Row
            key={e.id}
            label={<span className={e.type === "login_failed" ? "text-error" : ""}>{e.label}</span>}
            hint={[e.detail, e.device, e.ip].filter(Boolean).join(" · ") || undefined}
          >
            <span className="text-xs text-text-muted" title={new Date(e.at).toLocaleString()}>{timeAgo(e.at)}</span>
          </Row>
        ))
      )}
    </Group>
  );
}

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, ShieldCheck, ShieldOff, Trash2, User as UserIcon, Zap } from "lucide-react";
import {
  CREDENTIAL_LABELS,
  CREDENTIAL_PROVIDERS,
  EXPERIENCE_LEVEL_LABELS,
  type CredentialProvider,
  type CredentialSummary,
  type SecurityStatus,
  type User,
} from "@meknovia/shared";
import { api, ApiError } from "../lib/api.js";
import { Badge, Button, Panel, Spinner } from "../components/ui.js";
import { useAuthStore } from "../state/auth.js";
import { Field } from "./auth/Login.js";

export function Settings() {
  const { user, fetchMe } = useAuthStore();
  useEffect(() => {
    if (!user) void fetchMe();
  }, [user, fetchMe]);

  const { data: profile, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<User>("/auth/me"),
    enabled: !!user,
  });

  const u = profile ?? user;
  if (isLoading && !u) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-8 py-10">
      <h1 className="text-2xl font-bold">Settings</h1>

      <Section icon={UserIcon} title="Profile">
        <Panel className="divide-y divide-border-subtle">
          <Row label="Email" value={u?.email} />
          <Row label="Display name" value={u?.displayName ?? "—"} />
          <Row label="Country" value={u?.country ?? "—"} />
          <Row label="Currency" value={u?.currency ?? "—"} />
          <Row label="Experience level" value={u?.experienceLevel ? EXPERIENCE_LEVEL_LABELS[u.experienceLevel] : "—"} />
          <Row label="Interests" value={(u?.interests ?? []).join(", ") || "—"} />
        </Panel>
      </Section>

      <SecurityCard />
      <ApiKeysCard />
    </div>
  );
}

function Section({ icon: Icon, title, subtitle, children }: { icon: typeof UserIcon; title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`s-${title}`}>
      <div className="mb-3 flex items-center gap-2">
        <Icon size={16} className="text-accent-primary" />
        <h2 id={`s-${title}`} className="text-base font-semibold">{title}</h2>
      </div>
      {subtitle && <p className="-mt-1 mb-3 text-xs leading-relaxed text-text-secondary">{subtitle}</p>}
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <span className="text-sm text-text-secondary">{label}</span>
      <span className="font-mono text-sm text-text-primary">{value ?? "—"}</span>
    </div>
  );
}

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : e ? "Something went wrong" : null);

function Msg({ error, ok }: { error?: unknown; ok?: string | null }) {
  const m = errMsg(error);
  if (m) return <p role="alert" className="text-xs text-error">{m}</p>;
  if (ok) return <p role="status" className="flex items-center gap-1 text-xs text-success"><Check size={12} /> {ok}</p>;
  return null;
}

// ---------------------------------------------------------------------------
// Security: password + two-factor
// ---------------------------------------------------------------------------

function SecurityCard() {
  const status = useQuery({ queryKey: ["security"], queryFn: () => api.get<SecurityStatus>("/auth/security") });
  return (
    <Section icon={ShieldCheck} title="Security">
      <div className="space-y-4">
        <PasswordForm onChanged={() => status.refetch()} />
        {status.isLoading ? <Panel className="p-4"><Spinner /></Panel> : status.data && <TwoFactor status={status.data} />}
        {status.data && (
          <p className="text-xs text-text-muted">
            {status.data.activeSessions} active session{status.data.activeSessions === 1 ? "" : "s"}
            {status.data.passwordChangedAt ? ` · password last changed ${new Date(status.data.passwordChangedAt).toLocaleDateString()}` : ""}
          </p>
        )}
      </div>
    </Section>
  );
}

function PasswordForm({ onChanged }: { onChanged(): void }) {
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

  function submit(e: FormEvent) {
    e.preventDefault();
    if (mismatch || next.length < 10) return;
    change.mutate();
  }

  return (
    <Panel className="p-4">
      <h3 className="mb-3 text-sm font-medium">Change password</h3>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
        <Field label="Current password">
          <input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} className="input" autoComplete="current-password" />
        </Field>
        <Field label="New password (10+ characters)">
          <input type="password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} className="input" autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password">
          <input type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} className="input" autoComplete="new-password" aria-invalid={mismatch} />
        </Field>
        <div className="flex items-center gap-3 sm:col-span-3">
          <Button type="submit" size="sm" disabled={change.isPending || mismatch || next.length < 10 || !current}>
            {change.isPending ? <Spinner /> : "Update password"}
          </Button>
          {mismatch ? <p className="text-xs text-error">Passwords don't match</p> : <Msg error={change.error} ok={change.isSuccess ? "Password changed. Other sessions were signed out." : null} />}
        </div>
      </form>
    </Panel>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone(): void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="anim-rise rounded-md border border-warning/30 bg-warning/5 p-3">
      <p className="mb-2 text-xs text-text-secondary">
        Save these recovery codes somewhere safe. Each one works once if you lose your authenticator. They won't be shown again.
      </p>
      <ul className="mb-3 grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-5" aria-label="Recovery codes">
        {codes.map((c) => <li key={c} className="rounded bg-bg-main px-2 py-1 text-center">{c}</li>)}
      </ul>
      <div className="flex gap-2">
        <Button size="xs" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(codes.join("\n")); setCopied(true); }}>
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy codes"}
        </Button>
        <Button size="xs" onClick={onDone}>I've saved them</Button>
      </div>
    </div>
  );
}

function TwoFactor({ status }: { status: SecurityStatus }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["security"] });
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
    <Panel className="p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Two-factor authentication</h3>
          <p className="text-xs text-text-secondary">Authenticator app codes (TOTP), e.g. Google Authenticator, 1Password, Aegis.</p>
        </div>
        {status.totpEnabled ? <Badge tone="success">On · {status.recoveryCodesRemaining} recovery codes left</Badge> : <Badge>Off</Badge>}
      </div>

      {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}

      {!codes && !status.totpEnabled && !setup && (
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={() => begin.mutate()} disabled={begin.isPending}>{begin.isPending ? <Spinner /> : "Set up two-factor"}</Button>
          <Msg error={begin.error} />
        </div>
      )}

      {setup && (
        <form
          className="anim-rise flex flex-col gap-4 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            confirm.mutate();
          }}
        >
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={180} height={180} className="h-[180px] w-[180px] shrink-0 rounded-md bg-white p-1" />
          <div className="min-w-0 flex-1 space-y-3">
            <p className="text-xs text-text-secondary">Scan the code with your authenticator app, or enter this key manually:</p>
            <code className="block break-all rounded bg-bg-main px-2 py-1 font-mono text-xs">{setup.secret}</code>
            <Field label="Code from the app">
              <input required value={code} onChange={(e) => setCode(e.target.value)} className="input w-40 font-mono tracking-widest" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" />
            </Field>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" disabled={confirm.isPending}>{confirm.isPending ? <Spinner /> : "Turn on"}</Button>
              <Button size="sm" variant="ghost" onClick={() => { setSetup(null); setCode(""); }}>Cancel</Button>
              <Msg error={confirm.error} />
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
        <form
          className="anim-rise grid gap-3 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            (mode === "disable" ? disable : regenerate).mutate();
          }}
        >
          {mode === "disable" && (
            <Field label="Password">
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="input" autoComplete="current-password" />
            </Field>
          )}
          <Field label="Authenticator or recovery code">
            <input required value={code} onChange={(e) => setCode(e.target.value)} className="input font-mono" autoComplete="one-time-code" maxLength={9} />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm" variant={mode === "disable" ? "danger" : "primary"} disabled={disable.isPending || regenerate.isPending}>
              {mode === "disable" ? "Turn off 2FA" : "Generate codes"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setMode("idle"); setCode(""); setPassword(""); disable.reset(); regenerate.reset(); }}>Cancel</Button>
          </div>
          <div className="sm:col-span-3"><Msg error={disable.error ?? regenerate.error} /></div>
        </form>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Bring-your-own API keys
// ---------------------------------------------------------------------------

type FieldName = "model" | "fastModel" | "baseUrl" | "region" | "sttModel" | "ttsModel" | "ttsVoice";
const PROVIDER_FIELDS: Record<CredentialProvider, { fields: FieldName[]; required?: FieldName[]; placeholders: Partial<Record<FieldName, string>>; note: string }> = {
  google: { fields: ["model", "fastModel", "ttsVoice"], placeholders: { model: "gemini-3.8-flash", fastModel: "gemini-3.5-flash-lite", ttsVoice: "Kore" }, note: "Key from Google AI Studio. Also powers voice (speech-to-text and Gemini TTS)." },
  meta: { fields: ["model", "fastModel"], placeholders: { model: "muse-spark-1.3", fastModel: "muse-ember-1.0" }, note: "Meta Model API key. Also enables Muse Image and Muse Voice speech-to-text." },
  bedrock: { fields: ["region", "model", "fastModel"], placeholders: { region: "us-east-1", model: "global.anthropic.claude-sonnet-5-5", fastModel: "global.amazon.nova-2-lite-v1:0" }, note: "Amazon Bedrock API key (bearer token). Models must be enabled in your AWS account." },
  openai: { fields: ["baseUrl", "model", "fastModel", "sttModel", "ttsModel", "ttsVoice"], required: ["model"], placeholders: { baseUrl: "https://api.openai.com/v1", model: "required", sttModel: "default on api.openai.com; required elsewhere", ttsModel: "default on api.openai.com; required elsewhere", ttsVoice: "marin" }, note: "Any OpenAI-compatible endpoint (https, public address). Speech models enable voice." },
  anthropic: { fields: ["model", "fastModel"], required: ["model"], placeholders: { model: "required" }, note: "Anthropic API key." },
  mouser: { fields: [], placeholders: {}, note: "Mouser Search API key. Enables real part prices, stock and buy links." },
};
const FIELD_LABELS: Record<FieldName, string> = { model: "Model", fastModel: "Fast model", baseUrl: "Base URL", region: "AWS region", sttModel: "Speech-to-text model", ttsModel: "Text-to-speech model", ttsVoice: "Voice" };

function ApiKeysCard() {
  const list = useQuery({ queryKey: ["credentials"], queryFn: () => api.get<CredentialSummary[]>("/account/credentials") });
  return (
    <Section
      icon={KeyRound}
      title="Your API keys"
      subtitle="Keys you add here override the server defaults for your account only. They're encrypted on the server, used only from the server, and never sent back to the browser (only the last 4 characters are shown)."
    >
      {list.isLoading ? (
        <Panel className="p-4"><Spinner /></Panel>
      ) : (
        <div className="space-y-3">
          {CREDENTIAL_PROVIDERS.map((p) => <ProviderKey key={p} provider={p} saved={list.data?.find((c) => c.provider === p) ?? null} />)}
        </div>
      )}
    </Section>
  );
}

function ProviderKey({ provider, saved }: { provider: CredentialProvider; saved: CredentialSummary | null }) {
  const qc = useQueryClient();
  const cfg = PROVIDER_FIELDS[provider];
  const [open, setOpen] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [values, setValues] = useState<Partial<Record<FieldName, string>>>({});
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["credentials"] });
    qc.invalidateQueries({ queryKey: ["ai-status"] });
    qc.invalidateQueries({ queryKey: ["voice-status"] });
  };

  const save = useMutation({
    mutationFn: () => {
      const extra = Object.fromEntries(cfg.fields.map((f) => [f, values[f]?.trim()]).filter(([, v]) => v));
      return api.put<CredentialSummary>("/account/credentials", { provider, apiKey: apiKey.trim(), ...extra });
    },
    onSuccess: () => {
      setApiKey("");
      setOpen(false);
      test.reset();
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: () => api.delete(`/account/credentials/${provider}`), onSuccess: () => { test.reset(); refresh(); } });
  const test = useMutation({ mutationFn: () => api.post<{ ok: true; detail: string }>(`/account/credentials/${provider}/test`) });

  function startEdit() {
    setValues({ model: saved?.model ?? "", fastModel: saved?.fastModel ?? "", baseUrl: saved?.baseUrl ?? "", region: saved?.region ?? "", sttModel: saved?.sttModel ?? "", ttsModel: saved?.ttsModel ?? "", ttsVoice: saved?.ttsVoice ?? "" });
    setOpen(true);
  }

  return (
    <Panel className="p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium">{CREDENTIAL_LABELS[provider]}</h3>
            {saved ? <Badge tone="success" className="font-mono">•••• {saved.last4}</Badge> : <Badge>Not set</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-text-muted">
            {saved
              ? [saved.region, saved.model, saved.fastModel, saved.sttModel && `stt ${saved.sttModel}`, saved.ttsModel && `tts ${saved.ttsModel}`].filter(Boolean).join(" · ") || cfg.note
              : cfg.note}
            {saved?.lastUsedAt ? ` · last used ${new Date(saved.lastUsedAt).toLocaleDateString()}` : ""}
          </p>
        </div>
        {saved && !open && (
          <>
            <Button size="xs" variant="secondary" onClick={() => test.mutate()} disabled={test.isPending}>
              {test.isPending ? <Spinner /> : <Zap size={12} />} Test
            </Button>
            <Button size="xs" variant="ghost" onClick={() => remove.mutate()} disabled={remove.isPending} aria-label={`Remove ${CREDENTIAL_LABELS[provider]} key`}>
              <Trash2 size={12} />
            </Button>
          </>
        )}
        {!open && <Button size="xs" variant={saved ? "ghost" : "secondary"} onClick={startEdit}>{saved ? "Replace" : "Add key"}</Button>}
      </div>

      {!open && <div className="mt-2"><Msg error={test.error ?? remove.error} ok={test.data?.detail ?? null} /></div>}

      {open && (
        <form
          className="anim-rise mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="API key">
            <input type="password" required minLength={8} value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="input font-mono" autoComplete="off" spellCheck={false} />
          </Field>
          {cfg.fields.map((f) => (
            <Field key={f} label={`${FIELD_LABELS[f]}${cfg.required?.includes(f) ? "" : " (optional)"}`}>
              <input
                value={values[f] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
                required={cfg.required?.includes(f)}
                type={f === "baseUrl" ? "url" : "text"}
                placeholder={cfg.placeholders[f]}
                className="input font-mono"
                spellCheck={false}
              />
            </Field>
          ))}
          <div className="flex items-center gap-2 sm:col-span-2">
            <Button type="submit" size="sm" disabled={save.isPending}>{save.isPending ? <Spinner /> : "Save key"}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setApiKey(""); save.reset(); }}>Cancel</Button>
            <Msg error={save.error} />
          </div>
        </form>
      )}
    </Panel>
  );
}

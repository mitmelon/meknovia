import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, Zap } from "lucide-react";
import {
  AI_PROVIDER_LABELS,
  CREDENTIAL_LABELS,
  CREDENTIAL_PROVIDERS,
  type CredentialProvider,
  type CredentialSummary,
} from "@meknovia/shared";
import { api } from "../../lib/api.js";
import { Badge, Button, Spinner } from "../../components/ui.js";
import { useAiStatus } from "../../hooks/useAiStatus.js";
import { Group, Note, Page, Row } from "./kit.js";

type FieldName = "model" | "fastModel" | "baseUrl" | "region" | "sttModel" | "ttsModel" | "ttsVoice";

const PROVIDERS: Record<CredentialProvider, { fields: FieldName[]; required?: FieldName[]; placeholders: Partial<Record<FieldName, string>>; note: string }> = {
  google: { fields: ["model", "fastModel", "ttsVoice"], placeholders: { model: "gemini-3.8-flash", fastModel: "gemini-3.5-flash-lite", ttsVoice: "Kore" }, note: "Chat, vision, video, speech-to-text and text-to-speech. Key from Google AI Studio." },
  meta: { fields: ["model", "fastModel"], placeholders: { model: "muse-spark-1.3", fastModel: "muse-ember-1.0" }, note: "Chat, vision, concept images (Muse Image) and speech-to-text (Muse Voice)." },
  bedrock: { fields: ["region", "model", "fastModel"], placeholders: { region: "us-east-1", model: "global.anthropic.claude-sonnet-5-5", fastModel: "global.amazon.nova-2-lite-v1:0" }, note: "Amazon Bedrock API key. The models must be enabled in your AWS account." },
  openai: { fields: ["baseUrl", "model", "fastModel", "sttModel", "ttsModel", "ttsVoice"], required: ["model"], placeholders: { baseUrl: "https://api.openai.com/v1", model: "required", sttModel: "default on api.openai.com", ttsModel: "default on api.openai.com", ttsVoice: "marin" }, note: "OpenAI or any OpenAI-compatible server. A custom address must be https and public." },
  anthropic: { fields: ["model", "fastModel"], required: ["model"], placeholders: { model: "required" }, note: "Anthropic API key." },
  mouser: { fields: [], placeholders: {}, note: "Mouser Search API key. Gives real part prices, stock and buy links." },
  parallel: { fields: [], placeholders: {}, note: "Parallel web search key (parallel.ai). Finds where to buy tools and equipment, with real links. Prices are only shown when a page really states one." },
};
const LABELS: Record<FieldName, string> = { model: "Model", fastModel: "Fast model", baseUrl: "Base URL", region: "AWS region", sttModel: "Speech-to-text model", ttsModel: "Text-to-speech model", ttsVoice: "Voice" };

export function ProvidersTab() {
  const list = useQuery({ queryKey: ["credentials"], queryFn: () => api.get<CredentialSummary[]>("/account/credentials") });
  const ai = useAiStatus();
  const active = ai.data?.providers.filter((p) => p.available) ?? [];
  return (
    <Page title="AI providers & keys" intro="Bring your own keys. They override the server's defaults for your account only, are encrypted on the server, used only from the server, and never sent back to your browser (only the last 4 characters are shown).">
      <Group title="In use right now" footer="The assistant, research, planning and voice use the first available provider, with your own keys ranked first.">
        {active.length === 0 ? (
          <Row label="No AI provider is configured" hint="Everything else in MEKNOVIA still works. Add a key below to turn on the assistant, planning and voice." />
        ) : (
          active.map((p) => (
            <Row key={p.provider} label={AI_PROVIDER_LABELS[p.provider]} hint={[p.model, p.fastModel].filter(Boolean).join(" · ")}>
              <Badge tone={p.source === "user" ? "accent" : "neutral"}>{p.source === "user" ? "Your key" : "Server key"}</Badge>
            </Row>
          ))
        )}
      </Group>

      {list.isLoading ? (
        <Spinner />
      ) : (
        <div className="space-y-3">
          <h2 className="px-1 text-[13px] font-medium text-text-secondary">Your keys</h2>
          {CREDENTIAL_PROVIDERS.map((p) => <ProviderKey key={p} provider={p} saved={list.data?.find((c) => c.provider === p) ?? null} />)}
        </div>
      )}
    </Page>
  );
}

function ProviderKey({ provider, saved }: { provider: CredentialProvider; saved: CredentialSummary | null }) {
  const qc = useQueryClient();
  const cfg = PROVIDERS[provider];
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
    setValues({
      model: saved?.model ?? "", fastModel: saved?.fastModel ?? "", baseUrl: saved?.baseUrl ?? "", region: saved?.region ?? "",
      sttModel: saved?.sttModel ?? "", ttsModel: saved?.ttsModel ?? "", ttsVoice: saved?.ttsVoice ?? "",
    });
    setOpen(true);
  }

  const summary = saved
    ? [saved.region, saved.model, saved.fastModel, saved.sttModel && `stt ${saved.sttModel}`, saved.ttsModel && `tts ${saved.ttsModel}`].filter(Boolean).join(" · ") || cfg.note
    : cfg.note;

  return (
    <div className="overflow-hidden rounded-xl border border-border-subtle/70 bg-bg-panel">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-medium">
            {CREDENTIAL_LABELS[provider]}
            {saved ? <Badge tone="success" className="font-mono">•••• {saved.last4}</Badge> : <Badge>Not set</Badge>}
          </div>
          <p className="mt-0.5 text-xs leading-snug text-text-muted">{summary}{saved?.lastUsedAt ? ` · last used ${new Date(saved.lastUsedAt).toLocaleDateString()}` : ""}</p>
        </div>
        {saved && !open && (
          <>
            <Button size="xs" variant="secondary" onClick={() => test.mutate()} disabled={test.isPending}>{test.isPending ? <Spinner /> : <Zap size={12} />} Test</Button>
            <Button size="xs" variant="ghost" onClick={() => remove.mutate()} disabled={remove.isPending} aria-label={`Remove ${CREDENTIAL_LABELS[provider]} key`}><Trash2 size={13} /></Button>
          </>
        )}
        {!open && <Button size="xs" variant={saved ? "ghost" : "secondary"} onClick={startEdit}>{saved ? "Replace" : "Add key"}</Button>}
      </div>
      {!open && (test.error || remove.error || test.data) && <div className="px-4 pb-3"><Note error={test.error ?? remove.error} ok={test.data?.detail ?? null} /></div>}

      {open && (
        <form className="anim-fade grid gap-3 border-t border-border-subtle/70 px-4 py-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <label className="block text-xs font-medium text-text-secondary">API key
            <input type="password" required minLength={8} value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="input mt-1.5 font-mono" autoComplete="off" spellCheck={false} aria-label="API key" />
          </label>
          {cfg.fields.map((f) => (
            <label key={f} className="block text-xs font-medium text-text-secondary">
              {LABELS[f]}{cfg.required?.includes(f) ? "" : " (optional)"}
              <input
                value={values[f] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
                required={cfg.required?.includes(f)}
                type={f === "baseUrl" ? "url" : "text"}
                placeholder={cfg.placeholders[f]}
                className="input mt-1.5 font-mono"
                spellCheck={false}
                aria-label={LABELS[f]}
              />
            </label>
          ))}
          <div className="flex items-center gap-2 sm:col-span-2">
            <Button type="submit" size="sm" disabled={save.isPending}>{save.isPending ? <Spinner /> : "Save key"}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setApiKey(""); save.reset(); }}>Cancel</Button>
            <Note error={save.error} />
          </div>
        </form>
      )}
    </div>
  );
}

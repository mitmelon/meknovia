import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthConfig } from "@meknovia/shared";
import { EXPERIENCE_LEVELS, EXPERIENCE_LEVEL_LABELS, type ExperienceLevel, type User } from "@meknovia/shared";
import { api } from "../../lib/api.js";
import { Button } from "../../components/ui.js";
import { useAuthStore } from "../../state/auth.js";
import { Group, Note, Page, Row } from "./kit.js";

const EXPLANATION = [
  { id: "simple", label: "Simple", hint: "Plain language, few assumptions" },
  { id: "detailed", label: "Detailed", hint: "Full explanations with reasons" },
  { id: "technical", label: "Technical", hint: "Terse, assumes engineering background" },
] as const;

export function AccountTab() {
  const user = useAuthStore((s) => s.user);
  const qc = useQueryClient();
  const [form, setForm] = useState({ displayName: "", country: "", currency: "", experienceLevel: "beginner" as ExperienceLevel, explanationLevel: "detailed" as (typeof EXPLANATION)[number]["id"], interests: "" });

  useEffect(() => {
    if (!user) return;
    setForm({
      displayName: user.displayName ?? "",
      country: user.country ?? "",
      currency: user.currency ?? "",
      experienceLevel: user.experienceLevel ?? "beginner",
      explanationLevel: user.explanationLevel ?? "detailed",
      interests: (user.interests ?? []).join(", "),
    });
  }, [user]);

  const save = useMutation({
    mutationFn: () =>
      api.patch<User>("/auth/profile", {
        displayName: form.displayName.trim(),
        country: form.country.trim().toUpperCase(),
        currency: form.currency.trim().toUpperCase(),
        experienceLevel: form.experienceLevel,
        explanationLevel: form.explanationLevel,
        interests: form.interests.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20),
      }),
    onSuccess: (u) => {
      useAuthStore.setState({ user: u });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
  });

  const cfg = useQuery({ queryKey: ["auth-config"], queryFn: () => api.get<AuthConfig>("/auth/config"), staleTime: 60_000 });
  const resend = useMutation({ mutationFn: () => api.post("/auth/email/resend") });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const initials = (user?.displayName ?? user?.email ?? "?").slice(0, 2).toUpperCase();
  const valid = form.displayName.trim().length >= 2 && /^[A-Za-z]{2}$/.test(form.country.trim()) && /^[A-Za-z]{3}$/.test(form.currency.trim());

  return (
    <Page title="Account" intro="How MEKNOVIA addresses you, and how it tailors explanations and prices. None of this is shown to other people.">
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-bg-elevated text-xl font-semibold">{initials}</div>
        <div className="min-w-0">
          <div className="truncate text-lg font-medium">{user?.displayName ?? "Your account"}</div>
          <div className="truncate text-sm text-text-secondary">{user?.email}</div>
        </div>
      </div>

      <form
        className="space-y-8"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <Group title="Profile">
          <Row label="Name"><input aria-label="Display name" className="input w-64" value={form.displayName} onChange={(e) => set("displayName", e.target.value)} maxLength={80} /></Row>
          <Row
            label="Email"
            hint={
              user?.emailVerified
                ? "Confirmed. Used to sign in; changing it isn't available yet."
                : cfg.data?.emailVerification
                  ? "Not confirmed yet. We sent a link when you signed up."
                  : "Used to sign in. Email confirmation isn't set up on this server."
            }
          >
            <div className="flex items-center gap-3">
              <span className="text-sm text-text-secondary">{user?.email}</span>
              {!user?.emailVerified && cfg.data?.emailVerification && (
                <Button type="button" variant="secondary" disabled={resend.isPending || resend.isSuccess} onClick={() => resend.mutate()}>
                  {resend.isSuccess ? "Sent" : "Send confirmation link"}
                </Button>
              )}
            </div>
            <Note error={resend.error} />
          </Row>
          <Row label="Country" hint="Two-letter code, e.g. NG, GB, US. Used for supplier and shipping hints."><input aria-label="Country" className="input w-24 uppercase" value={form.country} onChange={(e) => set("country", e.target.value)} maxLength={2} /></Row>
          <Row label="Currency" hint="Three-letter code. Prices are shown in it."><input aria-label="Currency" className="input w-24 uppercase" value={form.currency} onChange={(e) => set("currency", e.target.value)} maxLength={3} /></Row>
        </Group>

        <Group title="How MEKNOVIA explains things" footer="Your level shapes the explanations, not what you're allowed to do.">
          <Row label="Experience">
            <select aria-label="Experience" className="input w-56" value={form.experienceLevel} onChange={(e) => set("experienceLevel", e.target.value as ExperienceLevel)}>
              {EXPERIENCE_LEVELS.map((l) => <option key={l} value={l}>{EXPERIENCE_LEVEL_LABELS[l]}</option>)}
            </select>
          </Row>
          <Row label="Explanations" hint={EXPLANATION.find((e) => e.id === form.explanationLevel)?.hint}>
            <select aria-label="Explanations" className="input w-56" value={form.explanationLevel} onChange={(e) => set("explanationLevel", e.target.value as typeof form.explanationLevel)}>
              {EXPLANATION.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </Row>
          <Row label="Interests" hint="Comma-separated, e.g. radio, robotics, vintage computers." stack>
            <input aria-label="Interests" className="input" value={form.interests} onChange={(e) => set("interests", e.target.value)} />
          </Row>
        </Group>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? "Saving…" : "Save changes"}</Button>
          {!valid && <span className="text-xs text-text-muted">Name, a 2-letter country and a 3-letter currency are needed.</span>}
          <Note error={save.error} ok={save.isSuccess ? "Saved" : null} />
        </div>
      </form>
    </Page>
  );
}

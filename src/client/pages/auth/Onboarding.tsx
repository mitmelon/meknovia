import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button, Panel, Spinner } from "../../components/ui.js";
import { useAuthStore } from "../../state/auth.js";
import { Field } from "./Login.js";
import {
  EXPERIENCE_LEVELS,
  EXPERIENCE_LEVEL_LABELS,
} from "@meknovia/shared";

export function Onboarding() {
  const navigate = useNavigate();
  const { user, checked, fetchMe, onboard, loading, error } = useAuthStore();
  useEffect(() => {
    if (!checked) void fetchMe();
  }, [checked, fetchMe]);

  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [country, setCountry] = useState(user?.country ?? "");
  const [currency, setCurrency] = useState(user?.currency ?? "USD");
  const [experienceLevel, setExperienceLevel] =
    useState<(typeof EXPERIENCE_LEVELS)[number]>("beginner");
  const [interests, setInterests] = useState(user?.interests ?? []);
  const [explanationLevel, setExplanationLevel] = useState<"simple" | "detailed" | "technical">("detailed");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await onboard({ displayName, country, currency, experienceLevel, interests, explanationLevel });
      navigate("/app");
    } catch {
      /* error shown via store */
    }
  }

  if (checked && !user) return <Navigate to="/login" replace />;

  return (
    <div className="flex min-h-full items-center justify-center bg-bg-main px-4 py-12">
      <Panel className="w-full max-w-lg p-8">
        <h1 className="mb-1 text-xl font-semibold">Welcome to Meknovia</h1>
        <p className="mb-6 text-sm text-text-secondary">
          A few details so we can tailor explanations and procurement estimates.
          You can change these anytime in settings.
        </p>
        <form onSubmit={submit} className="space-y-5">
          <Field label="Display name">
            <input
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="input"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Country (2-letter)">
              <input
                required
                maxLength={2}
                value={country}
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
                className="input"
                placeholder="NG"
              />
            </Field>
            <Field label="Currency (3-letter)">
              <input
                required
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="input"
                placeholder="NGN"
              />
            </Field>
          </div>
          <Field label="Engineering experience">
            <select
              value={experienceLevel}
              onChange={(e) => setExperienceLevel(e.target.value as typeof experienceLevel)}
              className="input"
            >
              {EXPERIENCE_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {EXPERIENCE_LEVEL_LABELS[lvl]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Preferred explanation level">
            <select
              value={explanationLevel}
              onChange={(e) => setExplanationLevel(e.target.value as typeof explanationLevel)}
              className="input"
            >
              <option value="simple">Simple</option>
              <option value="detailed">Detailed</option>
              <option value="technical">Technical</option>
            </select>
          </Field>
          <Field label="Areas of interest (comma-separated)">
            <input
              value={interests.join(", ")}
              onChange={(e) =>
                setInterests(
                  e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                )
              }
              className="input"
              placeholder="Electronics, Mechanical, Vintage radio"
            />
          </Field>
          {error && <p className="text-sm text-error">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? <Spinner /> : "Continue to workspace"}
          </Button>
        </form>
      </Panel>
    </div>
  );
}

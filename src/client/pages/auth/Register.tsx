import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Panel, Spinner } from "../../components/ui.js";
import { useAuthStore } from "../../state/auth.js";
import { Field } from "./Login.js";

export function Register() {
  const navigate = useNavigate();
  const { register, loading, error } = useAuthStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await register(email, password, displayName || undefined);
      navigate("/onboarding");
    } catch {
      /* error shown via store */
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-bg-main px-4 py-12">
      <Panel className="w-full max-w-sm p-8">
        <h1 className="mb-1 text-xl font-semibold">Create your account</h1>
        <p className="mb-6 text-sm text-text-secondary">
          Start building in seconds. You can finish your profile after.
        </p>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
              autoComplete="email"
            />
          </Field>
          <Field label="Password (min 8 characters)">
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input"
              autoComplete="new-password"
            />
          </Field>
          <Field label="Display name (optional)">
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="input"
            />
          </Field>
          {error && <p className="text-sm text-error">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? <Spinner /> : "Create account"}
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-text-secondary">
          Already registered?{" "}
          <Link to="/login" className="text-accent-primary hover:underline">
            Log in
          </Link>
        </p>
      </Panel>
    </div>
  );
}

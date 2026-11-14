import { useEffect } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../state/auth.js";
import { ThemeToggle } from "../components/ThemeToggle.js";

/** Read-only pages anyone can open: the community catalogue and published projects. */
export function PublicLayout() {
  const { user, checked, fetchMe } = useAuthStore();
  const loc = useLocation();
  useEffect(() => {
    if (!checked) void fetchMe();
  }, [checked, fetchMe]);
  const next = encodeURIComponent(`/app${loc.pathname}`);
  return (
    <div className="flex h-full flex-col bg-bg-main">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border-subtle bg-bg-panel px-4">
        <Link to="/" className="text-sm font-semibold tracking-[0.2em]">MEKNOVIA</Link>
        <span className="text-xs text-text-muted">Community</span>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <Link to={`/app${loc.pathname}`} className="rounded-full bg-accent-primary px-3.5 py-1.5 text-[13px] font-medium text-on-accent">Open in MEKNOVIA</Link>
          ) : (
            <>
              <Link to={`/login?next=${next}`} className="px-2 text-[13px] text-text-secondary hover:text-text-primary">Sign in</Link>
              <Link to="/register" className="rounded-full bg-accent-primary px-3.5 py-1.5 text-[13px] font-medium text-on-accent">Create an account</Link>
            </>
          )}
        </div>
      </header>
      <main className="min-h-0 flex-1"><Outlet /></main>
    </div>
  );
}

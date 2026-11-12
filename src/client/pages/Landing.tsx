import { Link } from "react-router-dom";
import {
  ArrowRight,
  Bot,
  Code2,
  Compass,
  FlaskConical,
  FolderOpen,
  GraduationCap,
  Lightbulb,
  Search,
  Share2,
  Usb,
} from "lucide-react";
import { Button } from "../components/ui.js";
import { LogoMark, Wordmark } from "../components/Logo.js";

const SECTIONS = [
  { icon: Compass, title: "Recover forgotten technology", body: "Upload a photo, patent or historical drawing. Research it, see what's known and what's missing, and plan a rebuild." },
  { icon: Lightbulb, title: "Turn ideas into buildable designs", body: "Start from a description, sketch or photo and develop it into a coordinated engineering project." },
  { icon: GraduationCap, title: "Learn while building", body: "Explanations adapt to your experience. You don't need to know electronics or code to start." },
  { icon: Code2, title: "Program your inventions", body: "Connect your board over USB, watch its serial output, and get firmware help from an assistant that knows your project." },
  { icon: FlaskConical, title: "Test and improve", body: "Keep measurements, test outcomes and troubleshooting history with the project, not lost in a chat." },
  { icon: Share2, title: "Share engineering knowledge", body: "Publishing and forking with clear verification levels is on the roadmap." },
];

export function Landing() {
  return (
    <div className="h-full overflow-y-auto bg-bg-main text-text-primary">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Wordmark />
        <nav className="flex items-center gap-2">
          <Link to="/login" className="focus-ring rounded px-3 py-1.5 text-sm text-text-secondary hover:text-text-primary">Log in</Link>
          <Link to="/register"><Button size="sm">Start building</Button></Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-16 pt-12 md:pt-20">
        <div className="anim-rise max-w-3xl">
          <p className="mb-4 font-mono text-xs uppercase tracking-[.2em] text-accent-primary">Invention · Reconstruction · Restoration</p>
          <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl md:text-6xl">
            Build what the world forgot.
            <br />
            <span className="text-accent-primary">Invent what it hasn&apos;t seen.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-text-secondary">
            Bring an idea, an old invention or a broken machine. MEKNOVIA helps you research it, engineer it, source its components, build it, program it and bring it to life.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/register"><Button size="lg">Start building <ArrowRight size={18} /></Button></Link>
            <Link to="/app/discover"><Button size="lg" variant="secondary">Explore inventions</Button></Link>
          </div>
        </div>

        <WorkspacePreview />
      </section>

      <section className="border-t border-border-subtle">
        <div className="stagger mx-auto grid max-w-6xl gap-px px-6 py-16 sm:grid-cols-2 lg:grid-cols-3">
          {SECTIONS.map(({ icon: Icon, title, body }) => (
            <div key={title} className="group rounded-lg p-6 transition-colors hover:bg-bg-panel">
              <Icon className="mb-4 text-accent-primary transition-transform group-hover:scale-110" size={22} />
              <h3 className="mb-2 text-base font-semibold">{title}</h3>
              <p className="text-sm leading-relaxed text-text-secondary">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-border-subtle py-8 text-center text-xs text-text-muted">
        MEKNOVIA · Build what the world forgot. Invent what it hasn&apos;t seen.
      </footer>
    </div>
  );
}

/** Illustrative mock of the IDE built from the real design tokens (labelled, not a screenshot of user data). */
function WorkspacePreview() {
  return (
    <figure className="anim-rise mt-14 [animation-delay:.1s]">
      <div className="overflow-hidden rounded-xl border border-border-subtle bg-bg-sidebar shadow-2xl shadow-black/50" aria-hidden>
        <div className="flex h-8 items-center gap-2 border-b border-border-subtle px-3">
          <LogoMark size={14} />
          <span className="font-mono text-[10px] tracking-widest text-text-muted">MEKNOVIA</span>
          <span className="mx-auto h-4 w-64 rounded border border-border-subtle bg-bg-main" />
        </div>
        <div className="grid h-72 grid-cols-[2.5rem_11rem_1fr_15rem] text-[11px] md:h-80">
          <div className="flex flex-col items-center gap-3 border-r border-border-subtle py-3 text-text-muted">
            <FolderOpen size={14} className="text-accent-primary" /><Search size={14} /><Usb size={14} /><Bot size={14} />
          </div>
          <div className="space-y-1 border-r border-border-subtle p-2 text-text-secondary">
            {["Overview", "Files", "Research", "Engineering", "Hardware", "Software", "Testing"].map((s, i) => (
              <div key={s} className={i === 2 ? "rounded bg-accent-primary/10 px-2 py-0.5 text-text-primary" : "px-2 py-0.5"}>{s}</div>
            ))}
          </div>
          <div className="blueprint space-y-2 p-4">
            <div className="h-3 w-40 rounded bg-text-primary/80" />
            <div className="h-2 w-72 max-w-full rounded bg-text-muted/40" />
            <div className="mt-4 rounded border border-accent-primary/30 bg-accent-primary/5 p-3">
              <div className="mb-2 h-1 w-full overflow-hidden rounded bg-bg-elevated"><div className="h-full w-2/3 bg-accent-primary" /></div>
              <div className="h-2 w-48 rounded bg-text-muted/40" />
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2">
              {[0, 1, 2].map((i) => <div key={i} className="aspect-video rounded border border-border-subtle bg-bg-panel" />)}
            </div>
          </div>
          <div className="space-y-2 border-l border-border-subtle p-3">
            <div className="ml-6 h-8 rounded bg-accent-primary/10" />
            <div className="h-14 rounded bg-bg-panel" />
            <div className="h-6 rounded border border-border-subtle bg-bg-main font-mono text-[9px] text-success">
              <span className="px-2 leading-6">rst:0x1 (POWERON_RESET)</span>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-text-muted">Illustration of the project workspace</figcaption>
    </figure>
  );
}

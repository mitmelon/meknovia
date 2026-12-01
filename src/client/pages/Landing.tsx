import { Link } from "react-router-dom";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "../components/ui.js";
import { Wordmark } from "../components/Logo.js";
import { ThemeToggle } from "../components/ThemeToggle.js";
import { useResolvedTheme } from "../state/theme.js";

/** Real screenshots of the product (generated with `npm run docs:screenshots`), one per theme. */
function Shot({ name, alt, eager }: { name: string; alt: string; eager?: boolean }) {
  const theme = useResolvedTheme();
  return (
    <img
      src={`/screens/${theme}-${name}.webp`}
      alt={alt}
      width={1440}
      height={900}
      loading={eager ? "eager" : "lazy"}
      className="w-full rounded-2xl border border-border-subtle bg-bg-panel shadow-2xl shadow-black/20"
    />
  );
}

const STEPS = ["Research", "Design", "Parts", "Build", "Program", "Test", "Share"];

const ROWS: { title: string; body: string; shot: string; alt: string; points: string[] }[] = [
  {
    title: "Build it one step at a time",
    body: "MEKNOVIA turns your project into stages and small steps, written from your own circuit, parts and firmware. You tick them off, add notes, and attach photos as you go.",
    shot: "build",
    alt: "The Build screen showing stages, steps, and progress",
    points: ["A safety rating on every step, and a gate on dangerous ones", "Photos are evidence, never marked as proof", "The assistant knows which step you're on"],
  },
  {
    title: "See the circuit and the case",
    body: "Your wiring becomes a diagram, and your parts become a 3D model you can turn around and inspect. Download the enclosure as a printable file.",
    shot: "circuit",
    alt: "A circuit diagram with the Arduino, LED, buzzer and soil probe",
    points: ["Parts modelled from real dimensions, labelled as measured or estimated", "Printable enclosure with real holes", "Flow animation shows how the parts connect"],
  },
  {
    title: "Compile it. Run it. Then trust it a little.",
    body: "Firmware is built with a real toolchain in a locked-down container, for whatever hardware you're using, old or new. Where an emulator exists, it runs your build.",
    shot: "simulate",
    alt: "The simulator running compiled firmware with pin states and serial output",
    points: ["Arduino, PlatformIO and retro toolchains (8051, 6502, Z80 and more)", "Results from the emulator are labelled as simulation", "A pass on real hardware is always yours to record"],
  },
];

const HONEST = [
  { title: "Nothing is invented", body: "Prices come from real supplier listings. Datasheet values come from the part. When something is unknown, MEKNOVIA says so." },
  { title: "Everything is labelled", body: "Draft, generated, compiled, simulated, or verified by you on real hardware. A file never claims more than was checked." },
  { title: "Safety is built in", body: "Mains power, batteries, lasers and moving parts are flagged, with acknowledgements for dangerous steps. It's guidance, not certified engineering." },
];

export function Landing() {
  return (
    <div className="h-full overflow-y-auto bg-bg-main text-text-primary">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Wordmark />
        <nav className="flex items-center gap-1.5">
          <ThemeToggle />
          <a href="https://zionmatrix.gitbook.io/meknovia/" target="_blank" rel="noopener noreferrer" className="focus-ring rounded-full px-3.5 py-1.5 text-sm text-text-secondary hover:text-text-primary">Docs</a>
          <Link to="/login" className="focus-ring rounded-full px-3.5 py-1.5 text-sm text-text-secondary hover:text-text-primary">Log in</Link>
          <Link to="/register"><Button size="sm">Start building</Button></Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-8 pt-14 md:pt-24">
        <div className="anim-rise max-w-4xl">
          <h1 className="text-4xl font-semibold leading-[1.06] tracking-tight sm:text-5xl md:text-6xl">
            Build what the world forgot.
            <span className="block text-text-muted">Invent what it hasn&apos;t seen.</span>
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-relaxed text-text-secondary">
            Bring an idea, an old invention or a broken machine. MEKNOVIA helps you research it, design it, find the parts, build it, program it and test it, all in one workspace.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/register"><Button size="lg">Start building <ArrowRight size={17} /></Button></Link>
            <Link to="/login"><Button size="lg" variant="secondary">Log in</Button></Link>
          </div>
        </div>
        <div className="anim-rise mt-16 [animation-delay:.1s]">
          <Shot name="hero" alt="The MEKNOVIA workspace showing a 3D model of a soil moisture alarm in its enclosure" eager />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-14" aria-label="From idea to working device">
        <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-text-secondary">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-3">
              <span className={i === 0 ? "text-text-primary" : ""}>{s}</span>
              {i < STEPS.length - 1 && <span aria-hidden className="text-text-muted">→</span>}
            </li>
          ))}
        </ol>
      </section>

      {ROWS.map((r, i) => (
        <section key={r.title} className="mx-auto max-w-6xl px-6 py-12 md:py-16">
          <div className={`grid items-center gap-10 lg:grid-cols-5 ${i % 2 ? "lg:[&>*:first-child]:order-2" : ""}`}>
            <div className="lg:col-span-2">
              <h2 className="text-3xl font-semibold leading-tight tracking-tight md:text-4xl">{r.title}</h2>
              <p className="mt-4 leading-relaxed text-text-secondary">{r.body}</p>
              <ul className="mt-6 space-y-2.5">
                {r.points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm text-text-secondary">
                    <Check size={16} className="mt-0.5 shrink-0 text-accent-text" /> {p}
                  </li>
                ))}
              </ul>
            </div>
            <div className="lg:col-span-3"><Shot name={r.shot} alt={r.alt} /></div>
          </div>
        </section>
      ))}

      <section className="border-t border-border-subtle">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="max-w-xl text-3xl font-semibold tracking-tight md:text-4xl">Honest about what is real.</h2>
          <div className="mt-10 grid gap-10 md:grid-cols-3">
            {HONEST.map((h) => (
              <div key={h.title}>
                <h3 className="text-base font-semibold">{h.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-text-secondary">{h.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-14"><Link to="/register"><Button size="lg">Start building <ArrowRight size={17} /></Button></Link></div>
        </div>
      </section>

      <footer className="border-t border-border-subtle py-8 text-center text-xs text-text-muted">MEKNOVIA · Build what the world forgot. Invent what it hasn&apos;t seen.</footer>
    </div>
  );
}

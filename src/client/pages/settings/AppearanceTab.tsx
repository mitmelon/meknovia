import { ThemePicker } from "../../components/ThemeToggle.js";
import { useEditorPrefs } from "../../state/editor-prefs.js";
import { Group, Page, Row, Switch } from "./kit.js";

export function AppearanceTab() {
  const prefs = useEditorPrefs();
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <Page title="Appearance" intro="Colour and editor preferences. They're saved in this browser, so each device can look different.">
      <section>
        <h2 className="mb-2 px-1 text-[13px] font-medium text-text-secondary">Theme</h2>
        <ThemePicker />
        <p className="mt-2 px-1 text-xs text-text-muted">System follows your device and changes with it, for example at sunset.</p>
      </section>

      <Group title="Code editor">
        <Row label="Font size" hint="Applies to every file you open.">
          <div className="flex items-center gap-3">
            <input type="range" min={11} max={20} step={1} value={prefs.fontSize} onChange={(e) => prefs.set({ fontSize: Number(e.target.value) })} aria-label="Editor font size" className="w-40 accent-[var(--color-accent-primary)]" />
            <span className="w-10 text-right font-mono text-xs text-text-secondary">{prefs.fontSize} px</span>
          </div>
        </Row>
        <Row label="Minimap" hint="A small overview of the file beside the scrollbar."><Switch checked={prefs.minimap} onChange={(v) => prefs.set({ minimap: v })} label="Show minimap" /></Row>
        <Row label="Wrap long lines"><Switch checked={prefs.wordWrap} onChange={(v) => prefs.set({ wordWrap: v })} label="Wrap long lines" /></Row>
      </Group>

      <Group title="Motion" footer="Animations are kept short. If your device asks for reduced motion, MEKNOVIA follows it automatically.">
        <Row label="Reduce motion" hint="Set in your operating system's accessibility settings.">
          <span className="text-sm text-text-secondary">{reduced ? "On (from your device)" : "Off"}</span>
        </Row>
      </Group>
    </Page>
  );
}

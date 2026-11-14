import { useRef, useState } from "react";
import { FileUp, Trash2 } from "lucide-react";
import { ApiError } from "../../lib/api.js";
import { Badge, Button } from "../../components/ui.js";
import { usePluginActions, usePlugins } from "../../features/plugins/usePlugins.js";
import { Group, Page, Row, Switch } from "./kit.js";

export function PluginsTab() {
  const q = usePlugins();
  const act = usePluginActions();
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (f.size > 500 * 1024) return setError("That file is larger than 500 KB. A data plugin is a small JSON file.");
    let doc: unknown;
    try {
      doc = JSON.parse(await f.text());
    } catch {
      return setError("That file is not valid JSON.");
    }
    try {
      await act.install.mutateAsync(doc);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not install the plugin.");
    }
    if (file.current) file.current.value = "";
  };

  return (
    <Page title="Plugins" intro="Plugins add parts and chip profiles to MEKNOVIA. These are data-only plugins: a plugin is a JSON file, and nothing in it is ever run. Everything a plugin adds is labelled with its name.">
      <Group title="Installed" footer={<>Format and an example: <code>examples/plugins/acme.sensor-pack.json</code> in the repository, and the Plugins page in the developer docs. Plugins that run code are not available yet.</>}>
        {q.isLoading && <Row label="Loading…" />}
        {q.data?.length === 0 && <Row label="No plugins installed" hint="Install a plugin file below." />}
        {q.data?.map((p) => (
          <Row
            key={p.id}
            stack
            label={<span className="flex items-center gap-2">{p.plugin.name}<Badge tone="neutral">v{p.plugin.version}</Badge></span>}
            hint={
              <>
                {p.plugin.description || "No description."} {p.plugin.author && <>By {p.plugin.author}. </>}
                Adds {p.plugin.provides.parts.length} part(s) and {p.plugin.provides.chips.length} chip profile(s).
              </>
            }
          >
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-text-secondary">
                <Switch checked={p.enabled} onChange={(v) => act.setEnabled.mutate({ id: p.id, enabled: v })} label={`Use ${p.plugin.name}`} />
                {p.enabled ? "On" : "Off"}
              </label>
              <Button size="xs" variant="ghost" onClick={() => act.remove.mutate(p.id)}><Trash2 size={12} /> Remove</Button>
            </div>
          </Row>
        ))}
      </Group>
      <Group title="Install">
        <Row label="Plugin file" hint="A .json file in the meknovia.plugin/1 format. It is checked against the schema; anything else is refused.">
          <input ref={file} type="file" accept="application/json,.json" aria-label="Choose a plugin file" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
          <Button size="sm" variant="secondary" onClick={() => file.current?.click()} disabled={act.install.isPending}><FileUp size={14} /> Choose file</Button>
        </Row>
        {error && <Row label={<span className="text-error">{error}</span>} />}
      </Group>
    </Page>
  );
}

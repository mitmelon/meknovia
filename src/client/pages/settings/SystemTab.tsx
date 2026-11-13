import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { api } from "../../lib/api.js";
import { Badge } from "../../components/ui.js";
import { useAiStatus, useHealth } from "../../hooks/useAiStatus.js";
import type { ToolchainInfo } from "../../features/firmware/FirmwarePanel.js";
import { Group, Page, Row } from "./kit.js";

const Yes = () => <span className="flex items-center gap-1 text-sm text-success"><Check size={14} /> Yes</span>;
const No = ({ children = "No" }: { children?: string }) => <span className="flex items-center gap-1 text-sm text-text-muted"><X size={14} /> {children}</span>;

function webgl() {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/** What this server and this browser can actually do, so "unavailable" is never a mystery. */
export function SystemTab() {
  const health = useHealth();
  const ai = useAiStatus();
  const toolchains = useQuery({ queryKey: ["toolchains"], queryFn: () => api.get<ToolchainInfo>("/firmware/toolchains"), staleTime: 30_000 });
  const w = window as unknown as Record<string, unknown>;
  const checks = health.data?.checks;

  return (
    <Page title="System" intro="What this server and this browser can do right now. If a feature says it's unavailable, the reason is here.">
      <Group title="Server">
        <Row label="Application" hint={health.data ? `Version ${health.data.version}` : undefined}>{health.isError ? <No>Unreachable</No> : health.data ? <Badge tone="success">Running</Badge> : <span className="text-sm text-text-muted">Checking…</span>}</Row>
        <Row label="Database (MongoDB)">{checks?.mongodb === "ok" ? <Yes /> : <No>Down</No>}</Row>
        <Row label="Job queue (Redis)" hint="Research, planning, builds and sourcing run here, in the worker process.">{checks?.redis === "ok" ? <Yes /> : <No>Down</No>}</Row>
        <Row label="AI providers" hint={ai.data?.providers.filter((p) => p.available).map((p) => p.provider).join(", ") || "None configured. Add a key in AI providers."}>{ai.data?.anyAvailable ? <Yes /> : <No>None</No>}</Row>
      </Group>

      <Group title="Firmware toolchains" footer="Each runs in a sandboxed Docker container with no network while compiling. The README explains how to build the three images.">
        {(["arduino-cli", "platformio", "native"] as const).map((k) => {
          const problem = toolchains.data?.status[k];
          return (
            <Row key={k} label={k === "arduino-cli" ? "Arduino CLI" : k === "platformio" ? "PlatformIO" : "Native cross-tools"} hint={problem ?? (k === "native" ? `${Object.keys(toolchains.data?.nativeTools ?? {}).length} tools: ${Object.keys(toolchains.data?.nativeTools ?? {}).slice(0, 14).join(", ")}…` : "Cores and platforms install on demand the first time a project needs them.")}>
              {toolchains.isLoading ? <span className="text-sm text-text-muted">Checking…</span> : problem ? <No>Not set up</No> : <Yes />}
            </Row>
          );
        })}
      </Group>

      <Group title="This browser" footer="Camera, microphone and Web Serial work on localhost or HTTPS, in Chrome, Edge or Brave on a computer.">
        <Row label="Secure context (HTTPS or localhost)">{window.isSecureContext ? <Yes /> : <No />}</Row>
        <Row label="3D graphics (WebGL 2)" hint="Needed for the 3D view and enclosure.">{webgl() ? <Yes /> : <No />}</Row>
        <Row label="USB boards (Web Serial)">{"serial" in navigator ? <Yes /> : <No />}</Row>
        <Row label="Camera and microphone">{typeof navigator.mediaDevices?.getUserMedia === "function" ? <Yes /> : <No />}</Row>
        <Row label="Speech recognition" hint="Not in Firefox. The AI provider option works in any browser.">{w.SpeechRecognition || w.webkitSpeechRecognition ? <Yes /> : <No />}</Row>
        <Row label="Speech synthesis">{"speechSynthesis" in window ? <Yes /> : <No />}</Row>
      </Group>
    </Page>
  );
}

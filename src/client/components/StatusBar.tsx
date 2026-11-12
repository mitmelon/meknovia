import { Bot, Cpu, Database, Server, Usb } from "lucide-react";
import { AI_PROVIDER_LABELS } from "@meknovia/shared";
import { useAiStatus, useHealth } from "../hooks/useAiStatus.js";
import { useSerial } from "../state/serial.js";
import { describeUsbDevice } from "@meknovia/shared";
import { Tooltip } from "./Tooltip.js";
import { StatusDot } from "./ui.js";
import { MOD } from "../lib/format.js";
import { useCommands } from "../state/commands.js";

/** VS Code–style status bar: real service, AI and hardware state. */
export function StatusBar() {
  const health = useHealth();
  const ai = useAiStatus();
  const serial = useSerial();
  const openPalette = useCommands((s) => s.setOpen);

  const checks = health.data?.checks;
  const apiDown = health.isError;
  const primary = ai.data?.providers.find((p) => p.available);

  return (
    <footer className="flex h-6 shrink-0 items-center gap-1 border-t border-border-subtle bg-bg-sidebar px-2 font-mono text-[10.5px] text-text-muted">
      <Tooltip label={apiDown ? "API unreachable" : `API ${health.data?.status ?? "…"} · v${health.data?.version ?? "?"}`} side="top">
        <span tabIndex={0} className="focus-ring flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-bg-elevated">
          <StatusDot tone={apiDown ? "error" : health.data?.status === "ok" ? "success" : "warning"} />
          <Server size={11} /> API
        </span>
      </Tooltip>
      <Tooltip label={`MongoDB ${checks?.mongodb ?? "unknown"} · Redis ${checks?.redis ?? "unknown"}`} side="top">
        <span tabIndex={0} className="focus-ring flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-bg-elevated">
          <Database size={11} />
          <StatusDot tone={checks?.mongodb === "ok" ? "success" : "error"} />
          <StatusDot tone={checks?.redis === "ok" ? "success" : "error"} />
        </span>
      </Tooltip>
      <Tooltip
        label={
          primary
            ? `${AI_PROVIDER_LABELS[primary.provider]}: ${primary.model}${primary.fastModel ? ` / ${primary.fastModel}` : ""}`
            : "No AI provider configured. The workspace still works; AI features show an unavailable state."
        }
        side="top"
      >
        <span tabIndex={0} className="focus-ring flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-bg-elevated">
          <Bot size={11} className={primary ? "text-accent-primary" : ""} />
          {primary ? primary.model : "AI not configured"}
        </span>
      </Tooltip>
      <Tooltip
        label={
          serial.status === "unsupported"
            ? "Web Serial isn't available in this browser. Use Chrome, Edge or Brave on desktop."
            : serial.status === "connected"
              ? describeUsbDevice(serial.info?.usbVendorId)
              : "No device connected"
        }
        side="top"
      >
        <span tabIndex={0} className="focus-ring flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-bg-elevated">
          <Usb size={11} className={serial.status === "connected" ? "text-success" : ""} />
          {serial.status === "connected" ? `${serial.baudRate} baud` : serial.status === "unsupported" ? "Serial n/a" : "No device"}
          {serial.status === "connected" && <StatusDot tone="success" live />}
        </span>
      </Tooltip>
      <div className="flex-1" />
      <button
        type="button"
        onClick={() => openPalette(true)}
        className="focus-ring flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-bg-elevated hover:text-text-primary"
      >
        <Cpu size={11} /> Commands {MOD}+K
      </button>
    </footer>
  );
}

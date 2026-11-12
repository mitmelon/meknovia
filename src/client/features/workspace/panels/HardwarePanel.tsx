import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, Cable, Info, Plug, PlugZap, RotateCcw, Terminal, Trash2, Unplug, Usb } from "lucide-react";
import { COMMON_BAUD_RATES, describeUsbDevice, type HardwareDevice } from "@meknovia/shared";
import { api } from "../../../lib/api.js";
import { hex4, timeAgo } from "../../../lib/format.js";
import { useSerial } from "../../../state/serial.js";
import { useWorkspace } from "../../../state/workspace.js";
import { useAssistantDraft } from "../../../state/assistant-draft.js";
import { Badge, Button, EmptyState, IconButton, PanelHeader, Skeleton, StatusDot } from "../../../components/ui.js";
import { Tooltip } from "../../../components/Tooltip.js";
import { useDevices } from "../useProjectData.js";

export function HardwarePanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const devices = useDevices(projectId);
  const serial = useSerial();
  const set = useWorkspace((s) => s.set);
  const handoff = useAssistantDraft((s) => s.handoff);
  const [baud, setBaud] = useState(115200);

  const connectedHere = serial.status === "connected" && serial.projectId === projectId;

  const register = useMutation({
    mutationFn: (info: SerialPortInfo & { baudRate: number }) =>
      api.post<HardwareDevice>(`/projects/${projectId}/hardware`, {
        label: info.usbVendorId != null ? describeUsbDevice(info.usbVendorId).split(" (")[0]! : "Serial device",
        usbVendorId: info.usbVendorId ?? null,
        usbProductId: info.usbProductId ?? null,
        baudRate: info.baudRate,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hardware", projectId] });
      qc.invalidateQueries({ queryKey: ["timeline", projectId] });
    },
  });

  async function connect(rate: number) {
    const info = await serial.connect(projectId, rate);
    if (info) {
      register.mutate({ ...info, baudRate: rate });
      set({ bottomOpen: true, bottomTab: "serial" });
    }
  }

  return (
    <div className="anim-rise mx-auto max-w-4xl">
      <PanelHeader icon={Usb} title="Hardware" subtitle="Connect a board over USB so you can watch its output and give the assistant real context." />

      {serial.status === "unsupported" ? (
        <div className="mb-6 flex gap-3 rounded-lg border border-warning/30 bg-warning/5 p-4 text-sm">
          <Info size={18} className="shrink-0 text-warning" />
          <div className="text-text-secondary">
            <p className="font-medium text-warning">This browser can't talk to USB serial devices.</p>
            <p className="mt-1">Hardware connections use the Web Serial API, available in Chrome, Edge, Brave and Opera on desktop (over HTTPS or localhost). Firefox and Safari don't support it.</p>
          </div>
        </div>
      ) : (
        <div className="mb-6 overflow-hidden rounded-lg border border-border-subtle bg-bg-panel">
          <div className="flex flex-wrap items-center gap-4 p-4">
            <div className={`flex h-12 w-12 items-center justify-center rounded-lg border ${connectedHere ? "border-success/40 bg-success/10 text-success" : "border-border-subtle bg-bg-elevated text-text-muted"} transition-colors`}>
              {connectedHere ? <PlugZap size={22} /> : <Cable size={22} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-medium">
                {connectedHere ? <>Connected <StatusDot tone="success" live /></> : serial.status === "connecting" ? "Waiting for you to pick a port…" : "No device connected"}
              </div>
              <div className="mt-0.5 text-xs text-text-muted">
                {connectedHere
                  ? <><span className="font-mono">{hex4(serial.info?.usbVendorId)}:{hex4(serial.info?.usbProductId)}</span> · {serial.baudRate} baud · {describeUsbDevice(serial.info?.usbVendorId)}</>
                  : "Plug in your Arduino, ESP32, ESP8266, Raspberry Pi Pico, STM32 or USB-serial adapter, then connect."}
              </div>
              {serial.error && <p role="alert" className="mt-1 text-xs text-error">{serial.error}</p>}
            </div>
            {connectedHere ? (
              <div className="flex items-center gap-1">
                <IconButton icon={Terminal} label="Open serial monitor" shortcut="" onClick={() => set({ bottomOpen: true, bottomTab: "serial" })} />
                <IconButton icon={RotateCcw} label="Reset board (pulse DTR/RTS)" onClick={() => void serial.reset()} />
                <Button variant="secondary" size="sm" onClick={() => void serial.disconnect()}><Unplug size={14} /> Disconnect</Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Tooltip label="Must match the speed in your firmware's Serial.begin()">
                  <select value={baud} onChange={(e) => setBaud(Number(e.target.value))} aria-label="Baud rate" className="h-9 rounded-md border border-border-subtle bg-bg-main px-2 font-mono text-xs">
                    {COMMON_BAUD_RATES.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </Tooltip>
                <Button size="sm" disabled={serial.status === "connecting"} onClick={() => void connect(baud)}>
                  <Plug size={14} /> Connect device
                </Button>
              </div>
            )}
          </div>
          <div className="border-t border-border-subtle bg-bg-main/40 px-4 py-2.5 text-[11px] leading-relaxed text-text-muted">
            Flashing firmware to the board needs a real compiler toolchain, planned for Phase 3. Today you can monitor output, send commands, reset the board, and get code from the assistant.
          </div>
        </div>
      )}

      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Devices used in this project</h3>
      {devices.isLoading ? (
        <Skeleton className="h-16" />
      ) : !devices.data?.length ? (
        <EmptyState icon={Usb} title="No devices yet">Devices you connect are remembered here, so the assistant knows what hardware you're using.</EmptyState>
      ) : (
        <ul className="stagger space-y-2">
          {devices.data.map((d) => (
            <DeviceRow
              key={d.id}
              projectId={projectId}
              device={d}
              live={connectedHere && serial.info?.usbVendorId === d.usbVendorId && serial.info?.usbProductId === d.usbProductId}
              onReconnect={() => void connect(d.baudRate)}
              onAsk={() => {
                set({ assistantOpen: true });
                handoff({
                  text: `I've connected ${d.boardName ?? d.label}. How do I get started programming it for this project? Which pins and libraries should I use?`,
                  includeSerial: connectedHere,
                });
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function DeviceRow({ projectId, device, live, onReconnect, onAsk }: { projectId: string; device: HardwareDevice; live: boolean; onReconnect: () => void; onAsk: () => void }) {
  const qc = useQueryClient();
  const [board, setBoard] = useState(device.boardName ?? "");
  const update = useMutation({
    mutationFn: (boardName: string | null) => api.patch(`/projects/${projectId}/hardware/${device.id}`, { boardName }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hardware", projectId] }),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/projects/${projectId}/hardware/${device.id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hardware", projectId] }),
  });

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-border-subtle bg-bg-panel p-3 transition-colors hover:border-text-muted/40">
      <StatusDot tone={live ? "success" : "muted"} live={live} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-medium">{device.label}</span>
          <span className="font-mono text-[11px] text-text-muted">{hex4(device.usbVendorId)}:{hex4(device.usbProductId)}</span>
          {live && <Badge tone="success">live</Badge>}
        </div>
        <div className="mt-0.5 truncate text-[11px] text-text-muted" title={device.detected}>{device.detected}</div>
        <input
          value={board}
          onChange={(e) => setBoard(e.target.value)}
          onBlur={() => board !== (device.boardName ?? "") && update.mutate(board || null)}
          placeholder="Which board is this? (e.g. ESP32-DevKitC, Arduino Uno R3)"
          aria-label="Board name"
          className="mt-2 h-7 w-full max-w-sm rounded border border-border-subtle bg-bg-main px-2 text-xs placeholder:text-text-muted focus:border-accent-primary focus:outline-none"
        />
      </div>
      <div className="flex items-center gap-1 text-[11px] text-text-muted">
        <span className="mr-2 font-mono">{device.baudRate} baud · {device.lastConnectedAt ? timeAgo(device.lastConnectedAt) : "never"}</span>
        <IconButton icon={Bot} label="Ask the assistant about this board" onClick={onAsk} />
        {!live && <IconButton icon={Plug} label={`Reconnect at ${device.baudRate} baud`} onClick={onReconnect} />}
        <IconButton icon={Trash2} label="Forget this device" onClick={() => remove.mutate()} className="hover:text-error" />
      </div>
    </li>
  );
}

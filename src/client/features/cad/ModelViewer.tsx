import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { Box, Cable, Download, Eye, EyeOff, Focus, Info, Maximize2, RotateCw, Scan, Tag } from "lucide-react";
import { connectionSteps, type Assembly, type Circuit } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";
import { Badge, Button, IconButton } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import { LIBRARY, PART_SOURCE_LABELS, buildPart, partSource } from "./library.js";
import { useResolvedTheme } from "../../state/theme.js";
import { buildEnclosure } from "./enclosure.js";

const DEG = Math.PI / 180;
const NET_HEX: Record<string, number> = { power: 0xef4444, ground: 0x9a9a9a, signal: 0xf5b301, data: 0x3b82f6 };

/** A text sprite that always faces the camera. */
function labelSprite(text: string, color = "#f5f5f5"): THREE.Sprite {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = "600 28px sans-serif";
  const w = Math.ceil(ctx.measureText(text).width) + 20;
  c.width = w;
  c.height = 44;
  ctx.font = "600 28px sans-serif";
  ctx.fillStyle = "rgba(10,10,10,0.78)";
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 44, 10);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 10, 23);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Constant size on screen at any zoom (a fixed size in mm grows huge when you zoom onto a small part).
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  const h = 0.032; // fraction of the view height
  sp.scale.set((w / 44) * h, h, 1);
  sp.renderOrder = 10;
  return sp;
}

export interface ViewerHandle {
  /** Part ids that should glow (e.g. LEDs driven HIGH in the simulator). */
  litParts?: Set<string>;
}

/**
 * Interactive 3D view of a project assembly, or of a single component.
 * Separate from generation logic: it only renders the assembly JSON.
 */
export function ModelViewer({
  assembly,
  single,
  litParts,
  circuit,
  className,
  title = "assembly",
}: {
  assembly?: Assembly | null;
  /** Show one part on its own (component inspector), with whatever geometry it has. */
  single?: Assembly["parts"][number];
  litParts?: Set<string>;
  /** Draws the circuit's nets as wires between parts, with labels and wiring steps for the selected part. */
  circuit?: Circuit | null;
  className?: string;
  title?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const three = useRef<{
    renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls;
    parts: Map<string, THREE.Group>; base?: THREE.Group; lid?: THREE.Group; home: () => void; frame: (o: THREE.Object3D, animate?: boolean) => void; overlay: THREE.Group;
  } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [explode, setExplode] = useState(0);
  const [showCase, setShowCase] = useState(true);
  const [spin, setSpin] = useState(false);
  const [webgl, setWebgl] = useState(true);
  const [showWires, setShowWires] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [undrawn, setUndrawn] = useState(0);
  const theme = useResolvedTheme();

  const parts = useMemo(
    () => (single ? [{ ...single, position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] }] : assembly?.parts ?? []),
    [assembly, single],
  );
  const enclosure = single ? null : assembly?.enclosure ?? null;

  // Scene setup (once per assembly).
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      setWebgl(false);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const dark = theme === "dark";
    scene.fog = new THREE.Fog(dark ? 0x121212 : 0xf4f4f4, 600, 1400);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;

    scene.add(new THREE.HemisphereLight(dark ? 0xededed : 0xffffff, dark ? 0x222222 : 0xcfcfcf, dark ? 1.1 : 1.25));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(120, 220, 160);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -200, right: 200, top: 200, bottom: -200 });
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0xf59e0b, 0.35);
    rim.position.set(-150, 80, -120);
    scene.add(rim);

    const grid = new THREE.GridHelper(600, 60, dark ? 0x3a3a3a : 0xb8b8b8, dark ? 0x1f1f1f : 0xe2e2e2);
    grid.position.y = -0.05;
    scene.add(grid);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.ShadowMaterial({ opacity: 0.35 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const overlay = new THREE.Group();
    overlay.name = "overlay";
    scene.add(overlay);
    const partMap = new Map<string, THREE.Group>();
    for (const p of parts) {
      const { group, source } = buildPart(p);
      group.position.set(...p.position);
      group.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG);
      group.userData = { ...group.userData, partId: p.id, home: group.position.clone(), source };
      scene.add(group);
      partMap.set(p.id, group);
    }

    let base: THREE.Group | undefined;
    let lid: THREE.Group | undefined;
    if (enclosure) {
      const caseMat = new THREE.MeshPhysicalMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.18, roughness: 0.4, side: THREE.DoubleSide, depthWrite: false });
      ({ base, lid } = buildEnclosure(enclosure, caseMat));
      lid.userData.home = lid.position.clone();
      scene.add(base, lid);
      const edges = (g: THREE.Group) => g.children.forEach((m) => {
        if (m instanceof THREE.Mesh) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.6 })));
      });
      edges(base);
      edges(lid);
    }

    let fly: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
    const frame = (obj: THREE.Object3D, animate = false) => {
      const b = new THREE.Box3().setFromObject(obj);
      if (b.isEmpty()) b.set(new THREE.Vector3(-50, 0, -50), new THREE.Vector3(50, 40, 50));
      const size = b.getSize(new THREE.Vector3()).length();
      const center = b.getCenter(new THREE.Vector3());
      const pos = center.clone().add(new THREE.Vector3(0.9, 0.75, 1.1).normalize().multiplyScalar(Math.max(size * 1.35 + 20, animate ? 75 : 0)));
      if (animate) {
        fly = { pos, target: center };
        return;
      }
      fly = null;
      controls.target.copy(center);
      camera.position.copy(pos);
      camera.near = Math.max(0.1, size / 200);
      camera.updateProjectionMatrix();
    };
    const home = () => {
      const all = new THREE.Group();
      scene.children.filter((c) => c.userData.partId || c.name.startsWith("enclosure")).forEach((c) => all.add(c.clone()));
      frame(all);
    };
    home();

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // Click to select (ignore drags).
    const ray = new THREE.Raycaster();
    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hits = ray.intersectObjects([...partMap.values()].filter((g) => g.visible), true);
      let o: THREE.Object3D | null = hits[0]?.object ?? null;
      while (o && !o.userData.partId) o = o.parent;
      setSelected(o ? (o.userData.partId as string) : null);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    let raf = 0;
    const loop = () => {
      if (fly) {
        camera.position.lerp(fly.pos, 0.14);
        controls.target.lerp(fly.target, 0.14);
        if (camera.position.distanceTo(fly.pos) < 0.5) fly = null;
      }
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    three.current = { renderer, scene, camera, controls, parts: partMap, base, lid, home, frame, overlay };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      scene.traverse((o) => {
        if (o instanceof THREE.Sprite) {
          o.material.map?.dispose();
          o.material.dispose();
        }
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
      renderer.dispose();
      el.removeChild(renderer.domElement);
      three.current = null;
    };
  }, [parts, enclosure, theme]);

  // Visibility, selection highlight, explode, auto-rotate, lit LEDs.
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    t.controls.autoRotate = spin;
    t.controls.autoRotateSpeed = 1.2;
    const n = t.parts.size;
    let i = 0;
    for (const [id, g] of t.parts) {
      g.visible = !hidden.has(id);
      const home = g.userData.home as THREE.Vector3;
      const angle = (i++ / Math.max(1, n)) * Math.PI * 2;
      const spread = explode * 60;
      g.position.set(home.x + Math.cos(angle) * spread * 0.6, home.y + explode * (25 + (i % 3) * 18), home.z + Math.sin(angle) * spread * 0.6);
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
        const m = o.material;
        if (m.userData.base === undefined) m.userData.base = { hex: m.emissive.getHex(), intensity: m.emissiveIntensity };
        const base = m.userData.base as { hex: number; intensity: number };
        const lit = !!litParts?.has(id) && g.userData.emissive === m;
        if (lit) {
          m.emissive.setHex(m.color.getHex());
          m.emissiveIntensity = 3;
        } else if (id === selected) {
          m.emissive.setHex(0x7a4a05);
          m.emissiveIntensity = 0.9;
        } else {
          m.emissive.setHex(base.hex);
          m.emissiveIntensity = base.intensity;
        }
      });
    }
    if (t.base) t.base.visible = showCase;
    if (t.lid) {
      t.lid.visible = showCase;
      const home = t.lid.userData.home as THREE.Vector3;
      t.lid.position.y = home.y + explode * (enclosure?.height ?? 40) * 1.4;
    }
  }, [hidden, selected, explode, showCase, spin, litParts, enclosure]);

  // Zoom to a part when it is picked (only in the wiring view).
  useEffect(() => {
    const g = selected ? three.current?.parts.get(selected) : null;
    if (circuit && g) three.current?.frame(g, true);
  }, [selected, circuit]);

  // Wires and labels. Rebuilt whenever parts move (explode) or the selection changes.
  // Pin positions on the 3D models are not known: ends are spread along the top edge of each part, in pin order.
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    const { overlay } = t;
    for (const ch of [...overlay.children]) {
      overlay.remove(ch);
      ch.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
        if (o instanceof THREE.Sprite) {
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
    }
    if (!circuit) return;
    t.scene.updateMatrixWorld(true);
    const anchor = (comp: string, pin: string): THREE.Vector3 | null => {
      const g = t.parts.get(comp);
      const def = circuit.components.find((c) => c.id === comp);
      if (!g || !g.visible || !def) return null;
      const b = new THREE.Box3().setFromObject(g);
      if (b.isEmpty()) return null;
      const i = Math.max(0, def.pins.findIndex((p) => p.id === pin));
      const f = (i + 0.5) / Math.max(1, def.pins.length);
      return new THREE.Vector3(b.min.x + (b.max.x - b.min.x) * f, b.max.y + 0.4, b.max.z);
    };
    if (showWires) {
      let missed = 0;
      for (const net of circuit.nets) {
        const [first, ...rest] = net.connections;
        if (!first) continue;
        for (const c of rest) {
          const a = anchor(first.component, first.pin);
          const b = anchor(c.component, c.pin);
          if (!a || !b) { missed++; continue; }
          const touches = !selected || [first.component, c.component].includes(selected);
          const mid = a.clone().add(b).multiplyScalar(0.5);
          mid.y += 8 + a.distanceTo(b) * 0.25;
          const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
          const m = new THREE.Mesh(
            new THREE.TubeGeometry(curve, 24, touches ? 0.7 : 0.4, 6),
            new THREE.MeshBasicMaterial({ color: NET_HEX[net.kind] ?? 0xffffff, transparent: true, opacity: touches ? 1 : 0.2, depthWrite: false }),
          );
          overlay.add(m);
          if (showLabels && touches && c === rest[0]) {
            const sp = labelSprite(net.name);
            sp.position.copy(curve.getPoint(0.5)).add(new THREE.Vector3(0, 4, 0));
            overlay.add(sp);
          }
        }
      }
      setUndrawn(missed);
    }
    if (showLabels) {
      for (const [id, g] of t.parts) {
        if (!g.visible) continue;
        const b = new THREE.Box3().setFromObject(g);
        if (b.isEmpty()) continue;
        const sp = labelSprite(circuit.components.find((c) => c.id === id)?.label ?? id, id === selected ? "#f5b301" : "#f5f5f5");
        sp.position.set((b.min.x + b.max.x) / 2, b.max.y + 12, (b.min.z + b.max.z) / 2);
        overlay.add(sp);
      }
    }
  }, [circuit, selected, showWires, showLabels, explode, hidden, parts, enclosure, theme]);

  function exportStl(which: "base" | "lid") {
    const t = three.current;
    const obj = which === "base" ? t?.base : t?.lid;
    if (!obj) return;
    // Export solids only (no edge overlays), at their rest position, in mm.
    const solid = new THREE.Group();
    const src = obj.clone(true);
    src.position.y = which === "lid" ? 0 : 0;
    if (which === "lid") src.rotation.x = Math.PI; // print lid upside down
    src.traverse((o) => {
      if (o instanceof THREE.LineSegments) o.visible = false;
    });
    solid.add(src);
    solid.updateMatrixWorld(true);
    const data = new STLExporter().parse(solid, { binary: true }) as DataView;
    const blob = new Blob([data.buffer as ArrayBuffer], { type: "model/stl" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${title.replace(/[^a-z0-9-]+/gi, "-")}-enclosure-${which}.stl`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const sel = parts.find((p) => p.id === selected);
  const selSource = sel ? partSource(sel) : null;
  const selLib = sel?.model ? LIBRARY[sel.model] : undefined;

  if (!webgl) {
    return <div className="flex h-full items-center justify-center text-sm text-text-muted">3D view needs WebGL, which isn't available in this browser.</div>;
  }

  return (
    <div className={cn("relative flex h-full min-h-0", className)}>
      <div ref={host} className="relative min-w-0 flex-1 cursor-grab bg-[radial-gradient(ellipse_at_center,var(--color-bg-panel)_0%,var(--color-bg-main)_85%)] active:cursor-grabbing" role="img" aria-label={`3D view of ${title}`} />

      {/* Toolbar */}
      <div className="absolute left-3 top-3 flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-panel/90 p-1 shadow-lg backdrop-blur-sm">
        <IconButton icon={Maximize2} label="Reset camera" onClick={() => three.current?.home()} className="h-7 w-7" size={14} />
        <IconButton icon={Focus} label="Focus selected part" disabled={!selected} onClick={() => selected && three.current?.frame(three.current.parts.get(selected)!)} className="h-7 w-7" size={14} />
        <IconButton icon={RotateCw} label={spin ? "Stop rotating" : "Auto-rotate"} active={spin} onClick={() => setSpin((v) => !v)} className="h-7 w-7" size={14} />
        {circuit && <IconButton icon={Cable} label={showWires ? "Hide wires" : "Show wires"} active={showWires} onClick={() => setShowWires((v) => !v)} className="h-7 w-7" size={14} />}
        {circuit && <IconButton icon={Tag} label={showLabels ? "Hide labels" : "Show labels"} active={showLabels} onClick={() => setShowLabels((v) => !v)} className="h-7 w-7" size={14} />}
        {enclosure && <IconButton icon={Box} label={showCase ? "Hide enclosure" : "Show enclosure"} active={showCase} onClick={() => setShowCase((v) => !v)} className="h-7 w-7" size={14} />}
        {!single && (
          <Tooltip label="Exploded view">
            <label className="flex items-center gap-1.5 px-2 text-[11px] text-text-muted">
              <Scan size={13} />
              <input type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => setExplode(Number(e.target.value))} aria-label="Explode assembly" className="w-24 accent-[var(--color-accent-primary)]" />
            </label>
          </Tooltip>
        )}
      </div>
      {circuit && (
        <p className="pointer-events-none absolute left-3 top-14 max-w-[16rem] rounded bg-bg-panel/80 px-2 py-1 text-[10px] text-text-muted">
          Wire ends are approximate: pin positions are not on the 3D models. {undrawn > 0 && `${undrawn} wire(s) not drawn: a part has no 3D model.`}
        </p>
      )}
      <p className="pointer-events-none absolute bottom-2 left-3 text-[10px] text-text-muted">Drag to rotate · right-drag or Shift-drag to pan · scroll to zoom · click a part to inspect</p>

      {/* Side panel: parts, selection, export */}
      {!single && (
        <aside className="w-60 shrink-0 overflow-y-auto border-l border-border-subtle bg-bg-sidebar" aria-label="Parts">
          {enclosure && (
            <section className="border-b border-border-subtle p-3">
              <h3 className="mb-1 text-[11px] font-medium text-text-muted">Enclosure (3D print)</h3>
              <p className="font-mono text-[11px] text-text-secondary">{enclosure.width} × {enclosure.depth} × {enclosure.height} mm · wall {enclosure.wall} mm · {enclosure.holes.length} hole(s)</p>
              <div className="mt-2 flex gap-1.5">
                <Button size="xs" variant="secondary" onClick={() => exportStl("base")}><Download size={12} /> Base STL</Button>
                <Button size="xs" variant="secondary" onClick={() => exportStl("lid")}><Download size={12} /> Lid STL</Button>
              </div>
              <p className="mt-2 text-[10px] leading-snug text-text-muted">Generated from the assembly dimensions. Check them against your real parts before printing.</p>
            </section>
          )}
          <section className="p-2">
            <h3 className="px-1 pb-1 text-[11px] font-medium text-text-muted">Parts ({parts.length})</h3>
            <ul className="space-y-px">
              {parts.map((p) => (
                <li key={p.id} className={cn("flex items-center gap-1 rounded px-1 text-xs", selected === p.id ? "bg-bg-elevated" : "hover:bg-bg-elevated")}>
                  <button type="button" onClick={() => setSelected(p.id)} className="focus-ring min-w-0 flex-1 truncate py-1 text-left">
                    {p.label}
                    {partSource(p) === "unknown" && <span className="ml-1 text-[10px] text-warning">(no geometry)</span>}
                    {partSource(p) === "size" && <span className="ml-1 text-[10px] text-text-muted">(size only)</span>}
                  </button>
                  <IconButton
                    icon={hidden.has(p.id) ? EyeOff : Eye}
                    label={hidden.has(p.id) ? "Show" : "Hide"}
                    onClick={() => setHidden((h) => {
                      const n = new Set(h);
                      if (n.has(p.id)) n.delete(p.id);
                      else n.add(p.id);
                      return n;
                    })}
                    className="h-6 w-6"
                    size={12}
                  />
                </li>
              ))}
            </ul>
          </section>
        </aside>
      )}

      {sel && (
        <div className="anim-rise absolute bottom-8 left-3 max-h-[60%] max-w-xs overflow-y-auto rounded-lg border border-border-subtle bg-bg-panel/95 p-3 text-xs shadow-xl backdrop-blur-sm">
          <div className="flex items-center gap-2 font-medium"><Info size={13} className="text-accent-text" /> {sel.label}</div>
          <div className="mt-1 font-mono text-[11px] text-text-muted">id {sel.id}{sel.model ? ` · ${sel.model}` : ""}</div>
          {selSource === "library" && selLib && <div className="mt-1 text-text-secondary">{selLib.name} · {selLib.size}</div>}
          {selSource === "shapes" && <div className="mt-1 text-text-secondary">{sel.shapes.length} shape(s){sel.size ? ` · ${sel.size.join(" × ")} mm` : ""}</div>}
          {selSource === "size" && sel.size && <div className="mt-1 text-text-secondary">{sel.size.join(" × ")} mm</div>}
          <div className="mt-1.5 flex flex-wrap gap-1">
            <Badge tone={selSource === "unknown" ? "warning" : "neutral"}>{PART_SOURCE_LABELS[selSource!]}</Badge>
            {selSource !== "library" && selSource !== "unknown" && <Badge tone={sel.dimensionsSource === "estimated" ? "warning" : "success"}>dimensions: {sel.dimensionsSource}</Badge>}
          </div>
          {circuit && <WiringSteps circuit={circuit} partId={sel.id} />}
          <p className="mt-2 text-[10px] text-text-muted">Model for layout and fit, not manufacturer CAD.</p>
        </div>
      )}
    </div>
  );
}

function WiringSteps({ circuit, partId }: { circuit: Circuit; partId: string }) {
  const inCircuit = circuit.components.some((c) => c.id === partId);
  const steps = useMemo(() => connectionSteps(circuit, partId), [circuit, partId]);
  if (!inCircuit) return <p className="mt-2 text-text-muted">This part is not in the circuit.</p>;
  if (steps.length === 0) return <p className="mt-2 text-text-muted">Nothing is wired to this part yet.</p>;
  return (
    <div className="mt-2 border-t border-border-subtle pt-2">
      <div className="mb-1 font-medium">How to connect it</div>
      <ol className="list-decimal space-y-1 pl-4 text-text-secondary">
        {steps.map((st) => <li key={st.pin.id}>{st.text}</li>)}
      </ol>
    </div>
  );
}

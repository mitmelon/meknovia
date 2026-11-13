import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { Box, Download, Eye, EyeOff, Focus, Info, Maximize2, RotateCw, Scan } from "lucide-react";
import type { Assembly } from "@meknovia/shared";
import { cn } from "../../lib/cn.js";
import { Badge, Button, IconButton } from "../../components/ui.js";
import { Tooltip } from "../../components/Tooltip.js";
import { LIBRARY, PART_SOURCE_LABELS, buildPart, partSource } from "./library.js";
import { useResolvedTheme } from "../../state/theme.js";
import { buildEnclosure } from "./enclosure.js";

const DEG = Math.PI / 180;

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
  className,
  title = "assembly",
}: {
  assembly?: Assembly | null;
  /** Show one part on its own (component inspector), with whatever geometry it has. */
  single?: Assembly["parts"][number];
  litParts?: Set<string>;
  className?: string;
  title?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const three = useRef<{
    renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls;
    parts: Map<string, THREE.Group>; base?: THREE.Group; lid?: THREE.Group; home: () => void; frame: (o: THREE.Object3D) => void;
  } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [explode, setExplode] = useState(0);
  const [showCase, setShowCase] = useState(true);
  const [spin, setSpin] = useState(false);
  const [webgl, setWebgl] = useState(true);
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

    const frame = (obj: THREE.Object3D) => {
      const b = new THREE.Box3().setFromObject(obj);
      if (b.isEmpty()) b.set(new THREE.Vector3(-50, 0, -50), new THREE.Vector3(50, 40, 50));
      const size = b.getSize(new THREE.Vector3()).length();
      const center = b.getCenter(new THREE.Vector3());
      controls.target.copy(center);
      camera.position.copy(center).add(new THREE.Vector3(0.9, 0.75, 1.1).normalize().multiplyScalar(size * 1.35 + 20));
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
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    three.current = { renderer, scene, camera, controls, parts: partMap, base, lid, home, frame };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      scene.traverse((o) => {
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
        <div className="anim-rise absolute bottom-8 left-3 max-w-xs rounded-lg border border-border-subtle bg-bg-panel/95 p-3 text-xs shadow-xl backdrop-blur-sm">
          <div className="flex items-center gap-2 font-medium"><Info size={13} className="text-accent-text" /> {sel.label}</div>
          <div className="mt-1 font-mono text-[11px] text-text-muted">id {sel.id}{sel.model ? ` · ${sel.model}` : ""}</div>
          {selSource === "library" && selLib && <div className="mt-1 text-text-secondary">{selLib.name} · {selLib.size}</div>}
          {selSource === "shapes" && <div className="mt-1 text-text-secondary">{sel.shapes.length} shape(s){sel.size ? ` · ${sel.size.join(" × ")} mm` : ""}</div>}
          {selSource === "size" && sel.size && <div className="mt-1 text-text-secondary">{sel.size.join(" × ")} mm</div>}
          <div className="mt-1.5 flex flex-wrap gap-1">
            <Badge tone={selSource === "unknown" ? "warning" : "neutral"}>{PART_SOURCE_LABELS[selSource!]}</Badge>
            {selSource !== "library" && selSource !== "unknown" && <Badge tone={sel.dimensionsSource === "estimated" ? "warning" : "success"}>dimensions: {sel.dimensionsSource}</Badge>}
          </div>
          <p className="mt-2 text-[10px] text-text-muted">Model for layout and fit, not manufacturer CAD.</p>
        </div>
      )}
    </div>
  );
}

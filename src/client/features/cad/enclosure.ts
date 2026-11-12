import * as THREE from "three";
import type { Assembly } from "@meknovia/shared";

type Enclosure = NonNullable<Assembly["enclosure"]>;
type Face = Enclosure["holes"][number]["face"];

/**
 * A plate of size w×h (in its local XY) with circular through-holes, extruded
 * by `t` along +Z. Real holes (Shape paths), so exported STLs are printable
 * without boolean operations.
 */
function plate(w: number, h: number, t: number, holes: { u: number; v: number; d: number }[]) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, -h / 2);
  s.lineTo(w / 2, -h / 2);
  s.lineTo(w / 2, h / 2);
  s.lineTo(-w / 2, h / 2);
  s.closePath();
  for (const hole of holes) {
    const r = hole.d / 2;
    // Keep at least 1 mm of material around each hole.
    if (Math.abs(hole.u) + r > w / 2 - 1 || Math.abs(hole.v) + r > h / 2 - 1) continue;
    const p = new THREE.Path();
    p.absarc(hole.u, hole.v, r, 0, Math.PI * 2, true);
    s.holes.push(p);
  }
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 32 });
}

const holesOn = (e: Enclosure, face: Face) => e.holes.filter((h) => h.face === face).map((h) => ({ u: h.u, v: h.v, d: h.diameter }));

/**
 * Build the printable enclosure: an open-top box and a lid.
 * Coordinates: floor at y=0, centered in X/Z. Wall holes use (u, v) offsets
 * from each face's center; top holes go in the lid.
 */
export function buildEnclosure(e: Enclosure, material: THREE.Material) {
  const { width: W, depth: D, height: H, wall: T, lidHeight: L } = e;
  const box = new THREE.Group();
  box.name = "enclosure-base";

  const add = (geo: THREE.BufferGeometry, setup: (m: THREE.Mesh) => void) => {
    const m = new THREE.Mesh(geo, material);
    setup(m);
    m.castShadow = m.receiveShadow = true;
    box.add(m);
  };

  // Floor (XY plate rotated flat).
  // Rotating −90° about X maps the plate's Y span onto Z (−D/2..D/2) and its extrusion onto +Y.
  add(plate(W, D, T, []), (m) => {
    m.rotation.x = -Math.PI / 2;
  });
  const wallH = H - T;
  // Front (+Z) and back (−Z): full width.
  add(plate(W, wallH, T, holesOn(e, "front")), (m) => m.position.set(0, T + wallH / 2, D / 2 - T));
  add(plate(W, wallH, T, holesOn(e, "back").map((h) => ({ ...h, u: -h.u }))), (m) => {
    m.rotation.y = Math.PI;
    m.position.set(0, T + wallH / 2, -D / 2 + T);
  });
  // Left (−X) and right (+X): between front and back.
  const inner = D - 2 * T;
  add(plate(inner, wallH, T, holesOn(e, "right").map((h) => ({ ...h, u: -h.u }))), (m) => {
    m.rotation.y = Math.PI / 2;
    m.position.set(W / 2 - T, T + wallH / 2, 0);
  });
  add(plate(inner, wallH, T, holesOn(e, "left")), (m) => {
    m.rotation.y = -Math.PI / 2;
    m.position.set(-W / 2 + T, T + wallH / 2, 0);
  });

  const lid = new THREE.Group();
  lid.name = "enclosure-lid";
  const lidPlate = new THREE.Mesh(plate(W, D, Math.min(T, L), holesOn(e, "top").map((h) => ({ u: h.u, v: -h.v, d: h.d }))), material);
  lidPlate.rotation.x = -Math.PI / 2;
  lidPlate.castShadow = true;
  // Locating lip that sits inside the walls.
  const lipT = 1.2;
  const lip = new THREE.Mesh(new THREE.BoxGeometry(W - 2 * T - 0.4, Math.max(1, L - T), lipT), material);
  const lip2 = lip.clone();
  lip.position.set(0, -(L - T) / 2, D / 2 - T - lipT / 2 - 0.2);
  lip2.position.set(0, -(L - T) / 2, -D / 2 + T + lipT / 2 + 0.2);
  lid.add(lidPlate, lip, lip2);
  lid.position.y = H;
  return { base: box, lid };
}

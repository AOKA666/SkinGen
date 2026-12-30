import {
  BufferAttribute,
  BufferGeometry,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
} from "three";
import type { SkinViewer } from "skinview3d";
import { parts, rect, type Face, type PartKey } from "@shared/param-skin/uv";

type Vec3 = [number, number, number];

type FaceFrame = {
  face: Face;
  fw: number;
  fh: number;
  /** Origin of texel (0,0)'s top-left corner on the inner box surface. */
  origin: (px: number, py: number) => Vec3;
  /** +1 texel along px. */
  u: Vec3;
  /** +1 texel along py. */
  v: Vec3;
  /** Outward unit normal. */
  n: Vec3;
};

const ALPHA_THRESHOLD = 20;
const SIDE_AO = 0.88;
const VOXEL_GROUP_NAME = "skingen_voxel_outer";

function addV(a: Vec3, b: Vec3, s = 1): Vec3 {
  return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
}

function faceFrames(w: number, h: number, d: number): FaceFrame[] {
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;
  return [
    {
      face: "front",
      fw: w,
      fh: h,
      origin: (px, py) => [-hw + px, hh - py, hd],
      u: [1, 0, 0],
      v: [0, -1, 0],
      n: [0, 0, 1],
    },
    {
      face: "back",
      fw: w,
      fh: h,
      origin: (px, py) => [hw - px, hh - py, -hd],
      u: [-1, 0, 0],
      v: [0, -1, 0],
      n: [0, 0, -1],
    },
    {
      face: "right",
      fw: d,
      fh: h,
      origin: (px, py) => [-hw, hh - py, -hd + px],
      u: [0, 0, 1],
      v: [0, -1, 0],
      n: [-1, 0, 0],
    },
    {
      face: "left",
      fw: d,
      fh: h,
      origin: (px, py) => [hw, hh - py, hd - px],
      u: [0, 0, -1],
      v: [0, -1, 0],
      n: [1, 0, 0],
    },
    {
      face: "top",
      fw: w,
      fh: d,
      origin: (px, py) => [-hw + px, hh, -hd + py],
      u: [1, 0, 0],
      v: [0, 0, 1],
      n: [0, 1, 0],
    },
    {
      face: "bottom",
      fw: w,
      fh: d,
      origin: (px, py) => [-hw + px, -hh, hd - py],
      u: [1, 0, 0],
      v: [0, 0, -1],
      n: [0, -1, 0],
    },
  ];
}

function buildPartVoxelGeometry(
  rgba: Uint8ClampedArray,
  canvasW: number,
  canvasH: number,
  partKey: PartKey,
  slim: boolean,
  w: number,
  h: number,
  d: number,
  extrude: number,
): BufferGeometry | null {
  const P = parts(slim);
  const part = P[partKey];
  if (!part) return null;

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const pushTri = (a: Vec3, b: Vec3, c: Vec3, n: Vec3, r: number, g: number, bl: number) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    colors.push(r, g, bl, r, g, bl, r, g, bl);
  };

  /** Emit quad guaranteed to wind CCW toward `n`. */
  const emitQuad = (p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, n: Vec3, r: number, g: number, bl: number) => {
    const e1x = p1[0] - p0[0];
    const e1y = p1[1] - p0[1];
    const e1z = p1[2] - p0[2];
    const e2x = p2[0] - p0[0];
    const e2y = p2[1] - p0[1];
    const e2z = p2[2] - p0[2];
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    const dot = cx * n[0] + cy * n[1] + cz * n[2];
    if (dot >= 0) {
      pushTri(p0, p1, p2, n, r, g, bl);
      pushTri(p0, p2, p3, n, r, g, bl);
    } else {
      pushTri(p0, p2, p1, n, r, g, bl);
      pushTri(p0, p3, p2, n, r, g, bl);
    }
  };

  const scaleX = canvasW / 64;
  const scaleY = canvasH / 64;

  for (const frame of faceFrames(w, h, d)) {
    const [sx, sy] = rect(part, frame.face);

    const sample = (px: number, py: number): [number, number, number, number] => {
      if (px < 0 || py < 0 || px >= frame.fw || py >= frame.fh) return [0, 0, 0, 0];
      const cx = Math.min(canvasW - 1, Math.floor((sx + px + 0.5) * scaleX));
      const cy = Math.min(canvasH - 1, Math.floor((sy + py + 0.5) * scaleY));
      const o = (cy * canvasW + cx) * 4;
      return [rgba[o]!, rgba[o + 1]!, rgba[o + 2]!, rgba[o + 3]!];
    };

    for (let py = 0; py < frame.fh; py++) {
      for (let px = 0; px < frame.fw; px++) {
        const [rr, gg, bb, aa] = sample(px, py);
        if (aa <= ALPHA_THRESHOLD) continue;

        const r = rr / 255;
        const g = gg / 255;
        const b = bb / 255;

        const b0 = frame.origin(px, py);
        const b1 = addV(b0, frame.u);
        const b2 = addV(b1, frame.v);
        const b3 = addV(b0, frame.v);

        const t0 = addV(b0, frame.n, extrude);
        const t1 = addV(b1, frame.n, extrude);
        const t2 = addV(b2, frame.n, extrude);
        const t3 = addV(b3, frame.n, extrude);

        // Outer cap
        emitQuad(t0, t1, t2, t3, frame.n, r, g, b);

        // Side walls where neighboring texel is transparent (or face edge).
        const sr = r * SIDE_AO;
        const sg = g * SIDE_AO;
        const sb = b * SIDE_AO;
        if (sample(px, py - 1)[3] <= ALPHA_THRESHOLD) {
          emitQuad(b0, b1, t1, t0, [-frame.v[0], -frame.v[1], -frame.v[2]], sr, sg, sb);
        }
        if (sample(px, py + 1)[3] <= ALPHA_THRESHOLD) {
          emitQuad(b3, b2, t2, t3, frame.v, sr, sg, sb);
        }
        if (sample(px - 1, py)[3] <= ALPHA_THRESHOLD) {
          emitQuad(b0, b3, t3, t0, [-frame.u[0], -frame.u[1], -frame.u[2]], sr, sg, sb);
        }
        if (sample(px + 1, py)[3] <= ALPHA_THRESHOLD) {
          emitQuad(b1, b2, t2, t1, frame.u, sr, sg, sb);
        }
      }
    }
  }

  if (positions.length === 0) return null;
  const geom = new BufferGeometry();
  geom.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geom.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geom.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  geom.computeBoundingSphere();
  return geom;
}

const sharedVoxelMaterial = new MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.92,
  metalness: 0.0,
  side: FrontSide,
});

function disposeVoxelChildren(parent: Object3D) {
  const existing = parent.getObjectByName(VOXEL_GROUP_NAME);
  if (!existing) return;
  existing.traverse((obj) => {
    if (obj instanceof Mesh && obj.geometry) {
      obj.geometry.dispose();
    }
  });
  parent.remove(existing);
}

/**
 * Replace skinview3d's flat paper-thin outerLayer shells with solid,
 * voxel-extruded 3D pixel blocks (just like the 3D Skin Layers mod).
 * Purely visual on the preview canvas — exported 64x64 PNG stays 100% standard.
 */
export function applyVoxelOuterLayers(
  viewer: SkinViewer,
  slim: boolean,
  sourceCanvas?: HTMLCanvasElement | null,
): void {
  if (viewer.disposed) return;
  const canvas = sourceCanvas ?? viewer.skinCanvas;
  if (!canvas || canvas.width < 64 || canvas.height < 64) return;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return;
  }

  const armW = slim ? 3 : 4;
  const skin = viewer.playerObject.skin;

  const specs: Array<{
    part: typeof skin.head;
    key: PartKey;
    w: number;
    h: number;
    d: number;
    extrude: number;
  }> = [
    { part: skin.head, key: "headO", w: 8, h: 8, d: 8, extrude: 0.6 },
    { part: skin.body, key: "bodyO", w: 8, h: 12, d: 4, extrude: 0.48 },
    { part: skin.rightArm, key: "rArmO", w: armW, h: 12, d: 4, extrude: 0.48 },
    { part: skin.leftArm, key: "lArmO", w: armW, h: 12, d: 4, extrude: 0.48 },
    { part: skin.rightLeg, key: "rLegO", w: 4, h: 12, d: 4, extrude: 0.48 },
    { part: skin.leftLeg, key: "lLegO", w: 4, h: 12, d: 4, extrude: 0.48 },
  ];

  for (const s of specs) {
    const parent = s.part.innerLayer.parent;
    if (!parent) continue;
    disposeVoxelChildren(parent);
    const geom = buildPartVoxelGeometry(
      imgData.data,
      canvas.width,
      canvas.height,
      s.key,
      slim,
      s.w,
      s.h,
      s.d,
      s.extrude,
    );
    // Hide skinview3d's flat floating shell; show extruded solid voxel mesh instead.
    s.part.outerLayer.visible = false;
    if (!geom) continue;
    const mesh = new Mesh(geom, sharedVoxelMaterial);
    mesh.position.copy(s.part.innerLayer.position);
    const group = new Group();
    group.name = VOXEL_GROUP_NAME;
    group.add(mesh);
    parent.add(group);
  }
}

export function clearVoxelOuterLayers(viewer: SkinViewer): void {
  const skin = viewer.playerObject.skin;
  for (const part of [skin.head, skin.body, skin.rightArm, skin.leftArm, skin.rightLeg, skin.leftLeg]) {
    const parent = part.innerLayer.parent;
    if (parent) disposeVoxelChildren(parent);
    part.outerLayer.visible = true;
  }
}

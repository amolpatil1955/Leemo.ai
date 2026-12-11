#!/usr/bin/env node
/**
 * Builds the Leemo character procedurally and writes an optimized,
 * meshopt-compressed glTF binary to public/models/leemo.glb.
 *
 * Leemo is an original stylized cat (apricot-cream fur, teal eyes, violet
 * collar with a glowing gem). Everything is generated from sculpted
 * primitives so the asset is tiny, license-clean and reproducible:
 *
 *   npm run build:character
 *
 * Rig / naming contract consumed by src/components/scene/LeemoCharacter.tsx
 * (any artist-made GLB that follows the same names can replace this file):
 *
 *   Root                         whole-body bounce / lean
 *   BodyMesh                     breathing (scaled from the floor)
 *   Head                         neck pivot (nod / tilt / turn)
 *   EarL, EarR                   ear pivots (perk / flatten / twitch)
 *   EyeL, EyeR > EyeBallL/R      eye sockets
 *     LookL, LookR               gaze pivots (iris + pupil)
 *     LidUpperL/R, LidLowerL/R   eyelid pivots (rotation.x: blink / squint)
 *   BrowL, BrowR                 brow pivots
 *   BlushL, BlushR               cheek blush (material opacity)
 *   MouthCavity, Tongue, Teeth, LipLine
 *                                morph targets: open, wide, round, smile
 *   ArmL, ArmR > ForearmL/R      shoulder / elbow pivots (wave, think)
 *   TailBone0..TailBone5         skinned tail chain
 *   Gem                          emissive collar gem (voice glow)
 *   WhiskersL, WhiskersR         whisker pivots
 *
 * "L" is the character's left, which is +X (the character faces +Z).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

// GLTFExporter's binary writer relies on FileReader, which Node lacks.
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buffer) => {
        this.result = buffer;
        this.onloadend?.();
      });
    }
  };
}

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = path.join(ROOT_DIR, 'public', 'models', 'leemo.glb');

// ---------------------------------------------------------------- utilities
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const col = (hex) => new THREE.Color(hex);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Angular gaussian falloff between unit vectors. */
const gauss = (d, c, w) => {
  const a = Math.acos(THREE.MathUtils.clamp(d.dot(c), -1, 1));
  return Math.exp(-((a / w) ** 2));
};
const mix = (a, b, t) => a.clone().lerp(b, clamp01(t));

// Graphite fur, cool silver muzzle, amber eyes, indigo accent collar.
const PALETTE = {
  fur: col('#5E6472'),
  furDark: col('#454A56'),
  cream: col('#C6CBD5'),
  pink: col('#B88C99'),
  nose: col('#A9727F'),
  eyeWhite: col('#F3F1EC'),
  iris: col('#E2A33A'),
  irisDeep: col('#8A4F10'),
  irisLight: col('#F7D57E'),
  pupil: col('#0B0B10'),
  mouth: col('#3A1822'),
  tongue: col('#C9707F'),
  collar: col('#6A59F0'),
  gem: col('#C7D2FE'),
  gemGlow: col('#818CF8'),
  gold: col('#C9CCD6'),
  line: col('#23242B'),
  whisker: col('#E6E8EE'),
};

const furParams = {
  roughness: 0.8,
  sheen: 0.35,
  sheenRoughness: 0.5,
  sheenColor: col('#8F97AB'),
};

const MAT = {
  fur: new THREE.MeshPhysicalMaterial({ name: 'Fur', color: 0xffffff, vertexColors: true, ...furParams }),
  lid: new THREE.MeshPhysicalMaterial({
    name: 'Lid',
    color: PALETTE.fur,
    side: THREE.DoubleSide,
    ...furParams,
  }),
  cream: new THREE.MeshPhysicalMaterial({
    name: 'Cream',
    color: PALETTE.cream,
    roughness: 0.86,
    sheen: 0.3,
    sheenRoughness: 0.5,
    sheenColor: col('#B8BFCC'),
  }),
  pink: new THREE.MeshStandardMaterial({ name: 'Pink', color: PALETTE.pink, roughness: 0.55 }),
  nose: new THREE.MeshStandardMaterial({ name: 'Nose', color: PALETTE.nose, roughness: 0.35 }),
  eyeWhite: new THREE.MeshStandardMaterial({ name: 'EyeWhite', color: PALETTE.eyeWhite, roughness: 0.18 }),
  iris: new THREE.MeshStandardMaterial({
    name: 'Iris',
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.12,
    emissive: col('#4A2A06'),
    emissiveIntensity: 0.6,
  }),
  pupil: new THREE.MeshStandardMaterial({ name: 'Pupil', color: PALETTE.pupil, roughness: 0.1 }),
  highlight: new THREE.MeshBasicMaterial({ name: 'Highlight', color: 0xffffff }),
  line: new THREE.MeshStandardMaterial({ name: 'Line', color: PALETTE.line, roughness: 0.6 }),
  mouth: new THREE.MeshStandardMaterial({ name: 'MouthInside', color: PALETTE.mouth, roughness: 0.7 }),
  tongue: new THREE.MeshStandardMaterial({ name: 'Tongue', color: PALETTE.tongue, roughness: 0.45 }),
  teeth: new THREE.MeshStandardMaterial({ name: 'Teeth', color: 0xffffff, roughness: 0.3 }),
  collar: new THREE.MeshStandardMaterial({ name: 'Collar', color: PALETTE.collar, roughness: 0.32, metalness: 0.15 }),
  gold: new THREE.MeshStandardMaterial({ name: 'Gold', color: PALETTE.gold, roughness: 0.28, metalness: 0.75 }),
  gem: new THREE.MeshStandardMaterial({
    name: 'Gem',
    color: PALETTE.gem,
    emissive: PALETTE.gemGlow,
    emissiveIntensity: 1.6,
    roughness: 0.12,
    metalness: 0.1,
  }),
  blush: new THREE.MeshBasicMaterial({
    name: 'Blush',
    color: col('#FF7FA8'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  }),
  whisker: new THREE.MeshStandardMaterial({ name: 'Whisker', color: PALETTE.whisker, roughness: 0.4 }),
};

function group(name, position) {
  const g = new THREE.Group();
  g.name = name;
  if (position) g.position.copy(position);
  return g;
}

function mesh(name, geometry, material, position) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  if (position) m.position.copy(position);
  return m;
}

/** Drop UVs, weld seams and rebuild smooth normals. */
function finalize(g) {
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.normal) g.deleteAttribute('normal');
  const merged = mergeVertices(g, 1e-5);
  merged.computeVertexNormals();
  return merged;
}

/** Sculpt a sphere: `shape(dir)` returns the position for each unit direction. */
function sculpt(shape, color, ws = 64, hs = 48) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const pos = g.attributes.position;
  const colors = color ? new Float32Array(pos.count * 3) : null;
  const d = V();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const p = shape(d.clone());
    pos.setXYZ(i, p.x, p.y, p.z);
    if (colors) {
      const c = color(d.clone());
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
  }
  if (colors) g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return finalize(g);
}

const ellipsoid = (r, center = V(), ws = 40, hs = 28, color) =>
  sculpt((d) => V(d.x * r.x, d.y * r.y, d.z * r.z).add(center), color, ws, hs);

/** Per-vertex colour from position. */
function paint(g, fn) {
  const pos = g.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  const p = V();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const c = fn(p);
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Move vertices with a function, then recompute normals. */
function deform(g, fn) {
  const pos = g.attributes.position;
  const p = V();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    fn(p);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}

const raycaster = new THREE.Raycaster();
const tri = new THREE.Triangle();
/** Cast a ray along -Z at (x, y) and return the front-most surface point and smooth normal. */
function hitFront(objects, x, y) {
  raycaster.set(V(x, y, 10), V(0, 0, -1));
  const hits = raycaster.intersectObjects(objects, false);
  if (!hits.length) return null;
  const h = hits[0];
  const geo = h.object.geometry;
  const nAttr = geo.attributes.normal;
  const n = V();
  if (nAttr && h.face) {
    const a = V().fromBufferAttribute(geo.attributes.position, h.face.a);
    const b = V().fromBufferAttribute(geo.attributes.position, h.face.b);
    const c = V().fromBufferAttribute(geo.attributes.position, h.face.c);
    tri.set(a, b, c);
    const local = h.object.worldToLocal(h.point.clone());
    const bary = V();
    tri.getBarycoord(local, bary);
    n.addScaledVector(V().fromBufferAttribute(nAttr, h.face.a), bary.x)
      .addScaledVector(V().fromBufferAttribute(nAttr, h.face.b), bary.y)
      .addScaledVector(V().fromBufferAttribute(nAttr, h.face.c), bary.z)
      .transformDirection(h.object.matrixWorld);
  } else {
    n.copy(h.face.normal).transformDirection(h.object.matrixWorld);
  }
  return { point: h.point.clone(), normal: n.normalize() };
}

/** Orient an object so its local +Z points along `dir`. */
function faceAlong(obj, dir) {
  obj.quaternion.setFromUnitVectors(V(0, 0, 1), dir.clone().normalize());
}

// ---------------------------------------------------------------- scene root
const scene = new THREE.Scene();
const leemo = group('Leemo');
scene.add(leemo);
const root = group('Root');
leemo.add(root);

// ---------------------------------------------------------------- body
const BODY_C = V(0, 0.5, 0);
const BODY_R = V(0.44, 0.5, 0.4);
const bodyPear = (dy) => (dy < 0 ? 1 + 0.24 * -dy : 1 - 0.2 * dy);

function bodyShape(d) {
  const pear = bodyPear(d.y);
  const p = V(d.x * BODY_R.x * pear, d.y * BODY_R.y, d.z * BODY_R.z * pear);
  if (d.z > 0) p.z += 0.05 * d.z * Math.max(0, 1 - Math.abs(d.y + 0.1) * 1.4);
  p.y = Math.max(p.y, -BODY_R.y * 0.93);
  return p.add(BODY_C);
}

function bodyColor(d) {
  let c = PALETTE.fur.clone();
  const belly =
    smoothstep(0.22, 0.6, d.z) *
    (1 - smoothstep(0.5, 0.86, Math.abs(d.y + 0.05))) *
    (1 - smoothstep(0.35, 0.72, Math.abs(d.x)));
  const band = Math.sin((d.y + 1.1) * 8.5 + Math.abs(d.x) * 1.4);
  const stripes = smoothstep(0.6, 0.95, band) * (1 - smoothstep(-0.2, 0.35, d.z)) * (1 - belly);
  c = mix(c, PALETTE.furDark, 0.7 * stripes);
  c = mix(c, PALETTE.cream, belly);
  return c;
}

const bodyMesh = mesh('BodyMesh', sculpt(bodyShape, bodyColor, 72, 56), MAT.fur);
root.add(bodyMesh);

// Haunches & hind feet
for (const side of [1, -1]) {
  const tag = side > 0 ? 'L' : 'R';
  const hc = V(0.3 * side, 0.2, -0.03);
  const haunch = sculpt(
    (d) => {
      const p = V(d.x * 0.21, d.y * 0.2, d.z * 0.3).add(hc);
      p.y = Math.max(p.y, 0.012);
      return p;
    },
    (d) => mix(PALETTE.fur, PALETTE.furDark, 0.55 * smoothstep(0.7, 0.95, Math.sin(d.z * 7 + 1.2)) * smoothstep(0, 0.5, Math.abs(d.x))),
    40,
    28,
  );
  root.add(mesh(`Haunch${tag}`, haunch, MAT.fur));
  root.add(mesh(`Foot${tag}`, ellipsoid(V(0.1, 0.062, 0.145), V(0.29 * side, 0.058, 0.27)), MAT.cream));
}

// Collar + gem
{
  const dy = 0.66;
  const y = BODY_C.y + dy * BODY_R.y;
  const k = bodyPear(dy) * Math.sqrt(1 - dy * dy);
  const rx = BODY_R.x * k + 0.018;
  const rz = BODY_R.z * k + 0.022;
  const pts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const front = Math.max(0, Math.sin(a));
    pts.push(V(Math.cos(a) * rx, y - 0.035 * front, Math.sin(a) * rz));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  root.add(mesh('Collar', finalize(new THREE.TubeGeometry(curve, 96, 0.034, 10, true)), MAT.collar));

  root.updateMatrixWorld(true);
  const gemY = y - 0.105;
  const hit = hitFront([bodyMesh], 0, gemY);
  const gemPos = hit.point.clone().addScaledVector(hit.normal, 0.045);
  const holder = mesh('GemHolder', new THREE.TorusGeometry(0.05, 0.011, 8, 32), MAT.gold, gemPos);
  holder.rotation.x = -0.25;
  root.add(holder);
  const gem = mesh('Gem', new THREE.IcosahedronGeometry(0.043, 1), MAT.gem, gemPos.clone().add(V(0, 0, 0.004)));
  root.add(gem);
}

// ---------------------------------------------------------------- arms
function buildArm(side) {
  const tag = side > 0 ? 'L' : 'R';
  const arm = group(`Arm${tag}`, V(0.165 * side, 0.69, 0.2));
  arm.rotation.set(-0.3, 0, 0.05 * side);

  const upper = new THREE.CapsuleGeometry(0.088, 0.2, 6, 18);
  upper.translate(0, -0.13, 0);
  paint(upper, () => PALETTE.fur);
  arm.add(mesh(`UpperArm${tag}`, finalize(upper), MAT.fur));

  const fore = group(`Forearm${tag}`, V(0, -0.29, 0));
  fore.rotation.x = 0.27;
  arm.add(fore);
  const foreGeo = new THREE.CapsuleGeometry(0.084, 0.2, 6, 18);
  foreGeo.translate(0, -0.1, 0);
  paint(foreGeo, (p) => mix(PALETTE.fur, PALETTE.cream, smoothstep(-0.08, -0.17, p.y)));
  fore.add(mesh(`ForearmMesh${tag}`, finalize(foreGeo), MAT.fur));

  const pawC = V(0, -0.27, 0.035);
  const paw = mesh(`Paw${tag}`, ellipsoid(V(0.1, 0.072, 0.125), pawC), MAT.cream);
  fore.add(paw);
  // Toe beans on the underside, visible when Leemo waves.
  const beans = [
    [0, -0.062, 0.025, 0.036],
    [-0.042, -0.05, 0.085, 0.02],
    [0, -0.048, 0.1, 0.02],
    [0.042, -0.05, 0.085, 0.02],
  ];
  beans.forEach(([x, y, z, r], i) => {
    fore.add(mesh(`Bean${tag}${i}`, ellipsoid(V(r, r * 0.6, r), V(x, y, z).add(pawC), 16, 12), MAT.pink));
  });
  return arm;
}
root.add(buildArm(1), buildArm(-1));

// ---------------------------------------------------------------- tail (skinned)
{
  const curve = new THREE.CatmullRomCurve3([
    V(0.1, 0.13, -0.34),
    V(0.34, 0.09, -0.44),
    V(0.56, 0.13, -0.28),
    V(0.66, 0.31, -0.04),
    V(0.63, 0.56, 0.1),
    V(0.53, 0.77, 0.1),
  ]);
  const segs = 64;
  const radial = 14;
  const radius = (t) => 0.072 - 0.02 * t + 0.016 * Math.sin(Math.PI * clamp01((t - 0.62) / 0.38));
  const frames = curve.computeFrenetFrames(segs, false);
  const positions = [];
  const colors = [];
  const skinIndex = [];
  const skinWeight = [];
  const indices = [];
  const BONES = 5; // segments between 6 joints
  const tailColor = (t) => {
    const ring = smoothstep(0.55, 0.9, Math.sin(t * Math.PI * 2 * 3.5 - 0.6));
    const c = mix(PALETTE.fur, PALETTE.furDark, 0.8 * ring);
    return mix(c, PALETTE.cream, smoothstep(0.86, 0.93, t));
  };
  const pushVertex = (p, t) => {
    positions.push(p.x, p.y, p.z);
    const c = tailColor(t);
    colors.push(c.r, c.g, c.b);
    const u = t * BONES;
    const s = Math.min(BONES - 1, Math.floor(u));
    const f = u - s;
    skinIndex.push(s, s + 1, 0, 0);
    skinWeight.push(1 - f, f, 0, 0);
  };
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const r = radius(t);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const off = frames.normals[i].clone().multiplyScalar(Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r);
      pushVertex(p.clone().add(off), t);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = (i + 1) * radial + j;
      const d = (i + 1) * radial + ((j + 1) % radial);
      indices.push(a, c, b, b, c, d);
    }
  }
  // Rounded caps
  const capRings = 5;
  const addCap = (t, dirSign) => {
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).multiplyScalar(dirSign);
    const idx = t === 0 ? 0 : segs;
    const r = radius(t);
    let prevRing = [];
    for (let j = 0; j < radial; j++) prevRing.push(idx * radial + j);
    for (let k = 1; k <= capRings; k++) {
      const ang = (k / capRings) * (Math.PI / 2);
      const ring = [];
      const rr = Math.cos(ang) * r;
      const h = Math.sin(ang) * r * (dirSign > 0 ? 1.1 : 0.6);
      if (k === capRings) {
        const vi = positions.length / 3;
        pushVertex(p.clone().addScaledVector(tan, h), t);
        for (let j = 0; j < radial; j++) {
          const a = prevRing[j];
          const b = prevRing[(j + 1) % radial];
          if (dirSign > 0) indices.push(a, vi, b);
          else indices.push(a, b, vi);
        }
        break;
      }
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const off = frames.normals[idx].clone().multiplyScalar(Math.cos(a) * rr).addScaledVector(frames.binormals[idx], Math.sin(a) * rr);
        ring.push(positions.length / 3);
        pushVertex(p.clone().add(off).addScaledVector(tan, h), t);
      }
      for (let j = 0; j < radial; j++) {
        const a = prevRing[j];
        const b = prevRing[(j + 1) % radial];
        const c = ring[j];
        const d = ring[(j + 1) % radial];
        if (dirSign > 0) indices.push(a, c, b, b, c, d);
        else indices.push(a, b, c, b, d, c);
      }
      prevRing = ring;
    }
  };
  addCap(1, 1);
  addCap(0, -1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const bones = [];
  let prev = null;
  for (let i = 0; i <= BONES; i++) {
    const b = new THREE.Bone();
    b.name = `TailBone${i}`;
    const p = curve.getPointAt(i / BONES);
    if (prev) {
      b.position.copy(p.clone().sub(curve.getPointAt((i - 1) / BONES)));
      prev.add(b);
    } else {
      b.position.copy(p);
    }
    bones.push(b);
    prev = b;
  }
  const tail = new THREE.SkinnedMesh(geo, MAT.fur);
  tail.name = 'TailMesh';
  root.add(bones[0]);
  root.add(tail);
  scene.updateMatrixWorld(true);
  tail.bind(new THREE.Skeleton(bones));
}

// ---------------------------------------------------------------- head
const head = group('Head');
const HEAD_C = V(0, 0.42, 0.02);
const HEAD_R = V(0.64, 0.52, 0.5);
const CHEEKS = [V(0.8, -0.42, 0.42).normalize(), V(-0.8, -0.42, 0.42).normalize()];
const TUFTS = [];
for (const s of [1, -1]) {
  TUFTS.push(V(0.95 * s, -0.27, 0.12).normalize(), V(0.87 * s, -0.47, 0.1).normalize(), V(0.7 * s, -0.66, 0.18).normalize());
}

function headShape(d) {
  let s = 1;
  for (const c of CHEEKS) s += 0.1 * gauss(d, c, 0.42);
  for (const t of TUFTS) s += 0.04 * gauss(d, t, 0.12);
  const p = V(d.x * HEAD_R.x * s, d.y * HEAD_R.y * s, d.z * HEAD_R.z * s);
  if (d.y > 0) p.y *= 1 - 0.06 * d.y * d.y;
  if (d.z < 0) p.z *= 0.94;
  return p.add(HEAD_C);
}

function headColor(d) {
  let c = PALETTE.fur.clone();
  c = mix(c, PALETTE.furDark, 0.3 * smoothstep(0.25, 0.9, d.y) * smoothstep(0.3, -0.5, d.z));
  // Forehead markings: three soft stripes.
  if (d.z > 0 && d.y > 0.3) {
    const fade = smoothstep(0.42, 0.66, d.y) * smoothstep(0.05, 0.4, d.z);
    const stripe = (cx, w) => Math.exp(-(((d.x - cx) / w) ** 2));
    const s = Math.max(stripe(0, 0.04), 0.85 * stripe(-0.14, 0.033), 0.85 * stripe(0.14, 0.033));
    c = mix(c, PALETTE.furDark, 0.85 * s * fade);
  }
  // Cheek stripes.
  const side = Math.abs(d.x);
  const cheekStripe = Math.max(Math.exp(-(((d.y + 0.02) / 0.035) ** 2)), Math.exp(-(((d.y - 0.1) / 0.03) ** 2)));
  c = mix(c, PALETTE.furDark, 0.7 * cheekStripe * smoothstep(0.72, 0.86, side) * smoothstep(-0.1, 0.25, d.z));
  // White muzzle area and cheek fluff.
  c = mix(c, PALETTE.cream, 0.95 * smoothstep(-0.18, -0.52, d.y) * smoothstep(0.15, 0.6, d.z));
  for (const ch of CHEEKS) c = mix(c, PALETTE.cream, 0.7 * smoothstep(0.5, 0.92, gauss(d, ch, 0.5)));
  return c;
}

const headMesh = mesh('HeadMesh', sculpt(headShape, headColor, 80, 60), MAT.fur);
head.add(headMesh);
head.updateMatrixWorld(true);

// Muzzle
const muzzle = group('Muzzle');
head.add(muzzle);
const surfZ = (x, y) => hitFront([headMesh], x, y).point.z;
{
  const padY = 0.275;
  for (const s of [1, -1]) {
    const z = surfZ(0.072 * s, padY) - 0.034;
    muzzle.add(mesh(`MuzzlePad${s > 0 ? 'L' : 'R'}`, ellipsoid(V(0.102, 0.082, 0.088), V(0.072 * s, padY, z), 36, 24), MAT.cream));
  }
  muzzle.add(mesh('MuzzleBase', ellipsoid(V(0.16, 0.11, 0.09), V(0, 0.255, surfZ(0, 0.255) - 0.06), 36, 24), MAT.cream));
  muzzle.add(mesh('Chin', ellipsoid(V(0.075, 0.055, 0.062), V(0, 0.2, surfZ(0, 0.2) - 0.028), 28, 20), MAT.cream));
}
head.updateMatrixWorld(true);
const muzzleMeshes = muzzle.children.slice();
const faceSurface = [...muzzleMeshes, headMesh];

// Nose: rounded inverted triangle
{
  const y = 0.336;
  const hit = hitFront(faceSurface, 0, y);
  const noseGeo = sculpt((d) => {
    const p = V(d.x * 0.056, d.y * 0.036, d.z * 0.038);
    if (d.y < 0) p.x *= 1 + d.y * 0.55;
    return p;
  }, null, 28, 20);
  const nose = mesh('Nose', noseGeo, MAT.nose, hit.point.clone().add(V(0, 0, 0.012)));
  nose.rotation.x = -0.25;
  head.add(nose);
}

// Mouth: lip line + cavity + tongue + teeth, all sharing morph target names.
const MOUTH_ORIGIN = V(0, 0.288, 0);
const MORPHS = ['open', 'wide', 'round', 'smile'];
const ZERO = { open: 0, wide: 0, round: 0, smile: 0 };
const unit = (k) => ({ ...ZERO, [k]: 1 });

/** Project a mouth-plane point (relative to MOUTH_ORIGIN) onto the muzzle surface. */
function projectMouth(x, y, lift) {
  const hit = hitFront(faceSurface, MOUTH_ORIGIN.x + x, MOUTH_ORIGIN.y + y);
  return V(MOUTH_ORIGIN.x + x, MOUTH_ORIGIN.y + y, hit.point.z + lift);
}

function lipHalf(w, s) {
  // Right half for s=1 (+X), mirrored for s=-1. Starts below the nose.
  const k = (base, open, wide, round, smile) =>
    V(
      base[0] + open[0] * w.open + wide[0] * w.wide + round[0] * w.round + smile[0] * w.smile,
      base[1] + open[1] * w.open + wide[1] * w.wide + round[1] * w.round + smile[1] * w.smile,
    );
  const pts = [
    k([0, 0.032], [0, 0], [0, 0], [0, 0], [0, 0]),
    k([0, 0.0], [0, 0.004], [0, 0], [0, 0], [0, 0]),
    k([0.026, -0.017], [0.004, -0.003], [0.008, 0.002], [-0.006, -0.002], [0.002, 0.004]),
    k([0.05, -0.011], [0.006, -0.008], [0.014, 0], [-0.012, -0.008], [0.004, 0.01]),
    k([0.062, 0.003], [0.004, -0.016], [0.02, -0.002], [-0.018, -0.016], [0.008, 0.016]),
  ];
  return pts.map((p) => V(p.x * s, p.y, 0));
}

function morphMesh(name, buildPositions, indices, material) {
  const base = buildPositions(ZERO);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = MORPHS.map((m) => {
    const target = buildPositions(unit(m));
    const delta = new Float32Array(base.length);
    for (let i = 0; i < base.length; i++) delta[i] = target[i] - base[i];
    const attr = new THREE.Float32BufferAttribute(delta, 3);
    attr.name = m;
    return attr;
  });
  const m = new THREE.Mesh(geo, material);
  m.name = name;
  m.updateMorphTargets();
  return m;
}

/** Elliptical disc topology (center + rings x segments) used by cavity and tongue. */
function discIndices(rings, segments) {
  const idx = [];
  for (let j = 0; j < segments; j++) idx.push(0, 1 + j, 1 + ((j + 1) % segments));
  for (let r = 1; r < rings; r++) {
    for (let j = 0; j < segments; j++) {
      const a = 1 + (r - 1) * segments + j;
      const b = 1 + (r - 1) * segments + ((j + 1) % segments);
      const c = 1 + r * segments + j;
      const d = 1 + r * segments + ((j + 1) % segments);
      idx.push(a, c, b, b, c, d);
    }
  }
  return idx;
}

function discPositions(shape, rings, segments, lift) {
  // shape: { cx, cy, rx, ryTop, ryBottom, smile }
  const out = [];
  const pushP = (x, y) => {
    const p = projectMouth(x, y, lift);
    out.push(p.x, p.y, p.z);
  };
  pushP(shape.cx, shape.cy);
  for (let r = 1; r <= rings; r++) {
    const f = r / rings;
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const sa = Math.sin(a);
      const x = shape.cx + Math.cos(a) * shape.rx * f;
      let y = shape.cy + sa * (sa > 0 ? shape.ryTop : shape.ryBottom) * f;
      const nx = shape.rx > 1e-6 ? (x - shape.cx) / shape.rx : 0;
      y += shape.smile * nx * nx;
      pushP(x, y);
    }
  }
  return out;
}

{
  const mouthGroup = group('Mouth');
  head.add(mouthGroup);

  // Cavity
  const RINGS = 6;
  const SEGS = 36;
  const cavityShape = (w) => ({
    cx: 0,
    cy: -0.016 - 0.03 * w.open - 0.01 * w.wide - 0.018 * w.round,
    rx: 0.04 + 0.012 * w.open + 0.032 * w.wide - 0.013 * w.round,
    ryTop: 0.002 + 0.02 * w.open + 0.006 * w.wide + 0.016 * w.round,
    ryBottom: 0.002 + 0.044 * w.open + 0.014 * w.wide + 0.024 * w.round + 0.008 * w.smile,
    smile: 0.022 * w.smile,
  });
  mouthGroup.add(morphMesh('MouthCavity', (w) => discPositions(cavityShape(w), RINGS, SEGS, 0.003), discIndices(RINGS, SEGS), MAT.mouth));

  const tongueShape = (w) => ({
    cx: 0,
    cy: -0.02 - 0.05 * w.open - 0.012 * w.wide - 0.03 * w.round,
    rx: 0.0005 + 0.03 * w.open + 0.034 * w.wide + 0.013 * w.round,
    ryTop: 0.0003 + 0.018 * w.open + 0.006 * w.wide + 0.01 * w.round,
    ryBottom: 0.0003 + 0.02 * w.open + 0.007 * w.wide + 0.011 * w.round,
    smile: 0,
  });
  mouthGroup.add(morphMesh('Tongue', (w) => discPositions(tongueShape(w), 4, 24, 0.0055), discIndices(4, 24), MAT.tongue));

  // Teeth: two small fangs hanging from the top edge of the cavity.
  const teethPositions = (w) => {
    const cav = cavityShape(w);
    const top = cav.cy + cav.ryTop - 0.003;
    const size = 0.0008 + 0.012 * w.open + 0.004 * w.wide + 0.002 * w.round;
    const out = [];
    for (const s of [1, -1]) {
      const x = s * (cav.rx * 0.45);
      const nx = cav.rx > 1e-6 ? x / cav.rx : 0;
      const y = top + cav.smile * nx * nx;
      for (const [px, py] of [
        [x - size * 0.55, y],
        [x + size * 0.55, y],
        [x, y - size * 1.1],
      ]) {
        const p = projectMouth(px, py, 0.006);
        out.push(p.x, p.y, p.z);
      }
    }
    return out;
  };
  mouthGroup.add(morphMesh('Teeth', teethPositions, [0, 2, 1, 3, 5, 4], MAT.teeth));

  // Lip line ("w" under the nose), a tube whose control points morph.
  const TUBE_SEGS = 40;
  const TUBE_R = 0.0068;
  const lipPositions = (w) => {
    const out = [];
    for (const s of [1, -1]) {
      const pts = lipHalf(w, s).map((p) => projectMouth(p.x, p.y, 0.006));
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), TUBE_SEGS, TUBE_R, 6, false);
      out.push(...tube.attributes.position.array);
    }
    return out;
  };
  const sample = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(lipHalf(ZERO, 1).map((p) => projectMouth(p.x, p.y, 0.006))),
    TUBE_SEGS,
    TUBE_R,
    6,
    false,
  );
  const half = sample.attributes.position.count;
  const lipIdx = [...sample.index.array, ...Array.from(sample.index.array, (i) => i + half)];
  // The mirrored half has flipped winding; flip it back.
  for (let i = sample.index.count; i < lipIdx.length; i += 3) {
    const t = lipIdx[i + 1];
    lipIdx[i + 1] = lipIdx[i + 2];
    lipIdx[i + 2] = t;
  }
  mouthGroup.add(morphMesh('LipLine', lipPositions, lipIdx, MAT.line));
}

// Eyes
function buildEye(side) {
  const tag = side > 0 ? 'L' : 'R';
  const hit = hitFront([headMesh], 0.215 * side, 0.47);
  const forward = hit.normal.clone().lerp(V(0, 0, 1), 0.55).normalize();
  const eye = group(`Eye${tag}`);
  eye.position.copy(hit.point).addScaledVector(forward, -0.036);
  faceAlong(eye, forward);
  eye.rotateZ(0.08 * side);

  const ball = group(`EyeBall${tag}`);
  ball.scale.set(0.12, 0.142, 0.082);
  eye.add(ball);
  ball.add(mesh(`EyeWhite${tag}`, finalize(new THREE.SphereGeometry(1, 40, 28)), MAT.eyeWhite));

  const look = group(`Look${tag}`);
  ball.add(look);
  const cap = (radius, theta, ws, hs) => {
    const g = new THREE.SphereGeometry(radius, ws, hs, 0, Math.PI * 2, 0, theta);
    g.rotateX(Math.PI / 2); // cap pole -> +Z
    return g;
  };
  const irisTheta = 0.64;
  const irisGeo = paint(cap(1.012, irisTheta, 40, 12), (p) => {
    const ang = Math.acos(THREE.MathUtils.clamp(p.z / p.length(), -1, 1)) / irisTheta;
    let c = mix(PALETTE.iris, PALETTE.irisDeep, smoothstep(0.62, 1.0, ang));
    c = mix(c, PALETTE.irisLight, 0.55 * smoothstep(-0.05, -0.45, p.y) * (1 - smoothstep(0.55, 0.95, ang)));
    return c;
  });
  look.add(mesh(`Iris${tag}`, finalize(irisGeo), MAT.iris));
  const pupil = deform(cap(1.026, 0.36, 32, 8), (p) => {
    p.x *= 0.5;
    p.setLength(1.026);
  });
  look.add(mesh(`Pupil${tag}`, finalize(pupil), MAT.pupil));

  // Highlights stay put (lighting), and are covered by the lids when blinking.
  const addHighlight = (name, dir, r) => {
    const d = dir.clone().normalize();
    const disc = new THREE.CircleGeometry(r, 20);
    const m = mesh(name, disc, MAT.highlight, d.clone().multiplyScalar(1.04));
    faceAlong(m, d);
    ball.add(m);
  };
  addHighlight(`HighlightA${tag}`, V(-0.36, 0.42, 0.83), 0.2);
  addHighlight(`HighlightB${tag}`, V(0.3, -0.3, 0.9), 0.09);

  const lidUpper = group(`LidUpper${tag}`);
  lidUpper.rotation.x = -0.9;
  ball.add(lidUpper);
  lidUpper.add(mesh(`LidUpperMesh${tag}`, finalize(new THREE.SphereGeometry(1.08, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2)), MAT.lid));
  const lash = new THREE.TorusGeometry(1.08, 0.065, 6, 48);
  lash.rotateX(Math.PI / 2);
  lidUpper.add(mesh(`Lash${tag}`, lash, MAT.line));

  const lidLower = group(`LidLower${tag}`);
  lidLower.rotation.x = 1.02;
  ball.add(lidLower);
  lidLower.add(
    mesh(`LidLowerMesh${tag}`, finalize(new THREE.SphereGeometry(1.07, 40, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)), MAT.lid),
  );
  return eye;
}
head.add(buildEye(1), buildEye(-1));

// Brows
for (const side of [1, -1]) {
  const tag = side > 0 ? 'L' : 'R';
  const hit = hitFront([headMesh], 0.2 * side, 0.645);
  const brow = group(`Brow${tag}`, hit.point.clone().addScaledVector(hit.normal, 0.008));
  faceAlong(brow, hit.normal.clone().lerp(V(0, 0, 1), 0.3));
  const g = new THREE.CapsuleGeometry(0.019, 0.085, 6, 12);
  g.rotateZ(Math.PI / 2);
  deform(g, (p) => {
    p.y -= 4.2 * p.x * p.x;
  });
  const browMesh = mesh(`BrowMesh${tag}`, g, MAT.line.clone());
  browMesh.material.name = 'Brow';
  browMesh.material.color = PALETTE.furDark.clone().lerp(PALETTE.line, 0.35);
  brow.rotation.z += 0.12 * side;
  brow.add(browMesh);
  head.add(brow);
}

// Blush
for (const side of [1, -1]) {
  const tag = side > 0 ? 'L' : 'R';
  const hit = hitFront([headMesh], 0.335 * side, 0.36);
  const blush = mesh(`Blush${tag}`, new THREE.CircleGeometry(0.062, 28), MAT.blush, hit.point.clone().addScaledVector(hit.normal, 0.006));
  faceAlong(blush, hit.normal);
  blush.scale.set(1.15, 0.8, 1);
  head.add(blush);
}

// Ears
for (const side of [1, -1]) {
  const tag = side > 0 ? 'L' : 'R';
  const d = V(0.6 * side, 0.77, 0.05).normalize();
  const ear = group(`Ear${tag}`, headShape(d).addScaledVector(d, -0.05));
  ear.rotation.set(-0.12, 0, -0.42 * side);

  const outer = new THREE.CylinderGeometry(0.018, 0.205, 0.44, 30, 10, false);
  outer.translate(0, 0.2, 0);
  deform(outer, (p) => {
    const t = clamp01(p.y / 0.42);
    p.z = p.z * 0.46 - 0.055 * t * t;
    p.x *= 1 - 0.08 * t;
  });
  paint(outer, (p) => mix(PALETTE.fur, PALETTE.furDark, smoothstep(0.24, 0.36, p.y)));
  ear.add(mesh(`EarOuter${tag}`, finalize(outer), MAT.fur));

  const inner = new THREE.CylinderGeometry(0.008, 0.128, 0.31, 24, 6, false);
  inner.translate(0, 0.165, 0);
  deform(inner, (p) => {
    const t = clamp01(p.y / 0.32);
    p.z = p.z * 0.28 + 0.052 - 0.055 * t * t;
  });
  ear.add(mesh(`EarInner${tag}`, finalize(inner), MAT.pink));
  head.add(ear);
}

// Whiskers
head.updateMatrixWorld(true);
for (const side of [1, -1]) {
  const tag = side > 0 ? 'L' : 'R';
  const pivotHit = hitFront(muzzleMeshes, 0.13 * side, 0.272);
  const pivot = group(`Whiskers${tag}`, pivotHit.point.clone().add(V(0.012 * side, 0, -0.025)));
  for (let k = 0; k < 3; k++) {
    const start = V(0, 0.022 - k * 0.022, 0);
    const end = start.clone().add(V(0.31 * side, 0.035 - k * 0.045, -0.09));
    const ctrl = start.clone().lerp(end, 0.5).add(V(0, 0.022, 0.02));
    const tube = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(start, ctrl, end), 12, 0.0042, 5, false);
    pivot.add(mesh(`Whisker${tag}${k}`, tube, MAT.whisker));
  }
  head.add(pivot);
}

head.position.set(0, 0.95, 0.01);
root.add(head);

// ---------------------------------------------------------------- export
scene.traverse((o) => {
  if (o.isMesh && o.geometry.attributes.uv) o.geometry.deleteAttribute('uv');
});
scene.updateMatrixWorld(true);
const exporter = new GLTFExporter();
const glb = await exporter.parseAsync(scene, { binary: true, onlyVisible: false });

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
});
const doc = await io.readBinary(new Uint8Array(glb));
doc.getRoot().getAsset().generator = 'Leemo AI character builder';
await doc.transform(dedup(), prune({ keepLeaves: true, keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const out = await io.writeBinary(doc);

await mkdir(path.dirname(OUT_FILE), { recursive: true });
await writeFile(OUT_FILE, out);
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`Leemo character written to ${path.relative(ROOT_DIR, OUT_FILE)} (${kb(out.byteLength)}; raw ${kb(glb.byteLength)})`);

import * as THREE from 'three';

type Vec3 = [number, number, number];

interface Cube {
  origin: Vec3;
  size: Vec3;
  uv: [number, number];
  inflate?: number;
  mirror?: boolean;
  pivot?: Vec3;
  rotation?: Vec3;
}

interface Bone {
  name: string;
  parent?: string;
  pivot?: Vec3;
  rotation?: Vec3;
  cubes?: Cube[];
}

interface Geometry {
  description: { texture_width?: number; texture_height?: number };
  bones: Bone[];
}

interface AnimationJson {
  animations?: Record<
    string,
    {
      loop?: boolean | string;
      animation_length?: number;
      bones?: Record<string, { rotation?: unknown; position?: unknown; scale?: unknown }>;
    }
  >;
}

export interface BedrockModel {
  group: THREE.Group;
  clips: Record<string, THREE.AnimationClip>;
  size: THREE.Vector3;
  dispose: () => void;
}

const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ */
/* Molang mínimo: este pack solo usa math.cos/sin/clamp/abs y anim_time */
/* ------------------------------------------------------------------ */

const exprCache = new Map<string, (t: number) => number>();
const FORBIDDEN = /(constructor|prototype|__proto__|window|document|fetch|eval|Function|import|globalThis)/;

function compileExpr(expr: string): (t: number) => number {
  const cached = exprCache.get(expr);
  if (cached) return cached;
  if (FORBIDDEN.test(expr) || !/^[\w\s+\-*/().,%<>=!&|?:]*$/.test(expr)) {
    return () => 0;
  }
  const js = expr
    .replace(/\b(?:query|q)\.anim_time\b/g, 't')
    .replace(/math\.cos/g, 'cos')
    .replace(/math\.sin/g, 'sin')
    .replace(/math\.clamp/g, 'clamp')
    .replace(/math\.abs/g, 'abs')
    .replace(/Math\.cos/g, 'cos')
    .replace(/Math\.sin/g, 'sin')
    .replace(/math\.pi/g, 'Math.PI')
    .replace(/math\./g, 'Math.');
  let fn: (t: number) => number;
  try {
    fn = new Function(
      't',
      'cos',
      'sin',
      'clamp',
      'abs',
      `return (${js});`
    ) as (t: number, c: (d: number) => number, s: (d: number) => number, cl: (v: number, a: number, b: number) => number, ab: (v: number) => number) => number;
  } catch {
    fn = () => 0;
  }
  const cos = (d: number) => Math.cos(d * DEG);
  const sin = (d: number) => Math.sin(d * DEG);
  const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
  const abs = Math.abs;
  const out = (t: number) => {
    const value = fn(t, cos, sin, clamp, abs);
    return Number.isFinite(value) ? value : 0;
  };
  exprCache.set(expr, out);
  return out;
}

function evalScalar(value: unknown, t: number): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return compileExpr(value)(t);
  return 0;
}

function evalVec(value: unknown, t: number): Vec3 {
  if (Array.isArray(value)) {
    return [0, 1, 2].map((i) => evalScalar(value[i], t)) as Vec3;
  }
  // Un número o expresión suelta aplica a los tres ejes
  const s = evalScalar(value, t);
  return [s, s, s];
}

function keyframeVec(value: unknown, t: number, usePre = false): Vec3 {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    return evalVec((usePre ? obj.pre : obj.post) ?? obj.post ?? obj.pre ?? [0, 0, 0], t);
  }
  return evalVec(value, t);
}

function channelAt(raw: unknown, t: number): Vec3 {
  if (Array.isArray(raw)) return evalVec(raw, t);
  if (typeof raw !== 'object' || raw === null) return evalVec(raw, t);

  const frames = Object.keys(raw)
    .map((k) => ({ time: Number(k), value: (raw as Record<string, unknown>)[k] }))
    .filter((f) => Number.isFinite(f.time))
    .sort((a, b) => a.time - b.time);

  if (!frames.length) return [0, 0, 0];
  if (t <= frames[0].time) return keyframeVec(frames[0].value, t);
  const last = frames[frames.length - 1];
  if (t >= last.time) return keyframeVec(last.value, t);

  let i = 0;
  while (i < frames.length - 1 && frames[i + 1].time <= t) i++;
  const a = frames[i];
  const b = frames[i + 1];
  const va = keyframeVec(a.value, t);
  const vb = keyframeVec(b.value, t, true);
  const f = b.time === a.time ? 0 : (t - a.time) / (b.time - a.time);
  return [va[0] + (vb[0] - va[0]) * f, va[1] + (vb[1] - va[1]) * f, va[2] + (vb[2] - va[2]) * f];
}

/* ------------------------------------------------------------------ */
/* Geometría                                                          */
/* ------------------------------------------------------------------ */

type Face = {
  corners: [Vec3, Vec3, Vec3, Vec3];
  uvs: [[number, number], [number, number], [number, number], [number, number]];
  normal: Vec3;
};

/* Todo se construye en el espacio de Blockbench (X espejada y rotaciones X/Y
   negadas), igual que al importar un .geo.json en Blockbench. */
const originB = (pivot?: Vec3): Vec3 => (pivot ? [-pivot[0], pivot[1], pivot[2]] : [0, 0, 0]);

function buildCube(cube: Cube, texW: number, texH: number, target: Face[]) {
  const inflate = cube.inflate ?? 0;
  const [ox, oy, oz] = cube.origin;
  const [sw, sh, sd] = cube.size;
  const x0 = -(ox + sw) - inflate;
  const x1 = -ox + inflate;
  const y0 = oy - inflate;
  const y1 = oy + sh + inflate;
  const z0 = oz - inflate;
  const z1 = oz + sd + inflate;

  const c = originB(cube.pivot);
  const rot = cube.rotation
    ? new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          -cube.rotation[0] * DEG,
          -cube.rotation[1] * DEG,
          cube.rotation[2] * DEG,
          'ZYX'
        )
      )
    : null;
  const pivot = new THREE.Vector3(c[0], c[1], c[2]);
  const v = new THREE.Vector3();
  const place = (x: number, y: number, z: number): Vec3 => {
    v.set(x, y, z);
    if (rot) v.sub(pivot).applyQuaternion(rot).add(pivot);
    return [v.x, v.y, v.z];
  };
  const normal = (x: number, y: number, z: number): Vec3 => {
    if (!rot) return [x, y, z];
    v.set(x, y, z).applyQuaternion(rot);
    return [v.x, v.y, v.z];
  };

  // UV de caja de Blockbench; el tamaño se redondea hacia abajo
  const w = Math.floor(sw + 1e-7);
  const h = Math.floor(sh + 1e-7);
  const d = Math.floor(sd + 1e-7);
  const [u, vv] = cube.uv;
  // [u0, vFila0, u1, vFila1] en píxeles, tal cual los usa Blockbench
  const rects: Record<string, [number, number, number, number]> = {
    east: [u, vv + d, u + d, vv + d + h],
    west: [u + d + w, vv + d, u + 2 * d + w, vv + d + h],
    up: [u + d + w, vv + d, u + d, vv],
    down: [u + d + 2 * w, vv, u + d + w, vv + d],
    south: [u + 2 * d + w, vv + d, u + 2 * d + 2 * w, vv + d + h],
    north: [u + d, vv + d, u + d + w, vv + d + h],
  };
  if (cube.mirror) {
    for (const key of Object.keys(rects)) {
      const r = rects[key];
      rects[key] = [r[2], r[1], r[0], r[3]];
    }
    [rects.east, rects.west] = [rects.west, rects.east];
  }
  const faceUV = (name: keyof typeof rects): Face['uvs'] => {
    const [u0, va, u1, vb] = rects[name];
    return [
      [u0 / texW, 1 - va / texH],
      [u1 / texW, 1 - va / texH],
      [u0 / texW, 1 - vb / texH],
      [u1 / texW, 1 - vb / texH],
    ];
  };

  const faces: Array<[keyof typeof rects, [Vec3, Vec3, Vec3, Vec3], Vec3]> = [
    ['east', [place(x1, y1, z1), place(x1, y1, z0), place(x1, y0, z1), place(x1, y0, z0)], normal(1, 0, 0)],
    ['west', [place(x0, y1, z0), place(x0, y1, z1), place(x0, y0, z0), place(x0, y0, z1)], normal(-1, 0, 0)],
    ['up', [place(x0, y1, z0), place(x1, y1, z0), place(x0, y1, z1), place(x1, y1, z1)], normal(0, 1, 0)],
    ['down', [place(x0, y0, z1), place(x1, y0, z1), place(x0, y0, z0), place(x1, y0, z0)], normal(0, -1, 0)],
    ['south', [place(x0, y1, z1), place(x1, y1, z1), place(x0, y0, z1), place(x1, y0, z1)], normal(0, 0, 1)],
    ['north', [place(x1, y1, z0), place(x0, y1, z0), place(x1, y0, z0), place(x0, y0, z0)], normal(0, 0, -1)],
  ];

  for (const [name, corners, n] of faces) {
    target.push({ corners, normal: n, uvs: faceUV(name) });
  }
}

function boneGeometry(
  bone: Bone,
  origin: Vec3,
  texW: number,
  texH: number
): THREE.BufferGeometry | null {
  if (!bone.cubes?.length) return null;
  const faces: Face[] = [];
  for (const cube of bone.cubes) buildCube(cube, texW, texH, faces);
  if (!faces.length) return null;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const order = [0, 2, 1, 2, 3, 1];

  for (const face of faces) {
    for (const idx of order) {
      const p = face.corners[idx];
      positions.push(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]);
      normals.push(...face.normal);
      uvs.push(...face.uvs[idx]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  return geo;
}

/* ------------------------------------------------------------------ */
/* Carga                                                              */
/* ------------------------------------------------------------------ */

export async function loadTexture(url: string): Promise<THREE.Texture> {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function loadModel(
  modelUrl: string,
  textureUrl: string,
  animUrl?: string
): Promise<BedrockModel> {
  const [geoJson, tex] = await Promise.all([
    fetch(modelUrl).then((r) => {
      if (!r.ok) throw new Error(`No se pudo cargar ${modelUrl}`);
      return r.json();
    }),
    loadTexture(textureUrl),
  ]);

  const parsed = geoJson['minecraft:geometry'];
  const geometry: Geometry = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!geometry?.bones) throw new Error('Modelo sin huesos');

  const texW = geometry.description?.texture_width ?? 128;
  const texH = geometry.description?.texture_height ?? 128;

  const material = new THREE.MeshLambertMaterial({
    map: tex,
    transparent: false,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  const nodes = new Map<string, THREE.Object3D>();
  const boneData = new Map<string, Bone>();
  const rests = new Map<string, { rot: Vec3; pos: Vec3 }>();

  for (const bone of geometry.bones) {
    const node = new THREE.Object3D();
    node.name = bone.name;
    nodes.set(bone.name, node);
    boneData.set(bone.name, bone);
  }

  const rootBones: Bone[] = [];
  for (const bone of geometry.bones) {
    const node = nodes.get(bone.name)!;
    const parent = bone.parent ? nodes.get(bone.parent) : undefined;
    const origin = originB(bone.pivot);
    const parentOrigin = parent && bone.parent ? originB(boneData.get(bone.parent)?.pivot) : [0, 0, 0];
    node.position.set(
      origin[0] - parentOrigin[0],
      origin[1] - parentOrigin[1],
      origin[2] - parentOrigin[2]
    );
    const rot: Vec3 = bone.rotation
      ? [-bone.rotation[0] * DEG, -bone.rotation[1] * DEG, bone.rotation[2] * DEG]
      : [0, 0, 0];
    node.rotation.set(rot[0], rot[1], rot[2], 'ZYX');
    rests.set(bone.name, {
      rot,
      pos: [node.position.x, node.position.y, node.position.z],
    });
    const geo = boneGeometry(bone, origin, texW, texH);
    if (geo) {
      const mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      node.add(mesh);
    }
    if (parent) parent.add(node);
    else rootBones.push(bone);
  }

  for (const bone of rootBones) group.add(nodes.get(bone.name)!);

  // Encajar el modelo en el suelo
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  box.getSize(size);
  group.position.y -= box.min.y;
  const center = new THREE.Vector3();
  box.getCenter(center);
  group.position.x -= center.x;
  group.position.z -= center.z;

  // Animaciones
  const clips: Record<string, THREE.AnimationClip> = {};
  if (animUrl) {
    try {
      const animJson: AnimationJson = await fetch(animUrl).then((r) => r.json());
      for (const [key, anim] of Object.entries(animJson.animations ?? {})) {
        const name = key.split('.').pop() ?? key;
        const clip = buildClip(name, anim, nodes, rests);
        if (clip) clips[name] = clip;
      }
    } catch {
      // Sin animaciones el modelo sigue siendo válido
    }
  }

  return {
    group,
    clips,
    size,
    dispose: () => {
      tex.dispose();
      material.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    },
  };
}

function buildClip(
  name: string,
  anim: NonNullable<AnimationJson['animations']>[string],
  nodes: Map<string, THREE.Object3D>,
  rests: Map<string, { rot: Vec3; pos: Vec3 }>
): THREE.AnimationClip | null {
  const bones = anim.bones ?? {};
  const bonesWithTracks = Object.keys(bones).filter((b) => nodes.has(b));
  if (!bonesWithTracks.length) return null;

  const times: number[] = [];
  let duration = anim.animation_length ?? 0;
  for (const boneName of bonesWithTracks) {
    const channels = bones[boneName];
    for (const prop of ['rotation', 'position', 'scale'] as const) {
      const raw = channels[prop];
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const t of Object.keys(raw)) {
          const n = Number(t);
          if (Number.isFinite(n)) duration = Math.max(duration, n);
        }
      }
    }
  }
  // Las animaciones con solo expresiones Molang no traen duración
  if (!duration) duration = 4;

  const fps = 30;
  const steps = Math.max(2, Math.ceil(duration * fps));
  for (let i = 0; i <= steps; i++) times.push((i / steps) * duration);

  const tracks: THREE.KeyframeTrack[] = [];

  for (const boneName of bonesWithTracks) {
    const rest = rests.get(boneName) ?? { rot: [0, 0, 0] as Vec3, pos: [0, 0, 0] as Vec3 };
    const channels = bones[boneName];

    // Los keyframes de Bedrock son offsets aditivos sobre la pose de reposo
    if (channels.rotation) {
      const values: number[] = [];
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      for (const t of times) {
        const [rx, ry, rz] = channelAt(channels.rotation, t);
        e.set(
          rest.rot[0] - rx * DEG,
          rest.rot[1] - ry * DEG,
          rest.rot[2] + rz * DEG,
          'ZYX'
        );
        q.setFromEuler(e);
        values.push(q.x, q.y, q.z, q.w);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values));
    }

    if (channels.position) {
      const values: number[] = [];
      for (const t of times) {
        const [x, y, z] = channelAt(channels.position, t);
        values.push(rest.pos[0] - x, rest.pos[1] + y, rest.pos[2] + z);
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values));
    }

    if (channels.scale) {
      const values: number[] = [];
      // Escala 0 oculta la pieza; se usa un valor mínimo para no degenerar matrices
      const safe = (n: number) => (Math.abs(n) < 1e-4 ? (n < 0 ? -1e-4 : 1e-4) : n);
      for (const t of times) {
        const [x, y, z] = channelAt(channels.scale, t);
        values.push(safe(x), safe(y), safe(z));
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${boneName}.scale`, times, values));
    }
  }

  if (!tracks.length) return null;
  const clip = new THREE.AnimationClip(name, duration, tracks);
  if (anim.loop !== false) clip.optimize();
  return clip;
}

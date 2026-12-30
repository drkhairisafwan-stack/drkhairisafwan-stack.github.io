// Hero brain: folded cortex with a small integrate-and-fire neuron network inside.
import * as THREE from 'three';

const canvas = document.getElementById('brain');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
const brain = new THREE.Group();
scene.add(brain);

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

// ---------- noise ----------
const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return (h ^ (h >>> 16)) >>> 0;
};
// gradient noise: value noise leaves box-shaped folds
const GRAD = [[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const s = v => v * v * v * (v * (v * 6 - 15) + 10), u = s(x - i), v = s(y - j), w = s(z - k);
  const mix = (a, b, t) => a + (b - a) * t;
  const dot = (a, b, c) => { const g = GRAD[hash(i + a, j + b, k + c) % 12]; return g[0] * (x - i - a) + g[1] * (y - j - b) + g[2] * (z - k - c); };
  const row = (b, c) => mix(dot(0, b, c), dot(1, b, c), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

// ---------- anatomy: x = outwards, y = up, z = front ----------
const foldSpace = (x, y, z) => [x * 0.68, y * 0.75, z * 1.22];
function cortexPoint(x, y, z, side, flat) {
  const [a, b, c] = foldSpace(x, y, z), o = side * 9.7;
  const wx = noise(a * 2.5 + o, b * 2.5, c * 2.5) * 0.3, wy = noise(a * 2.5, b * 2.5 + 7, c * 2.5 + o) * 0.3;
  const n = flat ? 9 : noise((a + wx) * 5 + o, (b + wy) * 5, (c + wx - wy) * 5 + 3);
  let groove = Math.exp(-((n / 0.21) ** 2));
  const sylvian = Math.exp(-(((y + 0.16 + 0.35 * z) / 0.06) ** 2)) * smooth(-0.55, -0.35, z) * smooth(0.8, 0.6, z) * smooth(0.15, 0.45, x);
  groove = Math.max(groove, sylvian);
  const r = 1.02 - 0.02 * groove - 0.05 * sylvian;
  let X = (x > 0 ? x * 0.68 : x * 0.1) * (1 - 0.24 * smooth(0.1, 1, z)) * (1 - 0.18 * smooth(0.2, 1, -z));
  let Y = y > 0 ? y * 0.84 : y * 0.52;
  const temporal = Math.exp(-(((y + 0.55) / 0.32) ** 2 + ((z - 0.18) / 0.48) ** 2)) * smooth(0, 0.5, x);
  X += 0.08 * temporal; Y -= 0.22 * temporal;
  return [side * (X * r + 0.125), Y * r, z * 1.22 * r, groove];
}

// Sulci are drawn per pixel: they are too narrow for the mesh to resolve.
const shell = cortex => new THREE.ShaderMaterial({
  defines: cortex ? { CORTEX: 1 } : {},
  vertexShader: `
    attribute float groove; attribute vec4 fold; varying vec3 vN, vP; varying float vG; varying vec4 vF;
    void main(){ vG = groove; vF = fold; vN = normal; vec4 p = modelViewMatrix * vec4(position,1.); vP = p.xyz; gl_Position = projectionMatrix * p; }`,
  fragmentShader: `
    uniform mat3 normalMatrix; varying vec3 vN, vP; varying float vG; varying vec4 vF;
    const vec3 G[12] = vec3[12](${GRAD.map(g => `vec3(${g})`)});
    float corner(ivec3 i, vec3 f, ivec3 c){
      uvec3 q = uvec3(i + c);
      uint h = (q.x * 374761393u) ^ (q.y * 668265263u) ^ (q.z * 1274126177u);
      h = (h ^ (h >> 13)) * 1103515245u; h ^= h >> 16;
      return dot(G[int(h % 12u)], f - vec3(c));
    }
    float noise(vec3 p){
      ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f*f*f*(f*(f*6.-15.)+10.);
      return mix(mix(mix(corner(i,f,ivec3(0,0,0)), corner(i,f,ivec3(1,0,0)), u.x), mix(corner(i,f,ivec3(0,1,0)), corner(i,f,ivec3(1,1,0)), u.x), u.y),
                 mix(mix(corner(i,f,ivec3(0,0,1)), corner(i,f,ivec3(1,0,1)), u.x), mix(corner(i,f,ivec3(0,1,1)), corner(i,f,ivec3(1,1,1)), u.x), u.y), u.z);
    }
    float folds(vec3 p, float o){
      float wx = noise(p * 2.5 + vec3(o,0.,0.)) * .3, wy = noise(p * 2.5 + vec3(0.,7.,o)) * .3;
      return noise((p + vec3(wx, wy, wx - wy)) * 5. + vec3(o,0.,3.));
    }
    void main(){
      vec3 n0 = normalize(vN); float dark = vG;
      #ifdef CORTEX
        float o = vF.w * 9.7, n = folds(vF.xyz, o), e = .004;
        vec3 g = (vec3(folds(vF.xyz + vec3(e,0.,0.), o), folds(vF.xyz + vec3(0.,e,0.), o), folds(vF.xyz + vec3(0.,0.,e), o)) - n) / e;
        float slope = max(length(g), 1.5), dist = n / slope, w = .024, s = exp(-dist*dist/(w*w));
        vec3 dh = .034 * s * 2. * dist / (w*w) * g / slope; dh.x *= vF.w;
        n0 = normalize(n0 - (dh - n0 * dot(dh, n0)));
        dark = max(vG, s);
      #endif
      vec3 N = normalize(normalMatrix * n0), V = normalize(-vP);
      float key = max(dot(N, normalize(vec3(-.45,.8,.6))), 0.), fill = max(dot(N, normalize(vec3(.8,-.1,.4))), 0.);
      float rim = pow(1. - max(dot(normalize(normalMatrix * vN),V),0.), 2.6);
      float spec = pow(max(dot(N, normalize(V + normalize(vec3(-.45,.8,.6)))),0.), 38.);
      vec3 c = mix(vec3(.17,.075,.09), vec3(.72,.47,.46), key * .85 + fill * .16);
      c *= 1. - .68 * dark;
      c += rim * vec3(.42,.13,.17) + spec * .28 * (1. - dark);
      gl_FragColor = vec4(c, 1.);
    }`,
});

function addShell(geo, shape, side = 0) {
  const fold = new Float32Array(geo.attributes.position.count * 4), flip = side < 0;
  const p = geo.attributes.position, g = new Float32Array(p.count), normals = new Float32Array(p.count * 3);
  const d = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), E = 0.012;
  const slope = (t, q) => { // surface direction along t, sampled from the shape so mesh triangles never show
    const s = d.clone().addScaledVector(t, E).normalize(), o = shape(s.x, s.y, s.z, true);
    return new THREE.Vector3(o[0] - q[0], o[1] - q[1], o[2] - q[2]);
  };
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const q = shape(d.x, d.y, d.z, true), v = shape(d.x, d.y, d.z);
    fold.set([...foldSpace(d.x, d.y, d.z), side], i * 4);
    t1.set(Math.abs(d.y) < 0.9 ? 0 : 1, Math.abs(d.y) < 0.9 ? 1 : 0, 0).cross(d).normalize(); t2.crossVectors(d, t1);
    slope(t1, q).cross(slope(t2, q)).normalize().multiplyScalar(flip ? -1 : 1).toArray(normals, i * 3);
    p.setXYZ(i, v[0], v[1], v[2]); g[i] = q[3];
  }
  if (flip) for (let a = geo.index.array, i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]];
  geo.setAttribute('groove', new THREE.BufferAttribute(g, 1));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('fold', new THREE.BufferAttribute(fold, 4));
  brain.add(new THREE.Mesh(geo, shell(side !== 0)));
}
for (const side of [1, -1]) addShell(new THREE.SphereGeometry(1, 288, 180), (x, y, z, flat) => cortexPoint(x, y, z, side, flat), side);
addShell(new THREE.SphereGeometry(1, 128, 120), (x, y, z) => {
  const g = 0.5 + 0.5 * Math.sin(y * 34 + z * 5 + noise(x * 3, y * 3, z * 3)), r = 1 - 0.045 * g;
  return [x * 0.56 * r, y * 0.3 * r - 0.6, z * 0.4 * r - 0.72, g * 0.8];
});
addShell(new THREE.SphereGeometry(1, 64, 64), (x, y, z) => { // pons bulge tapering into the medulla
  const w = 0.13 + 0.09 * Math.exp(-(((y - 0.1) / 0.3) ** 2));
  return [x * w, y * 0.52 - 0.72, z * w - 0.3 - (1 - y) * 0.09, 0.3];
});

// ---------- neurons ----------
const N = 420, SPEED = 0.75, REST = 2.4;
const pos = [], inhibitory = [];
while (pos.length < N) {
  const a = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - a * a);
  const x = r * Math.cos(th);
  if (x < -0.1) continue; // skip the hidden inner wall
  const q = cortexPoint(x, a, r * Math.sin(th), pos.length % 2 ? 1 : -1);
  const v = new THREE.Vector3(q[0], q[1], q[2]).multiplyScalar(0.97);
  if (pos.some(o => o.distanceToSquared(v) < 0.006)) continue;
  pos.push(v); inhibitory.push(rnd() < 0.25 ? 1 : 0);
}
const edges = [], out = pos.map(() => []);
pos.forEach((p, i) => {
  const near = pos.map((q, j) => [p.distanceTo(q), j]).sort((a, b) => a[0] - b[0]);
  const targets = near.slice(1, 6).map(e => e[1]);
  if (!inhibitory[i] && rnd() < 0.3) targets.push(near[40 + Math.floor(rnd() * 120)][1]); // long-range tract
  for (const j of targets) {
    const b = pos[j], d = p.distanceTo(b);
    const mid = p.clone().add(b).multiplyScalar(0.5);
    mid.multiplyScalar(d > 0.5 ? 0.72 : 1.02).add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(d * 0.35));
    const e = { from: i, to: j, a: p, c: mid, b, len: Math.min(d * 1.1, SPEED * REST * 0.9), sent: true };
    edges.push(e); out[i].push(e);
  }
});

// last firing time per neuron, read by every shader
const fired = new Float32Array(N).fill(-100);
const firedTex = new THREE.DataTexture(fired, N, 1, THREE.RedFormat, THREE.FloatType);
firedTex.needsUpdate = true;
const uniforms = { T: { value: 0 }, F: { value: firedTex }, D: { value: 5 }, PX: { value: 1 } };
const common = `
  uniform float T, D, PX; uniform sampler2D F; attribute float src, inh; varying vec3 vC; varying float vA;
  float age(){ return T - texelFetch(F, ivec2(int(src + .5), 0), 0).r; }
  float front(vec4 p){ return smoothstep(-.35, .55, p.z + D); }
  vec3 tint(){ return mix(vec3(1.,.27,.30), vec3(.5,.38,1.), inh); }`;
const glow = (vertexShader, sprite) => new THREE.ShaderMaterial({
  uniforms, vertexShader: common + vertexShader, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  fragmentShader: sprite
    ? `varying vec3 vC; varying float vA; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = exp(-r*r*5.) * smoothstep(1.,.7,r); float core = smoothstep(.3,.08,r); gl_FragColor = vec4(mix(vC, vec3(1.,.95,.96), core * .35), (a * .5 + core * .75) * vA); }`
    : `varying vec3 vC; varying float vA; void main(){ gl_FragColor = vec4(vC, vA); }`,
});
function geometry(attrs) {
  const g = new THREE.BufferGeometry();
  for (const [name, [size, data]] of Object.entries(attrs)) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  return g;
}
const add = (obj, order) => { obj.frustumCulled = false; obj.renderOrder = order; brain.add(obj); };

// axons (curved, with a travelling action potential) and short dendrites
{
  const P = [], S = [], I = [], U = [], v = new THREE.Vector3(), SEG = 16;
  const put = (p, i, along) => { P.push(p.x, p.y, p.z); S.push(i); I.push(inhibitory[i]); U.push(along); };
  const at = (e, t) => v.set(0, 0, 0).addScaledVector(e.a, (1 - t) ** 2).addScaledVector(e.c, 2 * t * (1 - t)).addScaledVector(e.b, t * t);
  for (const e of edges) for (let k = 0; k < SEG; k++) for (const t of [k / SEG, (k + 1) / SEG]) put(at(e, t), e.from, t * e.len);
  pos.forEach((p, i) => {
    for (let d = 0; d < 6; d++) {
      let a = p.clone(), dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      for (let k = 0; k < 3; k++) {
        const b = a.clone().addScaledVector(dir, 0.022);
        put(a, i, 0); put(b, i, 0);
        a = b; dir.add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5)).normalize();
      }
    }
  });
  add(new THREE.LineSegments(geometry({ position: [3, P], src: [1, S], inh: [1, I], along: [1, U] }), glow(`
    attribute float along;
    void main(){
      vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p;
      float d = along - age() * ${SPEED};
      float pulse = d > 0. ? exp(-d*d*900.) : exp(d * 7.);
      vC = mix(vec3(.85,.62,.62), tint(), min(pulse * 2., 1.)); vA = (.07 + pulse * .93) * front(p);
    }`)), 2);
}
// cell bodies
add(new THREE.Points(geometry({ position: [3, pos.flatMap(p => p.toArray())], src: [1, pos.map((_, i) => i)], inh: [1, inhibitory] }), glow(`
  void main(){
    vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p;
    float a = age(), f = a < 0. ? 0. : smoothstep(0., .05, a) * exp(-a * 3.2);
    vC = tint(); vA = (.16 + f) * front(p); gl_PointSize = (.045 + .17 * f) * PX / -p.z;
  }`, true)), 3);
// the spike itself, one per axon, moved on the GPU
add(new THREE.Points(geometry({
  position: [3, edges.flatMap(e => e.a.toArray())], ctrl: [3, edges.flatMap(e => e.c.toArray())], end: [3, edges.flatMap(e => e.b.toArray())],
  len: [1, edges.map(e => e.len)], src: [1, edges.map(e => e.from)], inh: [1, edges.map(e => inhibitory[e.from])],
}), glow(`
  attribute vec3 ctrl, end; attribute float len;
  void main(){
    float t = age() * ${SPEED} / len, on = step(0., t) * step(t, 1.); t = clamp(t, 0., 1.);
    vec4 p = modelViewMatrix * vec4(mix(mix(position, ctrl, t), mix(ctrl, end, t), t), 1.);
    gl_Position = projectionMatrix * p; vC = tint(); vA = on * front(p); gl_PointSize = on * .055 * PX / -p.z;
  }`, true)), 4);

// ---------- integrate-and-fire: charge leaks away, a neuron fires only past threshold ----------
const charge = new Float32Array(N);
let nextStimulus = 0.3, spikes = 0;
function fire(i, t) {
  if (t - fired[i] < REST) return;
  fired[i] = t; charge[i] = 0; spikes++;
  for (const e of out[i]) e.sent = false;
}
function step(t, dt) {
  const leak = Math.exp(-dt * 1.1);
  for (let i = 0; i < N; i++) charge[i] *= leak;
  for (const e of edges) if (!e.sent && (t - fired[e.from]) * SPEED >= e.len) {
    e.sent = true;
    charge[e.to] = Math.max(-1, charge[e.to] + (inhibitory[e.from] ? -0.5 : 0.62));
    if (charge[e.to] >= 1) fire(e.to, t);
  }
  if (t > nextStimulus) { // outside input arrives at one small patch
    const c = pos[Math.floor(Math.random() * N)];
    pos.forEach((p, i) => { if (p.distanceTo(c) < 0.15) fire(i, t); });
    nextStimulus = t + 0.04 + Math.random() * 0.08;
  }
  firedTex.needsUpdate = true;
}

// ---------- view ----------
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.position.z = uniforms.D.value = 5.1 * Math.max(1, 1.12 / camera.aspect);
  camera.updateProjectionMatrix();
  uniforms.PX.value = h * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(16)));
}
new ResizeObserver(resize).observe(canvas);
resize();
brain.position.y = 0.06;

let visible = true, t = 0, last = performance.now(), px = 0, py = 0, mx = 0, my = 0;
new IntersectionObserver(e => { visible = e[0].isIntersecting; }).observe(canvas);
addEventListener('pointermove', e => { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; });
renderer.setAnimationLoop(now => {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!visible) return;
  t += dt; uniforms.T.value = t;
  step(t, dt);
  mx += (px - mx) * dt * 2.5; my += (py - my) * dt * 2.5;
  brain.rotation.set(0.16 + my * 0.25, -Math.PI / 2 + 0.3 + (calm ? 0 : Math.sin(t * 0.2) * 0.55 + mx * 0.4), 0, 'XYZ');
  renderer.render(scene, camera);
  canvas.dataset.spikes = spikes;
});

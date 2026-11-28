// Marine X — one continuous scroll voyage.
// A procedural three.js ocean (Gerstner waves), a container ship, sky, storm, rain,
// lightning and moonlight, all driven by scroll progress. No external images needed.
import * as THREE from './vendor/three.module.min.js';

/* ------------------------------------------------------------------ */
/*  Params, quality                                                    */
/* ------------------------------------------------------------------ */
const params = new URLSearchParams(location.search);
const STILL = params.has('still') ? parseFloat(params.get('still')) : null;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = matchMedia('(pointer: coarse)').matches;

// seven quality levels, 0 = full quality … 6 = lightest
const QUALITY = [
  { pr: 2.0,  segs: 512, rain: 7000, aa: true  },
  { pr: 1.75, segs: 400, rain: 5500, aa: true  },
  { pr: 1.5,  segs: 320, rain: 4500, aa: true  },
  { pr: 1.25, segs: 256, rain: 3500, aa: false },
  { pr: 1.0,  segs: 200, rain: 2500, aa: false },
  { pr: 0.85, segs: 144, rain: 1500, aa: false },
  { pr: 0.7,  segs: 100, rain: 800,  aa: false },
];
function autoQuality() {
  const w = Math.min(screen.width, screen.height);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (isTouch && w < 500) return 4;
  if (isTouch) return 3;
  if (cores <= 4 || mem <= 4) return 3;
  if (cores <= 8) return 2;
  return 1;
}
const forcedQ = params.has('q') ? Math.max(0, Math.min(6, parseInt(params.get('q'), 10) || 0)) : null;
let qLevel = forcedQ ?? (STILL !== null ? 0 : autoQuality());
const Q = () => QUALITY[qLevel];

/* ------------------------------------------------------------------ */
/*  Renderer / scene / camera                                          */
/* ------------------------------------------------------------------ */
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q().aa, powerPreference: 'high-performance', preserveDrawingBuffer: STILL !== null });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q().pr));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x9fb4c4, 0.004);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 4000);

/* ------------------------------------------------------------------ */
/*  Waves — identical in GLSL and JS                                   */
/* ------------------------------------------------------------------ */
// [dirX, dirZ, steepness, wavelength]
const WAVES = [
  [0.18, 1.0, 0.22, 70],
  [-0.55, 1.0, 0.20, 38],
  [0.80, 0.60, 0.16, 22],
  [-0.30, 1.0, 0.14, 13],
  [0.60, 1.0, 0.10, 7],
  [-0.90, 0.40, 0.08, 4],
];
const waveVec = WAVES.map(w => new THREE.Vector4(...w));
function waveHeight(x, z, t, V) {
  let y = 0;
  for (const [dx, dz, s, L] of WAVES) {
    const len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
    const k = 2 * Math.PI / L, c = Math.sqrt(9.8 / k);
    const f = k * (ux * x + uz * z - c * t);
    y += (s / k) * V * Math.sin(f);
  }
  return y;
}

const GLSL_NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash13(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return s; }
`;

const GLSL_SKY = /* glsl */`
uniform vec3 uSkyTop, uSkyHor, uFogCol, uSunDir, uSunCol, uMoonDir, uCloudCol;
uniform float uSunInt, uSunVis, uMoon, uStars, uCloud, uFlash, uTime;
vec3 skyColor(vec3 d, bool cheap){
  float h = max(d.y, 0.0);
  vec3 col = mix(uSkyHor, uSkyTop, pow(h, 0.5));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * (pow(sd, 6.0) * 0.22 + pow(sd, 48.0) * 0.45) * uSunInt;
  col += uSunCol * smoothstep(0.9992, 0.9996, sd) * 6.0 * uSunVis;
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.99955, 0.99975, md) * 2.4 + pow(md, 300.0) * 0.18 + pow(md, 20.0) * 0.05) * uMoon;
  if (!cheap && uStars > 0.0) {
    vec3 sp = floor(d * 420.0);
    float s = step(0.9972, hash13(sp)) * (0.5 + 0.5 * sin(uTime * 2.0 + hash13(sp + 3.0) * 40.0));
    col += vec3(s) * uStars * smoothstep(0.02, 0.3, d.y) * 0.9;
  }
  if (uCloud > 0.01) {
    vec2 uv = d.xz / (d.y + 0.14) * 0.55 + vec2(uTime * 0.006, uTime * 0.012);
    float n = cheap ? vnoise(uv * 2.0) * 0.6 + vnoise(uv * 4.3) * 0.4 : fbm(uv * 1.6);
    float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.42, n);
    vec3 cc = uCloudCol * (0.75 + 0.5 * n) + uSunCol * pow(sd, 4.0) * 0.25 * uSunInt + vec3(0.55,0.6,0.8) * uFlash * 1.6;
    col = mix(col, cc, cov * smoothstep(0.0, 0.08, d.y) * 0.96);
  }
  col += vec3(0.45, 0.5, 0.65) * uFlash * (0.35 + h);
  col = mix(uFogCol, col, smoothstep(-0.01, 0.10, d.y));
  return col;
}
`;

/* ------------------------------------------------------------------ */
/*  Shared uniforms                                                    */
/* ------------------------------------------------------------------ */
const U = {
  uTime: { value: 0 }, uTravel: { value: 0 },
  uV: { value: 0.4 }, uH: { value: 0.4 }, uW: { value: waveVec },
  uSkyTop: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() }, uFogCol: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
  uCloudCol: { value: new THREE.Color() },
  uSunInt: { value: 1 }, uSunVis: { value: 1 }, uMoon: { value: 0 }, uStars: { value: 0 }, uCloud: { value: 0.3 }, uFlash: { value: 0 },
  uDeep: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() },
  uFogDen: { value: 0.004 }, uFoam: { value: 0.2 }, uLight: { value: 1 },
};

/* ------------------------------------------------------------------ */
/*  Sky dome                                                           */
/* ------------------------------------------------------------------ */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(1800, 48, 24),
  new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: /* glsl */`varying vec3 vDir; void main(){ vec4 wp = modelMatrix*vec4(position,1.); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: GLSL_NOISE + GLSL_SKY + /* glsl */`varying vec3 vDir; void main(){ vec3 col = skyColor(normalize(vDir), false); gl_FragColor = vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  })
);
sky.frustumCulled = false; sky.renderOrder = -1;
scene.add(sky);

/* ------------------------------------------------------------------ */
/*  Ocean                                                              */
/* ------------------------------------------------------------------ */
const oceanMat = new THREE.ShaderMaterial({
  uniforms: U,
  vertexShader: /* glsl */`
    uniform float uTime, uTravel, uV, uH; uniform vec4 uW[6];
    varying vec3 vWorld; varying vec3 vN; varying float vCrest; varying vec2 vGrid;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vec2 g = wp.xz; vGrid = g;
      vec2 p = vec2(g.x, g.y - uTravel);
      vec3 disp = vec3(0.0); vec3 T = vec3(1.,0.,0.); vec3 B = vec3(0.,0.,1.); float amp = 0.0;
      for (int i = 0; i < 6; i++) {
        vec4 w = uW[i]; vec2 d = normalize(w.xy); float k = 6.2831853 / w.w; float c = sqrt(9.8 / k);
        float f = k * (dot(d, p) - c * uTime); float a = w.z / k; float s = sin(f), co = cos(f);
        float ah = a * uH, av = a * uV;
        disp.x += d.x * ah * co; disp.z += d.y * ah * co; disp.y += av * s; amp += av;
        T += vec3(-d.x*d.x*ah*k*s, d.x*av*k*co, -d.x*d.y*ah*k*s);
        B += vec3(-d.x*d.y*ah*k*s, d.y*av*k*co, -d.y*d.y*ah*k*s);
      }
      // fade displacement far away to keep the horizon clean
      float fade = 1.0 - smoothstep(260.0, 440.0, length(g));
      wp.xyz += disp * fade;
      vN = normalize(mix(vec3(0.,1.,0.), cross(B, T), fade));
      vCrest = disp.y / (amp + 1e-3);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: GLSL_NOISE + GLSL_SKY + /* glsl */`
    uniform vec3 uDeep, uShallow; uniform float uFogDen, uFoam, uLight, uTravel;
    varying vec3 vWorld; varying vec3 vN; varying float vCrest; varying vec2 vGrid;
    void main(){
      vec2 sp = vec2(vGrid.x, vGrid.y - uTravel);
      // micro ripples
      float e = 0.6;
      float n0 = vnoise(sp * 0.45 + uTime * 0.35);
      float nx = vnoise((sp + vec2(e,0.)) * 0.45 + uTime * 0.35);
      float nz = vnoise((sp + vec2(0.,e)) * 0.45 + uTime * 0.35);
      vec3 N = normalize(vN + vec3(n0 - nx, 0.0, n0 - nz) * (0.35 + uFoam * 0.5));
      vec3 V = normalize(cameraPosition - vWorld);
      float nd = max(dot(N, V), 0.0);
      float fres = 0.02 + 0.98 * pow(1.0 - nd, 5.0);
      vec3 R = reflect(-V, N); R.y = abs(R.y);
      vec3 refl = skyColor(R, true);
      float sss = pow(clamp(vCrest * 0.5 + 0.5, 0., 1.), 3.0);
      vec3 water = mix(uDeep, uShallow, sss * 0.9) * (0.35 + 0.65 * uLight);
      water += uShallow * pow(max(dot(-V, uSunDir), 0.0), 4.0) * sss * uSunInt * 0.6;
      vec3 col = mix(water, refl, clamp(fres * 0.9, 0.0, 1.0));
      // sun / moon glitter
      float spec = pow(max(dot(R, uSunDir), 0.0), 600.0) * 6.0 + pow(max(dot(R, uSunDir), 0.0), 60.0) * 0.25;
      col += uSunCol * spec * uSunInt * uSunVis;
      float mspec = pow(max(dot(R, uMoonDir), 0.0), 220.0) * 3.0;
      col += vec3(0.75, 0.82, 1.0) * mspec * uMoon;
      // foam on crests
      float fn = vnoise(sp * 0.33 + vec2(uTime * 0.12)) * 0.6 + vnoise(sp * 1.4) * 0.4;
      float foam = smoothstep(0.62, 0.98, vCrest + fn * 0.38) * uFoam;
      // wake behind the stern and foam hugging the hull (ship sits at origin, bow towards -z)
      float z = vGrid.y - 30.0;
      float spread = 5.0 + max(z, 0.0) * 0.16;
      float wake = (1.0 - smoothstep(spread * 0.55, spread, abs(vGrid.x))) * step(0.0, z) * exp(-max(z, 0.0) * 0.010);
      wake *= smoothstep(0.3, 0.85, vnoise(sp * 0.7) * 0.6 + vnoise(sp * 2.1) * 0.4 + 0.1);
      float hd = length(vec2(vGrid.x / 7.6, (vGrid.y + 5.0) / 37.0));
      float hullFoam = smoothstep(1.45, 1.0, hd) * smoothstep(0.9, 1.0, hd) * smoothstep(0.35, 0.75, fn + vnoise(sp * 0.9) * 0.4);
      foam = clamp(foam + wake * 0.42 + hullFoam * 0.7, 0.0, 1.0);
      vec3 foamCol = vec3(0.9, 0.94, 0.96) * (0.25 + 0.75 * uLight) + vec3(0.6,0.65,0.8) * uFlash;
      col = mix(col, foamCol, foam * 0.85);
      col += vec3(0.25, 0.28, 0.38) * uFlash * fres;
      float dist = length(vWorld - cameraPosition);
      float fo = 1.0 - exp(-pow(dist * uFogDen, 2.0));
      col = mix(col, uFogCol, fo);
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
let ocean;
function buildOcean() {
  if (ocean) { ocean.geometry.dispose(); scene.remove(ocean); }
  const g = new THREE.PlaneGeometry(1000, 1000, Q().segs, Q().segs);
  g.rotateX(-Math.PI / 2);
  ocean = new THREE.Mesh(g, oceanMat);
  ocean.frustumCulled = false;
  scene.add(ocean);
}
buildOcean();

/* ------------------------------------------------------------------ */
/*  Lights                                                             */
/* ------------------------------------------------------------------ */
const hemi = new THREE.HemisphereLight(0xffffff, 0x0a1a28, 0.8);
scene.add(hemi);
const keyLight = new THREE.DirectionalLight(0xffffff, 2);
scene.add(keyLight, keyLight.target);

/* ------------------------------------------------------------------ */
/*  Ship — MX Aurora                                                   */
/* ------------------------------------------------------------------ */
function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function makeRibTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 32);
  for (let x = 0; x < 128; x += 6) { g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x, 0, 2, 32); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x + 2, 0, 1, 32); }
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, 128, 2); g.fillRect(0, 30, 128, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const glowTex = makeGlowTexture();

const ship = new THREE.Group();
const shipBody = new THREE.Group();
ship.add(shipBody);
scene.add(ship);
const shipLightMats = [];
const navSprites = [];
{
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-6, -30); hullShape.lineTo(6, -30); hullShape.lineTo(6, 16);
  hullShape.quadraticCurveTo(5.6, 33, 0, 41); hullShape.quadraticCurveTo(-5.6, 33, -6, 16); hullShape.lineTo(-6, -30);
  const upper = new THREE.ExtrudeGeometry(hullShape, { depth: 4.3, bevelEnabled: false, curveSegments: 16 });
  upper.rotateX(-Math.PI / 2); upper.translate(0, -1.3, 0);
  const lower = new THREE.ExtrudeGeometry(hullShape, { depth: 2.8, bevelEnabled: false, curveSegments: 16 });
  lower.rotateX(-Math.PI / 2); lower.scale(0.97, 1, 0.985); lower.translate(0, -4.1, 0);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x1d3a58, roughness: 0.5, metalness: 0.05 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0x9a3024, roughness: 0.7, metalness: 0.0 });
  shipBody.add(new THREE.Mesh(upper, hullMat), new THREE.Mesh(lower, redMat));
  // boot stripe
  const stripe = new THREE.Mesh(new THREE.ExtrudeGeometry(hullShape, { depth: 0.22, bevelEnabled: false, curveSegments: 16 }), new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.6 }));
  stripe.geometry.rotateX(-Math.PI / 2); stripe.geometry.scale(1.004, 1, 1.002); stripe.geometry.translate(0, -1.32, 0);
  shipBody.add(stripe);

  // containers
  const palette = [0x9b3a2a, 0x1f4e79, 0x2c7a7b, 0xc8742c, 0x6b7280, 0xd9d4c7, 0x7a2e3b, 0x2f5d3a, 0xd2ad62, 0x34495e];
  const cMat = new THREE.MeshStandardMaterial({ map: makeRibTexture(), roughness: 0.7, metalness: 0.0 });
  const cGeo = new THREE.BoxGeometry(2.15, 2.35, 6.0);
  const slots = [];
  for (let bay = 0; bay < 7; bay++) {
    const z = -27 + bay * 6.35;
    const rows = z < -20 ? 3 : 5;
    for (let r = 0; r < rows; r++) {
      const x = (r - (rows - 1) / 2) * 2.25;
      const maxH = z < -20 ? 2 : 4;
      const h = 1 + Math.floor(Math.random() * maxH);
      for (let l = 0; l < h; l++) slots.push([x, 3 + 1.18 + l * 2.38, z]);
    }
  }
  const inst = new THREE.InstancedMesh(cGeo, cMat, slots.length);
  const m = new THREE.Matrix4(); const col = new THREE.Color();
  slots.forEach((s, i) => {
    m.makeTranslation(s[0], s[1], s[2]); inst.setMatrixAt(i, m);
    inst.setColorAt(i, col.setHex(palette[Math.floor(Math.random() * palette.length)]));
  });
  shipBody.add(inst);

  // superstructure
  const white = new THREE.MeshStandardMaterial({ color: 0xe8ebee, roughness: 0.6, metalness: 0.05 });
  const sup = new THREE.Mesh(new THREE.BoxGeometry(11, 10, 6.5), white); sup.position.set(0, 8, 22.5); shipBody.add(sup);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(15, 1.3, 4.2), white); wing.position.set(0, 12.4, 21.4); shipBody.add(wing);
  const winMat = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.2, metalness: 0.6, emissive: 0xffcf8a, emissiveIntensity: 0 });
  shipLightMats.push(winMat);
  const fw = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.75, 0.15), winMat); fw.position.set(0, 12.45, 19.25); shipBody.add(fw);
  for (const y of [5.6, 7.8, 10.0]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.55, 0.12), winMat); w.position.set(0, y, 19.2); shipBody.add(w);
    for (const sx of [-1, 1]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.55, 5.2), winMat); s.position.set(sx * 5.53, y, 22.5); shipBody.add(s); }
  }
  // funnel
  const navy = new THREE.MeshStandardMaterial({ color: 0x1d3a58, roughness: 0.5, metalness: 0.05 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd2ad62, roughness: 0.35, metalness: 0.7 });
  const fun = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 5.5, 20), navy); fun.position.set(0, 15.7, 25.4); shipBody.add(fun);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.56, 1.62, 0.8, 20), brass); band.position.set(0, 16.6, 25.4); shipBody.add(band);
  // masts
  const mastMat = new THREE.MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.5 });
  const m1 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 7, 8), mastMat); m1.position.set(0, 6.5, -34); shipBody.add(m1);
  const m2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 5, 8), mastMat); m2.position.set(0, 15.5, 21.2); shipBody.add(m2);
  // nav lights (sprites)
  const mkGlow = (color, pos, size) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    s.position.copy(pos); s.userData.size = size; s.scale.setScalar(size); shipBody.add(s); navSprites.push(s); return s;
  };
  mkGlow(0xffffff, new THREE.Vector3(0, 10.2, -34), 3.2);
  mkGlow(0xffffff, new THREE.Vector3(0, 18.2, 21.2), 3.2);
  mkGlow(0xff3b30, new THREE.Vector3(-7.6, 12.6, 21.4), 2.4);
  mkGlow(0x34d058, new THREE.Vector3(7.6, 12.6, 21.4), 2.4);
}

/* lighthouse on the far horizon */
const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff1c4, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
beacon.position.set(-190, 10, -420); beacon.scale.setScalar(14); scene.add(beacon);
const harborLights = new THREE.Group();
for (let i = 0; i < 26; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: i % 5 ? 0xffd9a0 : 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  s.position.set(-150 + i * 9 + Math.random() * 4, 2 + Math.random() * 6, -440 - Math.random() * 10);
  s.scale.setScalar(2 + Math.random() * 3); harborLights.add(s);
}
scene.add(harborLights);

/* ------------------------------------------------------------------ */
/*  Rain                                                               */
/* ------------------------------------------------------------------ */
const rainMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  uniforms: { uTime: U.uTime, uRain: { value: 0 }, uFlash: U.uFlash },
  vertexShader: /* glsl */`
    attribute vec3 aSeed; attribute float aEnd; uniform float uTime; varying float vEnd;
    void main(){
      vec3 p = aSeed;
      p.y = mod(aSeed.y - uTime * (38.0 + aSeed.x * 0.05), 70.0) - 20.0;
      p += vec3(-3.2, 2.6, 1.0) * aEnd;
      vEnd = aEnd;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */`uniform float uRain, uFlash; varying float vEnd;
    void main(){ gl_FragColor = vec4(vec3(0.75,0.82,0.9) + uFlash*0.5, uRain * 0.32 * (1.0 - vEnd*0.6)); }`,
});
let rain;
function buildRain() {
  if (rain) { rain.geometry.dispose(); scene.remove(rain); }
  const n = Q().rain;
  const seed = new Float32Array(n * 6), end = new Float32Array(n * 2), pos = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const x = (Math.random() - 0.5) * 120, y = Math.random() * 70, z = (Math.random() - 0.5) * 120;
    seed.set([x, y, z, x, y, z], i * 6); end.set([0, 1], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  rain = new THREE.LineSegments(g, rainMat); rain.frustumCulled = false; scene.add(rain);
}
buildRain();

/* ------------------------------------------------------------------ */
/*  Lightning                                                          */
/* ------------------------------------------------------------------ */
const boltMat = new THREE.LineBasicMaterial({ color: 0xe8efff, transparent: true, opacity: 0, fog: false, blending: THREE.AdditiveBlending });
const bolt = new THREE.Line(new THREE.BufferGeometry(), boltMat); bolt.frustumCulled = false; scene.add(bolt);
function regenBolt() {
  const pts = [];
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  const base = camera.position.clone().addScaledVector(dir, 320 + Math.random() * 200).addScaledVector(side, (Math.random() - 0.5) * 500);
  let p = base.clone().setY(220);
  pts.push(p.clone());
  while (p.y > 0) { p.x += (Math.random() - 0.5) * 30; p.z += (Math.random() - 0.5) * 30; p.y -= 10 + Math.random() * 16; pts.push(p.clone().setY(Math.max(p.y, 0))); }
  bolt.geometry.dispose(); bolt.geometry = new THREE.BufferGeometry().setFromPoints(pts);
}

/* ------------------------------------------------------------------ */
/*  Voyage keyframes — 9 evenly spaced states (8 = 0 for the circle)   */
/* ------------------------------------------------------------------ */
const S = (o) => o;
const STATES = [
  S({ name: 'dawn', skyTop: '#1f3156', skyHor: '#f2a97a', fog: '#c8968a', fogDen: 0.0040, sunEl: 3, sunAz: 152, sunCol: '#ffb07a', sunInt: 1.0, sunVis: 1, deep: '#0a2236', shallow: '#2a6a7a', V: 0.35, H: 0.35, foam: 0.12, cloud: 0.35, cloudCol: '#c4908a', rain: 0, flash: 0, moon: 0, stars: 0.1, lights: 0.7, light: 0.6, hemiSky: '#f0b090', hemiGround: '#0a1a28', hemiInt: 0.65, keyCol: '#ffbe8a', keyInt: 1.8, exp: 0.95 }),
  S({ name: 'morning', skyTop: '#3a6ea5', skyHor: '#cfe0ea', fog: '#b6cad6', fogDen: 0.0032, sunEl: 20, sunAz: 120, sunCol: '#fff0d8', sunInt: 1.2, sunVis: 1, deep: '#0b3550', shallow: '#2b8a96', V: 0.45, H: 0.45, foam: 0.18, cloud: 0.3, cloudCol: '#f2f4f6', rain: 0, flash: 0, moon: 0, stars: 0, lights: 0, light: 0.9, hemiSky: '#cfe3f5', hemiGround: '#0b2233', hemiInt: 0.9, keyCol: '#fff3e0', keyInt: 2.6, exp: 0.9 }),
  S({ name: 'noon', skyTop: '#2a5fa6', skyHor: '#bcd6e8', fog: '#a7c2d4', fogDen: 0.0030, sunEl: 52, sunAz: 60, sunCol: '#ffffff', sunInt: 1.4, sunVis: 1, deep: '#0a3a5a', shallow: '#1f8fa0', V: 0.6, H: 0.55, foam: 0.25, cloud: 0.28, cloudCol: '#ffffff', rain: 0, flash: 0, moon: 0, stars: 0, lights: 0, light: 1.0, hemiSky: '#d6e8f8', hemiGround: '#0b2a3d', hemiInt: 1.0, keyCol: '#ffffff', keyInt: 3.0, exp: 0.85 }),
  S({ name: 'gathering', skyTop: '#39444f', skyHor: '#88929a', fog: '#7a848c', fogDen: 0.0046, sunEl: 30, sunAz: 30, sunCol: '#d8dde0', sunInt: 0.5, sunVis: 0.15, deep: '#0e2a36', shallow: '#2d5a62', V: 1.25, H: 0.8, foam: 0.5, cloud: 0.78, cloudCol: '#59626b', rain: 0.25, flash: 0.06, moon: 0, stars: 0, lights: 0.2, light: 0.6, hemiSky: '#9aa3ab', hemiGround: '#0c1e28', hemiInt: 0.6, keyCol: '#c9d0d6', keyInt: 1.2, exp: 0.95 }),
  S({ name: 'storm', skyTop: '#12171d', skyHor: '#3a4249', fog: '#30383f', fogDen: 0.0078, sunEl: 25, sunAz: 30, sunCol: '#9aa4ad', sunInt: 0.2, sunVis: 0, deep: '#061820', shallow: '#24474d', V: 2.6, H: 1.0, foam: 1.0, cloud: 0.99, cloudCol: '#252b31', rain: 1, flash: 0.55, moon: 0, stars: 0, lights: 0.6, light: 0.33, hemiSky: '#6a757f', hemiGround: '#05121a', hemiInt: 0.7, keyCol: '#a9b4c0', keyInt: 0.9, exp: 1.05 }),
  S({ name: 'breaking', skyTop: '#19212b', skyHor: '#48535e', fog: '#3d4752', fogDen: 0.0062, sunEl: 12, sunAz: 30, sunCol: '#aab4c0', sunInt: 0.25, sunVis: 0, deep: '#05141d', shallow: '#21414a', V: 1.9, H: 0.95, foam: 0.8, cloud: 0.9, cloudCol: '#323a43', rain: 0.65, flash: 0.22, moon: 0.2, stars: 0, lights: 0.8, light: 0.3, hemiSky: '#5c6672', hemiGround: '#05121a', hemiInt: 0.65, keyCol: '#9fb0c4', keyInt: 0.9, exp: 1.05 }),
  S({ name: 'night', skyTop: '#02060f', skyHor: '#10203a', fog: '#0c1828', fogDen: 0.0042, sunEl: -20, sunAz: 30, sunCol: '#9fb4d8', sunInt: 0.0, sunVis: 0, deep: '#020a14', shallow: '#0f2a3a', V: 0.6, H: 0.55, foam: 0.18, cloud: 0.22, cloudCol: '#1a2638', rain: 0, flash: 0, moon: 1, stars: 1, lights: 1, light: 0.18, hemiSky: '#2c4470', hemiGround: '#04101c', hemiInt: 0.7, keyCol: '#9fb8e0', keyInt: 1.5, exp: 1.15 }),
  S({ name: 'landfall', skyTop: '#2a3a66', skyHor: '#f6b98a', fog: '#d4a28e', fogDen: 0.0040, sunEl: 5, sunAz: 8, sunCol: '#ffb784', sunInt: 1.0, sunVis: 1, deep: '#0a2236', shallow: '#2a6a7a', V: 0.35, H: 0.35, foam: 0.12, cloud: 0.32, cloudCol: '#d3958a', rain: 0, flash: 0, moon: 0.1, stars: 0.15, lights: 0.8, light: 0.6, hemiSky: '#f0b090', hemiGround: '#0a1a28', hemiInt: 0.65, keyCol: '#ffbe8a', keyInt: 1.8, exp: 0.95 }),
];
STATES.push({ ...STATES[0] });
const COLOR_KEYS = ['skyTop', 'skyHor', 'fog', 'sunCol', 'deep', 'shallow', 'cloudCol', 'hemiSky', 'hemiGround', 'keyCol'];
STATES.forEach(s => COLOR_KEYS.forEach(k => { s[k] = new THREE.Color(s[k]); }));

// camera path relative to the ship (ship at origin, bow towards -z)
const CAM_POS = [
  [-70, 9, -150], [-30, 3.2, -58], [-50, 15, -16], [14, 34, 60], [38, 8, -26], [-36, 16, -86], [-44, 20, 30], [6, 11, 78], [-70, 9, -150],
].map(a => new THREE.Vector3(...a));
const CAM_LOOK = [
  [0, 6, 10], [0, 7, -6], [0, 6, 0], [0, 3, -14], [0, 6, 0], [0, 10, 4], [0, 6, -4], [0, 7, -30], [0, 6, 10],
].map(a => new THREE.Vector3(...a));
const posCurve = new THREE.CatmullRomCurve3(CAM_POS, false, 'centripetal');
const lookCurve = new THREE.CatmullRomCurve3(CAM_LOOK, false, 'centripetal');

const cur = { V: 0.35, H: 0.35 };
function deg2dir(el, az, out) {
  const e = THREE.MathUtils.degToRad(el), a = THREE.MathUtils.degToRad(az);
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}
const smooth = (t) => t * t * (3 - 2 * t);
const tmpC = new THREE.Color();
function sampleState(p) {
  const f = THREE.MathUtils.clamp(p, 0, 1) * (STATES.length - 1);
  const i = Math.min(Math.floor(f), STATES.length - 2);
  const t = smooth(f - i);
  const a = STATES[i], b = STATES[i + 1];
  const o = {};
  for (const k in a) {
    if (k === 'name') continue;
    if (a[k] instanceof THREE.Color) o[k] = new THREE.Color().lerpColors(a[k], b[k], t);
    else o[k] = a[k] + (b[k] - a[k]) * t;
  }
  // wrap sun azimuth the short way
  let da = ((b.sunAz - a.sunAz + 540) % 360) - 180; o.sunAz = a.sunAz + da * t;
  return o;
}

/* ------------------------------------------------------------------ */
/*  Story UI                                                           */
/* ------------------------------------------------------------------ */
const CHAPTERS = [
  { n: 'I', name: 'Departure', module: 'Voyage & Chartering', at: 0.135, img: 'ch1',
    text: 'From fixture to sailing order in one flow. Marine X estimates the voyage, holds the charter party terms and hands the plan straight to operations.',
    list: ['Voyage estimates & P&L <span>· TCE, bunkers, port costs</span>', 'Charter party & fixture records', 'Cargo intake & stowage requests', 'Approval workflows for owners and charterers'] },
  { n: 'II', name: 'Open Water', module: 'Fleet Operations', at: 0.265, img: 'ch2',
    text: 'Every vessel on one live horizon, with the reports that matter flowing in from the bridge automatically.',
    list: ['Live AIS tracking & ETA prediction', 'Noon, arrival and departure reports', 'Speed & consumption vs. CP warranty', 'Fleet dashboards for ops and management'] },
  { n: 'III', name: 'The Weather Turns', module: 'Weather & Routing', at: 0.395, img: 'ch3',
    text: 'Forecasts are only useful when they meet the commercial picture. Marine X prices every route change before it is made.',
    list: ['Weather & sea-state overlays per voyage', 'Route alternatives with cost impact', 'Heavy-weather and piracy-zone alerts', 'Performance claims evidence, recorded automatically'] },
  { n: 'IV', name: 'Rough Seas', module: 'Crew, Safety & Compliance', at: 0.54, img: 'ch4',
    text: 'Built to work at sea: offline-first on board, synced over satellite when the link is back.',
    list: ['Crew planning, contracts & rest hours', 'ISM / ISPS / MLC compliance tracking', 'Incident, near-miss & audit reports', 'Certificates with expiry alerts'] },
  { n: 'V', name: 'Night Watch', module: 'Technical & Finance', at: 0.71, img: 'ch5',
    text: 'Maintenance, purchasing and money in one ledger — so the technical and commercial sides finally agree.',
    list: ['Planned maintenance by running hours', 'Spares, stores & procurement', 'Laytime & demurrage calculations', 'Freight, hire & invoicing, multi-currency'] },
  { n: 'VI', name: 'Landfall', module: 'Port Calls & Documents', at: 0.845, img: 'ch6',
    text: 'Agents, berths, disbursements and documents arranged before arrival, with every cost reconciled after departure.',
    list: ['Port call planning & agent appointment', 'Proforma & final disbursement accounts', 'Bills of lading & cargo documents', 'Voyage close-out & analytics'] },
];
const VESSEL = {
  kicker: 'Vessel file · Live', title: 'MX Aurora', img: 'vessel',
  text: 'A 14,000 TEU container vessel — and every one of her records, from crew list to next dry-dock, lives in Marine X.',
  list: ['IMO 9784512 · Flag: Singapore <span>· built 2019</span>', 'Voyage MXA-0427 · Singapore → Rotterdam', 'Crew on board: 22 · next crew change Port Said', 'Next PMS job: ME cylinder unit #4 · due 380 h', 'Certificates: 41 valid · 2 expiring within 60 days'],
};

const rail = document.getElementById('rail');
CHAPTERS.forEach((c, i) => {
  const b = document.createElement('button');
  b.className = 'rail-item'; b.dataset.i = i;
  b.innerHTML = `<span class="rail-info" title="Open module">i</span><span class="rail-name">${c.name}</span><span class="rail-tick"></span><span class="rail-num">${c.n}</span>`;
  b.setAttribute('aria-label', `Chapter ${c.n}: ${c.name} — ${c.module}`);
  b.addEventListener('click', (e) => {
    if (e.target.classList.contains('rail-info')) openModal(chapterItem(i), i);
    else jumpTo(c.at);
  });
  b.addEventListener('dblclick', () => openModal(chapterItem(i), i));
  rail.appendChild(b);
});
const railItems = [...rail.children];
function chapterItem(i) { const c = CHAPTERS[i]; return { kicker: `Chapter ${c.n} · ${c.name}`, title: c.module, text: c.text, list: c.list, img: c.img }; }

const panels = [...document.querySelectorAll('.panel')].map(el => {
  const [a, b] = el.dataset.range.split(',').map(Number);
  return { el, a, b, centered: el.classList.contains('panel-intro') || el.classList.contains('panel-end') };
});

const modal = document.getElementById('modal');
let modalChapter = null;
function openModal(item, chIndex = null) {
  modalChapter = chIndex;
  document.getElementById('modalKicker').textContent = item.kicker;
  document.getElementById('modalTitle').textContent = item.title;
  document.getElementById('modalText').textContent = item.text;
  document.getElementById('modalList').innerHTML = item.list.map(l => `<li>${l}</li>`).join('');
  const img = document.getElementById('modalImg');
  img.style.display = '';
  img.onerror = () => { img.style.display = 'none'; };
  img.src = `assets/stills/${item.img}.jpg`;
  img.alt = `${item.title} — still from the Marine X voyage`;
  document.getElementById('modalCap').textContent = chIndex === null ? 'MX Aurora · tracked in Marine X' : `Still · Chapter ${CHAPTERS[chIndex].n}`;
  document.getElementById('modalGo').style.display = chIndex === null ? 'none' : '';
  modal.hidden = false;
  modal.querySelector('.modal-close').focus();
}
function closeModal() { modal.hidden = true; }
modal.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });
document.getElementById('modalGo').addEventListener('click', () => { if (modalChapter !== null) { jumpTo(CHAPTERS[modalChapter].at); closeModal(); } });
document.getElementById('vesselCard').addEventListener('click', () => openModal(VESSEL));
document.getElementById('againBtn').addEventListener('click', () => jumpTo(0));
document.querySelectorAll('[data-jump]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); jumpTo(+a.dataset.jump); }));
// Replace with your real contact address or booking link.
document.querySelectorAll('[data-demo]').forEach(a => { a.href = 'mailto:demo@your-domain.com?subject=Marine%20X%20demo'; });
document.getElementById('year').textContent = new Date().getFullYear();

function maxScroll() { return document.documentElement.scrollHeight - innerHeight; }
function jumpTo(p) { scrollTo({ top: p * maxScroll(), behavior: reduceMotion ? 'auto' : 'smooth' }); }

/* ------------------------------------------------------------------ */
/*  Cursor — "please do not board!" over the ship                      */
/* ------------------------------------------------------------------ */
const cursorEl = document.getElementById('cursor');
const cursorLabel = cursorEl.querySelector('.cur-label');
const mouse = new THREE.Vector2(-9, -9); let mouseMoved = false, mx = -100, my = -100;
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  mx = e.clientX; my = e.clientY;
  mouse.set((mx / innerWidth) * 2 - 1, -(my / innerHeight) * 2 + 1); mouseMoved = true;
  cursorEl.style.transform = `translate(${mx}px, ${my}px)`;
});
const raycaster = new THREE.Raycaster();
let overShip = false;
function updateHover() {
  if (!mouseMoved || isTouch) return;
  mouseMoved = false;
  const overUI = document.elementFromPoint(mx, my)?.closest('button, a, .modal-card, #hud, #vesselCard');
  raycaster.setFromCamera(mouse, camera);
  const hit = !overUI && raycaster.intersectObject(shipBody, true).some(h => !h.object.isSprite);
  if (hit !== overShip) {
    overShip = hit;
    cursorEl.classList.toggle('on', hit);
    document.body.classList.toggle('has-cursor-over-ship', hit);
  }
}
cursorLabel.textContent = 'Vessel under way — please do not board!';

/* ------------------------------------------------------------------ */
/*  Ambient sound — three cross-faded layers + thunder (WebAudio)      */
/* ------------------------------------------------------------------ */
const audio = { ctx: null, on: true };
function initAudio() {
  if (audio.ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  const ctx = new AC(); audio.ctx = ctx;
  const len = ctx.sampleRate * 4; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
  let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
  const white = ctx.createBuffer(1, len, ctx.sampleRate); const wd = white.getChannelData(0); for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
  const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination); audio.master = master;
  const src = (b) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start(0, Math.random() * 3); return s; };
  const lfo = (freq, depth, target) => { const o = ctx.createOscillator(); o.frequency.value = freq; const g = ctx.createGain(); g.gain.value = depth; o.connect(g).connect(target); o.start(); };
  // calm sea: brown noise, lowpassed, slow swells
  const sea = ctx.createGain(); sea.gain.value = 0; const seaF = ctx.createBiquadFilter(); seaF.type = 'lowpass'; seaF.frequency.value = 420;
  const seaSw = ctx.createGain(); seaSw.gain.value = 0.6; lfo(0.11, 0.35, seaSw.gain);
  src(buf).connect(seaF).connect(seaSw).connect(sea).connect(master);
  // storm wind: white noise, bandpassed with gusts
  const wind = ctx.createGain(); wind.gain.value = 0; const wF = ctx.createBiquadFilter(); wF.type = 'bandpass'; wF.frequency.value = 700; wF.Q.value = 0.8; lfo(0.17, 380, wF.frequency);
  const surf = ctx.createBiquadFilter(); surf.type = 'lowpass'; surf.frequency.value = 900;
  src(white).connect(wF).connect(wind); src(buf).connect(surf).connect(wind); wind.connect(master);
  // night: soft low drone + distant lapping
  const night = ctx.createGain(); night.gain.value = 0; const nF = ctx.createBiquadFilter(); nF.type = 'lowpass'; nF.frequency.value = 220;
  src(buf).connect(nF).connect(night);
  [55, 82.5].forEach(f => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = 0.035; o.connect(g).connect(night); o.start(); });
  night.connect(master);
  audio.layers = { sea, wind, night };
  audio.thunder = () => {
    if (!audio.on) return;
    const s = ctx.createBufferSource(); s.buffer = buf; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160;
    const g = ctx.createGain(); const t = ctx.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.4, t + 0.08); g.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
    s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 2); s.stop(t + 3.4);
  };
  master.gain.linearRampToValueAtTime(audio.on ? 0.7 : 0, ctx.currentTime + 2.5);
}
function updateAudio(st) {
  if (!audio.ctx) return;
  const storm = THREE.MathUtils.clamp((st.V - 0.6) / 1.9, 0, 1);
  const nightAmt = st.moon;
  const t = audio.ctx.currentTime;
  audio.layers.sea.gain.setTargetAtTime((1 - storm) * (1 - nightAmt * 0.55) * 0.55, t, 0.4);
  audio.layers.wind.gain.setTargetAtTime(storm * 0.5, t, 0.4);
  audio.layers.night.gain.setTargetAtTime(nightAmt * (1 - storm) * 0.6, t, 0.4);
}
const soundBtn = document.getElementById('soundBtn');
soundBtn.addEventListener('click', () => {
  audio.on = !audio.on; soundBtn.setAttribute('aria-pressed', audio.on);
  initAudio();
  if (audio.ctx) { audio.ctx.resume(); audio.master.gain.setTargetAtTime(audio.on ? 0.7 : 0, audio.ctx.currentTime, 0.3); }
});

/* ------------------------------------------------------------------ */
/*  HUD                                                                */
/* ------------------------------------------------------------------ */
const hud = { pos: document.getElementById('hudPos'), sog: document.getElementById('hudSog'), wind: document.getElementById('hudWind'), swell: document.getElementById('hudSwell'), time: document.getElementById('hudTime'), prog: document.getElementById('hudProg') };
let hudTick = 0;
function updateHUD(st, p) {
  if (++hudTick % 6) return;
  const storm = THREE.MathUtils.clamp((st.V - 0.35) / 2.25, 0, 1);
  hud.sog.textContent = (14.6 - storm * 4.2).toFixed(1) + ' kn';
  hud.wind.textContent = Math.round(2 + storm * 8) + ' Bft';
  hud.swell.textContent = (st.V * 2.6).toFixed(1) + ' m';
  const mins = (5 * 60 + 40 + p * 24 * 60) % (24 * 60);
  hud.time.textContent = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(Math.floor(mins % 60)).padStart(2, '0');
  const lat = 23.24 + p * 9.1, lon = 61.03 - p * 14.6;
  const fmt = (v, a, b) => { const d = Math.floor(v), m = Math.floor((v - d) * 60); return `${String(d).padStart(a, '0')}°${String(m).padStart(2, '0')}′${b}`; };
  hud.pos.textContent = `${fmt(lat, 2, 'N')} ${fmt(lon, 3, 'W')}`;
  hud.prog.style.width = (p * 100).toFixed(1) + '%';
}

/* ------------------------------------------------------------------ */
/*  Apply state                                                        */
/* ------------------------------------------------------------------ */
const flashEl = document.getElementById('flashOverlay');
let flash = 0, nextFlicker = 0;
function applyState(st, dt, time) {
  U.uSkyTop.value.copy(st.skyTop); U.uSkyHor.value.copy(st.skyHor); U.uFogCol.value.copy(st.fog);
  U.uSunCol.value.copy(st.sunCol); U.uCloudCol.value.copy(st.cloudCol);
  U.uDeep.value.copy(st.deep); U.uShallow.value.copy(st.shallow);
  deg2dir(st.sunEl, st.sunAz, U.uSunDir.value);
  deg2dir(26, 40, U.uMoonDir.value);
  U.uSunInt.value = st.sunInt; U.uSunVis.value = st.sunVis * THREE.MathUtils.smoothstep(st.sunEl, -2, 2);
  U.uMoon.value = st.moon; U.uStars.value = st.stars; U.uCloud.value = st.cloud;
  U.uFogDen.value = st.fogDen; U.uFoam.value = st.foam; U.uLight.value = st.light;
  // waves ease toward targets so sudden scroll jumps don't snap the sea
  const k = Math.min(1, dt * 1.6);
  cur.V += (st.V - cur.V) * k; cur.H += (st.H - cur.H) * k;
  U.uV.value = cur.V; U.uH.value = cur.H;
  scene.fog.color.copy(st.fog); scene.fog.density = st.fogDen * 0.9;
  hemi.color.copy(st.hemiSky); hemi.groundColor.copy(st.hemiGround); hemi.intensity = st.hemiInt + flash * 1.5;
  keyLight.color.copy(st.keyCol); keyLight.intensity = st.keyInt;
  const kd = new THREE.Vector3().copy(st.sunEl > 0 ? U.uSunDir.value : U.uMoonDir.value);
  keyLight.position.copy(kd.multiplyScalar(200)); keyLight.target.position.set(0, 0, 0);
  renderer.toneMappingExposure = st.exp;
  shipLightMats.forEach(m => { m.emissiveIntensity = st.lights * 1.6; });
  navSprites.forEach(s => { s.material.opacity = st.lights; s.scale.setScalar(s.userData.size * (0.6 + st.lights * 0.6)); });
  const nightish = Math.max(st.moon, st.lights * 0.6);
  beacon.material.opacity = nightish * (Math.sin(time * 2.4) > 0.6 ? 1 : 0.06);
  harborLights.children.forEach((s, i) => { s.material.opacity = nightish * (0.55 + 0.45 * Math.sin(time * 1.3 + i)) * (1 - st.rain); });
  rainMat.uniforms.uRain.value = st.rain;
  // lightning
  if (st.flash > 0.01 && !reduceMotion && STILL === null && Math.random() < st.flash * dt * 0.9) {
    flash = 1; regenBolt(); nextFlicker = time + 0.09 + Math.random() * 0.1;
    if (audio.thunder) setTimeout(audio.thunder, 300 + Math.random() * 1400);
  }
  if (nextFlicker && time > nextFlicker) { flash = Math.max(flash, 0.75); nextFlicker = 0; }
  flash *= Math.exp(-dt * 7);
  U.uFlash.value = flash;
  boltMat.opacity = flash > 0.3 ? flash : 0;
  flashEl.style.opacity = (flash * 0.18).toFixed(3);
}

/* ------------------------------------------------------------------ */
/*  Panels & rail                                                      */
/* ------------------------------------------------------------------ */
function updatePanels(p) {
  for (const pn of panels) {
    const span = pn.b - pn.a, fadeW = Math.min(0.03, span * 0.25);
    let o = 0;
    if (p >= pn.a && p <= pn.b) o = Math.min(1, (p - pn.a) / fadeW, (pn.b - p) / fadeW);
    if (pn.a <= 0 && p < pn.b) o = Math.min(1, (pn.b - p) / fadeW);
    if (pn.b >= 1 && p > pn.a) o = Math.min(1, (p - pn.a) / fadeW);
    o = THREE.MathUtils.clamp(o, 0, 1);
    pn.el.classList.toggle('on', o > 0.001);
    pn.el.style.opacity = o.toFixed(3);
    const y = (1 - o) * 26;
    pn.el.style.transform = pn.centered ? `translate(-50%, calc(-50% + ${y}px))` : `translateY(${y}px)`;
  }
  let active = -1;
  CHAPTERS.forEach((c, i) => { const pn = panels[i + 1]; if (p >= pn.a - 0.01 && p <= pn.b + 0.01) active = i; });
  railItems.forEach((b, i) => b.classList.toggle('active', i === active));
}

/* ------------------------------------------------------------------ */
/*  Main loop                                                          */
/* ------------------------------------------------------------------ */
let targetP = 0, p = STILL ?? 0, last = performance.now(), time = 0;
const shipQ = { pitch: 0, roll: 0, y: 0 };
const lookTmp = new THREE.Vector3();
function readScroll() { const m = maxScroll(); targetP = m > 0 ? THREE.MathUtils.clamp(scrollY / m, 0, 1) : 0; }
addEventListener('scroll', readScroll, { passive: true });

// FPS-based auto quality stepping (only when ?q= is not forced)
let fpsAcc = 0, fpsFrames = 0, fpsChecks = 0;
function adaptQuality(dt) {
  if (forcedQ !== null || STILL !== null || qLevel >= 6 || fpsChecks > 6) return;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc > 2.5) {
    const fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; fpsChecks++;
    if (fps < 38) { qLevel++; renderer.setPixelRatio(Math.min(devicePixelRatio, Q().pr)); buildOcean(); buildRain(); }
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  time += dt;
  if (STILL === null) p += (targetP - p) * Math.min(1, dt * 3.2);
  U.uTime.value = time; U.uTravel.value = time * 7.0;

  const st = sampleState(p);
  applyState(st, STILL !== null ? 1 : dt, time);

  // ship rides the swell
  const t = time, tr = time * 7.0, V = cur.V;
  const hb = waveHeight(0, -30 - tr, t, V), hs = waveHeight(0, 24 - tr, t, V);
  const hp = waveHeight(-7, -2 - tr, t, V), hsb = waveHeight(7, -2 - tr, t, V);
  const hc = waveHeight(0, -2 - tr, t, V);
  const targetY = (hb + hs + hp + hsb + hc * 2) / 6 * 0.85;
  const targetPitch = Math.atan2(hb - hs, 54) * 0.8;
  const targetRoll = Math.atan2(hp - hsb, 14) * 0.45;
  const sk = STILL !== null ? 1 : Math.min(1, dt * 2.5);
  shipQ.y += (targetY - shipQ.y) * sk; shipQ.pitch += (targetPitch - shipQ.pitch) * sk; shipQ.roll += (targetRoll - shipQ.roll) * sk;
  ship.position.y = shipQ.y;
  ship.rotation.set(-shipQ.pitch, 0, shipQ.roll);

  // camera
  const cp = THREE.MathUtils.clamp(p, 0, 1);
  posCurve.getPoint(cp, camera.position);
  lookCurve.getPoint(cp, lookTmp);
  const sway = V * 0.35;
  camera.position.y += Math.sin(time * 0.7) * sway + shipQ.y * 0.35;
  camera.position.y = Math.max(camera.position.y, waveHeight(camera.position.x, camera.position.z - tr, t, V) + 1.6);
  camera.position.x += Math.sin(time * 0.5) * sway * 0.6;
  lookTmp.y += shipQ.y * 0.6;
  camera.lookAt(lookTmp);
  if (V > 1.2) camera.rotateZ(Math.sin(time * 0.6) * 0.012 * V);
  // narrower FOV on portrait screens keeps the ship big enough
  const aspect = innerWidth / innerHeight;
  const fov = aspect < 0.8 ? 62 : aspect < 1.2 ? 56 : 48;
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }

  sky.position.copy(camera.position);
  rain.position.set(camera.position.x, camera.position.y - 10, camera.position.z);

  updatePanels(p);
  updateHUD(st, p);
  updateAudio(st);
  updateHover();
  adaptQuality(dt);

  renderer.render(scene, camera);
  if (STILL !== null) { stillFrames++; if (stillFrames > 6) window.__stillReady = true; }
  requestAnimationFrame(frame);
}
let stillFrames = 0;

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  blotCanvas.width = innerWidth; blotCanvas.height = innerHeight;
  readScroll();
});

/* ------------------------------------------------------------------ */
/*  Preloader → spreading-blot reveal                                  */
/* ------------------------------------------------------------------ */
const pre = document.getElementById('preloader');
const preCount = document.getElementById('preCount');
const enterBtn = document.getElementById('enterBtn');
const enterRect = document.getElementById('enterRect');
const blotCanvas = document.getElementById('blots');
blotCanvas.width = innerWidth; blotCanvas.height = innerHeight;

function runPreloader() {
  // warm up: compile shaders before counting finishes
  renderer.compile(scene, camera);
  const start = performance.now(), minDur = reduceMotion ? 300 : 2200;
  const per = 560;
  function tick(now) {
    const k = Math.min(1, (now - start) / minDur);
    const e = 1 - Math.pow(1 - k, 2.2);
    preCount.textContent = String(Math.round(e * 100)).padStart(3, '0');
    enterRect.style.strokeDashoffset = (per * (1 - e)).toFixed(1);
    if (k < 1) requestAnimationFrame(tick);
    else { enterBtn.disabled = false; enterBtn.classList.add('ready'); enterBtn.focus({ preventScroll: true }); }
  }
  requestAnimationFrame(tick);
}

function reveal() {
  initAudio();
  if (audio.ctx) audio.ctx.resume();
  pre.classList.add('gone');
  document.body.classList.remove('is-loading');
  document.body.classList.add('is-revealing');
  scrollTo(0, 0); readScroll();
  if (reduceMotion) { blotCanvas.remove(); document.body.classList.remove('is-revealing'); return; }
  const g = blotCanvas.getContext('2d');
  const W = blotCanvas.width, H = blotCanvas.height, cx = W / 2, cy = H / 2;
  const R = Math.hypot(W, H) * 0.62;
  const blots = Array.from({ length: 16 }, (_, i) => ({
    x: cx + (Math.random() - 0.5) * W * (i ? 0.55 : 0), y: cy + (Math.random() - 0.5) * H * (i ? 0.5 : 0),
    delay: i ? 0.08 + Math.random() * 0.7 : 0, dur: 1.4 + Math.random() * 0.8, r: R * (i ? 0.45 + Math.random() * 0.4 : 1.05),
    ph: Math.random() * 10, lobes: 5 + Math.floor(Math.random() * 4),
  }));
  const t0 = performance.now();
  function draw(now) {
    const t = (now - t0) / 1000;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#050b14'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'destination-out';
    let done = true;
    for (const b of blots) {
      const k = THREE.MathUtils.clamp((t - b.delay) / b.dur, 0, 1);
      if (k < 1) done = false;
      if (k <= 0) continue;
      const e = 1 - Math.pow(1 - k, 3);
      const r = b.r * e;
      g.beginPath();
      for (let a = 0; a <= 64; a++) {
        const th = (a / 64) * Math.PI * 2;
        const wob = 1 + 0.14 * Math.sin(th * b.lobes + b.ph + t * 1.5) + 0.07 * Math.sin(th * (b.lobes * 2 + 1) - b.ph);
        const x = b.x + Math.cos(th) * r * wob, y = b.y + Math.sin(th) * r * wob;
        a ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath(); g.fill();
    }
    if (!done) requestAnimationFrame(draw);
    else { blotCanvas.remove(); document.body.classList.remove('is-revealing'); }
  }
  requestAnimationFrame(draw);
}
enterBtn.addEventListener('click', reveal);

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */
if (STILL !== null) {
  document.body.classList.add('still');
  document.body.classList.remove('is-loading');
  pre.remove(); blotCanvas.remove();
  cur.V = sampleState(STILL).V; cur.H = sampleState(STILL).H;
  if (params.has('t')) time = parseFloat(params.get('t'));
} else {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  runPreloader();
}
requestAnimationFrame((n) => { last = n; frame(n); });

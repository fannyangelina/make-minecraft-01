(function (TTI) {
'use strict';

const {
  BLOCKS, AIR, WATER, CLOUD, SKYCRYSTAL, crystalNodes,
  X0, X1, Y0, Y1, Z0, Z1, GATE, getBlock, BAND_Y0, BAND_Y1,
} = TTI;

// Everything you can see: terrain as chunk meshes with voxel colours and corner shadows
// baked into their vertices, the sky with its sun, moon, stars and drifting clouds, the
// shimmer of the flip band, the block outline and crack overlay, the gate's beam, and
// the little cubes that fly off a broken block.

const THREE = window.THREE;

const CHUNK = 16;
const NCX = Math.ceil((X1 - X0) / CHUNK);
const NCZ = Math.ceil((Z1 - Z0) / CHUNK);

// Each cube face: the neighbour it looks toward, the shading baked into it, and its
// four corners in the cell's 0..1 space (counter-clockwise seen from outside).
const FACES = [
  { n: [1, 0, 0], shade: 0.85, v: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [-1, 0, 0], shade: 0.85, v: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]] },
  { n: [0, 1, 0], shade: 1.0, v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], shade: 0.68, v: [[1, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 0]] },
  { n: [0, 0, 1], shade: 0.92, v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 0.76, v: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

/** Which material draws a block: opaque terrain, water, cloud or crystal. */
const bucketOf = (id) => (id === WATER ? 1 : id === CLOUD ? 2 : id === SKYCRYSTAL ? 3 : 0);

/** Shared shader for the flip band's shimmer sheets. */
const BAND_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const BAND_FRAGMENT = `
  uniform float uTime;
  uniform float uPhase;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float rim = 1.0 - smoothstep(0.35, 1.0, r);
    float wave = sin(p.x * 7.0 + uTime * 0.9 + uPhase) + sin(p.y * 5.5 - uTime * 0.7 + uPhase * 1.7);
    float shimmer = 0.45 + 0.55 * (0.5 + 0.25 * wave);
    float a = uOpacity * rim * shimmer;
    gl_FragColor = vec4(uColor * (0.55 + 0.7 * shimmer), a);
    #include <colorspace_fragment>
  }`;

/** Whether the block in a neighbouring cell hides the face between it and `id`. */
function occludes(neighbour, id) {
  if (neighbour === AIR) return false;
  if (neighbour === WATER) return id === WATER;
  if (neighbour === CLOUD) return id === CLOUD;
  return true;
}

function voxelHash(x, y, z) {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function rgbOf(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

/** Vertex colours go in linear; the renderer's sRGB output returns the palette exactly. */
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/**
 * The baked colour of one face: palette colour, face shading, a little per-cell jitter,
 * and a darkening for faces buried inside a cliff.
 */
function faceColor(id, face, x, y, z, openFaces) {
  const b = BLOCKS[id];
  const hex = face === 2 ? b.top : face === 3 ? b.bottom : b.side;
  const [r, g, bl] = rgbOf(hex);
  const shade = FACES[face].shade;
  const jitter = 0.93 + voxelHash(x, y, z) * 0.14;
  const cave = openFaces >= 4 ? 1 : openFaces === 3 ? 0.9 : openFaces === 2 ? 0.8 : 0.7;
  const k = shade * jitter * cave;
  return [toLinear(r * k), toLinear(g * k), toLinear(bl * k)];
}

/** Cells that cast a corner shadow: anything you cannot see through. */
const castsShadow = (id) => id !== AIR && id !== WATER && id !== CLOUD;

/**
 * How much light reaches one corner of a face. The usual voxel soft shadow: a corner
 * hemmed in by two blocks goes dark, an open corner stays bright.
 */
function cornerAO(x, y, z, face, vert) {
  const n = FACES[face].n;
  const axis = n[0] !== 0 ? 0 : n[1] !== 0 ? 1 : 2;
  const u = axis === 0 ? 1 : 0;
  const w = axis === 2 ? 1 : 2;
  const bx = x + n[0];
  const by = y + n[1];
  const bz = z + n[2];
  const du = vert[u] === 1 ? 1 : -1;
  const dw = vert[w] === 1 ? 1 : -1;
  const at = (ox, oy, oz) => castsShadow(getBlock(bx + ox, by + oy, bz + oz));
  const off = (a, d) => (a === 0 ? [d, 0, 0] : a === 1 ? [0, d, 0] : [0, 0, d]);
  const [ux, uy, uz] = off(u, du);
  const [wx, wy, wz] = off(w, dw);
  const side1 = at(ux, uy, uz);
  const side2 = at(wx, wy, wz);
  const corner = at(ux + wx, uy + wy, uz + wz);
  if (side1 && side2) return 0.55;
  const blocked = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  return 0.58 + 0.42 * (1 - blocked / 3);
}

// ---------------------------------------------------------------- canvas textures

function canvasTexture(size, draw, repeat = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

/** A soft round glow, used for the band motes and crystal light. */
function makeGlowTexture() {
  return canvasTexture(128, (ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(190,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(110,230,255,0.4)');
    g.addColorStop(1, 'rgba(60,200,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/** Five crack stages, drawn once and swapped in as a block gives way. */
function makeCrackTextures() {
  const stages = [];
  for (let stage = 0; stage < 5; stage++) {
    let seed = 1234 + stage * 77;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    stages.push(
      canvasTexture(64, (ctx, size) => {
        ctx.clearRect(0, 0, size, size);
        ctx.strokeStyle = 'rgba(18,20,26,0.85)';
        ctx.lineCap = 'round';
        const lines = 3 + stage * 4;
        for (let i = 0; i < lines; i++) {
          let x = size * (0.15 + rand() * 0.7);
          let y = size * (0.15 + rand() * 0.7);
          ctx.lineWidth = 1.4 + rand() * 1.6;
          ctx.beginPath();
          ctx.moveTo(x, y);
          const legs = 2 + Math.floor(rand() * 3);
          for (let leg = 0; leg < legs; leg++) {
            x += (rand() - 0.5) * size * 0.45;
            y += (rand() - 0.5) * size * 0.45;
            ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      })
    );
  }
  return stages;
}

// ---------------------------------------------------------------- renderer

class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x8fd0ff, 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xbfe6ff, 55, 210);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.08, 700);
    this.camera.position.set(0, 8, 22);

    this.materials = [
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    ];

    this.chunkGroup = new THREE.Group();
    this.scene.add(this.chunkGroup);
    this.chunks = new Map();
    this.dirty = new Set();

    this.particles = new ParticleField(this.scene);
    this.buildSky();
    this.buildBand();
    this.buildTools();
    this.buildGateAura();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  // -------------------------------------------------------------- terrain meshes

  /** Throw away every chunk and mesh the whole world again. */
  buildAll() {
    for (const key of [...this.chunks.keys()]) {
      const chunk = this.chunks.get(key);
      this.chunkGroup.remove(chunk.group);
      disposeGroup(chunk.group);
      this.chunks.delete(key);
    }
    this.dirty.clear();
    for (let cx = 0; cx < NCX; cx++) {
      for (let cz = 0; cz < NCZ; cz++) this.rebuildChunk(cx, cz);
    }
  }

  /** Note that a block changed at x,z and that its chunk (and maybe neighbours) is stale. */
  markDirty(x, z) {
    const cx = Math.floor((x - X0) / CHUNK);
    const cz = Math.floor((z - Z0) / CHUNK);
    if (cx >= 0 && cx < NCX && cz >= 0 && cz < NCZ) this.dirty.add(`${cx},${cz}`);
    // Faces on a seam also belong to the chunk on the other side.
    const lx = x - X0 - cx * CHUNK;
    const lz = z - Z0 - cz * CHUNK;
    if (lx === 0 && cx > 0) this.dirty.add(`${cx - 1},${cz}`);
    if (lx === CHUNK - 1 && cx < NCX - 1) this.dirty.add(`${cx + 1},${cz}`);
    if (lz === 0 && cz > 0) this.dirty.add(`${cx},${cz - 1}`);
    if (lz === CHUNK - 1 && cz < NCZ - 1) this.dirty.add(`${cx},${cz + 1}`);
  }

  flushDirty() {
    for (const key of this.dirty) {
      const [cx, cz] = key.split(',').map(Number);
      this.rebuildChunk(cx, cz);
    }
    this.dirty.clear();
  }

  /** Remesh one 16x16 column of the world. */
  rebuildChunk(cx, cz) {
    const key = `${cx},${cz}`;
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = { group: new THREE.Group(), meshes: [] };
      this.chunks.set(key, chunk);
      this.chunkGroup.add(chunk.group);
    }
    for (const mesh of chunk.meshes) {
      chunk.group.remove(mesh);
      mesh.geometry.dispose();
    }
    chunk.meshes.length = 0;

    const x0 = X0 + cx * CHUNK;
    const z0 = Z0 + cz * CHUNK;
    const x1 = Math.min(x0 + CHUNK, X1);
    const z1 = Math.min(z0 + CHUNK, Z1);

    const bufs = [
      { pos: [], col: [], idx: [] },
      { pos: [], col: [], idx: [] },
      { pos: [], col: [], idx: [] },
      { pos: [], col: [], idx: [] },
    ];

    for (let y = Y0; y < Y1; y++) {
      for (let z = z0; z < z1; z++) {
        for (let x = x0; x < x1; x++) {
          const id = getBlock(x, y, z);
          if (id === AIR) continue;

          const neighbours = [
            getBlock(x + 1, y, z),
            getBlock(x - 1, y, z),
            getBlock(x, y + 1, z),
            getBlock(x, y - 1, z),
            getBlock(x, y, z + 1),
            getBlock(x, y, z - 1),
          ];
          let openFaces = 0;
          for (const n of neighbours) if (n === AIR) openFaces++;

          const buf = bufs[bucketOf(id)];
          for (let f = 0; f < 6; f++) {
            if (occludes(neighbours[f], id)) continue;
            const face = FACES[f];
            const colour = faceColor(id, f, x, y, z, openFaces);
            const base = buf.pos.length / 3;
            for (const vert of face.v) {
              const ao = cornerAO(x, y, z, f, vert);
              buf.pos.push(x + vert[0], y + vert[1], z + vert[2]);
              buf.col.push(colour[0] * ao, colour[1] * ao, colour[2] * ao);
            }
            buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
          }
        }
      }
    }

    for (let b = 0; b < 4; b++) {
      const buf = bufs[b];
      if (buf.pos.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
      geo.setIndex(buf.idx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this.materials[b]);
      mesh.renderOrder = b === 1 ? 1 : b === 2 ? 2 : 0;
      mesh.matrixAutoUpdate = false;
      chunk.group.add(mesh);
      chunk.meshes.push(mesh);
    }
  }

  // -------------------------------------------------------------- sky

  buildSky() {
    this.skyUniforms = {
      topColor: { value: new THREE.Color(0x3f8fe0) },
      bottomColor: { value: new THREE.Color(0xbfe6ff) },
      sunColor: { value: new THREE.Color(0xfff0c0) },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      glow: { value: 1 },
    };

    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(420, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: this.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 bottomColor;
          uniform vec3 sunColor;
          uniform vec3 sunDir;
          uniform float glow;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
            vec3 c = mix(bottomColor, topColor, pow(h, 1.35));
            float s = max(dot(d, normalize(sunDir)), 0.0);
            c += sunColor * (pow(s, 32.0) * 0.12 + pow(s, 300.0) * 1.3) * glow;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      })
    );
    sky.frustumCulled = false;
    sky.renderOrder = -20;
    this.scene.add(sky);
    this.sky = sky;

    this.sun = new THREE.Mesh(
      new THREE.SphereGeometry(11, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff6d8, fog: false })
    );
    this.scene.add(this.sun);

    this.sunHalo = new THREE.Mesh(
      new THREE.SphereGeometry(26, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0xffe9a8,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.scene.add(this.sunHalo);

    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(7, 18, 12),
      new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.85, fog: false })
    );
    this.scene.add(this.moon);

    const starPositions = [];
    for (let i = 0; i < 600; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      const r = 380;
      starPositions.push(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta)
      );
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    this.starMaterial = new THREE.PointsMaterial({
      color: 0xdfeaff,
      size: 2.4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(starGeometry, this.starMaterial);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    // Puffy clouds far out, drifting slowly sideways.
    this.clouds = [];
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xf6fbff,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    let seed = 9;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let i = 0; i < 22; i++) {
      const group = new THREE.Group();
      const puffs = 3 + Math.floor(rand() * 4);
      for (let p = 0; p < puffs; p++) {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(4 + rand() * 7, 1.2 + rand() * 1.4, 3 + rand() * 5),
          cloudMat
        );
        box.position.set((rand() - 0.5) * 12, (rand() - 0.5) * 2, (rand() - 0.5) * 10);
        group.add(box);
      }
      group.position.set((rand() - 0.5) * 260, 26 + rand() * 22, (rand() - 0.5) * 260);
      group.userData.speed = 0.7 + rand() * 0.9;
      this.clouds.push(group);
      this.scene.add(group);
    }
  }

  // -------------------------------------------------------------- flip band

  buildBand() {
    this.bandLayers = [];
    const count = 6;
    const size = 112;

    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const y = BAND_Y0 + 0.2 + t * (BAND_Y1 - BAND_Y0 - 0.4);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: i * 0.9 },
          uOpacity: { value: 0.055 },
          uColor: { value: new THREE.Color(0x9fecff) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: BAND_VERTEX,
        fragmentShader: BAND_FRAGMENT,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = y;
      plane.renderOrder = 4;
      this.bandLayers.push({ plane, mat, phase: i * 0.6 });
      this.scene.add(plane);
    }

    // Motes of light hanging in the band: they read as a glittering slab from any angle,
    // which a few sheets of additive haze cannot do without washing out the view.
    const motes = 900;
    const positions = new Float32Array(motes * 3);
    for (let i = 0; i < motes; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 47;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = BAND_Y0 + 0.4 + Math.random() * (BAND_Y1 - BAND_Y0 - 0.8);
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const moteGeometry = new THREE.BufferGeometry();
    moteGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.moteMaterial = new THREE.PointsMaterial({
      color: 0xd8fbff,
      map: makeGlowTexture(),
      size: 0.42,
      transparent: true,
      opacity: 0.8,
      alphaTest: 0.02,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      fog: false,
    });
    this.motes = new THREE.Points(moteGeometry, this.moteMaterial);
    this.scene.add(this.motes);
  }

  // -------------------------------------------------------------- tools & gate

  buildTools() {
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.85, depthTest: true })
    );
    this.highlight.visible = false;
    this.highlight.renderOrder = 5;
    this.scene.add(this.highlight);

    this.crackTextures = makeCrackTextures();
    this.crack = new THREE.Mesh(
      new THREE.BoxGeometry(1.014, 1.014, 1.014),
      new THREE.MeshBasicMaterial({
        map: this.crackTextures[0],
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.crack.visible = false;
    this.crack.renderOrder = 6;
    this.scene.add(this.crack);

    this.glowTexture = makeGlowTexture();
    this.crystalLights = [];
  }

  buildGateAura() {
    this.gateBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 3.4, 40, 22, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x9ff4ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.gateBeam.position.set(GATE.x, 18, GATE.z);
    this.scene.add(this.gateBeam);

    this.gateRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.4, 0.16, 8, 40),
      new THREE.MeshBasicMaterial({
        color: 0xd8fbff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.gateRing.rotation.x = Math.PI / 2;
    this.gateRing.position.set(GATE.x, 1.2, GATE.z);
    this.scene.add(this.gateRing);
  }

  /** Remember where the ceiling crystal gardens are, so they can glow after dark. */
  ensureCrystalGlows() {
    this.glowsBuilt = true;
    this.crystalLights = [];
    for (const key of crystalNodes) {
      const [x, y, z] = key.split(',').map(Number);
      if (y !== 12) continue;
      if (this.crystalLights.some((p) => Math.hypot(p.x - x, p.z - z) < 8)) continue;
      this.crystalLights.push({ x, z });
    }
  }

  // -------------------------------------------------------------- per frame

  /** `view` carries time of day, the aimed block, break progress and gate state. */
  update(dt, view) {
    this.flushDirty();
    this.updateSky(dt, view);
    this.updateBand(dt);
    this.updateHighlight(view);
    this.particles.update(dt);
    this.updateGate(dt, view);
  }

  updateSky(dt, view) {
    this.time = (this.time || 0) + dt;
    const angle = (view.dayT - 0.25) * Math.PI * 2;
    const sunDir = new THREE.Vector3(Math.cos(angle) * 0.85, Math.sin(angle), 0.32).normalize();
    const elev = sunDir.y;
    const daylight = smoothstep(-0.16, 0.3, elev);

    const dayTop = new THREE.Color(0x2f7cd6);
    const dayBottom = new THREE.Color(0xc3e8ff);
    const duskTop = new THREE.Color(0x41306b);
    const duskBottom = new THREE.Color(0xffab72);
    const nightTop = new THREE.Color(0x040814);
    const nightBottom = new THREE.Color(0x101c3c);

    const top = new THREE.Color();
    const bottom = new THREE.Color();
    if (elev >= 0.02) {
      const k = smoothstep(0.02, 0.42, elev);
      top.copy(duskTop).lerp(dayTop, k);
      bottom.copy(duskBottom).lerp(dayBottom, k);
    } else {
      const k = smoothstep(0.02, -0.28, elev);
      top.copy(duskTop).lerp(nightTop, k);
      bottom.copy(duskBottom).lerp(nightBottom, k);
    }

    this.skyUniforms.topColor.value.copy(top);
    this.skyUniforms.bottomColor.value.copy(bottom);
    this.skyUniforms.sunDir.value.copy(sunDir);
    this.skyUniforms.glow.value = Math.max(0, elev * 3 + 0.15);

    if (this.scene.fog) {
      this.scene.fog.color.copy(bottom);
      this.scene.fog.near = 60;
      this.scene.fog.far = 235;
    }
    this.renderer.setClearColor(bottom, 1);

    this.sun.position.copy(sunDir).multiplyScalar(300);
    this.sunHalo.position.copy(this.sun.position);
    this.moon.position.copy(sunDir).multiplyScalar(-300);
    this.sunHalo.material.opacity = 0.1 + Math.max(0, elev) * 0.2;
    this.starMaterial.opacity = Math.max(0, 1 - daylight * 1.6);

    const brightness = 0.42 + 0.58 * daylight;
    this.materials[0].color.setScalar(brightness);
    this.materials[1].color.setScalar(brightness);
    this.materials[2].color.setScalar(0.55 + 0.45 * daylight);
    this.materials[3].color.setScalar(0.85 + 0.45 * (1 - daylight));

    this.night = 1 - daylight;

    for (const cloud of this.clouds) {
      cloud.position.x += cloud.userData.speed * dt;
      if (cloud.position.x > 150) cloud.position.x = -150;
    }
    this.stars.rotation.y += dt * 0.004;

    if (!this.glowsBuilt) this.ensureCrystalGlows();
  }

  updateBand(dt) {
    // The haze only makes sense from deep inside the band. Near either edge the sheets
    // would slice through the isles as flat teal patches on the grass, so they stay
    // hidden until the camera is well within the slab; the hanging motes do the work
    // everywhere else.
    const camY = this.camera.position.y;
    const inside = camY > BAND_Y0 + 1.4 && camY < BAND_Y1 - 0.2;
    for (const layer of this.bandLayers) {
      layer.plane.visible = inside;
      layer.mat.uniforms.uTime.value = this.time;
      layer.mat.uniforms.uOpacity.value = 0.05 + 0.015 * Math.sin(this.time * 1.1 + layer.phase);
    }
    this.motes.rotation.y += dt * 0.015;
    this.moteMaterial.opacity = 0.55 + 0.25 * Math.sin(this.time * 1.6) + (this.night || 0) * 0.2;
  }

  updateHighlight(view) {
    const target = view.target;
    if (!target) {
      this.highlight.visible = false;
      this.crack.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);

    const progress = view.crack || 0;
    if (progress > 0.01) {
      this.crack.visible = true;
      this.crack.position.copy(this.highlight.position);
      const tex = this.crackTextures[Math.min(4, Math.floor(progress * 5))];
      if (this.crack.material.map !== tex) {
        this.crack.material.map = tex;
        this.crack.material.needsUpdate = true;
      }
    } else {
      this.crack.visible = false;
    }
  }

  updateGate(dt, view) {
    const lit = view.gateLit ? 1 : 0;
    this.gateLitAmount = (this.gateLitAmount || 0) + (lit - (this.gateLitAmount || 0)) * Math.min(1, dt * 2.2);
    const k = this.gateLitAmount;

    this.gateBeam.material.opacity = k * (0.3 + 0.1 * Math.sin(this.time * 2));
    this.gateBeam.rotation.y += dt * 0.35;
    this.gateRing.material.opacity = k * (0.6 + 0.2 * Math.sin(this.time * 3));
    this.gateRing.rotation.z += dt * 0.5;
    this.gateBeam.visible = k > 0.01;
    this.gateRing.visible = k > 0.01;
  }

  spawnBreakSparks(x, y, z, id) {
    const colour = BLOCKS[id] ? BLOCKS[id].top : 0xffffff;
    this.particles.burst(x + 0.5, y + 0.5, z + 0.5, colour, 9);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

function disposeGroup(group) {
  group.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
  });
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1e-6)));
  return t * t * (3 - 2 * t);
}

/** Little cubes that fly off a block when it breaks. */
class ParticleField {
  constructor(scene) {
    this.scene = scene;
    this.pool = [];
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    for (let i = 0; i < 54; i++) {
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 })
      );
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, vel: new THREE.Vector3(), life: 0 });
    }
  }

  burst(x, y, z, colour, count) {
    let made = 0;
    for (const p of this.pool) {
      if (p.life > 0) continue;
      p.mesh.visible = true;
      p.mesh.position.set(
        x + (Math.random() - 0.5) * 0.6,
        y + (Math.random() - 0.5) * 0.6,
        z + (Math.random() - 0.5) * 0.6
      );
      p.mesh.material.color.setHex(colour);
      p.mesh.material.opacity = 1;
      p.vel.set((Math.random() - 0.5) * 4, Math.random() * 3.4 + 0.6, (Math.random() - 0.5) * 4);
      p.mesh.scale.setScalar(0.55 + Math.random() * 0.7);
      p.life = 0.6 + Math.random() * 0.35;
      if (++made >= count) break;
    }
  }

  update(dt) {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 4;
      p.mesh.material.opacity = Math.max(0, p.life * 2.2);
      if (p.life <= 0) p.mesh.visible = false;
    }
  }
}

Object.assign(TTI, {
  GameRenderer,
});
})(window.TTI = window.TTI || {});

import * as THREE from "three";
import { createGlowTexture, createWatchtower } from "./models";

type Random = () => number;

interface LakeRow {
  z: number;
  half: number;
}

interface TreeSpec {
  x: number;
  z: number;
  scale: number;
  rotation: number;
  tone: number;
}

const LAKE_ROWS: LakeRow[] = [
  { z: 18, half: 6.6 },
  { z: 6, half: 4.8 },
  { z: -1, half: 3.5 },
  { z: -8, half: 2.2 },
  { z: -16, half: 1.4 },
  { z: -26, half: 0.8 },
  { z: -38, half: 0.5 },
];

const TOWER_POSITION = { x: 5.4, z: -10.2 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function mulberry32(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function lakeHalfWidth(z: number) {
  if (z >= LAKE_ROWS[0].z) return LAKE_ROWS[0].half;
  if (z <= LAKE_ROWS[LAKE_ROWS.length - 1].z) {
    return LAKE_ROWS[LAKE_ROWS.length - 1].half;
  }

  for (let index = 0; index < LAKE_ROWS.length - 1; index += 1) {
    const near = LAKE_ROWS[index];
    const far = LAKE_ROWS[index + 1];
    if (z <= near.z && z >= far.z) {
      const t = (z - far.z) / (near.z - far.z);
      return lerp(far.half, near.half, t);
    }
  }

  return LAKE_ROWS[0].half;
}

function terrainHeight(x: number, z: number) {
  const edge = Math.abs(x) - lakeHalfWidth(z);
  if (edge < 0) return -0.55;

  const rise = Math.min(7.8, Math.pow(edge, 1.16) * 0.31);
  const wobble =
    (Math.sin(x * 0.37 + z * 0.21) * 0.16 +
      Math.sin(z * 0.32 - x * 0.19 + 1.7) * 0.2) *
    Math.min(1, edge);
  return rise + wobble - 0.1;
}

export function mountWorld(canvas: HTMLCanvasElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const hero = canvas.closest<HTMLElement>("[data-hero]");
  if (!hero) return;

  // The page is allowed to fall back to its CSS landscape when WebGL fails.
  try {
    const probe = document.createElement("canvas");
    if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) return;
  } catch {
    return;
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch {
    return;
  }

  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x422140, 26, 112);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 360);

  const hemisphere = new THREE.HemisphereLight(0xffb27f, 0x181024, 1.35);
  scene.add(hemisphere);

  const sunLight = new THREE.DirectionalLight(0xff9a62, 1.9);
  sunLight.position.set(-16, 9, -28);
  scene.add(sunLight);

  const ambient = new THREE.AmbientLight(0x5a3050, 0.35);
  scene.add(ambient);

  buildLandscape(scene);
  const glowTexture = createGlowTexture();
  const effects = buildSky(scene, glowTexture);
  buildForest(scene);
  const tower = buildTower(scene);

  const lakeMaterial = buildLake(scene);

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const aspect = width / height;

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, width < 760 ? 1.35 : 1.75),
    );
    renderer.setSize(width, height, false);

    camera.aspect = aspect;
    camera.fov = aspect < 0.72 ? 64 : aspect < 1.05 ? 50 : 40;
    camera.updateProjectionMatrix();
  }

  resize();

  let progress = 0;
  const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  const heroContent = hero.querySelector<HTMLElement>("[data-hero-content]");

  const updateProgress = () => {
    const rect = hero.getBoundingClientRect();
    const distance = Math.max(1, hero.offsetHeight - window.innerHeight);
    progress = clamp(-rect.top / distance, 0, 1);
    hero.style.setProperty("--hero-progress", progress.toFixed(4));
    hero.classList.toggle("is-past", progress > 0.38);
    if (heroContent) {
      heroContent.toggleAttribute("inert", progress > 0.38);
    }
  };

  updateProgress();
  window.addEventListener("scroll", updateProgress, { passive: true });
  window.addEventListener("resize", updateProgress);

  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType === "touch") return;
      pointer.targetX = (event.clientX / window.innerWidth - 0.5) * 2;
      pointer.targetY = (event.clientY / window.innerHeight - 0.5) * 2;
    },
    { passive: true },
  );

  const resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(canvas);

  let frameId = 0;
  let visible = true;
  let started = false;
  let lastTime = performance.now();
  const startTime = lastTime;

  const frame = (now: number) => {
    frameId = requestAnimationFrame(frame);
    if (!visible) return;

    const delta = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const elapsed = (now - startTime) / 1000;
    const eased = progress * progress * (3 - 2 * progress);

    pointer.x += (pointer.targetX - pointer.x) * Math.min(1, delta * 3.2);
    pointer.y += (pointer.targetY - pointer.y) * Math.min(1, delta * 3.2);

    const cameraX = lerp(0, 0.9, eased) + pointer.x * 0.55;
    const cameraY = lerp(3.6, 2.85, eased) + pointer.y * 0.18;
    const cameraZ = lerp(12.6, 3.4, eased);
    camera.position.set(cameraX, cameraY, cameraZ);
    camera.lookAt(
      lerp(0, -0.2, eased),
      lerp(2.8, 2.45, eased),
      -22,
    );

    lakeMaterial.uniforms.uTime.value = elapsed;
    effects.update(elapsed, pointer);

    tower.light.intensity = 7 + Math.sin(elapsed * 2.1) * 1.4;

    renderer.render(scene, camera);

    if (!started) {
      started = true;
      hero.classList.add("has-world");
    }
  };

  const start = () => {
    if (frameId) return;
    lastTime = performance.now();
    frameId = requestAnimationFrame(frame);
  };

  const stop = () => {
    if (!frameId) return;
    cancelAnimationFrame(frameId);
    frameId = 0;
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      visible = entry?.isIntersecting ?? true;
      if (visible) start();
      else stop();
    },
    { rootMargin: "80px 0px" },
  );

  observer.observe(hero);
  start();
}

function buildLandscape(scene: THREE.Scene) {
  const terrainGeometry = new THREE.PlaneGeometry(120, 160, 56, 72);
  terrainGeometry.rotateX(-Math.PI / 2);
  terrainGeometry.translate(0, 0, -30);

  const position = terrainGeometry.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(position.count * 3);
  const low = new THREE.Color(0x142024);
  const middle = new THREE.Color(0x24202d);
  const high = new THREE.Color(0x42233a);
  const color = new THREE.Color();

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const height = terrainHeight(x, z);
    position.setY(index, height);

    const lowerMix = clamp((height + 0.1) / 2.6, 0, 1);
    const upperMix = clamp((height - 2.2) / 4.5, 0, 1);
    color.copy(low).lerp(middle, lowerMix).lerp(high, upperMix);

    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }

  position.needsUpdate = true;
  terrainGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeometry.computeVertexNormals();

  const terrain = new THREE.Mesh(
    terrainGeometry,
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
    }),
  );
  scene.add(terrain);

  const ridges = [
    createRidge({ z: -46, width: 128, base: 0, height: 13, seed: 11, color: 0x2b1736, peaks: 11 }),
    createRidge({ z: -68, width: 188, base: 0, height: 18, seed: 23, color: 0x3a1e3d, peaks: 12 }),
    createRidge({ z: -94, width: 268, base: 0, height: 23, seed: 37, color: 0x4c2746, peaks: 13 }),
    createRidge({ z: -124, width: 360, base: 0, height: 28, seed: 51, color: 0x5d2e4c, peaks: 14 }),
  ];
  ridges.forEach((ridge) => scene.add(ridge));
}

function createRidge(options: {
  z: number;
  width: number;
  base: number;
  height: number;
  seed: number;
  color: number;
  peaks: number;
}) {
  const random = mulberry32(options.seed);
  const shape = new THREE.Shape();
  const { width, base, height, peaks } = options;

  shape.moveTo(-width / 2, -24);
  shape.lineTo(-width / 2, base);

  for (let index = 0; index < peaks; index += 1) {
    const peakX = -width / 2 + ((index + 0.45) / peaks) * width;
    const valleyX = -width / 2 + ((index + 0.82) / peaks) * width;
    shape.lineTo(peakX, base + height * (0.52 + random() * 0.48));
    shape.lineTo(valleyX, base + height * (0.1 + random() * 0.2));
  }

  shape.lineTo(width / 2, base);
  shape.lineTo(width / 2, -24);
  shape.closePath();

  const mesh = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color: options.color, fog: false }),
  );
  mesh.position.z = options.z;
  return mesh;
}

function buildLake(scene: THREE.Scene) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  LAKE_ROWS.forEach((row, index) => {
    const v = 1 - index / (LAKE_ROWS.length - 1);
    positions.push(-row.half, -0.17, row.z, row.half, -0.17, row.z);
    uvs.push(0, v, 1, v);
  });

  for (let index = 0; index < LAKE_ROWS.length - 1; index += 1) {
    const a = index * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);

  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec3 far = vec3(0.98, 0.6, 0.38);
        vec3 near = vec3(0.07, 0.055, 0.13);
        float depth = smoothstep(0.04, 0.95, vUv.y);
        vec3 color = mix(far, near, depth);

        float ripples = sin(
          vUv.y * 54.0 +
          sin(vUv.x * 12.0 + uTime * 0.18) * 1.3 +
          uTime * 0.45
        );
        ripples = smoothstep(0.58, 1.0, ripples);
        color += vec3(1.0, 0.61, 0.34) * ripples * 0.2 * (1.0 - depth * 0.7);

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  const lake = new THREE.Mesh(geometry, material);
  lake.frustumCulled = false;
  scene.add(lake);
  return material;
}

function buildSky(scene: THREE.Scene, glowTexture: THREE.CanvasTexture) {
  const random = mulberry32(2026);

  const starPositions = new Float32Array(420 * 3);
  for (let index = 0; index < 420; index += 1) {
    starPositions[index * 3] = (random() * 2 - 1) * 95;
    starPositions[index * 3 + 1] = 12 + random() * 62;
    starPositions[index * 3 + 2] = -70 - random() * 95;
  }

  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(starPositions, 3),
  );
  const starMaterial = new THREE.PointsMaterial({
    color: 0xfff2d8,
    map: glowTexture,
    size: 0.72,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
  const stars = new THREE.Points(starGeometry, starMaterial);
  scene.add(stars);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(4.1, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xf8eedb, fog: false }),
  );
  moon.position.set(-28, 32, -112);
  scene.add(moon);

  const moonGlowMaterial = new THREE.SpriteMaterial({
    map: glowTexture,
    color: 0xffd2a2,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const moonGlow = new THREE.Sprite(moonGlowMaterial);
  moonGlow.position.copy(moon.position);
  moonGlow.scale.set(38, 38, 1);
  scene.add(moonGlow);

  const fireflyCount = 46;
  const fireflyBase = new Float32Array(fireflyCount * 3);
  const fireflyPositions = new Float32Array(fireflyCount * 3);
  const fireflyPhase = new Float32Array(fireflyCount);
  const fireflyRandom = mulberry32(411);

  for (let index = 0; index < fireflyCount; index += 1) {
    const x = (fireflyRandom() * 2 - 1) * 8;
    const y = 0.45 + fireflyRandom() * 3.4;
    const z = -9 + fireflyRandom() * 15;
    fireflyBase[index * 3] = x;
    fireflyBase[index * 3 + 1] = y;
    fireflyBase[index * 3 + 2] = z;
    fireflyPositions[index * 3] = x;
    fireflyPositions[index * 3 + 1] = y;
    fireflyPositions[index * 3 + 2] = z;
    fireflyPhase[index] = fireflyRandom() * Math.PI * 2;
  }

  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(fireflyPositions, 3),
  );
  const fireflyMaterial = new THREE.PointsMaterial({
    color: 0xffc98a,
    map: glowTexture,
    size: 0.24,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
  const fireflies = new THREE.Points(fireflyGeometry, fireflyMaterial);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  return {
    update(elapsed: number, pointer: { x: number; y: number }) {
      const attribute = fireflyGeometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;

      for (let index = 0; index < fireflyCount; index += 1) {
        const phase = fireflyPhase[index];
        attribute.setX(
          index,
          fireflyBase[index * 3] +
            Math.sin(elapsed * 0.23 + phase * 1.3) * 0.45,
        );
        attribute.setY(
          index,
          fireflyBase[index * 3 + 1] +
            Math.sin(elapsed * 0.52 + phase) * 0.38,
        );
      }
      attribute.needsUpdate = true;

      starMaterial.opacity = 0.8 + Math.sin(elapsed * 0.5) * 0.08;
      moonGlowMaterial.opacity = 0.46 + Math.sin(elapsed * 0.35) * 0.04;
      starMaterial.size = 0.72;
      moonGlow.position.x = moon.position.x + pointer.x * 0.15;
      moonGlow.position.y = moon.position.y + pointer.y * 0.1;
    },
  };
}

function generateTrees() {
  const trees: TreeSpec[] = [];
  const random = mulberry32(73);

  const featured: Array<[number, number, number]> = [
    [-5.4, 2.6, 1.45],
    [5.7, 2.0, 1.4],
    [-6.6, -2.4, 1.25],
    [7.2, -4.8, 1.3],
    [-7.6, -9.2, 1.25],
    [8.2, -12.6, 1.2],
  ];

  for (const [x, z, scale] of featured) {
    trees.push({
      x,
      z,
      scale,
      rotation: random() * Math.PI * 2,
      tone: random(),
    });
  }

  let attempts = 0;
  while (trees.length < 290 && attempts < 4200) {
    attempts += 1;
    const z = 12 - random() * 44;
    const x = (random() * 2 - 1) * 26;
    const shore = lakeHalfWidth(z);
    if (Math.abs(x) < shore + 0.45) continue;
    if (x > 3.6 && x < 7.2 && z > -13 && z < -7) continue;

    const scale = 0.55 + random() * 0.95 + (z > 3 ? 0.12 : 0);
    trees.push({
      x,
      z,
      scale,
      rotation: random() * Math.PI * 2,
      tone: random(),
    });
  }

  return trees;
}

function buildForest(scene: THREE.Scene) {
  const trees = generateTrees();
  const trunkGeometry = new THREE.CylinderGeometry(0.06, 0.1, 0.7, 5);
  const tierGeometries = [
    new THREE.ConeGeometry(0.62, 0.85, 6),
    new THREE.ConeGeometry(0.46, 0.75, 6),
    new THREE.ConeGeometry(0.3, 0.66, 6),
  ];
  const tierHeights = [1.0, 1.55, 2.05];
  const tierColors = [0x15272b, 0x1a2a2e, 0x233238];
  const leafMaterial = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    flatShading: true,
  });
  const trunkMaterial = new THREE.MeshLambertMaterial({
    color: 0x1a1218,
    flatShading: true,
  });

  const trunkMesh = new THREE.InstancedMesh(
    trunkGeometry,
    trunkMaterial,
    trees.length,
  );
  const tierMeshes = tierGeometries.map(
    (geometry) => new THREE.InstancedMesh(geometry, leafMaterial, trees.length),
  );
  const dummy = new THREE.Object3D();
  const leafColor = new THREE.Color();
  const plumColor = new THREE.Color(0x3d213c);

  trees.forEach((tree, index) => {
    const y = terrainHeight(tree.x, tree.z);

    dummy.position.set(tree.x, y + 0.35 * tree.scale, tree.z);
    dummy.rotation.set(0, tree.rotation, 0);
    dummy.scale.setScalar(tree.scale);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(index, dummy.matrix);

    tierMeshes.forEach((mesh, tier) => {
      dummy.position.set(
        tree.x,
        y + tierHeights[tier] * tree.scale,
        tree.z,
      );
      dummy.rotation.set(0, tree.rotation, 0);
      dummy.scale.setScalar(tree.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);

      leafColor
        .setHex(tierColors[tier])
        .lerp(plumColor, tree.tone * 0.3);
      mesh.setColorAt(index, leafColor);
    });
  });

  trunkMesh.instanceMatrix.needsUpdate = true;
  scene.add(trunkMesh);

  tierMeshes.forEach((mesh) => {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
  });
}

function buildTower(scene: THREE.Scene) {
  const tower = createWatchtower(1.5);
  const y = terrainHeight(TOWER_POSITION.x, TOWER_POSITION.z);
  tower.position.set(TOWER_POSITION.x, y + 0.05, TOWER_POSITION.z);
  tower.rotation.y = -0.5;
  scene.add(tower);

  const light = new THREE.PointLight(0xffb160, 7, 20, 2);
  light.position.set(
    TOWER_POSITION.x - 0.6,
    y + 5.2,
    TOWER_POSITION.z + 1.2,
  );
  scene.add(light);

  return { group: tower, light };
}

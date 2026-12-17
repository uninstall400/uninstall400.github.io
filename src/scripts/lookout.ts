import * as THREE from "three";
import { createGlowTexture, createPine, createWatchtower } from "./models";

export function mountLookout(canvas: HTMLCanvasElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const container = canvas.closest<HTMLElement>("[data-lookout]");
  if (!container) return;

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
  scene.fog = new THREE.Fog(0x1b112a, 16, 40);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);
  camera.position.set(6.2, 4.5, 9.8);
  camera.lookAt(0, 3.1, 0);

  scene.add(new THREE.HemisphereLight(0xffb27f, 0x171024, 1.35));

  const keyLight = new THREE.DirectionalLight(0xffa56b, 2);
  keyLight.position.set(6, 9, 6);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x8da9ff, 0.75);
  rimLight.position.set(-6, 4, -7);
  scene.add(rimLight);

  const island = new THREE.Group();
  scene.add(island);

  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(3.1, 2.35, 0.7, 7),
    new THREE.MeshLambertMaterial({ color: 0x2d1b35, flatShading: true }),
  );
  top.position.y = -0.36;
  island.add(top);

  const underside = new THREE.Mesh(
    new THREE.ConeGeometry(2.35, 3.1, 7),
    new THREE.MeshLambertMaterial({ color: 0x1b1128, flatShading: true }),
  );
  underside.position.y = -2.25;
  underside.rotation.z = Math.PI;
  island.add(underside);

  const tower = createWatchtower(1.16);
  tower.position.set(0.15, 0.02, 0.1);
  tower.rotation.y = -0.35;
  island.add(tower);

  const towerLight = new THREE.PointLight(0xffb160, 8, 18, 2);
  towerLight.position.set(0.3, 4.6, 1.1);
  island.add(towerLight);

  const pines: Array<[number, number, number, number]> = [
    [-1.85, 0.6, 0.8, 2.1],
    [1.7, -0.7, 0.9, 1.8],
    [-0.9, -1.7, 0.7, 1.6],
    [1.9, 1.4, 0.7, 1.35],
    [-2.2, -0.6, 0.55, 1.25],
    [0.9, 2.1, 0.6, 1.15],
  ];

  for (const [x, z, y, height] of pines) {
    const pine = createPine(height, 0x192a2e);
    pine.position.set(x, y, z);
    pine.rotation.y = x * 1.7;
    island.add(pine);
  }

  const rockMaterial = new THREE.MeshLambertMaterial({
    color: 0x23172e,
    flatShading: true,
  });
  const rocks: Array<[number, number, number, number]> = [
    [-1.2, 1.9, 0.45, 0.42],
    [2.2, 0.3, 0.32, 0.3],
    [0.3, -2.2, 0.36, 0.34],
    [-2.4, -1.1, 0.28, 0.26],
  ];
  for (const [x, z, y, scale] of rocks) {
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.85, 0),
      rockMaterial,
    );
    rock.position.set(x, y, z);
    rock.scale.setScalar(scale);
    rock.rotation.set(x, z, x + z);
    island.add(rock);
  }

  const floatingRock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.42, 0),
    new THREE.MeshLambertMaterial({ color: 0x22172f, flatShading: true }),
  );
  floatingRock.position.set(3.9, 5.2, -1.4);
  floatingRock.scale.set(1.1, 0.8, 0.9);
  scene.add(floatingRock);

  const glowTexture = createGlowTexture();
  const fireflyCount = 28;
  const fireflyBase = new Float32Array(fireflyCount * 3);
  const fireflyPositions = new Float32Array(fireflyCount * 3);
  const fireflyPhase = new Float32Array(fireflyCount);

  for (let index = 0; index < fireflyCount; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 2.6 + Math.random() * 3.6;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = 0.6 + Math.random() * 6;
    fireflyBase[index * 3] = x;
    fireflyBase[index * 3 + 1] = y;
    fireflyBase[index * 3 + 2] = z;
    fireflyPositions[index * 3] = x;
    fireflyPositions[index * 3 + 1] = y;
    fireflyPositions[index * 3 + 2] = z;
    fireflyPhase[index] = Math.random() * Math.PI * 2;
  }

  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(fireflyPositions, 3),
  );
  const fireflyMaterial = new THREE.PointsMaterial({
    color: 0xffc88a,
    map: glowTexture,
    size: 0.2,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
  const fireflies = new THREE.Points(fireflyGeometry, fireflyMaterial);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  let pointerX = 0;
  let pointerY = 0;
  let targetX = 0;
  let targetY = 0;

  canvas.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType === "touch") return;
      const rect = canvas.getBoundingClientRect();
      targetX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      targetY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    },
    { passive: true },
  );

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, width < 520 ? 1.35 : 1.65),
    );
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  resize();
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

    pointerX += (targetX - pointerX) * Math.min(1, delta * 3);
    pointerY += (targetY - pointerY) * Math.min(1, delta * 3);

    island.rotation.y = elapsed * 0.11 + pointerX * 0.18;
    island.position.y = Math.sin(elapsed * 0.55) * 0.12;
    floatingRock.position.y = 5.2 + Math.sin(elapsed * 0.8 + 1.4) * 0.22;
    floatingRock.rotation.y = elapsed * 0.22;
    towerLight.intensity = 7.5 + Math.sin(elapsed * 1.9) * 1.5;

    camera.position.x = 6.2 + pointerX * 0.8;
    camera.position.y = 4.5 + pointerY * 0.35;
    camera.lookAt(0, 3.05, 0);

    const attribute = fireflyGeometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    for (let index = 0; index < fireflyCount; index += 1) {
      const phase = fireflyPhase[index];
      attribute.setY(
        index,
        fireflyBase[index * 3 + 1] +
          Math.sin(elapsed * 0.5 + phase) * 0.36,
      );
      attribute.setX(
        index,
        fireflyBase[index * 3] +
          Math.sin(elapsed * 0.21 + phase * 1.2) * 0.35,
      );
    }
    attribute.needsUpdate = true;

    renderer.render(scene, camera);

    if (!started) {
      started = true;
      container.classList.add("has-lookout");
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
    { rootMargin: "120px 0px" },
  );

  observer.observe(container);
  start();
}

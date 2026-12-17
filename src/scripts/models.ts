import * as THREE from "three";

const timber = new THREE.MeshLambertMaterial({
  color: 0x2a171f,
  flatShading: true,
});
const timberLight = new THREE.MeshLambertMaterial({
  color: 0x3e2328,
  flatShading: true,
});
const roof = new THREE.MeshLambertMaterial({
  color: 0x6f2d2b,
  flatShading: true,
});
const windowGlow = new THREE.MeshBasicMaterial({ color: 0xffd08a });
const windowTrim = new THREE.MeshBasicMaterial({ color: 0x1a1018 });
const lamp = new THREE.MeshBasicMaterial({ color: 0xffc477 });

function addBox(
  parent: THREE.Group,
  material: THREE.Material,
  size: [number, number, number],
  position: [number, number, number],
  rotation?: [number, number, number],
) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size[0], size[1], size[2]),
    material,
  );
  mesh.position.set(position[0], position[1], position[2]);
  if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  parent.add(mesh);
  return mesh;
}

function addWindow(
  parent: THREE.Group,
  width: number,
  height: number,
  position: [number, number, number],
  rotationY = 0,
) {
  const frame = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    windowGlow,
  );
  frame.position.set(position[0], position[1], position[2]);
  frame.rotation.y = rotationY;
  parent.add(frame);

  const barWidth = 0.03;
  const vertical = new THREE.Mesh(
    new THREE.PlaneGeometry(barWidth, height),
    windowTrim,
  );
  vertical.position.set(
    position[0] + Math.sin(rotationY) * 0.002,
    position[1],
    position[2] + Math.cos(rotationY) * 0.002,
  );
  vertical.rotation.y = rotationY;
  parent.add(vertical);

  const horizontal = new THREE.Mesh(
    new THREE.PlaneGeometry(width, barWidth),
    windowTrim,
  );
  horizontal.position.set(
    position[0] + Math.sin(rotationY) * 0.002,
    position[1],
    position[2] + Math.cos(rotationY) * 0.002,
  );
  horizontal.rotation.y = rotationY;
  parent.add(horizontal);
}

export function createWatchtower(scale = 1) {
  const tower = new THREE.Group();
  tower.name = "watchtower";

  for (const x of [-0.78, 0.78]) {
    for (const z of [-0.78, 0.78]) {
      addBox(tower, timber, [0.14, 3.2, 0.14], [x, 1.6, z]);
    }
  }

  const braceLength = 2.9;
  const braceAngle = 0.55;
  for (const z of [-0.8, 0.8]) {
    addBox(
      tower,
      timber,
      [0.055, braceLength, 0.055],
      [0, 1.5, z],
      [0, 0, braceAngle],
    );
    addBox(
      tower,
      timber,
      [0.055, braceLength, 0.055],
      [0, 1.5, z],
      [0, 0, -braceAngle],
    );
  }
  for (const x of [-0.8, 0.8]) {
    addBox(
      tower,
      timber,
      [0.055, braceLength, 0.055],
      [x, 1.5, 0],
      [braceAngle, 0, 0],
    );
    addBox(
      tower,
      timber,
      [0.055, braceLength, 0.055],
      [x, 1.5, 0],
      [-braceAngle, 0, 0],
    );
  }

  addBox(tower, timberLight, [2.3, 0.14, 2.3], [0, 3.1, 0]);
  addBox(tower, timberLight, [1.85, 1.15, 1.85], [0, 3.76, 0]);

  addWindow(tower, 0.86, 0.46, [0, 3.86, 0.932], 0);
  addWindow(tower, 0.6, 0.42, [0.932, 3.82, 0], Math.PI / 2);
  addWindow(tower, 0.6, 0.42, [-0.932, 3.82, 0], -Math.PI / 2);

  const roofMesh = new THREE.Mesh(new THREE.ConeGeometry(1.7, 1.05, 4), roof);
  roofMesh.position.y = 4.86;
  roofMesh.rotation.y = Math.PI / 4;
  tower.add(roofMesh);

  for (const x of [-1.06, -0.5, 0.5, 1.06]) {
    for (const z of [-1.06, 1.06]) {
      addBox(tower, timber, [0.05, 0.78, 0.05], [x, 3.56, z]);
    }
  }
  for (const z of [-1.06, 0, 1.06]) {
    for (const x of [-1.06, 1.06]) {
      addBox(tower, timber, [0.05, 0.78, 0.05], [x, 3.56, z]);
    }
  }
  for (const x of [-1.06, 1.06]) {
    addBox(tower, timber, [0.05, 0.06, 2.16], [x, 3.94, 0]);
  }
  for (const z of [-1.06, 1.06]) {
    addBox(tower, timber, [2.16, 0.06, 0.05], [0, 3.94, z]);
  }

  for (const x of [-0.18, 0.18]) {
    addBox(tower, timber, [0.045, 2.95, 0.045], [x, 1.56, 1.14]);
  }
  for (let index = 0; index < 7; index += 1) {
    addBox(tower, timber, [0.42, 0.045, 0.045], [0, 0.38 + index * 0.4, 1.14]);
  }

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.024, 0.95, 5),
    timber,
  );
  antenna.position.y = 5.78;
  tower.add(antenna);

  const antennaLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 8, 6),
    lamp,
  );
  antennaLight.position.y = 6.28;
  tower.add(antennaLight);

  addBox(tower, timber, [2.1, 0.16, 2.1], [0, 0.02, 0]);

  tower.scale.setScalar(scale);
  return tower;
}

export function createPine(height = 2.2, color = 0x18272a) {
  const group = new THREE.Group();
  const trunkMaterial = new THREE.MeshLambertMaterial({
    color: 0x1b1218,
    flatShading: true,
  });
  const leafMaterial = new THREE.MeshLambertMaterial({
    color,
    flatShading: true,
  });

  const trunkHeight = height * 0.28;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(
      height * 0.032,
      height * 0.05,
      trunkHeight,
      5,
    ),
    trunkMaterial,
  );
  trunk.position.y = trunkHeight / 2;
  group.add(trunk);

  for (let tier = 0; tier < 3; tier += 1) {
    const ratio = tier / 2;
    const radius = height * 0.29 * (1 - ratio * 0.56);
    const coneHeight = height * 0.44 * (1 - ratio * 0.16);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(radius, coneHeight, 6),
      leafMaterial,
    );
    cone.position.y = trunkHeight + coneHeight / 2 + tier * height * 0.22;
    group.add(cone);
  }

  return group;
}

export function createGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");

  if (context) {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.22, "rgba(255,255,255,0.82)");
    gradient.addColorStop(0.55, "rgba(255,255,255,0.22)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

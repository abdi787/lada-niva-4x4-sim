import * as THREE from 'three';

export const ARENA_SIZE = 400;           // 400m x 400m playable interior
export const ARENA_HALF = ARENA_SIZE / 2; // 200m
export const WALL_HEIGHT = 3.0;          // 3m tall perimeter walls
export const WALL_THICKNESS = 1.2;

/**
 * Generates a seamlessly tiling 1024x1024 concrete slab texture representing a 20m x 20m patch
 * (4x4 slabs of 5m x 5m each) repeated 20x20 across the 400m x 400m arena for razor-sharp detail everywhere!
 */
function createTiledConcreteTextures() {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');

  ctx.fillStyle = '#8b8d8a';
  ctx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, size, size);

  // 4 x 4 slabs per 20m tile -> exact 5m x 5m concrete slabs!
  const slabs = 4;
  const slabPx = size / slabs;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let gx = 0; gx < slabs; gx++) {
    for (let gz = 0; gz < slabs; gz++) {
      const v = Math.floor(134 + (rand() - 0.5) * 14);
      ctx.fillStyle = `rgb(${v + 1},${v},${v - 2})`;
      ctx.fillRect(gx * slabPx, gz * slabPx, slabPx, slabPx);

      const rv = Math.floor(196 + (rand() - 0.5) * 24);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(gx * slabPx, gz * slabPx, slabPx, slabPx);
    }
  }

  // Fine mineral concrete grain
  for (let i = 0; i < 32000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.0 + rand() * 2.2;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(40,42,40,0.08)' : 'rgba(222,224,218,0.08)';
    ctx.fillRect(x, y, r, r);
  }

  // Seamless soft concrete weathering patches (wrapped across tile borders!)
  for (let i = 0; i < 24; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 28 + rand() * 85;
    const alpha = 0.04 + rand() * 0.07;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px + rad < 0 || px - rad > size || py + rad < 0 || py - rad > size) continue;
        const grad = ctx.createRadialGradient(px, py, 4, px, py, rad);
        grad.addColorStop(0, `rgba(55,58,54,${alpha})`);
        grad.addColorStop(1, 'rgba(55,58,54,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Crisp concrete tar expansion joints every 5m
  ctx.strokeStyle = 'rgba(42,44,42,0.68)';
  ctx.lineWidth = 3.0;
  rctx.strokeStyle = 'rgba(242,242,242,0.9)';
  rctx.lineWidth = 3.5;
  for (let i = 0; i <= slabs; i++) {
    const p = i * slabPx;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    rctx.beginPath(); rctx.moveTo(p, 0); rctx.lineTo(p, size); rctx.stroke();
    rctx.beginPath(); rctx.moveTo(0, p); rctx.lineTo(size, p); rctx.stroke();
  }

  const repeatCount = ARENA_SIZE / 20; // 20 x 20 repeats across 400m x 400m
  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.repeat.set(repeatCount, repeatCount);
  albedoTex.anisotropy = 16;

  const roughTex = new THREE.CanvasTexture(roughCanvas);
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.wrapT = THREE.RepeatWrapping;
  roughTex.repeat.set(repeatCount, repeatCount);
  roughTex.anisotropy = 8;

  return { albedoTex, roughTex };
}

/**
 * Generates crisp painted proving-ground lane markings (parking bay, high-speed 300m strip,
 * handling circle, perimeter caution border & Cyrillic stencils) as a lightweight transparent decal plane.
 */
function createMarkingsOverlay() {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const pxPerM = size / ARENA_SIZE;
  const toX = (wx) => size / 2 + wx * pxPerM;
  const toY = (wz) => size / 2 + wz * pxPerM; // Plane rotated -PI/2 around X maps canvas +Y to world +Z!

  // 1. Perimeter yellow safety caution line 4m inside the 400m x 400m walls
  const margin = 4.0 * pxPerM;
  ctx.strokeStyle = 'rgba(226, 172, 36, 0.85)';
  ctx.lineWidth = 5;
  ctx.setLineDash([18, 12]);
  ctx.strokeRect(margin, margin, size - margin * 2, size - margin * 2);
  ctx.setLineDash([]);

  // 2. Outer sweeping high-speed handling oval track (R = 145m rounded square)
  ctx.strokeStyle = 'rgba(242, 242, 238, 0.32)';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 14]);
  const rTrack = 150 * pxPerM;
  ctx.beginPath();
  ctx.arc(toX(0), toY(0), rTrack, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 3. Central 300m High-Speed Acceleration & Braking Runway (Z from -120m to +180m)
  const laneHalfW = 4.8 * pxPerM;
  ctx.strokeStyle = 'rgba(242, 242, 238, 0.65)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(toX(-4.8), toY(-120)); ctx.lineTo(toX(-4.8), toY(180));
  ctx.moveTo(toX(+4.8), toY(-120)); ctx.lineTo(toX(+4.8), toY(180));
  ctx.stroke();

  // Dashed runway centerline
  ctx.strokeStyle = 'rgba(242, 242, 238, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([14, 16]);
  ctx.beginPath();
  ctx.moveTo(toX(0), toY(6)); ctx.lineTo(toX(0), toY(180));
  ctx.stroke();
  ctx.setLineDash([]);

  // Distance tick markers along acceleration strip (50m, 100m, 150m)
  ctx.fillStyle = 'rgba(242, 242, 238, 0.72)';
  ctx.font = 'bold 16px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  for (const distM of [50, 100, 150]) {
    const py = toY(distM);
    ctx.strokeStyle = 'rgba(226, 172, 36, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(toX(-4.8), py); ctx.lineTo(toX(+4.8), py);
    ctx.stroke();
    ctx.fillText(`${distM} М`, toX(0), py - 8);
  }

  // 4. Niva Start Parking Bay around (0, 0) + R = 24m Drift / Turning Circle
  const bayW = 3.0 * pxPerM;
  const bayL = 5.4 * pxPerM;
  ctx.strokeStyle = 'rgba(245, 245, 240, 0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(toX(0) - bayW / 2, toY(0) - bayL / 2, bayW, bayL);

  ctx.strokeStyle = 'rgba(242, 242, 238, 0.35)';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 12]);
  ctx.beginPath();
  ctx.arc(toX(-48), toY(0), 26 * pxPerM, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Cyrillic Proving Ground Stencils
  ctx.fillStyle = 'rgba(242, 242, 238, 0.75)';
  ctx.font = 'bold 17px "IBM Plex Mono", monospace';
  ctx.fillText('ПОЛИГОН ВАЗ · 400×400 М', toX(0), toY(-10));
  ctx.fillStyle = 'rgba(232, 180, 48, 0.78)';
  ctx.fillText('КРУГ ТЕСТА · R=26 М', toX(-48), toY(-29));

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.008;
  return mesh;
}

/**
 * Generates procedural 1024x512 industrial precast concrete wall texture (3m tall, repeats every 10m)
 * with panel seams, subtle weathering, and yellow/black safety hazard skirting at the bottom.
 */
function createWallTexture() {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#a6a8a3');
  bg.addColorStop(0.7, '#959792');
  bg.addColorStop(0.88, '#7e807b');
  bg.addColorStop(1, '#686a65');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 16000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(30,32,30,0.06)' : 'rgba(235,235,230,0.06)';
    ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 6);
  }

  ctx.strokeStyle = 'rgba(48,50,48,0.65)';
  ctx.lineWidth = 4;
  for (let i = 0; i <= 4; i++) {
    const x = (i / 4) * w;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(55,58,56,0.55)';
  for (let p = 0; p < 4; p++) {
    const x0 = (p + 0.25) * (w / 4);
    const x1 = (p + 0.75) * (w / 4);
    for (const y of [h * 0.28, h * 0.62]) {
      ctx.beginPath(); ctx.arc(x0, y, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x1, y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  const stripeH = Math.round(h * (0.36 / WALL_HEIGHT));
  const stripeY = h - stripeH;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, stripeY, w, stripeH);
  ctx.clip();
  ctx.fillStyle = '#d9a426';
  ctx.fillRect(0, stripeY, w, stripeH);
  ctx.fillStyle = '#1e2022';
  for (let x = -stripeH; x < w + stripeH; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, stripeY + stripeH);
    ctx.lineTo(x + 32, stripeY + stripeH);
    ctx.lineTo(x + 32 + stripeH, stripeY);
    ctx.lineTo(x + stripeH, stripeY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = '#252729';
  ctx.fillRect(0, stripeY - 4, w, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(ARENA_SIZE / 10, 1);
  tex.anisotropy = 16;
  return tex;
}

/**
 * Generates a bright sunlit sky dome & PMREM cubemap for realistic car paint & chrome reflections.
 */
function setupSkyAndEnvironment(scene, renderer) {
  const skyGeo = new THREE.SphereGeometry(850, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x4a7ab5) },
      horizonColor: { value: new THREE.Color(0xdbe6ef) },
      groundColor: { value: new THREE.Color(0x7c807c) },
      sunDir: { value: new THREE.Vector3(0.55, 0.58, 0.60).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 d = normalize(vWorldPos);
        float h = d.y;
        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.52);
          col = mix(horizonColor, topColor, t);
          float sunAmt = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.92, 0.76) * pow(sunAmt, 16.0) * 0.30;
          col += vec3(1.0, 0.97, 0.88) * smoothstep(0.9992, 0.99985, sunAmt) * 1.4;
        } else {
          col = mix(horizonColor, groundColor, clamp(-h * 3.0, 0.0, 1.0));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(skyGeo.clone(), skyMat));
  const bounceLight = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff8eb, side: THREE.DoubleSide })
  );
  bounceLight.position.set(30, 18, 25);
  bounceLight.lookAt(0, 0, 0);
  envScene.add(bounceLight);

  const envRT = pmrem.fromScene(envScene, 0.035);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();
}

/**
 * Builds the massive 400m x 400m flat concrete proving ground with 3m perimeter walls,
 * follow-camera dynamic sun shadows (crisp everywhere across all 400m!), speed bumps, and physics cones.
 */
export function buildProvingGround(scene, renderer, world, RAPIER) {
  setupSkyAndEnvironment(scene, renderer);
  scene.fog = new THREE.FogExp2(0xd8e2ea, 0.0014);

  // Sun directional light with dynamic car-tracking shadow frustum (crisp shadows everywhere in 400x400m!)
  const sunOffset = new THREE.Vector3(28, 36, 26);
  const sun = new THREE.DirectionalLight(0xfff5e4, 2.45);
  sun.position.copy(sunOffset);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 115;
  const sBound = 26;
  sun.shadow.camera.left = -sBound;
  sun.shadow.camera.right = sBound;
  sun.shadow.camera.top = sBound;
  sun.shadow.camera.bottom = -sBound;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6c6e68, 0.72);
  scene.add(hemi);

  // 1. Flat 400m x 400m High-Detail Tiled Concrete Floor (Y = 0)
  const { albedoTex, roughTex } = createTiledConcreteTextures();
  const floorGeo = new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE);
  const floorMat = new THREE.MeshStandardMaterial({
    map: albedoTex,
    roughnessMap: roughTex,
    bumpMap: roughTex,
    bumpScale: 0.015,
    roughness: 0.92,
    metalness: 0.02,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  floorMesh.name = 'ProvingGround_Floor';
  scene.add(floorMesh);

  // Painted runway, parking bay, drift circle & perimeter markings decal overlay
  scene.add(createMarkingsOverlay());

  // Solid Rapier static floor slab covering full 400m x 400m
  const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  const floorCol = RAPIER.ColliderDesc.cuboid(ARENA_HALF + 4, 0.5, ARENA_HALF + 4)
    .setFriction(1.15)
    .setRestitution(0.05);
  world.createCollider(floorCol, floorBody);

  // 2. Four 3m-Tall Perimeter Concrete Walls enclosing EXACTLY 400m x 400m playable interior
  const wallTex = createWallTexture();
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.88,
    metalness: 0.04,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    color: 0x606360,
    roughness: 0.78,
    metalness: 0.08,
  });

  const wallSpecs = [
    { pos: [0, WALL_HEIGHT / 2, ARENA_HALF + WALL_THICKNESS / 2], size: [ARENA_SIZE + WALL_THICKNESS * 2, WALL_HEIGHT, WALL_THICKNESS] },
    { pos: [0, WALL_HEIGHT / 2, -ARENA_HALF - WALL_THICKNESS / 2], size: [ARENA_SIZE + WALL_THICKNESS * 2, WALL_HEIGHT, WALL_THICKNESS] },
    { pos: [ARENA_HALF + WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0], size: [WALL_THICKNESS, WALL_HEIGHT, ARENA_SIZE] },
    { pos: [-ARENA_HALF - WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0], size: [WALL_THICKNESS, WALL_HEIGHT, ARENA_SIZE] },
  ];

  const wallMeshes = [];
  for (const ws of wallSpecs) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(ws.size[0], ws.size[1], ws.size[2]), wallMat);
    mesh.position.set(ws.pos[0], ws.pos[1], ws.pos[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    wallMeshes.push(mesh);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(ws.size[0] + 0.1, 0.12, ws.size[2] + 0.1),
      copingMat
    );
    cap.position.set(ws.pos[0], WALL_HEIGHT + 0.06, ws.pos[2]);
    cap.castShadow = true;
    cap.receiveShadow = true;
    scene.add(cap);

    const wb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(ws.pos[0], ws.pos[1], ws.pos[2])
    );
    const wc = RAPIER.ColliderDesc.cuboid(ws.size[0] / 2, ws.size[1] / 2, ws.size[2] / 2)
      .setFriction(0.6)
      .setRestitution(0.18);
    world.createCollider(wc, wb);
  }

  // Corner steel reinforcement pilasters
  const pilasterMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.6, metalness: 0.5 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.65, WALL_HEIGHT + 0.15, 0.65), pilasterMat);
      p.position.set(sx * (ARENA_HALF - 0.15), (WALL_HEIGHT + 0.15) / 2, sz * (ARENA_HALF - 0.15));
      p.castShadow = true;
      p.receiveShadow = true;
      scene.add(p);
    }
  }

  // 3. Suspension Test Speed-Bump Lane off to the left side (X = -15, Z = 12..30)
  const bumpMat = new THREE.MeshStandardMaterial({ color: 0x242628, roughness: 0.78 });
  const bumpStripeMat = new THREE.MeshStandardMaterial({ color: 0xe5aa1d, roughness: 0.55 });
  for (const zBump of [12, 18, 24, 30]) {
    const sb = { x: -15.0, z: zBump };
    const bw = 5.6;
    const bh = 0.085;
    const bl = 0.92;
    const bumpGeo = new THREE.CylinderGeometry(bh, bh, bw, 14, 1, false, 0, Math.PI);
    bumpGeo.rotateZ(Math.PI / 2);
    bumpGeo.scale(1, 1, bl / (bh * 2));
    const bumpMesh = new THREE.Mesh(bumpGeo, bumpMat);
    bumpMesh.position.set(sb.x, 0.002, sb.z);
    bumpMesh.castShadow = true;
    bumpMesh.receiveShadow = true;
    scene.add(bumpMesh);

    for (let k = -2; k <= 2; k++) {
      const sGeo = new THREE.CylinderGeometry(bh + 0.002, bh + 0.002, 0.42, 12, 1, false, 0, Math.PI);
      sGeo.rotateZ(Math.PI / 2);
      sGeo.scale(1, 1, (bl * 0.94) / (bh * 2));
      const stripe = new THREE.Mesh(sGeo, bumpStripeMat);
      stripe.position.set(sb.x + k * 1.0, 0.003, sb.z);
      scene.add(stripe);
    }

    const pts = new Float32Array([
      -bw / 2, 0, -bl / 2,    bw / 2, 0, -bl / 2,
      -bw / 2, 0,  bl / 2,    bw / 2, 0,  bl / 2,
      -bw / 2, bh, -bl * 0.16, bw / 2, bh, -bl * 0.16,
      -bw / 2, bh,  bl * 0.16, bw / 2, bh,  bl * 0.16,
    ]);
    const bb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(sb.x, 0, sb.z));
    const bc = RAPIER.ColliderDesc.convexHull(pts).setFriction(1.0);
    world.createCollider(bc, bb);
  }

  // 4. Twelve Knockable Rapier3D Physics Slalom & Handling Cones!
  const dynamicProps = [];
  const conePositions = [
    [14.0, -5], [14.0, 7], [14.0, 19], [14.0, 31], [14.0, 43], [14.0, 55], [14.0, 67], [14.0, 79],
    [-18.2, 12], [-11.8, 12], [-18.2, 30], [-11.8, 30],
  ];
  const coneOrange = new THREE.MeshStandardMaterial({ color: 0xe85318, roughness: 0.45 });
  const coneWhite = new THREE.MeshStandardMaterial({ color: 0xf4f5f2, roughness: 0.35 });
  const coneBaseMat = new THREE.MeshStandardMaterial({ color: 0x1d1f21, roughness: 0.8 });

  for (const [cx, cz] of conePositions) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.045, 0.36), coneBaseMat);
    base.position.y = -0.28;
    base.castShadow = true;
    group.add(base);

    const bodyCone = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.56, 14), coneOrange);
    bodyCone.position.y = 0.02;
    bodyCone.castShadow = true;
    group.add(bodyCone);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.098, 0.12, 14), coneWhite);
    band.position.y = 0.08;
    group.add(band);

    group.position.set(cx, 0.31, cz);
    scene.add(group);

    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(cx, 0.31, cz)
        .setLinearDamping(0.8)
        .setAngularDamping(1.2)
    );
    const col = RAPIER.ColliderDesc.cylinder(0.28, 0.15)
      .setMass(2.2)
      .setFriction(0.75)
      .setRestitution(0.25);
    world.createCollider(col, rb);
    dynamicProps.push({ mesh: group, body: rb });
  }

  return {
    floorMesh,
    wallMeshes,
    dynamicProps,
    /** Keep the 2048x2048 shadow frustum snapped cleanly around the active vehicle anywhere in 400x400m! */
    updateShadowTarget(focusPos) {
      // Snap to 0.5m increments to prevent shadow-edge shimmering
      const sx = Math.round(focusPos.x * 2) * 0.5;
      const sz = Math.round(focusPos.z * 2) * 0.5;
      sun.target.position.set(sx, 0, sz);
      sun.position.set(sx + sunOffset.x, sunOffset.y, sz + sunOffset.z);
    },
    syncDynamicProps() {
      for (const p of dynamicProps) {
        const t = p.body.translation();
        const r = p.body.rotation();
        p.mesh.position.set(t.x, t.y, t.z);
        p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      }
    },
  };
}

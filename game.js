import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { SSAOPass } from "three/addons/postprocessing/SSAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { clone as cloneSkinnedModel } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const CHARACTER_HEIGHT = 1.55;
  const WORLD_LIMIT = 780;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9eb7bd);
  scene.fog = new THREE.FogExp2(0x9eb7bd, 0.0026);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x497893) },
        horizonColor: { value: new THREE.Color(0xe6aa70) },
        bottomColor: { value: new THREE.Color(0xb4c2bd) },
        time: { value: 0 },
      },
      vertexShader:
        "varying vec3 vWorldPosition; void main(){ vec4 worldPosition = modelMatrix * vec4(position, 1.0); vWorldPosition = worldPosition.xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor; uniform float time; varying vec3 vWorldPosition; float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); } float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y); } float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<4;i++){ v+=noise(p)*a; p=p*2.03+vec2(13.4,7.2); a*=0.5; } return v; } void main(){ vec3 direction=normalize(vWorldPosition); float h=direction.y; vec3 color=mix(horizonColor,topColor,smoothstep(0.05,0.75,h)); color=mix(bottomColor,color,smoothstep(-0.15,0.12,h)); vec2 cloudUV=direction.xz*18.0+vec2(time*0.006,time*0.002); float clouds=smoothstep(0.59,0.76,fbm(cloudUV)); float cloudMask=clouds*smoothstep(0.04,0.42,h)*(1.0-smoothstep(0.72,0.94,h)); color=mix(color,vec3(0.78,0.81,0.80),cloudMask*0.42); gl_FragColor=vec4(color,1.0); }",
    }),
  );
  scene.add(sky);
  const camera = new THREE.PerspectiveCamera(
    62,
    innerWidth / innerHeight,
    0.1,
    900,
  );
  const isTouchDevice =
    matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
  let quality = 0;
  const rendererInitStarted = performance.now();
  const renderer = new THREE.WebGLRenderer({
    canvas: $("game"),
    antialias: !isTouchDevice,
    powerPreference: "high-performance",
  });
  const rendererInitMs = Math.round(performance.now() - rendererInitStarted);
  console.info("[Character load] renderer-initialized", {
    elapsedMs: rendererInitMs,
    renderer: renderer.getContext().getParameter(renderer.getContext().RENDERER),
  });
  let webglContextLost = false;
  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    webglContextLost = true;
    console.error("[Graphics] WebGL context lost.");
  });
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    webglContextLost = false;
    console.warn("[Graphics] WebGL context restored.");
  });
  renderer.setPixelRatio(1);
  renderer.setSize(Math.min(innerWidth, 1280), Math.min(innerHeight, 720), false);
  renderer.shadowMap.enabled = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.autoUpdate = false;

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const aoPass = new SSAOPass(
    scene,
    camera,
    Math.min(innerWidth, 1280),
    Math.min(innerHeight, 720),
  );
  aoPass.kernelRadius = 5;
  aoPass.minDistance = 0.003;
  aoPass.maxDistance = 0.07;
  aoPass.enabled = false;
  composer.addPass(aoPass);
  function resizeOcclusionPass() {
    const ratio = renderer.getPixelRatio() * 0.55;
    aoPass.setSize(
      Math.max(1, Math.floor(Math.min(innerWidth, 1280) * ratio)),
      Math.max(1, Math.floor(Math.min(innerHeight, 720) * ratio)),
    );
  }
  resizeOcclusionPass();
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(Math.min(innerWidth, 1280), Math.min(innerHeight, 720)),
    0.12,
    0.42,
    0.82,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const environmentCanvas = document.createElement("canvas");
  environmentCanvas.width = 1024;
  environmentCanvas.height = 512;
  const environmentContext = environmentCanvas.getContext("2d");
  const environmentGradient = environmentContext.createLinearGradient(0, 0, 0, 512);
  environmentGradient.addColorStop(0, "#263a49");
  environmentGradient.addColorStop(0.35, "#778891");
  environmentGradient.addColorStop(0.56, "#d0a77f");
  environmentGradient.addColorStop(0.7, "#6c6d68");
  environmentGradient.addColorStop(1, "#222827");
  environmentContext.fillStyle = environmentGradient;
  environmentContext.fillRect(0, 0, 1024, 512);
  const environmentSun = environmentContext.createRadialGradient(736, 236, 5, 736, 236, 92);
  environmentSun.addColorStop(0, "rgba(255,229,190,0.9)");
  environmentSun.addColorStop(0.18, "rgba(241,187,134,0.45)");
  environmentSun.addColorStop(1, "rgba(241,187,134,0)");
  environmentContext.fillStyle = environmentSun;
  environmentContext.fillRect(640, 140, 192, 192);
  for (let i = 0; i < 34; i++) {
    const x = (i * 157 + 41) % 1024;
    const y = 105 + (i * 47) % 110;
    environmentContext.fillStyle = `rgba(224,225,219,${0.025 + (i % 5) * 0.008})`;
    environmentContext.beginPath();
    environmentContext.ellipse(x, y, 30 + (i % 7) * 9, 3 + (i % 4), 0, 0, Math.PI * 2);
    environmentContext.fill();
  }
  const environmentTexture = new THREE.CanvasTexture(environmentCanvas);
  environmentTexture.mapping = THREE.EquirectangularReflectionMapping;
  environmentTexture.colorSpace = THREE.SRGBColorSpace;
  scene.environment = pmremGenerator.fromEquirectangular(environmentTexture).texture;
  scene.environmentIntensity = 0.56;
  environmentTexture.dispose();
  pmremGenerator.dispose();

  const mat = (color, roughness = 0.86, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  function makeSurfaceTexture(base, fleck, size = 128) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    const seeded = (n) => {
      n = (n * 1664525 + 1013904223) >>> 0;
      return n / 4294967296;
    };
    for (let i = 0; i < 1700; i++) {
      const n = seeded(i + size);
      ctx.globalAlpha = 0.08 + seeded(i * 7) * 0.16;
      ctx.fillStyle = fleck;
      const p = 1 + seeded(i * 11) * 2;
      ctx.fillRect(seeded(i * 3) * size, seeded(i * 5) * size, p, p);
    }
    ctx.globalAlpha = 1;
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return texture;
  }
  const roadTexture = makeSurfaceTexture("#343936", "#9a9b91");
  roadTexture.repeat.set(3, 70);
  const groundTexture = makeSurfaceTexture("#53604d", "#7e8063");
  groundTexture.repeat.set(32, 32);
  const plasterTexture = makeSurfaceTexture("#c3aa82", "#756a58");
  plasterTexture.repeat.set(1.5, 2);
  function makeDetailMaps(seed, size = 128) {
    const normalCanvas = document.createElement("canvas");
    const roughCanvas = document.createElement("canvas");
    normalCanvas.width = normalCanvas.height = size;
    roughCanvas.width = roughCanvas.height = size;
    const normalContext = normalCanvas.getContext("2d");
    const roughContext = roughCanvas.getContext("2d");
    const normalData = normalContext.createImageData(size, size);
    const roughData = roughContext.createImageData(size, size);
    const hash = (x, y) => {
      let n =
        (Math.imul(x + seed, 374761393) + Math.imul(y - seed, 668265263)) | 0;
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    };
    const heightAt = (x, y) =>
      hash(Math.floor(x / 8) * 8, Math.floor(y / 8) * 8) * 0.58 +
      hash(Math.floor(x / 2) * 2, Math.floor(y / 2) * 2) * 0.3 +
      hash(x, y) * 0.12;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const dx = heightAt(x + 1, y) - heightAt(x - 1, y);
        const dy = heightAt(x, y + 1) - heightAt(x, y - 1);
        normalData.data[i] = THREE.MathUtils.clamp(128 - dx * 190, 0, 255);
        normalData.data[i + 1] = THREE.MathUtils.clamp(128 - dy * 190, 0, 255);
        normalData.data[i + 2] = 250;
        normalData.data[i + 3] = 255;
        const rough = 0.7 + (hash(x, y) - 0.5) * 0.24;
        roughData.data[i] =
          roughData.data[i + 1] =
          roughData.data[i + 2] =
            rough * 255;
        roughData.data[i + 3] = 255;
      }
    }
    normalContext.putImageData(normalData, 0, 0);
    roughContext.putImageData(roughData, 0, 0);
    const texture = (canvas) => {
      const result = new THREE.CanvasTexture(canvas);
      result.wrapS = result.wrapT = THREE.RepeatWrapping;
      result.colorSpace = THREE.NoColorSpace;
      result.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      return result;
    };
    return {
      normalMap: texture(normalCanvas),
      roughnessMap: texture(roughCanvas),
    };
  }
  const roadDetail = makeDetailMaps(9);
  const plasterDetail = makeDetailMaps(21);
  const groundDetail = makeDetailMaps(37);
  roadDetail.normalMap.repeat.set(3, 70);
  roadDetail.roughnessMap.repeat.set(3, 70);
  plasterDetail.normalMap.repeat.set(1.5, 2);
  plasterDetail.roughnessMap.repeat.set(1.5, 2);
  groundDetail.normalMap.repeat.set(32, 32);
  groundDetail.roughnessMap.repeat.set(32, 32);
  const materials = {
    road: mat(0x393e3b, 0.88, {
      map: roadTexture,
      ...roadDetail,
      metalness: 0.02,
    }),
    sidewalk: mat(0x77766f, 0.92, { ...groundDetail }),
    stone: mat(0x686b68, 0.95, { ...groundDetail }),
    plaster: [
      mat(0xaaa397, 0.92, { map: plasterTexture, ...plasterDetail }),
      mat(0x9d7060, 0.92),
      mat(0x9b9d98, 0.94, { map: plasterTexture, ...plasterDetail }),
      mat(0xb2ac9d, 0.92, { map: plasterTexture, ...plasterDetail }),
      mat(0x77736c, 0.95, { map: plasterTexture, ...plasterDetail }),
    ],
    roof: [
      mat(0x414442, 0.72, { metalness: 0.16 }),
      mat(0x55483e, 0.88),
      mat(0x50544f, 0.76, { metalness: 0.12 }),
    ],
    pine: [mat(0x33483c, 0.93), mat(0x3c5142, 0.94), mat(0x46584a, 0.94)],
    trunk: mat(0x51463a, 0.98),
    window: mat(0x273b42, 0.35, {
      emissive: 0x18272a,
      emissiveIntensity: 0.28,
    }),
    gold: mat(0xd6ac61, 0.48),
    white: mat(0xe4ddca),
  };
  scene.add(new THREE.HemisphereLight(0xd5e4e6, 0x514b3d, 0.82));
  const sun = new THREE.DirectionalLight(0xffd49a, 2.45);
  sun.position.set(-80, 110, 75);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -110;
  sun.shadow.camera.right = 110;
  sun.shadow.camera.top = 110;
  sun.shadow.camera.bottom = -110;
  sun.shadow.bias = -0.00025;
  scene.add(sun);
  const ambient = new THREE.AmbientLight(0xe4ded0, 0.42);
  scene.add(ambient);
  const streetLights = [];
  const lampGlow = mat(0x967d56, 0.55, {
    emissive: 0xffbd70,
    emissiveIntensity: 0.2,
  });
  function terrainHeight(x, z) {
    const hillDistance = Math.hypot(
      Math.max(0, Math.abs(x) - 52),
      Math.max(0, Math.abs(z) - 182),
    );
    const broadRidge = Math.max(0, hillDistance - 4) * 0.115;
    const detail =
      Math.sin(x * 0.031 + Math.sin(z * 0.017)) * 0.75 +
      Math.sin(z * 0.052 + x * 0.011) * 0.44 +
      Math.sin((x + z) * 0.11) * 0.12;
    const fade = Math.min(1, hillDistance / 9);
    return broadRidge + detail * fade;
  }
  function buildTerrainGeometry(segments) {
    const geometry = new THREE.PlaneGeometry(1800, 1800, segments, segments);
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = -positions.getY(i);
      positions.setY(i, terrainHeight(x, z));
      positions.setZ(i, z);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    return geometry;
  }
  let terrainGeometry = buildTerrainGeometry(80);
  const ground = new THREE.Mesh(
    terrainGeometry,
    mat(0x53584f, 1, { map: groundTexture, ...groundDetail }),
  );
  ground.receiveShadow = true;
  scene.add(ground);

  const colliders = [];
  const circleColliders = [];
  const landmarks = [];
  const pineRecords = [];
  const architectureGroups = [];
  const rand = (() => {
    let s = 88421;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();
  function box(parent, size, material, pos, cast = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...pos);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function mergeBuildingMeshes(group, coreMeshes) {
    const coreSet = new Set(coreMeshes);
    const buckets = [new Map(), new Map()];
    const sourceMeshes = group.children.filter(
      (child) => child.isMesh && !child.isInstancedMesh,
    );
    for (const mesh of sourceMeshes) {
      mesh.updateMatrix();
      const layer = coreSet.has(mesh) ? 0 : 1;
      let geometries = buckets[layer].get(mesh.material);
      if (!geometries) {
        geometries = [];
        buckets[layer].set(mesh.material, geometries);
      }
      geometries.push(mesh.geometry.clone().applyMatrix4(mesh.matrix));
    }
    sourceMeshes.forEach((mesh) => {
      group.remove(mesh);
      mesh.geometry.dispose();
    });
    const mergedLayers = [[], []];
    buckets.forEach((materials, layer) => {
      materials.forEach((geometries, material) => {
        const geometry = mergeGeometries(geometries, false);
        geometries.forEach((item) => item.dispose());
        if (!geometry) return;
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = layer === 0;
        mesh.receiveShadow = true;
        group.add(mesh);
        mergedLayers[layer].push(mesh);
      });
    });
    return { core: mergedLayers[0], details: mergedLayers[1] };
  }
  function addCollider(x, z, w, d, type = "building") {
    const collider = { x, z, w, d, type, enabled: true };
    colliders.push(collider);
    return collider;
  }
  function addCircleCollider(x, z, radius, owner = null) {
    const collider = { x, z, radius, owner };
    circleColliders.push(collider);
    return collider;
  }
  function removeOwnedCircleColliders(owner) {
    for (let i = circleColliders.length - 1; i >= 0; i--) {
      if (circleColliders[i].owner === owner) circleColliders.splice(i, 1);
    }
  }
  function makeBuilding(x, z, w, h, d, color, label) {
    const group = new THREE.Group();
    group.userData.architecture = true;
    group.position.set(x, terrainHeight(x, z), z);
    scene.add(group);
    const facade = color.clone();
    facade.roughness = 0.94;
    facade.map = plasterTexture.clone();
    facade.normalMap = plasterDetail.normalMap.clone();
    facade.roughnessMap = plasterDetail.roughnessMap.clone();
    facade.map.repeat.set(Math.max(1, w / 4), Math.max(1, h / 3));
    facade.normalMap.repeat.copy(facade.map.repeat);
    facade.roughnessMap.repeat.copy(facade.map.repeat);
    facade.needsUpdate = true;
    const trim = mat(0x555751, 0.88, { ...groundDetail });
    const timber = mat(0x54483d, 0.84);
    const glass = mat(0x182b31, 0.22, {
      metalness: 0.16,
      roughness: 0.24,
      emissive: 0x0c171a,
      emissiveIntensity: 0.16,
    });
    const lodCore = [
      box(group, [w + 0.4, 0.55, d + 0.4], materials.stone, [0, 0.28, 0]),
      box(group, [w, h, d], facade, [0, h / 2 + 0.55, 0]),
      box(group, [w + 0.24, 0.18, d + 0.24], trim, [0, 0.72, 0]),
    ];

    const floors = Math.max(1, Math.floor(h / 3.05));
    const windowsPerFloor = Math.max(2, Math.floor(w / 2.7));
    const paneGeometry = new THREE.BoxGeometry(0.88, 1.18, 0.08);
    const verticalGeometry = new THREE.BoxGeometry(0.1, 1.4, 0.13);
    const horizontalGeometry = new THREE.BoxGeometry(1.04, 0.1, 0.14);
    const paneCount = windowsPerFloor * floors * 2;
    const panes = new THREE.InstancedMesh(paneGeometry, glass, paneCount);
    const verticalFrames = new THREE.InstancedMesh(
      verticalGeometry,
      trim,
      paneCount * 2,
    );
    const horizontalFrames = new THREE.InstancedMesh(
      horizontalGeometry,
      materials.white,
      paneCount * 2,
    );
    const transform = new THREE.Object3D();
    let paneIndex = 0;
    let verticalIndex = 0;
    let horizontalIndex = 0;
    for (let floor = 0; floor < floors; floor++) {
      const y = 1.5 + floor * (h / floors) + 0.55;
      const spacing = w / windowsPerFloor;
      for (let windowIndex = 0; windowIndex < windowsPerFloor; windowIndex++) {
        const wx = -w / 2 + spacing * (windowIndex + 0.5);
        for (const side of [-1, 1]) {
          const wz = side * (d / 2 + 0.055);
          transform.position.set(wx, y, wz);
          transform.updateMatrix();
          panes.setMatrixAt(paneIndex++, transform.matrix);
          for (const frameSide of [-1, 1]) {
            transform.position.set(wx + frameSide * 0.49, y, wz + side * 0.035);
            transform.updateMatrix();
            verticalFrames.setMatrixAt(verticalIndex++, transform.matrix);
          }
          for (const frameY of [-0.65, 0.65]) {
            transform.position.set(wx, y + frameY, wz + side * 0.035);
            transform.updateMatrix();
            horizontalFrames.setMatrixAt(horizontalIndex++, transform.matrix);
          }
        }
      }
      box(
        group,
        [w + 0.18, 0.14, d + 0.18],
        trim,
        [0, 0.55 + ((floor + 1) * h) / floors, 0],
        false,
      );
      if (floor > 0 && floor % 2 === 1 && w > 8) {
        const balconyX = (rand() - 0.5) * w * 0.38;
        const balconyY = 0.55 + (floor * h) / floors + 0.2;
        box(group, [Math.min(4, w * 0.52), 0.18, 1.05], materials.stone, [
          balconyX,
          balconyY,
          d / 2 + 0.62,
        ]);
        box(
          group,
          [Math.min(4, w * 0.52), 0.1, 0.1],
          materials.white,
          [balconyX, balconyY + 0.56, d / 2 + 1.1],
          false,
        );
        for (let post = -1; post <= 1; post++)
          box(
            group,
            [0.07, 0.55, 0.07],
            materials.white,
            [balconyX + post * 0.88, balconyY + 0.3, d / 2 + 1.1],
            false,
          );
      }
    }
    [panes, verticalFrames, horizontalFrames].forEach((mesh) => {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 2.22, 0.12),
      timber,
    );
    door.position.set(0, 1.66, d / 2 + 0.08);
    door.castShadow = true;
    group.add(door);
    box(group, [1.3, 0.12, 0.9], materials.roof[1], [0, 2.88, d / 2 + 0.42]);
    box(
      group,
      [0.06, 0.15, 0.04],
      materials.gold,
      [0.34, 1.65, d / 2 + 0.16],
      false,
    );
    box(group, [0.12, 0.5, d + 0.14], trim, [-w / 2, h / 2 + 0.55, 0], false);
    box(group, [0.12, 0.5, d + 0.14], trim, [w / 2, h / 2 + 0.55, 0], false);

    const roofMaterial =
      materials.roof[Math.floor(rand() * materials.roof.length)];
    if (rand() > 0.45) {
      const roofPeak = h + 1.15;
      for (const side of [-1, 1]) {
        const roof = box(group, [w * 0.58, 0.22, d + 0.55], roofMaterial, [
          side * w * 0.235,
          roofPeak - 0.68,
          0,
        ]);
        roof.rotation.z = side * -0.26;
      }
      box(group, [0.22, 0.28, d + 0.62], roofMaterial, [0, roofPeak + 0.02, 0]);
      box(group, [0.55, 1.2, 0.55], materials.stone, [
        w * 0.3,
        h + 0.85,
        -d * 0.18,
      ]);
    } else {
      box(group, [w + 0.25, 0.22, d + 0.25], materials.stone, [0, h + 0.68, 0]);
      box(group, [w + 0.25, 0.72, 0.18], facade, [0, h + 1.12, d / 2]);
      box(group, [0.18, 0.72, d + 0.25], facade, [-w / 2, h + 1.12, 0]);
      box(group, [0.18, 0.72, d + 0.25], facade, [w / 2, h + 1.12, 0]);
      box(group, [1.2, 0.55, 1.2], materials.stone, [
        w * 0.24,
        h + 1.05,
        -d * 0.16,
      ]);
    }
    if (label) {
      const signWidth = Math.min(w * 0.86, 5);
      const signCanvas = document.createElement("canvas");
      signCanvas.width = 512;
      signCanvas.height = 96;
      const signContext = signCanvas.getContext("2d");
      signContext.fillStyle = "#343633";
      signContext.fillRect(0, 0, 512, 96);
      signContext.fillStyle = "#d6c9a7";
      signContext.font = "600 34px Segoe UI, Arial";
      signContext.textAlign = "center";
      signContext.textBaseline = "middle";
      const signText = typeof label === "string" ? label : "HIMACHAL HOUSE";
      signContext.fillText(signText.toUpperCase(), 256, 48, 480);
      const signMaterial = new THREE.MeshStandardMaterial({
        map: new THREE.CanvasTexture(signCanvas),
        roughness: 0.7,
        metalness: 0.18,
      });
      signMaterial.map.colorSpace = THREE.SRGBColorSpace;
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(signWidth, 0.55, 0.12),
        signMaterial,
      );
      sign.position.set(0, Math.min(h - 0.8, 2.7) + 0.55, d / 2 + 0.18);
      sign.castShadow = true;
      group.add(sign);
    }
    group.userData.lodDetails = mergeBuildingMeshes(group, lodCore).details;
    addCollider(x, z, w + 0.5, d + 0.5);
    architectureGroups.push(group);
    return group;
  }
  function makePine(x, z, scale = 1) {
    addCircleCollider(x, z, 0.5 * scale);
    pineRecords.push({
      x,
      z,
      scale,
      rotation: rand() * Math.PI * 2,
      tones: Array.from({ length: 4 }, () =>
        Math.floor(rand() * materials.pine.length),
      ),
    });
  }
  function buildPineInstances() {
    if (!pineRecords.length) return;
    const trunkGeometry = new THREE.CylinderGeometry(0.13, 0.22, 2.1, 9);
    const trunkMesh = new THREE.InstancedMesh(
      trunkGeometry,
      materials.trunk,
      pineRecords.length,
    );
    const transform = new THREE.Object3D();
    pineRecords.forEach((tree, index) => {
      transform.position.set(
        tree.x,
        terrainHeight(tree.x, tree.z) + tree.scale,
        tree.z,
      );
      transform.rotation.set(0, tree.rotation, 0);
      transform.scale.setScalar(tree.scale);
      transform.updateMatrix();
      trunkMesh.setMatrixAt(index, transform.matrix);
    });
    trunkMesh.instanceMatrix.needsUpdate = true;
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    scene.add(trunkMesh);
    for (let layer = 0; layer < 4; layer++) {
      const geometry = new THREE.ConeGeometry(1.02 - layer * 0.16, 2.35, 22);
      for (let tone = 0; tone < materials.pine.length; tone++) {
        const records = pineRecords.filter(
          (tree) => tree.tones[layer] === tone,
        );
        if (!records.length) continue;
        const foliage = new THREE.InstancedMesh(
          geometry,
          materials.pine[tone],
          records.length,
        );
        records.forEach((tree, index) => {
          transform.position.set(
            tree.x,
            terrainHeight(tree.x, tree.z) + (1.7 + layer * 0.73) * tree.scale,
            tree.z,
          );
          transform.rotation.set(0, tree.rotation + layer * 0.43, 0);
          transform.scale.setScalar(tree.scale);
          transform.updateMatrix();
          foliage.setMatrixAt(index, transform.matrix);
        });
        foliage.instanceMatrix.needsUpdate = true;
        foliage.castShadow = true;
        foliage.receiveShadow = true;
        scene.add(foliage);
      }
    }
    pineRecords.length = 0;
  }
  // The central ridge road and its stepped market blocks.
  box(scene, [11, 0.13, 290], materials.road, [0, 0.02, -28], false);
  box(scene, [5.4, 0.18, 290], materials.sidewalk, [-8.15, 0.09, -28], false);
  box(scene, [5.4, 0.18, 290], materials.sidewalk, [8.15, 0.09, -28], false);
  for (let z = -165; z < 105; z += 13) {
    box(scene, [0.13, 0.015, 5.2], mat(0xc8b99a), [0, 0.105, z], false);
  }
  const roadRoutes = [
    {
      name: "Hospital Road",
      width: 9,
      points: [
        [0, -92],
        [-14, -91],
        [-28, -88],
        [-42, -89],
        [-54, -93],
      ],
    },
    {
      name: "Temple Road",
      width: 9,
      points: [
        [-2, 65],
        [-18, 72],
        [-35, 81],
        [-54, 88],
        [-74, 93],
        [-96, 94],
      ],
    },
    {
      name: "Skyline Ridge Road",
      width: 10,
      points: [
        [0, 70],
        [38, 80],
        [76, 91],
        [112, 91],
        [145, 82],
        [176, 72],
        [193, 68],
      ],
    },
  ];
  function addRoadRoute(route) {
    const curve = new THREE.CatmullRomCurve3(
      route.points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      false,
      "catmullrom",
      0.35,
    );
    const length = curve.getLength();
    const segments = Math.max(24, Math.ceil(length / 4));
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const uvs = new Float32Array((segments + 1) * 2 * 2);
    const indices = [];
    route.mapPoints = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const point = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      const halfWidth = route.width / 2;
      const leftX = point.x - tangent.z * halfWidth;
      const leftZ = point.z + tangent.x * halfWidth;
      const rightX = point.x + tangent.z * halfWidth;
      const rightZ = point.z - tangent.x * halfWidth;
      const vertex = i * 6;
      positions.set(
        [leftX, terrainHeight(leftX, leftZ) + 0.12, leftZ],
        vertex,
      );
      positions.set(
        [rightX, terrainHeight(rightX, rightZ) + 0.12, rightZ],
        vertex + 3,
      );
      const uv = i * 4;
      uvs.set([0, t, 1, t], uv);
      route.mapPoints.push([point.x, point.z]);
      if (i < segments) {
        const current = i * 2;
        const next = current + 2;
        indices.push(current, next, current + 1, current + 1, next, next + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const road = new THREE.Mesh(geometry, materials.road);
    road.receiveShadow = true;
    scene.add(road);

    const dashCount = Math.max(1, Math.floor(length / 13));
    const dashes = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.14, 0.025, 2.2),
      materials.gold,
      dashCount,
    );
    const marker = new THREE.Object3D();
    for (let i = 0; i < dashCount; i++) {
      const t = Math.min(0.98, (6 + i * 13) / length);
      const point = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t);
      marker.position.set(
        point.x,
        terrainHeight(point.x, point.z) + 0.2,
        point.z,
      );
      marker.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
      marker.updateMatrix();
      dashes.setMatrixAt(i, marker.matrix);
    }
    dashes.instanceMatrix.needsUpdate = true;
    dashes.castShadow = false;
    dashes.receiveShadow = false;
    scene.add(dashes);
  }
  roadRoutes.forEach(addRoadRoute);
  const checkpointGate = new THREE.Group();
  const checkpointMaterial = new THREE.MeshBasicMaterial({
    color: 0xf3c56c,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const checkpointRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.25, 0.2, 10, 32),
    checkpointMaterial,
  );
  checkpointRing.position.y = 3.45;
  checkpointGate.add(checkpointRing);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 3.45, 0.24),
      checkpointMaterial,
    );
    post.position.set(side * 3.2, 1.72, 0);
    checkpointGate.add(post);
  }
  checkpointGate.visible = false;
  scene.add(checkpointGate);
  for (let z = -145; z < 92; z += 16) {
    for (const side of [-1, 1]) {
      const stall = new THREE.Group();
      stall.position.set(side * 11.4, 0, z);
      stall.rotation.y = side > 0 ? Math.PI : 0;
      scene.add(stall);
      addCollider(stall.position.x, stall.position.z, 5.6, 3.1, "stall");
      box(stall, [5.2, 0.16, 2.5], mat(0x73543c), [0, 0.55, 0]);
      box(stall, [0.12, 2.1, 0.12], mat(0x51483e), [-2.35, 1.55, -1.05]);
      box(stall, [0.12, 2.1, 0.12], mat(0x51483e), [2.35, 1.55, -1.05]);
      const awning = new THREE.Mesh(
        new THREE.PlaneGeometry(5.4, 2.4),
        mat(side % 2 ? 0xb55d46 : 0x3d786b, 0.72),
      );
      awning.position.set(0, 2.7, -0.15);
      awning.rotation.x = -Math.PI * 0.25;
      awning.castShadow = true;
      stall.add(awning);
      box(stall, [4.7, 0.08, 0.08], mat(0xf0c875), [0, 2.72, -1.18], false);
    }
  }
  const parcelLabelCanvas = document.createElement("canvas");
  parcelLabelCanvas.width = 256;
  parcelLabelCanvas.height = 128;
  const parcelLabelContext = parcelLabelCanvas.getContext("2d");
  parcelLabelContext.fillStyle = "#efe2bf";
  parcelLabelContext.fillRect(0, 0, 256, 128);
  parcelLabelContext.fillStyle = "#51412e";
  parcelLabelContext.font = "bold 34px Segoe UI, Arial";
  parcelLabelContext.textAlign = "center";
  parcelLabelContext.textBaseline = "middle";
  parcelLabelContext.fillText("PARCEL", 128, 64);
  const parcelLabelTexture = new THREE.CanvasTexture(parcelLabelCanvas);
  parcelLabelTexture.colorSpace = THREE.SRGBColorSpace;
  const parcelLabelMaterial = new THREE.MeshBasicMaterial({
    map: parcelLabelTexture,
  });
  function makeParcelBox(x, z, baseHeight = 0) {
    const parcel = new THREE.Group();
    parcel.position.set(x, terrainHeight(x, z), z);
    const cardboard = mat(0x9a6742, 0.88);
    const tape = mat(0xd5b77c, 0.76);
    const centerY = baseHeight + 0.3;
    box(parcel, [0.78, 0.6, 0.72], cardboard, [0, centerY, 0]);
    box(parcel, [0.1, 0.62, 0.74], tape, [0, centerY, 0]);
    box(parcel, [0.8, 0.06, 0.12], tape, [0, baseHeight + 0.58, 0]);
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.2),
      parcelLabelMaterial,
    );
    label.position.set(0, centerY, 0.365);
    parcel.add(label);
    parcel.traverse((part) => {
      if (part.isMesh) {
        part.castShadow = true;
        part.receiveShadow = true;
      }
    });
    scene.add(parcel);
    parcel.userData.collider = addCollider(x, z, 0.95, 0.9, "parcel");
    return parcel;
  }
  const pickupParcelBox = makeParcelBox(-11.4, -33, 0.65);
  const deliveredParcelBox = makeParcelBox(10.5, 42);
  deliveredParcelBox.visible = false;
  function syncParcelProps() {
    pickupParcelBox.visible = missionStage === 0;
    deliveredParcelBox.visible = missionStage >= 2;
    pickupParcelBox.userData.collider.enabled = pickupParcelBox.visible;
    deliveredParcelBox.userData.collider.enabled = deliveredParcelBox.visible;
  }
  for (let i = 0; i < 10; i++) {
    const z = -105 + i * 19;
    const w1 = 7 + rand() * 4,
      h1 = 8 + rand() * 7;
    makeBuilding(
      -14 - w1 / 2,
      z,
      w1,
      h1,
      11 + rand() * 3,
      materials.plaster[Math.floor(rand() * materials.plaster.length)],
      i % 2 === 0 ? "HILL MARKET" : null,
    );
    const w2 = 7 + rand() * 4,
      h2 = 7 + rand() * 8;
    makeBuilding(
      14 + w2 / 2,
      z - 7,
      w2,
      h2,
      11 + rand() * 3,
      materials.plaster[Math.floor(rand() * materials.plaster.length)],
      i % 3 !== 1 ? "RIDGE SHOP" : null,
    );
  }
  // Side lanes, homes, and roadside tea stalls.
  for (let side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = side * (34 + rand() * 16),
        z = -115 + i * 33 + rand() * 10;
      makeBuilding(
        x,
        z,
        10 + rand() * 5,
        6 + rand() * 7,
        9 + rand() * 5,
        materials.plaster[Math.floor(rand() * materials.plaster.length)],
        i % 2 === 0 ? "HILLSIDE HOME" : null,
      );
    }
    for (let i = 0; i < 12; i++)
      makePine(
        side * (25 + rand() * 55),
        -152 + rand() * 245,
        0.8 + rand() * 0.8,
      );
  }
  // Hills rise behind the town; layered ridgelines create atmospheric depth.
  const hillColors = [0x48584e, 0x536159, 0x646b67, 0x858a87];
  for (let row = 0; row < 4; row++) {
        for (let i = 0; i < 8; i++) {
          const x = -218 + i * 62 + (rand() - 0.5) * 18;
      const z = -210 - row * 34 + (rand() - 0.5) * 20;
      const radius = 30 + rand() * 31,
        height = 37 + rand() * 62;
      const hillGeometry = new THREE.SphereGeometry(radius, 40, 24);
      const hillVertices = hillGeometry.attributes.position;
      for (let vertex = 0; vertex < hillVertices.count; vertex++) {
        const vx = hillVertices.getX(vertex);
        const vy = hillVertices.getY(vertex);
        const vz = hillVertices.getZ(vertex);
        const broadNoise =
          Math.sin(vx * 0.075 + x) * Math.cos(vz * 0.08 + z) * 0.09;
        const ridgeNoise = Math.sin((vx + vz) * 0.18 + row) * 0.035;
        const scale = 1 + broadNoise + ridgeNoise;
        hillVertices.setXYZ(vertex, vx * scale, vy * scale, vz * scale);
      }
      hillGeometry.computeVertexNormals();
      const hill = new THREE.Mesh(
        hillGeometry,
        mat(hillColors[row], 0.98, { ...groundDetail }),
      );
      hill.scale.set(1, height / radius / 2.5, 0.75);
      hill.position.set(x, height * 0.28 - 7, z);
      hill.rotation.y = rand() * 3;
      hill.castShadow = true;
      hill.receiveShadow = true;
      scene.add(hill);
      addCircleCollider(x, z, radius * 0.72);
            if (row < 2)
              for (let t = 0; t < 3; t++)
          makePine(
            x + (rand() - 0.5) * radius * 1.3,
            z + (rand() - 0.5) * radius,
            0.7 + rand() * 0.7,
          );
    }
  }
  buildPineInstances();
  // Ridge lookout and a little mountain stream in the lower valley.
  const lookout = makeBuilding(
    -2,
    -142,
    12,
    4,
    8,
    mat(0xb9aa8b),
    "RIDGE LOOKOUT",
  );
  landmarks.push({
    name: "Ridge Lookout",
    x: 0,
    z: -145,
    color: "#e7bc6c",
  });
  const stream = new THREE.Mesh(
    new THREE.PlaneGeometry(11, 235),
    new THREE.MeshStandardMaterial({
      color: 0x547b83,
      roughness: 0.28,
      metalness: 0.15,
    }),
  );
  stream.rotation.x = -Math.PI / 2;
  stream.rotation.z = -0.12;
  stream.position.set(88, 0.01, -47);
  scene.add(stream);
  // Warm street lamps, benches, planters and small stalls.
  const lampMat = mat(0x303a39, 0.62);
  for (let z = -152; z < 105; z += 27)
    for (const x of [-10.2, 10.2]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.11, 4.5, 8),
        lampMat,
      );
      post.position.set(x, 2.25, z);
      post.castShadow = true;
      scene.add(post);
      addCircleCollider(x, z, 0.28);
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 0.2, 0.4),
        lampGlow,
      );
      head.position.set(x, 4.5, z);
      scene.add(head);
      const light = new THREE.PointLight(0xffc777, 0.65, 12);
      light.position.set(x, 4.2, z);
      scene.add(light);
      streetLights.push(light);
      landmarks.push({ name: "Mall Road", x: 0, z, color: "#f6d48f" });
    }
  makeBuilding(-12, -32, 8, 7, 9, mat(0x82776a), "MARKET HOUSE");
  landmarks.push({
    name: "Market Square",
    x: -8,
    z: -31,
    color: "#e9c07b",
  });
  makeBuilding(18, 41, 12, 10, 12, mat(0x8d8c83), "PINE VIEW HOTEL");
  landmarks.push({
    name: "Pine View Hotel",
    x: 17,
    z: 42,
    color: "#ec9e7b",
  });
  makeBuilding(-18, 68, 11, 8, 11, mat(0x777d77), "BUS STAND");
  landmarks.push({ name: "Bus Stand", x: -16, z: 68, color: "#a6c8d0" });
  // Expanded hillside districts with distinct local building types.
  const districtBuildings = [
    [-72, -92, 16, 18, 14, 0x8f9a9a, "CITY HOSPITAL"],
    [72, -74, 14, 11, 12, 0xa9a27f, "HILL SCHOOL"],
    [-84, 18, 18, 24, 16, 0x777f79, "RIDGE APARTMENTS"],
    [86, 22, 17, 21, 15, 0x9b7e69, "TOURIST RESORT"],
    [-118, 92, 15, 7, 13, 0xb5a48a, "HIMALAYAN TEMPLE"],
    [118, 112, 20, 12, 16, 0x7f8e91, "POLICE STATION"],
    [-155, -125, 16, 14, 14, 0x9a8f78, "COUNTRY CLUB"],
    [158, -138, 22, 17, 18, 0x7b8588, "BUS DEPOT"],
    [-210, 35, 18, 9, 16, 0xa5a58f, "FARMHOUSE"],
    [215, 68, 24, 28, 18, 0x6f7d82, "SKYLINE TOWER"],
  ];
  districtBuildings.forEach(([x, z, w, h, d, color, label]) => {
    makeBuilding(x, z, w, h, d, mat(color), label);
  });
  // Distant white caps and a pale sunset disc.
  for (let i = 0; i < 7; i++) {
    const x = -210 + i * 68;
    const peak = new THREE.Mesh(
      new THREE.ConeGeometry(35 + rand() * 15, 92 + rand() * 26, 24),
      mat(0xc2c9c4),
    );
    peak.position.set(x, 43, -305 - rand() * 22);
    peak.castShadow = true;
    scene.add(peak);
  }
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(12, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffc982 }),
  );
  sunDisc.position.set(-105, 88, -238);
  scene.add(sunDisc);

  const streamedChunks = new Map();
  const streamChunkSize = 240;
  const streamRadius = 1;
  let streamedCenterX = null;
  let streamedCenterZ = null;
  function chunkSeed(cx, cz) {
    let seed = ((cx * 73856093) ^ (cz * 19349663)) >>> 0;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function createStreamChunk(cx, cz) {
    const key = cx + ":" + cz;
    if (streamedChunks.has(key)) return;
    const group = new THREE.Group();
    group.userData.chunkKey = key;
    group.position.set(cx * streamChunkSize, 0, cz * streamChunkSize);
    scene.add(group);
    const random = chunkSeed(cx, cz);

    const pineCount = 18;
    const trees = [];
    for (let i = 0; i < pineCount; i++) {
      const lx = (random() - 0.5) * 210;
      const lz = (random() - 0.5) * 210;
      if (Math.abs(lx) < 28 && Math.abs(lz) < 28) continue;
      trees.push({
        lx,
        lz,
        scale: 0.75 + random() * 1.35,
        rotation: random() * Math.PI * 2,
      });
    }
    trees.forEach((tree) =>
      addCircleCollider(
        group.position.x + tree.lx,
        group.position.z + tree.lz,
        0.5 * tree.scale,
        key,
      ),
    );
    const treeTransform = new THREE.Object3D();
    const trunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.13, 0.22, 2.1, 9),
      materials.trunk,
      trees.length,
    );
    trees.forEach((tree, index) => {
      treeTransform.position.set(
        tree.lx,
        terrainHeight(group.position.x + tree.lx, group.position.z + tree.lz) +
          tree.scale,
        tree.lz,
      );
      treeTransform.rotation.set(0, tree.rotation, 0);
      treeTransform.scale.setScalar(tree.scale);
      treeTransform.updateMatrix();
      trunk.setMatrixAt(index, treeTransform.matrix);
    });
    trunk.instanceMatrix.needsUpdate = true;
    trunk.castShadow = true;
    group.add(trunk);
    for (let layer = 0; layer < 4; layer++) {
      const foliage = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1.02 - layer * 0.16, 2.35, 20),
        materials.pine[layer % materials.pine.length],
        trees.length,
      );
      trees.forEach((tree, index) => {
        treeTransform.position.set(
          tree.lx,
          terrainHeight(
            group.position.x + tree.lx,
            group.position.z + tree.lz,
          ) +
            (1.7 + layer * 0.73) * tree.scale,
          tree.lz,
        );
        treeTransform.rotation.set(0, tree.rotation + layer * 0.4, 0);
        treeTransform.scale.setScalar(tree.scale);
        treeTransform.updateMatrix();
        foliage.setMatrixAt(index, treeTransform.matrix);
      });
      foliage.instanceMatrix.needsUpdate = true;
      foliage.castShadow = true;
      group.add(foliage);
    }

    const roadGeometry = new THREE.PlaneGeometry(12, streamChunkSize, 2, 48);
    const roadPositions = roadGeometry.attributes.position;
    for (let i = 0; i < roadPositions.count; i++) {
      const worldX = group.position.x + roadPositions.getX(i);
      const localZ = -roadPositions.getY(i);
      const worldZ = group.position.z + localZ;
      const height = terrainHeight(worldX, worldZ);
      roadPositions.setY(i, height);
      roadPositions.setZ(i, localZ);
    }
    roadPositions.needsUpdate = true;
    roadGeometry.computeVertexNormals();
    const road = new THREE.Mesh(roadGeometry, materials.road);
    road.receiveShadow = true;
    group.add(road);

    const bridgeMark = new THREE.Mesh(
      new THREE.BoxGeometry(18, 0.35, 3),
      mat(0xb1aaa0, 0.72),
    );
    bridgeMark.position.set(-75, 0.4, 35);
    bridgeMark.receiveShadow = true;
    group.add(bridgeMark);

    streamedChunks.set(key, group);
  }
  function removeStreamChunk(key) {
    const group = streamedChunks.get(key);
    if (!group) return;
    removeOwnedCircleColliders(key);
    scene.remove(group);
    group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (
        object.material &&
        object.material !== materials.road &&
        object.material !== materials.trunk &&
        !materials.pine.includes(object.material)
      )
        object.material.dispose();
    });
    streamedChunks.delete(key);
  }
  function updateWorldStreaming() {
    const cx = Math.round(player.position.x / streamChunkSize);
    const cz = Math.round(player.position.z / streamChunkSize);
    if (cx === streamedCenterX && cz === streamedCenterZ) return;
    streamedCenterX = cx;
    streamedCenterZ = cz;
    const needed = new Set();
    for (let dx = -streamRadius; dx <= streamRadius; dx++) {
      for (let dz = -streamRadius; dz <= streamRadius; dz++) {
        if (Math.abs(dx) + Math.abs(dz) > streamRadius + 1) continue;
        const x = cx + dx;
        const z = cz + dz;
        const key = x + ":" + z;
        needed.add(key);
        createStreamChunk(x, z);
      }
    }
    for (const key of streamedChunks.keys()) {
      if (!needed.has(key)) removeStreamChunk(key);
    }
  }

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath("./vendor/three/examples/jsm/libs/draco/");
  const assetLoader = new GLTFLoader();
  assetLoader.setDRACOLoader(dracoLoader);
  let playerLoadState;
  let soldierTemplate = null;
  let soldierAnimations = [];
  function makePerson(color = 0x394d55) {
    const g = new THREE.Group();
    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 0.75, 4, 8),
      mat(color),
    );
    torso.position.y = 1.28;
    torso.castShadow = true;
    g.add(torso);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.27, 12, 10),
      mat(0xc28b68),
    );
    head.position.y = 2.05;
    head.castShadow = true;
    g.add(head);
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.285, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
      mat(0x24201c),
    );
    hair.position.y = 2.12;
    hair.castShadow = true;
    g.add(hair);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.5),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.72,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      }),
    );
    face.position.set(0, 2.02, 0.272);
    face.renderOrder = 2;
    g.add(face);
    g.userData.face = face;
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.18, 0.28, 18),
      mat(0xc28b68, 0.64),
    );
    neck.position.y = 1.78;
    neck.castShadow = true;
    g.add(neck);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 12, 8),
        mat(0x2b251f, 0.42),
      );
      eye.scale.set(1, 0.72, 0.42);
      eye.position.set(side * 0.09, 2.09, 0.265);
      g.add(eye);
      const ear = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 12, 8),
        mat(0xb47e5a, 0.68),
      );
      ear.scale.set(0.55, 1, 0.36);
      ear.position.set(side * 0.29, 2.02, 0);
      ear.castShadow = true;
      g.add(ear);
    }
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.045, 0.12, 10),
      mat(0xb77e5b, 0.66),
    );
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 2.02, 0.29);
    g.add(nose);
    const mouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.018, 0.012),
      mat(0x70433a, 0.55),
    );
    mouth.position.set(0, 1.91, 0.276);
    g.add(mouth);
    const collarLeft = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.055, 0.035),
      mat(0x6c91aa, 0.72),
    );
    collarLeft.position.set(-0.15, 1.63, 0.39);
    collarLeft.rotation.z = -0.5;
    g.add(collarLeft);
    const collarRight = collarLeft.clone();
    collarRight.position.x = 0.15;
    collarRight.rotation.z = 0.5;
    g.add(collarRight);
    const legs = [];
    for (let side of [-1, 1]) {
      const leg = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.14, 0.58, 3, 6),
        mat(0x1f3654, 0.78),
      );
      leg.position.set(side * 0.18, 0.45, 0);
      leg.castShadow = true;
      g.add(leg);
      legs.push(leg);
    }
    const arms = [];
    for (let side of [-1, 1]) {
      const arm = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.12, 0.72, 5, 10),
        mat(0xc28b68, 0.62),
      );
      arm.position.set(side * 0.55, 1.25, 0);
      arm.rotation.z = side * 0.08;
      arm.castShadow = true;
      g.add(arm);
      arms.push(arm);
    }
    const shoes = [];
    for (let side of [-1, 1]) {
      const shoe = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.15, 0.48),
        mat(0x202326, 0.72),
      );
      shoe.position.set(side * 0.18, 0.1, 0.11);
      shoe.castShadow = true;
      g.add(shoe);
      shoes.push(shoe);
    }
    g.userData.legs = legs;
    g.userData.fallbackMeshes = [
      torso,
      head,
      hair,
      face,
      ...legs,
      ...arms,
      ...shoes,
    ];
    g.userData.fallbackMeshes.forEach((mesh) => {
      mesh.visible = false;
    });
    const addSoldierModel = () => {
      if (!soldierTemplate) return;
      const model = cloneSkinnedModel(soldierTemplate);
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const targetHeight = CHARACTER_HEIGHT;
      const scale = size.y > 0 ? targetHeight / size.y : 1.18;
      model.scale.multiplyScalar(scale);
      model.position.y = 0;
      model.updateMatrixWorld(true);
      const scaledBounds = new THREE.Box3().setFromObject(model);
      model.position.y -= scaledBounds.min.y;
      model.traverse((child) => {
        if (child.isMesh) {
                child.frustumCulled = true;
          child.visible = true;
          if (child.material) child.material.visible = true;
        }
      });
      g.add(model);
      const mixer = new THREE.AnimationMixer(model);
      const clips = soldierAnimations;
      const walkClip =
        clips.find((clip) => /walk|take/i.test(clip.name)) || clips[0];
      const runClip = clips.find((clip) => /run/i.test(clip.name)) || walkClip;
      const npcBones = [];
      const npcRest = [];
      model.traverse((child) => {
        if (!child.isBone) return;
        npcBones.push(child);
        npcRest.push({
          position: child.position.clone(),
          quaternion: child.quaternion.clone(),
        });
      });
      g.userData.npcBones = npcBones;
      g.userData.npcRest = npcRest;
      g.userData.soldierMixer = mixer;
      g.userData.soldierActions = {
        idle: null,
        walk: walkClip ? mixer.clipAction(walkClip) : null,
        run: runClip ? mixer.clipAction(runClip) : null,
      };
      g.userData.soldierAnimation = "idle";
      g.userData.animationState = null;
      Object.values(g.userData.soldierActions).forEach((action) => {
        if (action) {
          action.enabled = true;
          action.stop();
        }
      });
    };
    g.userData.addSoldierModel = addSoldierModel;
    const soldierPoll = setInterval(() => {
      if (!soldierTemplate) return;
      clearInterval(soldierPoll);
      addSoldierModel();
    }, 100);
    return g;
  }
  const playerRig = { model: null, bones: [], rest: [], baseScale: 1 };
  playerLoadState = {
    status: "pending",
    startedAt: performance.now(),
    bytesLoaded: 0,
    totalBytes: null,
    error: null,
  };
  const playerLoadTimeoutMs = 45000;
  function characterMemorySnapshot() {
    const memory = performance.memory;
    return memory
      ? {
          usedJSHeapSize: memory.usedJSHeapSize,
          totalJSHeapSize: memory.totalJSHeapSize,
          jsHeapSizeLimit: memory.jsHeapSizeLimit,
        }
      : { available: false };
  }
  function logCharacterLoad(stage, details = {}) {
    console.info("[Character load] " + stage, {
      elapsedMs: Math.round(performance.now() - playerLoadState.startedAt),
      ...details,
    });
  }
  const originalGltfParse = assetLoader.parse.bind(assetLoader);
  assetLoader.parse = (data, path, onLoad, onError) => {
    if (playerLoadState.status === "pending" && !playerLoadState.parseStarted) {
      playerLoadState.parseStarted = true;
      logCharacterLoad("gltf-parsing-started", {
        downloadedBytes: data?.byteLength || null,
        memory: characterMemorySnapshot(),
      });
    }
    return originalGltfParse(data, path, onLoad, onError);
  };
  function failPlayerLoad(message, error = null) {
    if (playerLoadState.status === "ready" || playerLoadState.status === "failed")
      return;
    playerLoadState.status = "failed";
    playerLoadState.error = message;
    const status = $("character-load-error");
    status.textContent = message;
    status.classList.add("show");
    $("new-game").disabled = true;
    $("continue-game").disabled = true;
    console.error("[Character load] failed", {
      message,
      elapsedMs: Math.round(performance.now() - playerLoadState.startedAt),
      bytesLoaded: playerLoadState.bytesLoaded,
      totalBytes: playerLoadState.totalBytes,
      memory: characterMemorySnapshot(),
      error,
    });
  }
  async function optimizeCharacterTextures(model) {
    const optimized = new Set();
    const textures = [];
    model.traverse((child) => {
      if (!child.isMesh) return;
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const material of materials) {
        if (material?.map && !optimized.has(material.map)) {
          optimized.add(material.map);
          textures.push({ material, texture: material.map });
        }
      }
    });
    for (const { material, texture } of textures) {
      const image = texture.image;
      if (!image || Math.max(image.width || 0, image.height || 0) <= 2048)
        continue;
      try {
        const factor = 2048 / Math.max(image.width, image.height);
        const width = Math.max(1, Math.round(image.width * factor));
        const height = Math.max(1, Math.round(image.height * factor));
        const resizedImage = await createImageBitmap(image, {
          resizeWidth: width,
          resizeHeight: height,
          resizeQuality: "high",
        });
        const optimizedTexture = texture.clone();
        optimizedTexture.image = resizedImage;
        optimizedTexture.mipmaps = [];
        optimizedTexture.needsUpdate = true;
        material.map = optimizedTexture;
        material.needsUpdate = true;
        texture.dispose();
        logCharacterLoad("texture-optimized", {
          sourceWidth: image.width,
          sourceHeight: image.height,
          width,
          height,
        });
      } catch (error) {
        console.warn("Nathan texture downsampling was skipped.", error);
      }
    }
  }
  function makePlayerCharacter() {
    const character = new THREE.Group();
    character.name = "PlayerCharacter";
    character.userData.legs = [];
    character.userData.face = null;
    character.userData.soldierActions = null;
    character.userData.soldierAnimation = "idle";

    logCharacterLoad("request-started", {
      url: "./assets/Nathan.glb",
      memory: characterMemorySnapshot(),
    });
    const timeoutId = setTimeout(() => {
      failPlayerLoad(
        "Nathan could not finish loading. Check assets/Nathan.glb and reload.",
      );
    }, playerLoadTimeoutMs);
    assetLoader.load(
      "./assets/Nathan.glb",
      (gltf) => {
        if (playerLoadState.status === "failed") return;
        logCharacterLoad("scene-graph-created", {
          rootChildren: gltf.scene.children.length,
          clipCount: gltf.animations.length,
        });
        const model = gltf.scene;
        model.name = "NathanAnimatedHuman";
        model.updateMatrixWorld(true);

        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        if (!Number.isFinite(size.y) || size.y <= 0) {
          clearTimeout(timeoutId);
          failPlayerLoad("Nathan.glb has invalid character dimensions.");
          return;
        }

        const scale = CHARACTER_HEIGHT / size.y;
        model.scale.setScalar(scale);
        model.position.y = -bounds.min.y * scale;
        model.traverse((child) => {
          if (!child.isMesh) return;
          child.castShadow = true;
          child.receiveShadow = true;
          child.frustumCulled = true;
        });
        character.add(model);
        soldierTemplate = model;
        soldierAnimations = gltf.animations || [];
        soldierTemplate.traverse((child) => {
          if (!child.isMesh) return;
          child.castShadow = true;
          child.receiveShadow = true;
          child.frustumCulled = true;
          const materials = Array.isArray(child.material)
            ? child.material
            : [child.material];
          materials.forEach((material) => {
            if (!material) return;
            material.roughness = Math.max(material.roughness ?? 0.72, 0.46);
            material.envMapIntensity = 0.85;
            material.needsUpdate = true;
          });
        });
        playerRig.bones = [];
        playerRig.rest = [];
        model.traverse((child) => {
          if (!child.isBone) return;
          playerRig.bones.push(child);
          playerRig.rest.push({
            position: child.position.clone(),
            quaternion: child.quaternion.clone(),
          });
        });
        logCharacterLoad("skeleton-initialized", {
          jointCount: playerRig.bones.length,
          skinnedMeshes: (() => {
            let count = 0;
            model.traverse((child) => {
              if (child.isSkinnedMesh) count++;
            });
            return count;
          })(),
        });

        const mixer = new THREE.AnimationMixer(model);
        logCharacterLoad("animation-clips-loaded", {
          count: gltf.animations.length,
          clips: gltf.animations.map((clip) => clip.name),
        });
        const walkClip = gltf.animations.find((clip) =>
          /walk|take/i.test(clip.name),
        );
        if (!walkClip) {
          console.error("Nathan.glb has no usable walking animation.");
          clearTimeout(timeoutId);
          failPlayerLoad("Nathan.glb has no usable walking animation.");
          character.remove(model);
          return;
        }
        const walkAction = mixer.clipAction(walkClip);
        walkAction.setLoop(THREE.LoopRepeat, Infinity);
        character.userData.soldierMixer = mixer;
        character.userData.soldierActions = {
          idle: null,
          walk: walkAction,
          run: walkAction,
        };
        character.userData.soldierAnimation = "idle";
        playerRig.model = model;
        playerRig.baseScale = scale;
        clearTimeout(timeoutId);
        playerLoadState.status = "ready";
        logCharacterLoad("player-ready-state-reached", {
          hasWalkAction: !!walkAction,
          jointCount: playerRig.bones.length,
          memory: characterMemorySnapshot(),
          rendererInitMs,
        });
        setTimeout(() => optimizeCharacterTextures(model), 0);
        if (activeVehicle) applyDriverPose();
      },
      (progress) => {
        playerLoadState.bytesLoaded = progress.loaded;
        playerLoadState.totalBytes = progress.total || null;
        logCharacterLoad("download-progress", {
          loadedBytes: progress.loaded,
          totalBytes: progress.total || null,
          lengthComputable: progress.lengthComputable,
        });
      },
      (error) => {
        clearTimeout(timeoutId);
        failPlayerLoad(
          "Nathan could not be loaded. Check assets/Nathan.glb and reload.",
          error,
        );
        console.error("Could not load the Nathan player character.", error);
      },
    );
    return character;
  }

  const player = makePlayerCharacter();
  player.visible = false;
  player.position.set(0, 0, 55);
  scene.add(player);
  function setCharacterAnimation(character, name) {
    const actions = character.userData.soldierActions;
    if (!actions) return;
    if (character.userData.soldierAnimation === name) return;
    const walkAction = actions.walk;
    if (!walkAction) return;
    if (name === "idle") {
      walkAction.fadeOut(0.18);
    } else {
      walkAction.timeScale = name === "run" ? 1.9 : 1.25;
      if (character.userData.soldierAnimation === "idle") {
        walkAction.reset().fadeIn(0.18).play();
      } else if (!walkAction.isRunning()) {
        walkAction.play();
      }
    }
    character.userData.soldierAnimation = name;
  }
  function restorePlayerRigPose() {
    if (!playerRig.model) return;
    if (player.userData.soldierMixer)
      player.userData.soldierMixer.stopAllAction();
    playerRig.model.scale.setScalar(playerRig.baseScale);
    playerRig.bones.forEach((bone, index) => {
      bone.position.copy(playerRig.rest[index].position);
      bone.quaternion.copy(playerRig.rest[index].quaternion);
    });
    player.userData.soldierAnimation = "idle";
  }
  function applyDriverPose(vehicle = activeVehicle) {
    if (!playerRig.model) return;
    restorePlayerRigPose();
    if (vehicle?.type === "car")
      playerRig.model.scale.setScalar(playerRig.baseScale * 0.72);
    const bone = (pattern) =>
      playerRig.bones.find((item) => pattern.test(item.name));
    const bend = (pattern, x, y = 0, z = 0) => {
      const target = bone(pattern);
      if (!target) return;
      target.rotation.x += x;
      target.rotation.y += y;
      target.rotation.z += z;
    };
    bend(/upperleg_l_/i, -1.02, 0, 0.08);
    bend(/upperleg_r_/i, -1.02, 0, -0.08);
    bend(/lowerleg_l_/i, 1.34);
    bend(/lowerleg_r_/i, 1.34);
    bend(/foot_l_/i, -0.28);
    bend(/foot_r_/i, -0.28);
    bend(/upperarm_l_/i, -0.88, 0, -0.3);
    bend(/upperarm_r_/i, -0.88, 0, 0.3);
    bend(/lowerarm_l_/i, -0.72);
    bend(/lowerarm_r_/i, -0.72);
    if (vehicle?.group?.userData.driverMount) {
      player.updateMatrixWorld(true);
      vehicle.group.updateMatrixWorld(true);
      const handTargets =
        vehicle.type === "car"
          ? [
              vehicle.group.localToWorld(new THREE.Vector3(-0.67, 0.72, 0.9)),
              vehicle.group.localToWorld(new THREE.Vector3(-0.31, 0.72, 0.9)),
            ]
          : [
              vehicle.group.localToWorld(new THREE.Vector3(-0.4, 1.31, 0.5)),
              vehicle.group.localToWorld(new THREE.Vector3(0.4, 1.31, 0.5)),
            ];
      const solveArm = (side, target) => {
        const upper = bone(new RegExp("upperarm_" + side + "_", "i"));
        const lower = bone(new RegExp("lowerarm_" + side + "_", "i"));
        const hand = bone(new RegExp("hand_" + side + "_", "i"));
        if (
          !upper ||
          !lower ||
          !hand ||
          !lower.position.length() ||
          !hand.position.length()
        )
          return;
        const shoulder = upper.getWorldPosition(new THREE.Vector3());
        const targetVector = target.clone().sub(shoulder);
        const modelScale = playerRig.model.getWorldScale(new THREE.Vector3()).x;
        const upperLength = lower.position.length() * modelScale;
        const lowerLength = hand.position.length() * modelScale;
        const distance = Math.min(
          targetVector.length(),
          upperLength + lowerLength - 0.01,
        );
        if (distance < 0.01) return;
        const direction = targetVector.normalize();
        let bendPlane = new THREE.Vector3(0, 0, 1).addScaledVector(
          direction,
          -direction.z,
        );
        if (bendPlane.lengthSq() < 0.001)
          bendPlane.set(1, 0, 0).addScaledVector(direction, -direction.x);
        bendPlane.normalize();
        const along = THREE.MathUtils.clamp(
          (upperLength * upperLength -
            lowerLength * lowerLength +
            distance * distance) /
            (2 * distance),
          0,
          upperLength,
        );
        const bendDistance = Math.sqrt(
          Math.max(0, upperLength * upperLength - along * along),
        );
        const elbowTarget = shoulder
          .clone()
          .addScaledVector(direction, along)
          .addScaledVector(bendPlane, bendDistance);
        const parentRotation = upper.parent
          .getWorldQuaternion(new THREE.Quaternion())
          .invert();
        const upperWorldRotation = new THREE.Quaternion().setFromUnitVectors(
          lower.position.clone().normalize(),
          elbowTarget.clone().sub(shoulder).normalize(),
        );
        upper.quaternion.copy(parentRotation.multiply(upperWorldRotation));
        player.updateMatrixWorld(true);
        const elbow = lower.getWorldPosition(new THREE.Vector3());
        const lowerParentRotation = lower.parent
          .getWorldQuaternion(new THREE.Quaternion())
          .invert();
        const lowerWorldRotation = new THREE.Quaternion().setFromUnitVectors(
          hand.position.clone().normalize(),
          target.clone().sub(elbow).normalize(),
        );
        lower.quaternion.copy(lowerParentRotation.multiply(lowerWorldRotation));
        player.updateMatrixWorld(true);
      };
      solveArm("l", handTargets[0]);
      solveArm("r", handTargets[1]);
    }
    player.userData.soldierAnimation = "seated";
  }
  function applyPlayerPhoto(dataUrl) {
    const face = player.userData.face;
    if (!dataUrl) {
      if (face) {
        face.material.opacity = 0;
        face.material.map = null;
        face.material.needsUpdate = true;
      }
      $("photo-preview").textContent = "NO PHOTO";
      return;
    }
    const image = new Image();
    image.onload = () => {
      if (face) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 512;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#c28b68";
        ctx.fillRect(0, 0, 512, 512);
        const scale = Math.max(512 / image.width, 512 / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.drawImage(
          image,
          (512 - width) / 2,
          (512 - height) / 2,
          width,
          height,
        );
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        face.material.map = texture;
        face.material.opacity = 1;
        face.material.transparent = true;
        face.material.needsUpdate = true;
      } else {
        say(
          "Photo is saved for preview; the scanned character's face is unchanged.",
        );
      }
      $("photo-preview").innerHTML =
        '<img src="' + dataUrl + '" alt="Uploaded player photo">';
    };
    image.onerror = () => say("The selected photo could not be opened.");
    image.src = dataUrl;
  }
  const npcs = [];
  const npcOutfits = [
    0x8c5847, 0x566d57, 0x596176, 0xa57b48, 0x7d526d, 0x477780, 0x8b6a45,
    0x596b83,
  ];
  for (let i = 0; i < 22; i++) {
    const npc = makePerson(npcOutfits[i % npcOutfits.length]);
    npc.scale.setScalar(0.9 + rand() * 0.18);
    npc.position.set(
      (i % 2 ? 1 : -1) * (8.5 + rand() * 2.5),
      0,
      -155 + i * 12,
    );
    npc.userData = {
      legs: npc.userData.legs,
      origin: npc.position.z,
      direction: rand() > 0.5 ? 1 : -1,
      phase: rand() * 6.28,
      speed: 0.6 + rand() * 0.5,
      walking: false,
      stateClock: rand() * 2,
      walkDuration: 4 + rand() * 5,
      idleDuration: 2 + rand() * 3,
      animationState: null,
    };
    scene.add(npc);
    npcs.push(npc);
  }
  let ferrariTemplate = null;
  let ferrariLoading = false;
  const ferrariWaiters = [];
  function requestFerrariModel(onReady) {
    if (ferrariTemplate) {
      onReady(ferrariTemplate);
      return;
    }
    ferrariWaiters.push(onReady);
    if (ferrariLoading) return;
    ferrariLoading = true;
    assetLoader.load(
      "./assets/ferrari.glb",
      (gltf) => {
        ferrariTemplate = gltf.scene;
        ferrariWaiters.splice(0).forEach((ready) => ready(ferrariTemplate));
      },
      undefined,
      (error) => {
        console.error(
          "The local Ferrari model could not be loaded; no proxy car was substituted.",
          error,
        );
        ferrariWaiters.length = 0;
      },
    );
  }
  function makeVehicle(type, x, z, color, carStyle = "sports") {
    const g = new THREE.Group();
    g.position.set(x, 0.12, z);
    g.userData.vehicleType = type;
    g.userData.visualReady = type !== "car";
    scene.add(g);
    if (type === "car" && carStyle === "sports") {
      requestFerrariModel((template) => {
        const model = template.clone(true);
        const paintMaterials = [];
        model.scale.setScalar(0.9);
        model.rotation.y = Math.PI;
        model.position.y = 0.08;
        model.traverse((child) => {
          if (!child.isMesh || !child.material) return;
          child.castShadow = true;
          child.receiveShadow = true;
          child.frustumCulled = true;
          const sources = Array.isArray(child.material)
            ? child.material
            : [child.material];
          const clonedMaterials = sources.map((source) => {
            const material = source.clone();
            material.envMapIntensity = 1.15;
            if (
              /body_color/i.test(material.name) ||
              /^body$/i.test(child.name)
            ) {
              material.color.setHex(color);
              paintMaterials.push(material);
            }
            return material;
          });
          child.material = Array.isArray(child.material)
            ? clonedMaterials
            : clonedMaterials[0];
        });
        g.userData.paintMaterials = paintMaterials;
        g.add(model);
        g.userData.visualReady = true;
      });
    } else if (type === "car") {
      const styles = {
        sedan: {
          width: 1.95,
          length: 4.1,
          bodyHeight: 0.72,
          cabinWidth: 1.58,
          cabinLength: 2,
          cabinHeight: 0.72,
          cabinY: 1.42,
        },
        suv: {
          width: 2.08,
          length: 4.45,
          bodyHeight: 0.82,
          cabinWidth: 1.78,
          cabinLength: 2.55,
          cabinHeight: 1.02,
          cabinY: 1.58,
        },
        taxi: {
          width: 1.95,
          length: 4.1,
          bodyHeight: 0.72,
          cabinWidth: 1.58,
          cabinLength: 2,
          cabinHeight: 0.72,
          cabinY: 1.42,
          roofSign: true,
        },
        van: {
          width: 2.05,
          length: 4.8,
          bodyHeight: 0.82,
          cabinWidth: 1.78,
          cabinLength: 2.85,
          cabinHeight: 1.12,
          cabinY: 1.67,
        },
        pickup: {
          width: 2.08,
          length: 4.9,
          bodyHeight: 0.76,
          cabinWidth: 1.76,
          cabinLength: 2.2,
          cabinHeight: 0.82,
          cabinY: 1.48,
          cargoBed: true,
        },
        hatchback: {
          width: 1.86,
          length: 3.7,
          bodyHeight: 0.67,
          cabinWidth: 1.62,
          cabinLength: 2.05,
          cabinHeight: 0.77,
          cabinY: 1.38,
        },
      };
      const style = styles[carStyle] || styles.sedan;
      const paint = mat(color, 0.38, { metalness: 0.28 });
      g.userData.paintMaterials = [paint];
      const glass = mat(0x263e48, 0.24, { metalness: 0.12 });
      const rubber = mat(0x171a1a, 0.84);
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(style.width, style.bodyHeight, style.length),
        paint,
      );
      body.position.y = 0.78;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);
      const cabin = new THREE.Mesh(
        new THREE.BoxGeometry(
          style.cabinWidth,
          style.cabinHeight,
          style.cabinLength,
        ),
        glass,
      );
      cabin.position.set(0, style.cabinY, -0.18);
      cabin.castShadow = true;
      g.add(cabin);
      if (style.cargoBed) {
        const bedFloor = mat(0x3d4442, 0.72);
        box(g, [1.78, 0.12, 1.4], bedFloor, [0, 1.18, -1.62]);
        box(g, [0.14, 0.55, 1.45], paint, [-0.91, 1.42, -1.62]);
        box(g, [0.14, 0.55, 1.45], paint, [0.91, 1.42, -1.62]);
        box(g, [1.82, 0.55, 0.14], paint, [0, 1.42, -2.35]);
      }
      const wheelbase = style.length * 0.29;
      for (const zWheel of [-wheelbase, wheelbase]) {
        for (const side of [-1, 1]) {
          const wheel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.38, 0.38, 0.18, 20),
            rubber,
          );
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(side * (style.width / 2), 0.42, zWheel);
          wheel.castShadow = true;
          g.add(wheel);
        }
      }
      const lampMaterial = mat(0xe4d8b5, 0.3, {
        emissive: 0xf2dca6,
        emissiveIntensity: 0.18,
      });
      for (const side of [-1, 1]) {
        const headlamp = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.2, 0.08),
          lampMaterial,
        );
        headlamp.position.set(
          side * style.width * 0.32,
          0.94,
          style.length / 2 + 0.045,
        );
        g.add(headlamp);
      }
      if (style.roofSign) {
        const roofSign = new THREE.Mesh(
          new THREE.BoxGeometry(0.82, 0.2, 0.34),
          mat(0xe8c957, 0.55),
        );
        roofSign.position.set(
          0,
          style.cabinY + style.cabinHeight / 2 + 0.12,
          -0.16,
        );
        g.add(roofSign);
      }
      g.userData.visualReady = true;
    } else {
      const metal = mat(0x343b3a, 0.38, { metalness: 0.7 });
      const rubber = mat(0x171a1a, 0.88);
      const seat = mat(0x272523, 0.74);
      const wheelGeometry = new THREE.CylinderGeometry(0.39, 0.39, 0.16, 28);
      for (const zWheel of [-0.82, 0.82]) {
        const wheel = new THREE.Mesh(wheelGeometry, rubber);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(0, 0.4, zWheel);
        wheel.castShadow = true;
        wheel.receiveShadow = true;
        g.add(wheel);
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.24, 0.175, 24),
          metal,
        );
        disc.rotation.z = Math.PI / 2;
        disc.position.copy(wheel.position);
        g.add(disc);
      }
      const tank = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 24, 16),
        mat(color, 0.32, { metalness: 0.34 }),
      );
      tank.scale.set(0.88, 0.56, 1.2);
      tank.position.set(0, 1.07, 0.28);
      tank.castShadow = true;
      g.add(tank);
      const seatMesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.28, 0.58, 4, 12),
        seat,
      );
      seatMesh.rotation.x = Math.PI / 2;
      seatMesh.scale.set(1, 0.55, 1);
      seatMesh.position.set(0, 1.03, -0.2);
      g.add(seatMesh);
      const engine = new THREE.Mesh(
        new THREE.CylinderGeometry(0.27, 0.3, 0.5, 20),
        mat(0x555b59, 0.55, { metalness: 0.58 }),
      );
      engine.rotation.z = Math.PI / 2;
      engine.position.set(0, 0.75, -0.1);
      g.add(engine);
      const connect = (a, b, radius, material) => {
        const start = new THREE.Vector3(...a);
        const end = new THREE.Vector3(...b);
        const direction = end.clone().sub(start);
        const tube = new THREE.Mesh(
          new THREE.CylinderGeometry(radius, radius, direction.length(), 10),
          material,
        );
        tube.position.copy(start).add(end).multiplyScalar(0.5);
        tube.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          direction.normalize(),
        );
        tube.castShadow = true;
        g.add(tube);
      };
      connect([0, 0.48, 0.7], [0, 1.18, 0.54], 0.055, metal);
      connect([0, 0.48, -0.68], [0, 1.05, -0.45], 0.06, metal);
      connect([0, 1.2, 0.55], [0, 0.72, -0.15], 0.045, metal);
      connect([0, 0.5, -0.7], [0, 0.73, -0.2], 0.045, metal);
      const headlamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 20, 12),
        mat(0xd2d3c9, 0.22, { emissive: 0xffdc9b, emissiveIntensity: 0.3 }),
      );
      headlamp.scale.set(1, 0.78, 0.62);
      headlamp.position.set(0, 1.13, 0.78);
      g.add(headlamp);
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 1.08, 12),
        metal,
      );
      handle.rotation.z = Math.PI / 2;
      handle.position.set(0, 1.31, 0.48);
      g.add(handle);
      const exhaust = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.09, 0.85, 14),
        metal,
      );
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.set(0.32, 0.52, -0.25);
      g.add(exhaust);
      for (const side of [-1, 1]) {
        connect(
          [side * 0.04, 0.4, -0.82],
          [side * 0.04, 0.4, 0.82],
          0.012,
          materials.white,
        );
      }
    }
    const driverMount = new THREE.Group();
    driverMount.name = "DriverSeatMount";
    driverMount.position.set(
      type === "car" ? -0.48 : 0,
      type === "car" ? -0.42 : -0.05,
      type === "car" ? 0.35 : -0.12,
    );
    g.add(driverMount);
    g.userData.driverMount = driverMount;
    return g;
  }
  const vehicles = [
    {
      id: "bike",
      type: "bike",
      name: "CITY BIKE",
      group: makeVehicle("bike", 5, 17, 0xc36a3d),
      x: 5,
      z: 17,
      speed: 0,
      color: "#c36a3d",
    },
    {
      id: "sports",
      type: "car",
      name: "HILL CAR",
      group: makeVehicle("car", -5, 35, 0x526f72, "sports"),
      x: -5,
      z: 35,
      speed: 0,
      color: "#526f72",
    },
    {
      id: "sedan",
      type: "car",
      name: "CITY SEDAN",
      group: makeVehicle("car", 6, -8, 0x657a89, "sedan"),
      x: 6,
      z: -8,
      speed: 0,
    },
    {
      id: "suv",
      type: "car",
      name: "HILL SUV",
      group: makeVehicle("car", -6, -54, 0x65745c, "suv"),
      x: -6,
      z: -54,
      speed: 0,
    },
    {
      id: "taxi",
      type: "car",
      name: "SHIMLA TAXI",
      group: makeVehicle("car", 6, -96, 0xc3a64f, "taxi"),
      x: 6,
      z: -96,
      speed: 0,
    },
    {
      id: "van",
      type: "car",
      name: "HILL VAN",
      group: makeVehicle("car", -6, 76, 0x8c7661, "van"),
      x: -6,
      z: 76,
      speed: 0,
    },
    {
      id: "ferrari-rosso",
      type: "car",
      name: "FERRARI ROSSO",
      group: makeVehicle("car", 0, 0, 0xc82035, "sports"),
      speed: 0,
      garageOnly: true,
    },
    {
      id: "ferrari-cobalt",
      type: "car",
      name: "FERRARI COBALT",
      group: makeVehicle("car", 0, 0, 0x2365b5, "sports"),
      speed: 0,
      garageOnly: true,
    },
    {
      id: "ferrari-pearl",
      type: "car",
      name: "FERRARI PEARL",
      group: makeVehicle("car", 0, 0, 0xe1e3dc, "sports"),
      speed: 0,
      garageOnly: true,
    },
    {
      id: "pickup",
      type: "car",
      name: "HILL PICKUP",
      group: makeVehicle("car", 0, 0, 0xb86435, "pickup"),
      speed: 0,
      garageOnly: true,
    },
    {
      id: "hatchback",
      type: "car",
      name: "CITY HATCHBACK",
      group: makeVehicle("car", 0, 0, 0x43866d, "hatchback"),
      speed: 0,
      garageOnly: true,
    },
  ];
  vehicles.forEach((vehicle) => {
    vehicle.group.userData.vehicleId = vehicle.id;
    if (vehicle.garageOnly) vehicle.group.visible = false;
  });
  const traffic = [];
  const trafficStyles = ["sports", "sedan", "suv", "taxi", "van"];
  const trafficStartZ = [-155, -130, -105, -78, -48, -20];
  for (let i = 0; i < 6; i++) {
    const lane = i % 2 ? -3.2 : 3.2;
    const car = makeVehicle(
      "car",
      lane,
      trafficStartZ[i],
      [0x6a7478, 0x8d3d32, 0x415f78, 0xb5a174][i % 4],
      trafficStyles[i % trafficStyles.length],
    );
    car.rotation.y = i % 2 ? Math.PI : 0;
    car.userData.trafficDirection = i % 2 ? -1 : 1;
    car.userData.trafficSpeed = 4.2 + (i % 5) * 0.42;
    car.userData.isTraffic = true;
    traffic.push(car);
  }
  let activeVehicle = null,
    vehicleTransition = null,
    playing = false,
    paused = false,
    cash = 850,
    stamina = 100,
    health = 100;
  const remotePlayers = new Map();
  const rewardedOnlineTasks = new Set();
  let multiplayerSocket = null,
    multiplayerClientId = null,
    multiplayerRoomCode = "",
    multiplayerIsHost = false,
    multiplayerRoster = [],
    multiplayerAssignment = null,
    multiplayerCompletionSent = false,
    lastMultiplayerStateSent = 0;
  let cameraYaw = 0,
    cameraPitch = 0.48,
    cameraDistance = 3.2,
    cameraDragging = false,
    lastPointerX = 0,
    lastPointerY = 0;
  let worldTime = 0.53,
    weather = 0,
    missionStage = 0,
    toastTimer = 0,
    controlsInstructionsShown = false;
  const graphicsPresets = [
    {
      name: "LOW",
      maxWidth: isTouchDevice ? 1024 : 1280,
      maxHeight: isTouchDevice ? 640 : 720,
      pixelRatio: isTouchDevice ? 0.85 : 1,
      shadows: false,
      ssao: false,
      bloom: false,
      terrainSegments: isTouchDevice ? 64 : 80,
      buildingDistance: isTouchDevice ? 210 : 260,
      buildingDetailDistance: isTouchDevice ? 44 : 58,
      npcVisibleDistance: isTouchDevice ? 115 : 145,
      npcAnimationDistance: isTouchDevice ? 56 : 72,
      trafficCount: isTouchDevice ? 1 : 2,
    },
    {
      name: "MEDIUM",
      maxWidth: 1600,
      maxHeight: 900,
      pixelRatio: isTouchDevice ? 0.9 : 1,
      shadows: true,
      ssao: false,
      bloom: false,
      terrainSegments: 120,
      buildingDistance: 470,
      buildingDetailDistance: 155,
      npcVisibleDistance: 205,
      npcAnimationDistance: 112,
      trafficCount: 4,
    },
    {
      name: "HIGH",
      maxWidth: Infinity,
      maxHeight: Infinity,
      pixelRatio: Math.min(devicePixelRatio, isTouchDevice ? 0.9 : 1.15),
      shadows: true,
      ssao: true,
      bloom: true,
      terrainSegments: 160,
      buildingDistance: 760,
      buildingDetailDistance: 250,
      npcVisibleDistance: 320,
      npcAnimationDistance: 190,
      trafficCount: 6,
    },
  ];
  let measuredFps = 0;
  let frameCount = 0;
  let fpsWindowStarted = performance.now();
  let lastLowFrameTimestamp = 0;
  let lastLodUpdate = 0;
  let lastMapUpdate = 0;
  let lastTimeOfDayUpdate = 0;
  function renderDimensions(profile) {
    const scale = Math.min(
      1,
      profile.maxWidth / innerWidth,
      profile.maxHeight / innerHeight,
    );
    return {
      width: Math.max(1, Math.floor(innerWidth * scale)),
      height: Math.max(1, Math.floor(innerHeight * scale)),
    };
  }
  function applyGraphicsPreset(index, persist = true) {
    quality = THREE.MathUtils.clamp(Math.round(index), 0, 2);
    const profile = graphicsPresets[quality];
    const ratio = profile.pixelRatio;
    const size = renderDimensions(profile);
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.width, size.height, false);
    composer.setPixelRatio(ratio);
    composer.setSize(size.width, size.height);
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    renderer.shadowMap.enabled = profile.shadows;
    renderer.shadowMap.autoUpdate = profile.shadows;
    sun.castShadow = profile.shadows;
    if (profile.shadows) {
      const resolution = quality === 1 ? 768 : 1536;
      sun.shadow.mapSize.set(resolution, resolution);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    aoPass.enabled = profile.ssao;
    bloom.enabled = profile.bloom;
    bloom.strength = quality === 2 ? 0.12 : 0;
    resizeOcclusionPass();
    if (terrainGeometry.attributes.position.count !==
        (profile.terrainSegments + 1) ** 2) {
      const nextGeometry = buildTerrainGeometry(profile.terrainSegments);
      ground.geometry = nextGeometry;
      terrainGeometry.dispose();
      terrainGeometry = nextGeometry;
    }
    $("quality-btn").textContent =
      profile.name + " · " + size.width + "×" + size.height;
    const fpsValue = $("fps-value");
    if (fpsValue) fpsValue.textContent = "— FPS";
    updateGraphicsLods(performance.now());
    if (persist) {
      try {
        localStorage.setItem("rli-graphics-preset", String(quality));
      } catch (error) {
        console.warn("Graphics preference could not be saved.", error);
      }
    }
  }
  function updateGraphicsLods(now) {
    if (now - lastLodUpdate < 500) return;
    lastLodUpdate = now;
    const profile = graphicsPresets[quality];
    architectureGroups.forEach((building) => {
      const distance = Math.hypot(
        building.position.x - player.position.x,
        building.position.z - player.position.z,
      );
      building.visible = distance <= profile.buildingDistance;
      const detailsVisible = distance <= profile.buildingDetailDistance;
      building.userData.lodDetails?.forEach((detail) => {
        detail.visible = detailsVisible;
      });
    });
    npcs.forEach((npc) => {
      const distance = Math.hypot(
        npc.position.x - player.position.x,
        npc.position.z - player.position.z,
      );
      npc.visible = distance <= profile.npcVisibleDistance;
    });
    traffic.forEach((vehicle, index) => {
      vehicle.visible = index < profile.trafficCount;
    });
  }
  const keys = Object.create(null);
  let touchMoveX = 0;
  let touchMoveY = 0;
  let moveStickPointerId = null;
  function resetTouchStick() {
    touchMoveX = 0;
    touchMoveY = 0;
    $("move-stick")?.classList.remove("active");
    const knob = $("move-stick-knob");
    if (knob) {
      knob.style.setProperty("--stick-x", "0px");
      knob.style.setProperty("--stick-y", "0px");
    }
  }
  const missionTargets = [
    { name: "Market Square", x: -8, z: -31 },
    { name: "Pine View Hotel", x: 17, z: 42 },
    { name: "Ridge Lookout", x: 0, z: -145 },
    { name: "City Hospital", x: -54, z: -93, radius: 20, reward: 250 },
    { name: "Himalayan Temple", x: -96, z: 94, radius: 24, reward: 350 },
    { name: "Skyline Tower", x: 193, z: 68, radius: 25, reward: 500 },
  ];
  const drivingTasks = {
    3: {
      start: [0, -92],
      checkpoints: [
        [-14, -91],
        [-34, -89],
        [-54, -93],
      ],
      timeLimit: 90,
    },
    4: {
      start: [-2, 65],
      checkpoints: [
        [-18, 72],
        [-54, 88],
        [-96, 94],
      ],
      timeLimit: 150,
    },
    5: {
      start: [0, 70],
      checkpoints: [
        [38, 80],
        [112, 91],
        [176, 72],
        [193, 68],
      ],
      timeLimit: 210,
    },
  };
  let drivingTaskState = null;
  const weatherNames = ["CLEAR", "RAIN", "SNOW"];
  const missionInfo = [
    [
      "A city to call home",
      "Pick up the marked parcel box at the market stall.",
      "",
    ],
    [
      "First delivery",
      "Take the parcel to Pine View Hotel. Follow the gold marker.",
      "REWARD · ₹350",
    ],
    [
      "A view worth sharing",
      "Ride or walk up to the Ridge Lookout.",
      "REWARD · ₹500",
    ],
    [
      "Hospital supply run",
      "Drive the west road through every checkpoint to City Hospital.",
      "DRIVING TASK · ₹250",
    ],
    [
      "Temple road trip",
      "Drive through every Temple Road checkpoint to the gate.",
      "DRIVING TASK · ₹350",
    ],
    [
      "Skyline delivery",
      "Follow every Skyline Ridge checkpoint to the tower overlook.",
      "DRIVING TASK · ₹500",
    ],
    [
      "Local legend",
      "You know your way around. Keep exploring the Queen of Hills.",
      "FREE ROAM",
    ],
  ];
  function updateCheckpointGate() {
    const task = drivingTasks[missionStage];
    if (!task || !drivingTaskState || drivingTaskState.stage !== missionStage) {
      checkpointGate.visible = false;
      return;
    }
    const checkpoint = task.checkpoints[drivingTaskState.checkpointIndex];
    if (!checkpoint) {
      checkpointGate.visible = false;
      return;
    }
    const previous =
      drivingTaskState.checkpointIndex === 0
        ? task.start
        : task.checkpoints[drivingTaskState.checkpointIndex - 1];
    const directionX = checkpoint[0] - previous[0];
    const directionZ = checkpoint[1] - previous[1];
    checkpointGate.position.set(
      checkpoint[0],
      terrainHeight(checkpoint[0], checkpoint[1]),
      checkpoint[1],
    );
    checkpointGate.rotation.y = Math.atan2(directionX, directionZ);
    checkpointGate.visible = true;
  }
  function updateDriveStatus() {
    const status = $("drive-status");
    const task = drivingTasks[missionStage];
    if (!task) {
      status.hidden = true;
      checkpointGate.visible = false;
      return;
    }
    if (!drivingTaskState || drivingTaskState.stage !== missionStage) {
      drivingTaskState = {
        stage: missionStage,
        checkpointIndex: 0,
        timeLeft: task.timeLimit,
      };
    }
    const remaining = Math.max(0, Math.ceil(drivingTaskState.timeLeft));
    const clockText =
      String(Math.floor(remaining / 60)).padStart(2, "0") +
      ":" +
      String(remaining % 60).padStart(2, "0");
    status.textContent = activeVehicle
      ? "CHECKPOINT " +
        (drivingTaskState.checkpointIndex + 1) +
        "/" +
        task.checkpoints.length +
        " · " +
        clockText
      : "GET IN A VEHICLE · " + task.checkpoints.length + " CHECKPOINTS";
    status.hidden = false;
    updateCheckpointGate();
  }
  function setMission() {
    const row = missionInfo[missionStage] || missionInfo[6];
    $("mission-title").textContent = row[0];
    $("mission-copy").textContent = row[1];
    const missionReward = $("mission-reward");
    missionReward.textContent = row[2];
    missionReward.hidden = !row[2];
    updateDriveStatus();
  }
  function say(text, duration = 2800) {
    const toast = $("toast");
    toast.textContent = text;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), duration);
  }
  function showFirstTimeControls() {
    if (controlsInstructionsShown) return false;
    controlsInstructionsShown = true;
    try {
      if (localStorage.getItem("rli-controls-seen") === "1") return false;
      localStorage.setItem("rli-controls-seen", "1");
    } catch (error) {
      console.warn("First-time controls preference could not be saved.", error);
    }
    return true;
  }
  function save() {
    try {
      localStorage.setItem(
        "rli-save",
        JSON.stringify({
          cash,
          missionStage,
          worldTime,
          player: {
            x: player.position.x,
            z: player.position.z,
            rotation: player.rotation.y,
          },
          vehicle: activeVehicle ? activeVehicle.id : "walk",
          vehiclePosition: activeVehicle
            ? {
                x: activeVehicle.group.position.x,
                y: activeVehicle.group.position.y,
                z: activeVehicle.group.position.z,
                rotation: activeVehicle.group.rotation.y,
              }
            : null,
        }),
      );
      $("continue-game").disabled = false;
      say("Progress saved on this device.");
    } catch (error) {
      say("Could not save progress in this browser.");
      console.error(error);
    }
  }
  function loadSave() {
    try {
      const data = JSON.parse(localStorage.getItem("rli-save") || "null");
      if (!data) return false;
      cash = Number.isFinite(data.cash) ? data.cash : 850;
      missionStage = Math.min(6, Math.max(0, Number(data.missionStage) || 0));
      worldTime = Number.isFinite(data.worldTime) ? data.worldTime : 0.53;
      if (
        data.player &&
        Number.isFinite(data.player.x) &&
        Number.isFinite(data.player.z)
      ) {
        player.position.set(
          data.player.x,
          terrainHeight(data.player.x, data.player.z),
          data.player.z,
        );
        if (Number.isFinite(data.player.rotation))
          player.rotation.y = data.player.rotation;
      }
      const savedVehicleId = data.vehicle === "car" ? "sports" : data.vehicle;
      activeVehicle =
        vehicles.find((vehicle) => vehicle.id === savedVehicleId) || null;
      if (activeVehicle) {
        const saved = data.vehiclePosition;
        activeVehicle.group.position.set(
          Number.isFinite(saved?.x) ? saved.x : player.position.x + 2.3,
          Number.isFinite(saved?.y)
            ? saved.y
            : terrainHeight(player.position.x + 2.3, player.position.z) + 0.12,
          Number.isFinite(saved?.z) ? saved.z : player.position.z + 1.5,
        );
        if (Number.isFinite(saved?.rotation))
          activeVehicle.group.rotation.y = saved.rotation;
        activeVehicle.group.visible = true;
        player.visible = true;
        syncDriverToVehicle();
        applyDriverPose(activeVehicle);
      } else {
        activeVehicle = null;
        player.visible = true;
        restorePlayerRigPose();
      }
      vehicleTransition = null;
      return true;
    } catch (error) {
      console.warn("Save data could not be read.", error);
      return false;
    }
  }
  function startGame(continuing = false) {
    if (playerLoadState.status !== "ready") {
      say(
        playerLoadState.status === "failed"
          ? "The player model failed to load. Check assets/Nathan.glb and reload."
          : "The player model is still loading.",
      );
      return;
    }
    if (continuing) loadSave();
    syncParcelProps();
    if (continuing && activeVehicle) {
      recoverVehiclePosition(activeVehicle);
      syncDriverToVehicle();
    }
    playing = true;
    paused = false;
    $("main-menu").classList.add("hidden");
    $("hud").classList.add("active");
    if (!activeVehicle) player.visible = true;
    setMission();
    $("cash").textContent = cash.toLocaleString("en-IN");
    if (innerWidth > 700 && matchMedia("(pointer:fine)").matches)
      renderer.domElement.requestPointerLock?.();
    if (showFirstTimeControls()) {
      const touchControls = matchMedia("(pointer: coarse)").matches;
      say(
        touchControls
          ? "Use the joystick to move, drag to look, ACTION to interact, and RUN to sprint."
          : "WASD / arrows move · Mouse looks · E interacts · ESC pauses.",
        7000,
      );
    } else {
      say(
        continuing
          ? "Welcome back to Shimla."
          : "Welcome to Shimla. The day's yours.",
      );
    }
  }
  $("new-game").onclick = () => {
    cash = 850;
    missionStage = 0;
    syncParcelProps();
    worldTime = 0.53;
    cameraYaw = 0;
    activeVehicle = null;
    vehicleTransition = null;
    restorePlayerRigPose();
    player.visible = true;
    player.position.set(0, 0, 55);
    applyTime();
    startGame();
  };
  $("continue-game").onclick = () => startGame(true);
  $("character-menu").onclick = () =>
    $("character-overlay").classList.add("show");
  $("settings-menu").onclick = () =>
    $("settings-overlay").classList.add("show");
  $("multiplayer-menu").onclick = () =>
    $("multiplayer-overlay").classList.add("show");
  $("pause-multiplayer-btn").onclick = () =>
    $("multiplayer-overlay").classList.add("show");
  $("pause-settings-btn").onclick = () =>
    $("settings-overlay").classList.add("show");
  $("garage-menu").onclick = () => $("garage-overlay").classList.add("show");
  $("character-close").onclick = () =>
    $("character-overlay").classList.remove("show");
  $("photo-upload").onchange = (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      say("Please choose an image file.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      say("Please choose a photo smaller than 12 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 512;
        const ctx = canvas.getContext("2d");
        const scale = Math.max(512 / image.width, 512 / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.fillStyle = "#c28b68";
        ctx.fillRect(0, 0, 512, 512);
        ctx.drawImage(
          image,
          (512 - width) / 2,
          (512 - height) / 2,
          width,
          height,
        );
        const compactPhoto = canvas.toDataURL("image/jpeg", 0.82);
        try {
          localStorage.setItem("rli-photo", compactPhoto);
          applyPlayerPhoto(compactPhoto);
          say("Photo applied to your walking character.");
        } catch (error) {
          say("The photo is too large for browser storage.");
          console.warn(error);
        }
      };
      image.onerror = () => say("The selected photo could not be opened.");
      image.src = reader.result;
    };
    reader.onerror = () => say("The photo could not be read.");
    reader.readAsDataURL(file);
  };
  $("photo-remove").onclick = () => {
    try {
      localStorage.removeItem("rli-photo");
    } catch (error) {
      console.warn(error);
    }
    applyPlayerPhoto("");
    $("photo-upload").value = "";
    say("Character photo removed.");
  };
  $("settings-close").onclick = () =>
    $("settings-overlay").classList.remove("show");
  $("multiplayer-close-btn").onclick = () =>
    $("multiplayer-overlay").classList.remove("show");
  $("create-room-btn").onclick = () => connectMultiplayer("create");
  $("join-room-btn").onclick = () => connectMultiplayer("join");
  $("leave-room-btn").onclick = () => multiplayerSocket?.close();
  $("assign-task-btn").onclick = () => {
    if (!multiplayerIsHost || !multiplayerSocket) return;
    multiplayerSocket.send(
      JSON.stringify({
        type: "assign",
        playerId: $("multiplayer-assignee").value,
        taskId: $("multiplayer-task-choice").value,
      }),
    );
    setMultiplayerStatus("Sending task assignment…");
  };
  $("garage-close").onclick = () =>
    $("garage-overlay").classList.remove("show");
  $("resume-btn").onclick = () => {
    paused = false;
    $("pause-overlay").classList.remove("show");
  };
  $("save-btn").onclick = () => {
    save();
    paused = false;
    $("pause-overlay").classList.remove("show");
  };
  $("quit-btn").onclick = () => {
    save();
    paused = false;
    playing = false;
    activeVehicle = null;
    player.visible = true;
    $("pause-overlay").classList.remove("show");
    $("hud").classList.remove("active");
    $("main-menu").classList.remove("hidden");
    document.exitPointerLock?.();
  };
  $("weather-btn").onclick = () => {
    weather = (weather + 1) % weatherNames.length;
    updateWeather();
  };
  $("time-btn").onclick = () => {
    worldTime = (worldTime + 0.28) % 1;
    applyTime();
  };
  $("quality-btn").onclick = () => {
    applyGraphicsPreset((quality + 1) % graphicsPresets.length);
  };
  $("bike-choice").onclick = () => {
    chooseVehicle("bike");
    $("garage-overlay").classList.remove("show");
  };
  $("car-choice").onclick = () => {
    chooseVehicle("car");
    $("garage-overlay").classList.remove("show");
  };
  for (const [buttonId, vehicleId] of [
    ["sedan-choice", "sedan"],
    ["suv-choice", "suv"],
    ["taxi-choice", "taxi"],
    ["van-choice", "van"],
    ["ferrari-rosso-choice", "ferrari-rosso"],
    ["ferrari-cobalt-choice", "ferrari-cobalt"],
    ["ferrari-pearl-choice", "ferrari-pearl"],
    ["pickup-choice", "pickup"],
    ["hatchback-choice", "hatchback"],
  ]) {
    $(buttonId).onclick = () => {
      chooseVehicle(vehicleId);
      $("garage-overlay").classList.remove("show");
    };
  }
  function chooseVehicle(vehicleId) {
    if (activeVehicle) {
      activeVehicle.group.visible = true;
      activeVehicle = null;
    }
    const v = vehicles.find(
      (item) => item.id === vehicleId || item.type === vehicleId,
    );
    if (v) {
      vehicles.forEach((vehicle) => {
        if (vehicle.garageOnly && vehicle !== v)
          vehicle.group.visible = false;
      });
      v.group.position.set(
        player.position.x + 2.3,
        terrainHeight(player.position.x + 2.3, player.position.z + 1.5) + 0.12,
        player.position.z + 1.5,
      );
      v.group.visible = true;
      v.group.rotation.y = player.rotation.y;
      say(v.name + " ready nearby.");
    }
  }
  function makeMultiplayerNameTag(name, color) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "rgba(7, 14, 17, 0.82)";
    ctx.fillRect(10, 20, 492, 88);
    ctx.strokeStyle = new THREE.Color(color).getStyle();
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 20, 492, 88);
    ctx.fillStyle = "#edf2eb";
    ctx.font = "600 46px Segoe UI, Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name, 256, 64, 450);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
      }),
    );
    label.scale.set(3.4, 0.85, 1);
    label.renderOrder = 10;
    return label;
  }
  function createRemotePlayer(state) {
    const color = Number.isFinite(state.color) ? state.color : 0x75cbd5;
    const avatar = makePerson(color);
    scene.add(avatar);
    const car = makeVehicle("car", state.x, state.z, color, "sedan");
    const bike = makeVehicle("bike", state.x, state.z, color);
    car.visible = false;
    bike.visible = false;
    const nameTag = makeMultiplayerNameTag(state.name || "Player", color);
    scene.add(nameTag);
    const remote = {
      id: state.id,
      name: state.name || "Player",
      color,
      avatar,
      car,
      bike,
      nameTag,
      x: Number.isFinite(state.x) ? state.x : 0,
      z: Number.isFinite(state.z) ? state.z : 0,
      yaw: Number.isFinite(state.yaw) ? state.yaw : 0,
      targetX: Number.isFinite(state.x) ? state.x : 0,
      targetZ: Number.isFinite(state.z) ? state.z : 0,
      targetYaw: Number.isFinite(state.yaw) ? state.yaw : 0,
      vehicle: state.vehicle || "walk",
    };
    remotePlayers.set(remote.id, remote);
    return remote;
  }
  function updateRemotePlayerState(state) {
    if (!state || !state.id || state.id === multiplayerClientId) return;
    const remote = remotePlayers.get(state.id) || createRemotePlayer(state);
    remote.targetX = Number.isFinite(state.x) ? state.x : remote.targetX;
    remote.targetZ = Number.isFinite(state.z) ? state.z : remote.targetZ;
    remote.targetYaw = Number.isFinite(state.yaw)
      ? state.yaw
      : remote.targetYaw;
    remote.vehicle = state.vehicle || "walk";
  }
  function removeRemotePlayer(id) {
    const remote = remotePlayers.get(id);
    if (!remote) return;
    for (const group of [remote.avatar, remote.car, remote.bike]) {
      scene.remove(group);
      group.traverse((part) => part.geometry?.dispose());
    }
    scene.remove(remote.nameTag);
    remote.nameTag.material.map?.dispose();
    remote.nameTag.material.dispose();
    remotePlayers.delete(id);
  }
  function updateRemotePlayers(dt) {
    const blend = 1 - Math.exp(-dt * 12);
    remotePlayers.forEach((remote) => {
      remote.x += (remote.targetX - remote.x) * blend;
      remote.z += (remote.targetZ - remote.z) * blend;
      const yawDelta = Math.atan2(
        Math.sin(remote.targetYaw - remote.yaw),
        Math.cos(remote.targetYaw - remote.yaw),
      );
      remote.yaw += yawDelta * blend;
      const y = terrainHeight(remote.x, remote.z);
      const driving = remote.vehicle === "car" || remote.vehicle === "bike";
      remote.avatar.visible = !driving;
      remote.car.visible = remote.vehicle === "car";
      remote.bike.visible = remote.vehicle === "bike";
      remote.avatar.position.set(remote.x, y, remote.z);
      remote.avatar.rotation.y = remote.yaw;
      remote.car.position.set(remote.x, y + 0.12, remote.z);
      remote.bike.position.set(remote.x, y + 0.12, remote.z);
      remote.car.rotation.y = remote.yaw;
      remote.bike.rotation.y = remote.yaw;
      remote.nameTag.position.set(
        remote.x,
        y + (driving ? 3.25 : 2.25),
        remote.z,
      );
    });
  }
  function updateMultiplayerTaskHud() {
    const hud = $("multiplayer-task-hud");
    const assignment = multiplayerAssignment;
    if (!assignment) {
      hud.hidden = true;
      return;
    }
    $("multiplayer-task-title").textContent = assignment.title;
    $("multiplayer-task-copy").textContent = assignment.completed
      ? "Complete · ₹" + assignment.reward + " earned"
      : assignment.requiresVehicle
        ? "Drive to the blue map marker"
        : "Reach the blue map marker";
    hud.hidden = false;
  }
  function setMultiplayerStatus(message) {
    $("multiplayer-status").textContent = message;
  }
  function updateMultiplayerOverlay(players = multiplayerRoster) {
    multiplayerRoster = players;
    const self = players.find((player) => player.id === multiplayerClientId);
    multiplayerIsHost = !!self?.isHost;
    const roomPanel = $("multiplayer-room-panel");
    roomPanel.hidden = !multiplayerRoomCode;
    $("multiplayer-room-heading").textContent = multiplayerRoomCode
      ? "ROOM " + multiplayerRoomCode + (multiplayerIsHost ? " · HOST" : "")
      : "";
    $("multiplayer-host-controls").hidden = !multiplayerIsHost;
    const rosterElement = $("multiplayer-roster");
    rosterElement.replaceChildren();
    const assignee = $("multiplayer-assignee");
    assignee.replaceChildren();
    players.forEach((player) => {
      if (player.id !== multiplayerClientId) updateRemotePlayerState(player);
      const row = document.createElement("div");
      row.className = "multiplayer-player-row";
      const label = document.createElement("span");
      label.textContent =
        player.name + (player.isHost ? " · HOST" : "") +
        (player.id === multiplayerClientId ? " · YOU" : "");
      const task = document.createElement("span");
      task.className = "multiplayer-player-task";
      task.textContent = player.assignment
        ? player.assignment.completed
          ? "TASK DONE"
          : player.assignment.title
        : "No task";
      row.append(label, task);
      rosterElement.append(row);
      const option = document.createElement("option");
      option.value = player.id;
      option.textContent = player.name + (player.id === multiplayerClientId ? " (you)" : "");
      assignee.append(option);
    });
    const nextAssignment = self?.assignment || null;
    if (multiplayerAssignment?.id !== nextAssignment?.id)
      multiplayerCompletionSent = false;
    multiplayerAssignment = nextAssignment;
    updateMultiplayerTaskHud();
    const onlineCount = players.length;
    if (multiplayerRoomCode)
      setMultiplayerStatus(onlineCount + " player" + (onlineCount === 1 ? "" : "s") + " connected.");
  }
  function handleMultiplayerMessage(message) {
    if (message.type === "joined") {
      multiplayerClientId = message.playerId;
      multiplayerRoomCode = message.room;
      multiplayerIsHost = !!message.isHost;
      $("multiplayer-room-code").value = message.room;
      updateMultiplayerOverlay(message.players || []);
      return;
    }
    if (message.type === "roster") {
      multiplayerRoster = message.players || [];
      updateMultiplayerOverlay(multiplayerRoster);
      return;
    }
    if (message.type === "state") {
      updateRemotePlayerState(message.player);
      return;
    }
    if (message.type === "task-assigned") {
      setMultiplayerStatus("Task assigned to " + message.playerName + ".");
      return;
    }
    if (message.type === "task-completed") {
      const assignment = message.assignment;
      if (
        message.playerId === multiplayerClientId &&
        assignment &&
        !rewardedOnlineTasks.has(assignment.id)
      ) {
        rewardedOnlineTasks.add(assignment.id);
        cash += assignment.reward;
        $("cash").textContent = cash.toLocaleString("en-IN");
        say("Online task complete · ₹" + assignment.reward + " earned.");
      }
      return;
    }
    if (message.type === "error") {
      setMultiplayerStatus(message.message || "Multiplayer error.");
      if (!multiplayerClientId) multiplayerSocket?.close();
    }
  }
  function connectMultiplayer(mode) {
    if (multiplayerSocket && multiplayerSocket.readyState < WebSocket.CLOSING) {
      setMultiplayerStatus("You are already connected to a room.");
      return;
    }
    if (!location.host || location.protocol === "file:") {
      setMultiplayerStatus("Start the online server with node server.js, then open its game URL.");
      return;
    }
    const room = $("multiplayer-room-code").value.trim().toUpperCase();
    if (mode === "join" && !room) {
      setMultiplayerStatus("Enter a room code first.");
      return;
    }
    const endpoint = new URL("/multiplayer", location.href);
    endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(endpoint);
    multiplayerSocket = socket;
    setMultiplayerStatus("Connecting to the multiplayer server…");
    socket.addEventListener("open", () => {
      socket.send(
        JSON.stringify({
          type: mode,
          name: $("multiplayer-name").value.trim() || "Player",
          room,
        }),
      );
    });
    socket.addEventListener("message", (event) => {
      try {
        handleMultiplayerMessage(JSON.parse(event.data));
      } catch (error) {
        console.warn("Ignored an invalid multiplayer message.", error);
      }
    });
    socket.addEventListener("error", () => {
      setMultiplayerStatus("Connection failed. Check that the server is running and reachable.");
    });
    socket.addEventListener("close", () => {
      if (multiplayerSocket !== socket) return;
      const wasConnected = !!multiplayerClientId;
      multiplayerSocket = null;
      multiplayerClientId = null;
      multiplayerRoomCode = "";
      multiplayerIsHost = false;
      multiplayerRoster = [];
      multiplayerAssignment = null;
      multiplayerCompletionSent = false;
      Array.from(remotePlayers.keys()).forEach(removeRemotePlayer);
      updateMultiplayerOverlay([]);
      updateMultiplayerTaskHud();
      if (wasConnected) setMultiplayerStatus("Disconnected from the room.");
    });
  }
  function updateMultiplayer(dt) {
    const socket = multiplayerSocket;
    if (!socket || socket.readyState !== WebSocket.OPEN || !playing || paused)
      return;
    const now = performance.now();
    const x = activeVehicle ? activeVehicle.group.position.x : player.position.x;
    const z = activeVehicle ? activeVehicle.group.position.z : player.position.z;
    const yaw = activeVehicle ? activeVehicle.group.rotation.y : player.rotation.y;
    if (now - lastMultiplayerStateSent >= 100) {
      lastMultiplayerStateSent = now;
      socket.send(
        JSON.stringify({
          type: "move",
          x,
          z,
          yaw,
          vehicle: activeVehicle ? activeVehicle.type : "walk",
        }),
      );
    }
    const assignment = multiplayerAssignment;
    if (
      !assignment ||
      assignment.completed ||
      multiplayerCompletionSent ||
      (assignment.requiresVehicle && !activeVehicle)
    )
      return;
    if (
      Math.hypot(x - assignment.x, z - assignment.z) <= assignment.radius
    ) {
      multiplayerCompletionSent = true;
      socket.send(
        JSON.stringify({
          type: "move",
          x,
          z,
          yaw,
          vehicle: activeVehicle ? activeVehicle.type : "walk",
        }),
      );
      socket.send(
        JSON.stringify({
          type: "task-complete",
          assignmentId: assignment.id,
          x,
          z,
          vehicle: activeVehicle ? activeVehicle.type : "walk",
        }),
      );
    }
  }
  function updateWeather() {
    $("weather-btn").textContent = weatherNames[weather];
    const wet = weather === 1;
    materials.road.roughness = wet ? 0.28 : 0.88;
    materials.road.metalness = wet ? 0.18 : 0.02;
    materials.road.roughnessMap = wet ? null : roadDetail.roughnessMap;
    materials.road.needsUpdate = true;
    ground.material.color.set(weather === 2 ? 0x7f8884 : 0x53584f);
    scene.fog.density =
      weather === 1 ? 0.0047 : weather === 2 ? 0.0042 : 0.0021;
    if (weather === 1) {
      scene.fog.color.set(0x647981);
      scene.background.set(0x647981);
    } else if (weather === 2) {
      scene.fog.color.set(0xa6b7b9);
      scene.background.set(0xa6b7b9);
    } else applyTime();
    rain.visible = weather === 1;
    snow.visible = weather === 2;
  }
  function applyTime() {
    const solarAltitude = Math.sin(worldTime * Math.PI * 2);
    const daylight = Math.max(0, solarAltitude);
    const sunset = Math.max(0, 1 - Math.abs(worldTime - 0.5) * 4);
    sun.intensity = 0.12 + daylight * 2.65;
    sun.color.setHSL(0.1, 0.58, 0.69 + sunset * 0.04);
    sun.position.set(
      -80 + Math.cos(worldTime * Math.PI * 2) * 130,
      18 + solarAltitude * 145,
      75,
    );
    sunDisc.position.copy(sun.position).normalize().multiplyScalar(420);
    ambient.intensity = 0.2 + daylight * 0.58;
    if (scene.environment) scene.environmentIntensity = 0.16 + daylight * 0.58;
    const nightFactor = 1 - daylight;
    streetLights.forEach((light) => {
      light.intensity = 0.04 + nightFactor * 1.55;
    });
    lampGlow.emissiveIntensity = 0.08 + nightFactor * 1.1;
    scene.fog.color.setHSL(
      0.54 - sunset * 0.45,
      0.14 + sunset * 0.28,
      0.34 + daylight * 0.26 + sunset * 0.08,
    );
    scene.background.copy(scene.fog.color);
    sky.material.uniforms.time.value = performance.now() * 0.001;
    sunDisc.material.color.setHSL(0.1, 0.75, 0.48 + daylight * 0.15);
    sky.material.uniforms.topColor.value.setHSL(
      0.56,
      0.42 - sunset * 0.2,
      0.22 + daylight * 0.34,
    );
    sky.material.uniforms.horizonColor.value.setHSL(
      0.08 + sunset * 0.03,
      0.55,
      0.45 + daylight * 0.18,
    );
    sky.material.uniforms.bottomColor.value.setHSL(
      0.48,
      0.12,
      0.52 + daylight * 0.18,
    );
    const hour = Math.floor((worldTime * 24 + 6) % 24),
      min = Math.floor((worldTime * 1440) % 60);
    $("clock").textContent =
      String(hour).padStart(2, "0") +
      ":" +
      String(min).padStart(2, "0") +
      " · LATE SUMMER";
  }
  const rainPositions = new Float32Array(1500 * 3),
    snowPositions = new Float32Array(450 * 3);
  for (let i = 0; i < rainPositions.length; i += 3) {
    rainPositions[i] = (rand() - 0.5) * 90;
    rainPositions[i + 1] = rand() * 45;
    rainPositions[i + 2] = (rand() - 0.5) * 90;
  }
  for (let i = 0; i < snowPositions.length; i += 3) {
    snowPositions[i] = (rand() - 0.5) * 80;
    snowPositions[i + 1] = rand() * 35;
    snowPositions[i + 2] = (rand() - 0.5) * 80;
  }
  function particleField(positions, color, size) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color,
        size,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      }),
    );
    scene.add(points);
    points.visible = false;
    return points;
  }
  const rain = particleField(rainPositions, 0xb9d3dc, 0.09),
    snow = particleField(snowPositions, 0xf2f5ee, 0.16);
  function updateParticles(dt, field, speed, width, height) {
    if (!field.visible) return;
    const arr = field.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] -= speed * dt;
      arr[i] += Math.sin(performance.now() * 0.0004 + i) * dt * 0.4;
      if (arr[i + 1] < 0) {
        arr[i + 1] = height;
        arr[i] = (rand() - 0.5) * width;
        arr[i + 2] = (rand() - 0.5) * width;
      }
    }
    field.geometry.attributes.position.needsUpdate = true;
    field.position.set(camera.position.x, 0, camera.position.z);
  }
  function near(a, b, distance) {
    return Math.hypot(a.x - b.x, a.z - b.z) < distance;
  }
  function vehicleCollisionRadius(vehicle) {
    const type = vehicle?.type || vehicle?.userData?.vehicleType;
    return type === "bike" ? 1.3 : 2.55;
  }
  function vehicleGroup(vehicle) {
    return vehicle?.group || vehicle;
  }
  function vehicleType(vehicle) {
    return vehicle?.type || vehicle?.userData?.vehicleType || "car";
  }
  function vehicleHalfExtents(type) {
    return type === "bike"
      ? { width: 0.65, length: 1.25 }
      : { width: 1.15, length: 2.55 };
  }
  function vehicleRectanglesOverlap(
    ax,
    az,
    aYaw,
    aType,
    bx,
    bz,
    bYaw,
    bType,
  ) {
    const a = vehicleHalfExtents(aType);
    const b = vehicleHalfExtents(bType);
    const aRight = [Math.cos(aYaw), -Math.sin(aYaw)];
    const aForward = [Math.sin(aYaw), Math.cos(aYaw)];
    const bRight = [Math.cos(bYaw), -Math.sin(bYaw)];
    const bForward = [Math.sin(bYaw), Math.cos(bYaw)];
    const deltaX = bx - ax;
    const deltaZ = bz - az;
    for (const axis of [aRight, aForward, bRight, bForward]) {
      const distance = Math.abs(deltaX * axis[0] + deltaZ * axis[1]);
      const aRadius =
        a.width * Math.abs(aRight[0] * axis[0] + aRight[1] * axis[1]) +
        a.length *
          Math.abs(aForward[0] * axis[0] + aForward[1] * axis[1]);
      const bRadius =
        b.width * Math.abs(bRight[0] * axis[0] + bRight[1] * axis[1]) +
        b.length *
          Math.abs(bForward[0] * axis[0] + bForward[1] * axis[1]);
      if (distance >= aRadius + bRadius) return false;
    }
    return true;
  }
  function circleOverlapsVehicle(x, z, radius, vehicle) {
    const group = vehicleGroup(vehicle);
    const extents = vehicleHalfExtents(vehicleType(vehicle));
    const yaw = group.rotation.y;
    const dx = x - group.position.x;
    const dz = z - group.position.z;
    const localX = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const localZ = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    const closestX = THREE.MathUtils.clamp(localX, -extents.width, extents.width);
    const closestZ = THREE.MathUtils.clamp(localZ, -extents.length, extents.length);
    const gapX = localX - closestX;
    const gapZ = localZ - closestZ;
    return gapX * gapX + gapZ * gapZ < radius * radius;
  }
  function blocked(x, z, radius = 0.6, movingVehicle = null) {
    if (Math.abs(x) > WORLD_LIMIT || Math.abs(z) > WORLD_LIMIT) return true;
    if (colliders.some(
      (c) =>
        c.enabled !== false &&
        Math.abs(x - c.x) < c.w / 2 + radius &&
        Math.abs(z - c.z) < c.d / 2 + radius,
    ))
      return true;
    if (
      circleColliders.some((c) => {
        const combinedRadius = radius + c.radius;
        const dx = x - c.x;
        const dz = z - c.z;
        return dx * dx + dz * dz < combinedRadius * combinedRadius;
      })
    )
      return true;
    const touchesVehicle = (candidate) => {
      const group = vehicleGroup(candidate);
      const movingGroup = vehicleGroup(movingVehicle);
      if (group === movingGroup || !group?.visible) return false;
      if (!movingVehicle) return circleOverlapsVehicle(x, z, radius, candidate);
      return vehicleRectanglesOverlap(
        x,
        z,
        vehicleGroup(movingVehicle).rotation.y,
        vehicleType(movingVehicle),
        group.position.x,
        group.position.z,
        group.rotation.y,
        vehicleType(candidate),
      );
    };
    if (vehicles.some(touchesVehicle) || traffic.some(touchesVehicle)) return true;
    for (const remote of remotePlayers.values()) {
      const remoteVehicle =
        remote.vehicle === "car"
          ? remote.car
          : remote.vehicle === "bike"
            ? remote.bike
            : null;
      if (remoteVehicle?.visible) {
        if (movingVehicle) {
          if (
            vehicleRectanglesOverlap(
              x,
              z,
              vehicleGroup(movingVehicle).rotation.y,
              vehicleType(movingVehicle),
              remoteVehicle.position.x,
              remoteVehicle.position.z,
              remoteVehicle.rotation.y,
              vehicleType(remoteVehicle),
            )
          )
            return true;
        } else if (circleOverlapsVehicle(x, z, radius, remoteVehicle)) {
          return true;
        }
      } else {
        const combinedRadius = radius + 0.55;
        const dx = x - remote.x;
        const dz = z - remote.z;
        if (dx * dx + dz * dz < combinedRadius * combinedRadius) return true;
      }
    }
    for (const npc of npcs) {
      if (!npc.visible) continue;
      const combinedRadius = radius + 0.55;
      const dx = x - npc.position.x;
      const dz = z - npc.position.z;
      if (dx * dx + dz * dz < combinedRadius * combinedRadius) return true;
    }
    return false;
  }
  function canMoveVehicleTo(vehicle, dx, dz, radius) {
    const distance = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(distance / 0.35));
    const startX = vehicle.group.position.x;
    const startZ = vehicle.group.position.z;
    for (let step = 1; step <= steps; step++) {
      const progress = step / steps;
      if (
        blocked(
          startX + dx * progress,
          startZ + dz * progress,
          radius,
          vehicle,
        )
      )
        return false;
    }
    return true;
  }
  function recoverVehiclePosition(vehicle) {
    const group = vehicle.group;
    const originX = group.position.x;
    const originZ = group.position.z;
    const radius = vehicleCollisionRadius(vehicle);
    if (!blocked(originX, originZ, radius, vehicle)) return;
    for (let distance = 0.75; distance <= 12; distance += 0.75) {
      for (let direction = 0; direction < 16; direction++) {
        const angle = (direction / 16) * Math.PI * 2;
        const x = originX + Math.cos(angle) * distance;
        const z = originZ + Math.sin(angle) * distance;
        if (blocked(x, z, radius, vehicle)) continue;
        group.position.set(x, terrainHeight(x, z) + 0.12, z);
        vehicle.speed = 0;
        return;
      }
    }
  }
  function nearestVehicle() {
    let nearest = null,
      dist = 3.5;
    for (const v of vehicles) {
      if (!v.group.visible || !v.group.userData.visualReady) continue;
      const d = Math.hypot(
        player.position.x - v.group.position.x,
        player.position.z - v.group.position.z,
      );
      if (d < dist) {
        dist = d;
        nearest = v;
      }
    }
    return nearest;
  }
  function driverWorldPosition(vehicle) {
    vehicle.group.updateMatrixWorld(true);
    return vehicle.group.userData.driverMount.getWorldPosition(
      new THREE.Vector3(),
    );
  }
  function syncDriverToVehicle() {
    if (!activeVehicle) return;
    player.position.copy(driverWorldPosition(activeVehicle));
    player.rotation.y = activeVehicle.group.rotation.y;
    player.visible = true;
  }
  function startVehicleEntry(vehicle) {
    const target = driverWorldPosition(vehicle);
    vehicle.speed = 0;
    vehicle.group.visible = true;
    player.visible = true;
    vehicleTransition = {
      kind: "enter",
      vehicle,
      elapsed: 0,
      duration: 0.95,
      start: player.position.clone(),
      end: target,
      startYaw: player.rotation.y,
      endYaw: vehicle.group.rotation.y,
      posed: false,
    };
    setCharacterAnimation(player, "walk");
    say("Getting into the " + vehicle.name.toLowerCase() + "...");
  }
  function findVehicleExit(vehicle) {
    const candidates =
      vehicle.type === "car"
        ? [
            [-1.65, 0, 0.1],
            [1.65, 0, 0.1],
            [0, 0, -2.25],
            [0, 0, 2.25],
          ]
        : [
            [-1.25, 0, -0.1],
            [1.25, 0, -0.1],
            [0, 0, -1.45],
            [0, 0, 1.45],
          ];
    vehicle.group.updateMatrixWorld(true);
    for (const local of candidates) {
      const point = vehicle.group.localToWorld(new THREE.Vector3(...local));
      if (!blocked(point.x, point.z, 0.7, vehicle)) {
        point.y = terrainHeight(point.x, point.z);
        return point;
      }
    }
    return null;
  }
  function startVehicleExit() {
    if (!activeVehicle) return;
    const target = findVehicleExit(activeVehicle);
    if (!target) {
      say("There is no clear space beside the vehicle.");
      return;
    }
    const vehicle = activeVehicle;
    vehicle.speed = 0;
    vehicleTransition = {
      kind: "exit",
      vehicle,
      elapsed: 0,
      duration: 0.72,
      start: player.position.clone(),
      end: target,
      startYaw: vehicle.group.rotation.y,
      endYaw: vehicle.group.rotation.y + Math.PI / 2,
      posed: true,
    };
    player.visible = true;
    applyDriverPose();
  }
  function updateVehicleTransition(dt) {
    const transition = vehicleTransition;
    if (!transition) return;
    transition.elapsed += dt;
    const progress = THREE.MathUtils.clamp(
      transition.elapsed / transition.duration,
      0,
      1,
    );
    const eased = progress * progress * (3 - 2 * progress);
    player.position.lerpVectors(transition.start, transition.end, eased);
    const yawDelta = Math.atan2(
      Math.sin(transition.endYaw - transition.startYaw),
      Math.cos(transition.endYaw - transition.startYaw),
    );
    player.rotation.y = transition.startYaw + yawDelta * eased;
    if (transition.kind === "enter" && progress >= 0.54 && !transition.posed) {
      applyDriverPose(transition.vehicle);
      transition.posed = true;
    }
    if (transition.kind === "exit" && progress >= 0.48 && transition.posed) {
      restorePlayerRigPose();
      transition.posed = false;
      setCharacterAnimation(player, "idle");
    }
    if (progress < 1) return;
    if (transition.kind === "enter") {
      activeVehicle = transition.vehicle;
      player.position.copy(driverWorldPosition(activeVehicle));
      player.rotation.y = activeVehicle.group.rotation.y;
      player.visible = true;
      applyDriverPose();
      $("vehicle-name").textContent = activeVehicle.name;
      say("You're driving the " + activeVehicle.name.toLowerCase() + ".");
    } else {
      activeVehicle = null;
      player.position.copy(transition.end);
      player.position.y = terrainHeight(player.position.x, player.position.z);
      player.rotation.y = transition.endYaw;
      player.visible = true;
      restorePlayerRigPose();
      $("vehicle-name").textContent = "CITY BIKE";
      $("speed").textContent = "0";
      say("Back on foot.");
    }
    vehicleTransition = null;
  }
  function interact() {
    if (vehicleTransition) return;
    if (activeVehicle) {
      startVehicleExit();
      return;
    }
    const vehicle = nearestVehicle();
    if (vehicle) {
      startVehicleEntry(vehicle);
      return;
    }
    if (
      missionStage === 0 &&
      Math.hypot(
        player.position.x - missionTargets[0].x,
        player.position.z - missionTargets[0].z,
      ) < 11
    ) {
      missionStage = 1;
      syncParcelProps();
      setMission();
      say("Parcel collected. Deliver it to Pine View Hotel.");
      return;
    }
    if (
      missionStage === 1 &&
      Math.hypot(
        player.position.x - missionTargets[1].x,
        player.position.z - missionTargets[1].z,
      ) < 12
    ) {
      missionStage = 2;
      cash += 350;
      syncParcelProps();
      setMission();
      say("Parcel delivered · ₹350 earned. The package was dropped at the hotel.");
      return;
    }
    if (
      missionStage === 2 &&
      Math.hypot(
        player.position.x - missionTargets[2].x,
        player.position.z - missionTargets[2].z,
      ) < 13
    ) {
      missionStage = 3;
      cash += 500;
      setMission();
      say("Lookout discovered · ₹500 earned. New driving tasks are ready.");
      return;
    }
    if (missionStage === 6) {
      cash += 20;
      say("A friendly local tips you ₹20. Keep exploring!");
    }
    $("cash").textContent = cash.toLocaleString("en-IN");
  }
  function updateDrivingMission(dt) {
    const task = drivingTasks[missionStage];
    if (!task) {
      checkpointGate.visible = false;
      return;
    }
    if (!drivingTaskState || drivingTaskState.stage !== missionStage)
      updateDriveStatus();
    if (!activeVehicle) {
      updateCheckpointGate();
      return;
    }
    drivingTaskState.timeLeft -= dt;
    if (drivingTaskState.timeLeft <= 0) {
      drivingTaskState.checkpointIndex = 0;
      drivingTaskState.timeLeft = task.timeLimit;
      updateDriveStatus();
      say("Time ran out. Your route checkpoints have reset.");
      return;
    }
    const checkpoint = task.checkpoints[drivingTaskState.checkpointIndex];
    const distance = Math.hypot(
      activeVehicle.group.position.x - checkpoint[0],
      activeVehicle.group.position.z - checkpoint[1],
    );
    if (distance > 9) {
      updateDriveStatus();
      return;
    }
    drivingTaskState.checkpointIndex += 1;
    if (drivingTaskState.checkpointIndex < task.checkpoints.length) {
      updateDriveStatus();
      say(
        "Checkpoint " +
          drivingTaskState.checkpointIndex +
          "/" +
          task.checkpoints.length +
        " reached.",
      );
      return;
    }
    const target = missionTargets[missionStage];
    missionStage += 1;
    cash += target.reward;
    setMission();
    $("cash").textContent = cash.toLocaleString("en-IN");
    say(target.name + " reached · ₹" + target.reward + " earned.");
  }
  function desiredTarget() {
    if (missionStage < missionTargets.length) return missionTargets[missionStage];
    return landmarks[0];
  }
  function updatePrompt() {
    const prompt = $("prompt");
    let text = "";
    if (vehicleTransition)
      text =
        vehicleTransition.kind === "enter"
          ? "Entering vehicle…"
          : "Exiting vehicle…";
    else if (!activeVehicle && nearestVehicle())
      text = "E  ·  Get on " + nearestVehicle().name;
    else if (
      !activeVehicle &&
      missionStage === 0 &&
      Math.hypot(player.position.x + 8, player.position.z + 31) < 11
    )
      text = "E  ·  Pick up parcel";
    else if (
      !activeVehicle &&
      missionStage === 1 &&
      Math.hypot(player.position.x - 17, player.position.z - 42) < 12
    )
      text = "E  ·  Deliver parcel";
    else if (
      !activeVehicle &&
      missionStage === 2 &&
      Math.hypot(player.position.x, player.position.z + 145) < 13
    )
      text = "E  ·  Take in the view";
    prompt.textContent = text;
    prompt.classList.toggle("show", !!text);
  }
  function movePlayer(dt) {
    let forward = THREE.MathUtils.clamp(
      (keys.w || keys.arrowup ? 1 : 0) -
        (keys.s || keys.arrowdown ? 1 : 0) -
        touchMoveY,
      -1,
      1,
    );
    let side = THREE.MathUtils.clamp(
      (keys.d || keys.arrowright ? 1 : 0) -
        (keys.a || keys.arrowleft ? 1 : 0) +
        touchMoveX,
      -1,
      1,
    );
    const inputStrength = Math.min(1, Math.hypot(forward, side));
    const running = !!keys.shift && stamina > 1;
    const speed = running ? 10.2 : 6.2;
    if (inputStrength > 0) {
      setCharacterAnimation(player, running ? "run" : "walk");
      const length = Math.hypot(forward, side);
      forward /= length;
      side /= length;
      const angle = cameraYaw;
      const dx =
        (Math.sin(angle) * forward - Math.cos(angle) * side) *
        speed *
        inputStrength *
        dt;
      const dz =
        (Math.cos(angle) * forward + Math.sin(angle) * side) *
        speed *
        inputStrength *
        dt;
      let nx = player.position.x + dx,
        nz = player.position.z + dz;
      if (!blocked(nx, player.position.z, 0.55)) player.position.x = nx;
      if (!blocked(player.position.x, nz, 0.55)) player.position.z = nz;
      player.rotation.y = Math.atan2(dx, dz);
      if (running) stamina = Math.max(0, stamina - 17 * inputStrength * dt);
    } else {
      setCharacterAnimation(player, "idle");
    }
    stamina = Math.min(
      100,
      stamina + (running && inputStrength > 0 ? 0 : 12) * dt,
    );
    player.position.y = terrainHeight(player.position.x, player.position.z);
  }
  function moveVehicle(dt) {
    const v = activeVehicle;
    if (!v) return;
    const accel = THREE.MathUtils.clamp(
      (keys.w || keys.arrowup ? 1 : 0) -
        (keys.s || keys.arrowdown ? 1 : 0) -
        touchMoveY,
      -1,
      1,
    );
    const steer = THREE.MathUtils.clamp(
      (keys.a || keys.arrowleft ? 1 : 0) -
        (keys.d || keys.arrowright ? 1 : 0) -
        touchMoveX,
      -1,
      1,
    );
    v.speed += accel * (v.type === "car" ? 18 : 14) * dt;
    v.speed *= Math.pow(0.986, dt * 60);
    v.speed = THREE.MathUtils.clamp(v.speed, -12, v.type === "car" ? 69.44 : 23);
    if (Math.abs(v.speed) > 0.3) {
      const steeringSpeed = THREE.MathUtils.clamp(Math.abs(v.speed) / 15, 0.35, 1.15);
      v.group.rotation.y += steer * dt * 1.65 * steeringSpeed;
      if (v.type === "car" && !cameraDragging) {
        const followYaw = 1 - Math.pow(0.001, dt);
        cameraYaw = THREE.MathUtils.lerp(
          cameraYaw,
          v.group.rotation.y,
          followYaw,
        );
      }
    }
    const dx = Math.sin(v.group.rotation.y) * v.speed * dt,
      dz = Math.cos(v.group.rotation.y) * v.speed * dt;
    const collisionRadius = vehicleCollisionRadius(v);
    if (canMoveVehicleTo(v, dx, dz, collisionRadius)) {
      v.group.position.x += dx;
      v.group.position.z += dz;
      v.group.position.y =
        terrainHeight(v.group.position.x, v.group.position.z) + 0.12;
    } else {
      let slid = false;
      if (Math.abs(dx) > 0.0001 && canMoveVehicleTo(v, dx, 0, collisionRadius)) {
        v.group.position.x += dx;
        slid = true;
      }
      if (Math.abs(dz) > 0.0001 && canMoveVehicleTo(v, 0, dz, collisionRadius)) {
        v.group.position.z += dz;
        slid = true;
      }
      v.group.position.y =
        terrainHeight(v.group.position.x, v.group.position.z) + 0.12;
      if (!slid || Math.abs(v.speed) > 4) v.speed = 0;
    }
    $("speed").textContent = Math.round(Math.abs(v.speed) * 3.6);
  }
  function updateCamera(dt) {
    const target = activeVehicle
      ? activeVehicle.group.position.clone().add(new THREE.Vector3(0, 1.25, 0))
      : player.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    const distance = activeVehicle
      ? activeVehicle.type === "car"
        ? 10
        : 8
      : cameraDistance;
    const horizontal = Math.cos(cameraPitch) * distance;
    const desired = new THREE.Vector3(
      target.x - Math.sin(cameraYaw) * horizontal,
      target.y + Math.sin(cameraPitch) * distance + 1.5,
      target.z - Math.cos(cameraYaw) * horizontal,
    );
    camera.position.lerp(desired, 1 - Math.pow(0.001, dt));
    camera.lookAt(target);
  }
  function drawMap() {
    const canvas = $("minimap"),
      ctx = canvas.getContext("2d"),
      s = canvas.width;
    ctx.clearRect(0, 0, s, s);
    ctx.save();
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#263b3b";
    ctx.fillRect(0, 0, s, s);
    ctx.save();
    const heading = activeVehicle
      ? activeVehicle.group.rotation.y +
        (activeVehicle.speed < -0.3 ? Math.PI : 0)
      : player.rotation.y;
    ctx.translate(s / 2, s / 2);
    ctx.rotate(heading - Math.PI);
    ctx.translate(-s / 2, -s / 2);
    const px = activeVehicle
        ? activeVehicle.group.position.x
        : player.position.x,
      pz = activeVehicle ? activeVehicle.group.position.z : player.position.z;
    const target = desiredTarget();
    const onlineTask =
      multiplayerAssignment && !multiplayerAssignment.completed
        ? multiplayerAssignment
        : null;
    const targetDistance = Math.max(
      Math.hypot(target.x - px, target.z - pz),
      onlineTask ? Math.hypot(onlineTask.x - px, onlineTask.z - pz) : 0,
    );
    const scale = Math.min(0.62, (s / 2 - 14) / Math.max(160, targetDistance));
    const mapX = (x) => s / 2 + (x - px) * scale;
    const mapY = (z) => s / 2 + (z - pz) * scale;
    ctx.strokeStyle = "#9c9885";
    ctx.lineWidth = 11 * scale;
    ctx.beginPath();
    ctx.moveTo(mapX(0), mapY(-173));
    ctx.lineTo(mapX(0), mapY(117));
    ctx.stroke();
    roadRoutes.forEach((route) => {
      if (!route.mapPoints?.length) return;
      ctx.lineWidth = route.width * scale;
      ctx.beginPath();
      route.mapPoints.forEach(([x, z], index) => {
        if (index === 0) ctx.moveTo(mapX(x), mapY(z));
        else ctx.lineTo(mapX(x), mapY(z));
      });
      ctx.stroke();
    });
    const drivingTask = drivingTasks[missionStage];
    const checkpoint = drivingTask
      ? drivingTask.checkpoints[drivingTaskState?.checkpointIndex || 0]
      : null;
    if (checkpoint) {
      ctx.beginPath();
      ctx.arc(mapX(checkpoint[0]), mapY(checkpoint[1]), 6, 0, Math.PI * 2);
      ctx.strokeStyle = "#fff0c2";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const tx = s / 2 + (target.x - px) * scale,
      ty = s / 2 + (target.z - pz) * scale;
    ctx.fillStyle = "#e7bc6c";
    ctx.beginPath();
    ctx.arc(tx, ty, 7, 0, Math.PI * 2);
    ctx.fill();
    if (onlineTask) {
      ctx.beginPath();
      ctx.arc(mapX(onlineTask.x), mapY(onlineTask.z), 6, 0, Math.PI * 2);
      ctx.strokeStyle = "#79d8e3";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "#f3eee1";
    ctx.beginPath();
    ctx.moveTo(s / 2, s / 2 - 10);
    ctx.lineTo(s / 2 + 7, s / 2 + 8);
    ctx.lineTo(s / 2, s / 2 + 5);
    ctx.lineTo(s / 2 - 7, s / 2 + 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  function animate(frameTimestamp = performance.now()) {
    requestAnimationFrame(animate);
    if (playerLoadState.status === "pending") return;
    if (quality === 0 && frameTimestamp - lastLowFrameTimestamp < 1000 / 30)
      return;
    if (quality === 0) lastLowFrameTimestamp = frameTimestamp;
    const dt = Math.min(clock.getDelta(), 0.04);
    if (playing && !paused) {
      if (vehicleTransition) updateVehicleTransition(dt);
      else if (activeVehicle) moveVehicle(dt);
      else movePlayer(dt);
      if (activeVehicle && !vehicleTransition) syncDriverToVehicle();
      updateDrivingMission(dt);
      updateMultiplayer(dt);
      updateWorldStreaming();
      if (player.userData.soldierMixer) player.userData.soldierMixer.update(dt);
      npcs.forEach((npc) => {
        if (!npc.visible) return;
        const state = npc.userData;
        const npcDistance = Math.hypot(
          npc.position.x - player.position.x,
          npc.position.z - player.position.z,
        );
        if (npcDistance > graphicsPresets[quality].npcAnimationDistance) {
          if (state.animationState !== "culled") {
            npc.userData.soldierActions?.walk?.stop();
            state.animationState = "culled";
          }
          return;
        }
        state.stateClock -= dt;
        if (state.stateClock <= 0) {
          state.walking = !state.walking;
          state.stateClock = state.walking
            ? state.walkDuration
            : state.idleDuration;
        }
        const nextAnimation = state.walking ? "walk" : "idle";
        if (state.animationState !== nextAnimation) {
          const walk = npc.userData.soldierActions?.walk;
          if (walk) {
            if (state.walking) {
              walk.reset();
              walk.timeScale = 1.15;
              walk.fadeIn(0.22).play();
            } else {
              walk.stop();
              npc.userData.npcBones?.forEach((bone, index) => {
                bone.position.copy(npc.userData.npcRest[index].position);
                bone.quaternion.copy(npc.userData.npcRest[index].quaternion);
              });
            }
          }
          state.animationState = nextAnimation;
        }
        if (state.walking) {
          npc.position.z += state.direction * state.speed * dt;
          if (Math.abs(npc.position.z - state.origin) > 12)
            state.direction *= -1;
          if (npcDistance < 18) {
            npc.rotation.y = Math.atan2(
              player.position.x - npc.position.x,
              player.position.z - npc.position.z,
            );
          } else {
            npc.rotation.y = state.direction > 0 ? 0 : Math.PI;
          }
        } else if (npc.userData.npcBones?.length) {
          if (npcDistance < 22) {
            npc.rotation.y = Math.atan2(
              player.position.x - npc.position.x,
              player.position.z - npc.position.z,
            );
          }
          const spineIndex = npc.userData.npcBones.findIndex((bone) =>
            /spine_03_05/i.test(bone.name),
          );
          if (spineIndex >= 0) {
            const spine = npc.userData.npcBones[spineIndex];
            spine.quaternion.copy(npc.userData.npcRest[spineIndex].quaternion);
            spine.rotation.x +=
              Math.sin(performance.now() * 0.0014 + state.phase) * 0.012;
          }
        }
        npc.position.y = terrainHeight(npc.position.x, npc.position.z);
        if (npc.userData.soldierMixer) npc.userData.soldierMixer.update(dt);
      });
      traffic.forEach((car) => {
        if (!car.visible) return;
        const dz =
          car.userData.trafficDirection * car.userData.trafficSpeed * dt;
        let nextZ = car.position.z + dz;
        const wrapping = nextZ > 105 || nextZ < -165;
        if (nextZ > 105) nextZ = -165;
        if (nextZ < -165) nextZ = 105;
        const collisionRadius = vehicleCollisionRadius(car);
        const canMove = wrapping
          ? !blocked(car.position.x, nextZ, collisionRadius, car)
          : canMoveVehicleTo(car, 0, dz, collisionRadius);
        if (canMove) {
          car.position.z = nextZ;
          car.position.y = terrainHeight(car.position.x, car.position.z) + 0.12;
        }
      });
      worldTime = (worldTime + dt * 0.0007) % 1;
      if (frameTimestamp - lastTimeOfDayUpdate >= 250) {
        applyTime();
        lastTimeOfDayUpdate = frameTimestamp;
      }
      updateCamera(dt);
      updatePrompt();
      if (frameTimestamp - lastMapUpdate >= 100) {
        drawMap();
        lastMapUpdate = frameTimestamp;
      }
      $("cash").textContent = cash.toLocaleString("en-IN");
      $("stamina-fill").style.width = stamina + "%";
      $("stamina-value").textContent = Math.round(stamina) + "%";
      $("health-fill").style.width = health + "%";
      $("health-value").textContent = Math.round(health) + "%";
      $("speed-box").classList.toggle("show", !!activeVehicle);
      updateParticles(dt, rain, 22, 90, 45);
      updateParticles(dt, snow, 2.3, 80, 35);
    } else if (!playing) {
      const t = performance.now() * 0.00008;
      camera.position.set(
        Math.sin(t) * 80,
        38 + Math.sin(t * 0.7) * 5,
        118 + Math.cos(t) * 7,
      );
      camera.lookAt(0, 16, -80);
      worldTime = 0.5 + Math.sin(performance.now() * 0.000035) * 0.025;
      if (frameTimestamp - lastTimeOfDayUpdate >= 250) {
        applyTime();
        lastTimeOfDayUpdate = frameTimestamp;
      }
    }
    updateRemotePlayers(dt);
    updateGraphicsLods(performance.now());
    if (quality < 2) renderer.render(scene, camera);
    else composer.render();
    frameCount++;
    const fpsNow = performance.now();
    if (fpsNow - fpsWindowStarted >= 1000) {
      measuredFps =
        Math.round((frameCount * 10000) / (fpsNow - fpsWindowStarted)) / 10;
      frameCount = 0;
      fpsWindowStarted = fpsNow;
      const fpsValue = $("fps-value");
      if (fpsValue) fpsValue.textContent = measuredFps + " FPS";
    }
  }
  const clock = new THREE.Clock();
  updateWorldStreaming();
  if (new URLSearchParams(location.search).get("e2e") === "1") {
    window.__gameDebug = {
      getState() {
        const seat = activeVehicle ? driverWorldPosition(activeVehicle) : null;
        return {
          playing,
          paused,
          playerVisible: player.visible,
          playerPosition: player.position.toArray(),
          playerModelLoaded: !!playerRig.model,
          playerModelScale: playerRig.model?.scale.x || null,
          playerLoadStatus: playerLoadState.status,
          playerLoadError: playerLoadState.error,
          playerLoadBytes: playerLoadState.bytesLoaded,
          rendererInitMs,
          memory: characterMemorySnapshot(),
          rendererMemory: { ...renderer.info.memory },
          fps: measuredFps,
          webglContextLost,
          webglError: renderer.getContext().getError(),
          graphicsPreset: graphicsPresets[quality].name,
          renderWidth: renderer.domElement.width,
          renderHeight: renderer.domElement.height,
          pixelRatio: renderer.getPixelRatio(),
          shadowsEnabled: renderer.shadowMap.enabled,
          terrainSegments: Math.round(
            Math.sqrt(terrainGeometry.attributes.position.count) - 1,
          ),
          vehicleReady: vehicles.find((vehicle) => vehicle.type === "car")
            ?.group.userData.visualReady || false,
          carPosition: vehicles.find((vehicle) => vehicle.type === "car")
            ?.group.position.toArray() || null,
          bikeReady: vehicles.find((vehicle) => vehicle.type === "bike")
            ?.group.userData.visualReady || false,
          bikePosition: vehicles.find((vehicle) => vehicle.type === "bike")
            ?.group.position.toArray() || null,
          playerSeated: !!activeVehicle,
          seatOffset: seat ? player.position.distanceTo(seat) : null,
          vehicleType: activeVehicle?.type || null,
          activeVehicleId: activeVehicle?.id || null,
          vehiclePosition: activeVehicle?.group.position.toArray() || null,
          vehicleRotation: activeVehicle?.group.rotation.y ?? null,
          vehicleFleet: vehicles.map((vehicle) => ({
            id: vehicle.id,
            name: vehicle.name,
            visualReady: vehicle.group.userData.visualReady,
          })),
          transition: vehicleTransition?.kind || null,
          npcCount: npcs.length,
          npcModelsLoaded: npcs.filter((npc) => !!npc.userData.soldierMixer).length,
          buildingCount: scene.children.filter((child) => child.userData.architecture).length,
          drawCalls: renderer.info.render.calls,
          missionStage,
          cash,
          cameraPosition: camera.position.toArray(),
        };
      },
      setPlayerPosition(x, z) {
        player.position.set(x, terrainHeight(x, z), z);
        updateCamera(1);
      },
      interact,
      startGame,
      chooseVehicle,
      applyGraphicsPreset,
      cycleWeather() {
        weather = (weather + 1) % weatherNames.length;
        updateWeather();
      },
    };
  }
  window.addEventListener("resize", () => {
    applyGraphicsPreset(quality, false);
  });
  window.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    keys[key] = true;
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key))
      e.preventDefault();
    if (key === "e" && playing && !paused) interact();
    if (key === "escape" && playing) {
      const settingsOverlay = $("settings-overlay");
      const multiplayerOverlay = $("multiplayer-overlay");
      if (settingsOverlay.classList.contains("show")) {
        settingsOverlay.classList.remove("show");
      } else if (multiplayerOverlay.classList.contains("show")) {
        multiplayerOverlay.classList.remove("show");
      } else {
        paused = !paused;
        $("pause-overlay").classList.toggle("show", paused);
        if (paused) document.exitPointerLock?.();
        else if (matchMedia("(pointer:fine)").matches)
          renderer.domElement.requestPointerLock?.();
      }
    }
    if (key === "r" && playing) {
      weather = (weather + 1) % 3;
      updateWeather();
      say("Weather: " + weatherNames[weather].toLowerCase() + ".");
    }
  });
  window.addEventListener("keyup", (e) => {
    keys[e.key.toLowerCase()] = false;
  });
  window.addEventListener("blur", () => {
    cameraDragging = false;
    Object.keys(keys).forEach((key) => (keys[key] = false));
    moveStickPointerId = null;
    resetTouchStick();
  });
  renderer.domElement.addEventListener("pointerdown", (e) => {
    if (!playing || paused) return;
    cameraDragging = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    try {
      renderer.domElement.setPointerCapture(e.pointerId);
    } catch (error) {
      // Pointer capture can be unavailable during pointer-lock transitions.
    }
  });
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (!cameraDragging || !playing || paused) return;
    const dx = e.clientX - lastPointerX,
      dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    cameraYaw -= dx * 0.005;
    cameraPitch = THREE.MathUtils.clamp(cameraPitch + dy * 0.0035, -0.08, 0.85);
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((event) =>
    renderer.domElement.addEventListener(event, () => {
      cameraDragging = false;
    }),
  );
  renderer.domElement.addEventListener(
    "wheel",
    (e) => {
      cameraDistance = THREE.MathUtils.clamp(
        cameraDistance + e.deltaY * 0.006,
        4.5,
        15,
      );
    },
    { passive: true },
  );
  const moveStick = $("move-stick");
  const moveStickKnob = $("move-stick-knob");
  function updateMoveStick(event) {
    const bounds = moveStick.getBoundingClientRect();
    const maxDistance = Math.max(
      1,
      bounds.width / 2 - moveStickKnob.offsetWidth / 2 - 4,
    );
    const deltaX = event.clientX - (bounds.left + bounds.width / 2);
    const deltaY = event.clientY - (bounds.top + bounds.height / 2);
    const distance = Math.hypot(deltaX, deltaY);
    const clampedDistance = Math.min(distance, maxDistance);
    const scale = distance > 0 ? clampedDistance / distance : 0;
    const knobX = deltaX * scale;
    const knobY = deltaY * scale;
    const rawStrength = clampedDistance / maxDistance;
    const deadZone = 0.12;
    const strength =
      rawStrength <= deadZone
        ? 0
        : (rawStrength - deadZone) / (1 - deadZone);
    touchMoveX = clampedDistance ? (knobX / clampedDistance) * strength : 0;
    touchMoveY = clampedDistance ? (knobY / clampedDistance) * strength : 0;
    moveStickKnob.style.setProperty("--stick-x", knobX + "px");
    moveStickKnob.style.setProperty("--stick-y", knobY + "px");
  }
  moveStick.addEventListener("pointerdown", (event) => {
    if (!playing || paused || moveStickPointerId !== null) return;
    event.preventDefault();
    moveStickPointerId = event.pointerId;
    moveStick.classList.add("active");
    try {
      moveStick.setPointerCapture(event.pointerId);
    } catch (error) {
      moveStickPointerId = null;
      resetTouchStick();
      return;
    }
    updateMoveStick(event);
  });
  moveStick.addEventListener("pointermove", (event) => {
    if (event.pointerId === moveStickPointerId) updateMoveStick(event);
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((eventName) =>
    moveStick.addEventListener(eventName, (event) => {
      if (event.pointerId !== moveStickPointerId) return;
      moveStickPointerId = null;
      resetTouchStick();
    }),
  );
  $("touch-interact").onclick = interact;
  document.querySelectorAll("[data-key]").forEach((button) => {
    const key = button.dataset.key;
    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      keys[key] = true;
      try {
        button.setPointerCapture(e.pointerId);
      } catch (error) {
        // Touch pointer capture is optional.
      }
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((event) =>
      button.addEventListener(event, () => {
        keys[key] = false;
      }),
    );
  });
  try {
    $("continue-game").disabled = !localStorage.getItem("rli-save");
  } catch (error) {
    console.warn("Browser storage is unavailable.", error);
    $("continue-game").disabled = true;
  }
  try {
    const savedPhoto = localStorage.getItem("rli-photo");
    if (savedPhoto) applyPlayerPhoto(savedPhoto);
  } catch (error) {
    console.warn("Saved character photo is unavailable.", error);
  }
  updateWeather();
  applyTime();
  try {
    const savedPreset = Number(localStorage.getItem("rli-graphics-preset"));
    applyGraphicsPreset(
      isTouchDevice
        ? 0
        : Number.isInteger(savedPreset) && savedPreset >= 0 && savedPreset <= 2
          ? savedPreset
          : 0,
      false,
    );
  } catch (error) {
    applyGraphicsPreset(0, false);
  }
  function finishLoadingWhenReady() {
    if (playerLoadState.status !== "pending") {
      $("loading").classList.add("done");
      return;
    }
    setTimeout(finishLoadingWhenReady, 100);
  }
  finishLoadingWhenReady();
  animate();
})();

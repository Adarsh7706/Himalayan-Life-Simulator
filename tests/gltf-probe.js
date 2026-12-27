import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const output = document.querySelector("#log");
const events = [];
function log(stage, detail = {}) {
  const event = { stage, elapsedMs: Math.round(performance.now()), ...detail };
  events.push(event);
  output.textContent += JSON.stringify(event) + "\n";
  console.info("[Nathan GLB probe]", event);
}
function memorySnapshot() {
  const memory = performance.memory;
  return memory
    ? {
        usedJSHeapSize: memory.usedJSHeapSize,
        totalJSHeapSize: memory.totalJSHeapSize,
        jsHeapLimit: memory.jsHeapSizeLimit,
      }
    : { available: false };
}

const url = "../assets/Nathan.glb";
log("request-started", { url, memory: memorySnapshot() });
const xhr = new XMLHttpRequest();
xhr.open("GET", url, true);
xhr.responseType = "arraybuffer";
xhr.onprogress = (event) =>
  log("download-progress", {
    loadedBytes: event.loaded,
    totalBytes: event.lengthComputable ? event.total : null,
    percent: event.lengthComputable
      ? Math.round((event.loaded / event.total) * 100)
      : null,
  });
xhr.onerror = () => log("request-failed", { message: "Network request failed." });
xhr.onload = () => {
  if (xhr.status < 200 || xhr.status >= 300) {
    log("request-failed", { status: xhr.status });
    return;
  }
  log("download-complete", {
    bytes: xhr.response.byteLength,
    memory: memorySnapshot(),
  });
  log("gltf-parse-started");
  new GLTFLoader().parse(
    xhr.response,
    "../assets/",
    (gltf) => {
      const objects = [];
      let meshes = 0;
      let skinnedMeshes = 0;
      let bones = 0;
      const textureInfo = [];
      gltf.scene.traverse((object) => {
        objects.push(object.type);
        if (object.isMesh) meshes++;
        if (object.isSkinnedMesh) skinnedMeshes++;
        if (object.isBone) bones++;
        if (object.material) {
          for (const material of Array.isArray(object.material)
            ? object.material
            : [object.material]) {
            const image = material?.map?.image;
            if (image) {
              textureInfo.push({
                width: image.width || image.videoWidth || null,
                height: image.height || image.videoHeight || null,
              });
            }
          }
        }
      });
      log("scene-graph-created", {
        objectCount: objects.length,
        meshes,
        skinnedMeshes,
        textureInfo,
      });
      log("skeleton-initialized", {
        skeletonCount: skinnedMeshes,
        jointCount: bones,
      });
      log("animation-clips-loaded", {
        count: gltf.animations.length,
        clips: gltf.animations.map((clip) => ({
          name: clip.name,
          duration: clip.duration,
          tracks: clip.tracks.length,
        })),
      });
      const walkClip = gltf.animations.find((clip) => /walk|take/i.test(clip.name));
      log("player-ready-state-reached", {
        hasScene: !!gltf.scene,
        hasSkinnedMesh: skinnedMeshes > 0,
        jointCount: bones,
        usableWalkClip: !!walkClip,
        memory: memorySnapshot(),
      });
      const start = performance.now();
      try {
        const renderer = new THREE.WebGLRenderer({
          canvas: document.querySelector("#character-preview"),
          antialias: false,
          powerPreference: "low-power",
        });
        renderer.setPixelRatio(1);
        renderer.setSize(512, 512, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        const previewScene = new THREE.Scene();
        previewScene.background = new THREE.Color(0x303a3b);
        previewScene.add(new THREE.HemisphereLight(0xd9e8ed, 0x403a34, 2.1));
        const key = new THREE.DirectionalLight(0xffe1bd, 2.3);
        key.position.set(-2.2, 4.2, 3.1);
        previewScene.add(key);
        const bounds = new THREE.Box3().setFromObject(gltf.scene);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        gltf.scene.scale.setScalar(1.82 / size.y);
        gltf.scene.position.sub(center.multiplyScalar(gltf.scene.scale.x));
        previewScene.add(gltf.scene);
        const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
        camera.position.set(0, 0.92, 3.8);
        camera.lookAt(0, 0.91, 0);
        renderer.render(previewScene, camera);
        const gl = renderer.getContext();
        log("renderer-initialized", {
          elapsedMs: Math.round(performance.now() - start),
          vendor: gl.getParameter(gl.VENDOR),
          renderer: gl.getParameter(gl.RENDERER),
          memory: memorySnapshot(),
          rendererMemory: { ...renderer.info.memory },
        });
        renderer.dispose();
      } catch (error) {
        log("renderer-initialization-failed", {
          elapsedMs: Math.round(performance.now() - start),
          message: error.message,
        });
      }
      window.__nathanProbe = events;
    },
    (error) => log("gltf-parse-failed", { message: error?.message || String(error) }),
  );
};
xhr.send();

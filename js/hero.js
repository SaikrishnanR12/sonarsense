// The 3D view: the PROMETHEON AUV-01, modelled in Blender, flying the current plan's sonar
// fan over an illustrative seabed.
import * as THREE from "../vendor/three/three.module.min.js";
import { GLTFLoader } from "../vendor/three/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/three/meshopt_decoder.module.js";

const DEEP = 0x06213a;

function seabedHeight(x, z) {
  return Math.sin(x * 0.11) * 0.7 + Math.cos(z * 0.09 + x * 0.05) * 0.8 + Math.sin(x * 0.31 + z * 0.27) * 0.3;
}

function makeSeabed() {
  const geometry = new THREE.PlaneGeometry(160, 90, 160, 90);
  geometry.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x27465f, roughness: 1 }));
}

function shapeSeabed(seabed, travelled) {
  const position = seabed.geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    position.setY(i, seabedHeight(position.getX(i) + travelled, position.getZ(i)));
  }
  position.needsUpdate = true;
  seabed.geometry.computeVertexNormals();
}

function finish(material) {
  const name = material.name;
  if (name === "AUV_Plate") {
    material.color.setRGB(0.4, 0.45, 0.52);
    material.metalness = 0.45;
    material.roughness = 0.45;
  } else if (/Strobe|Thrust|Screen/.test(name)) {
    material.emissive.setRGB(0.05, 0.3, 1);
    material.emissiveIntensity = 1.4;
  } else if (name === "AUV_Glass") {
    material.transparent = true;
    material.opacity = 0.35;
    material.depthWrite = false;
  }
}

export async function startHero(holder, page) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(DEEP);
  scene.fog = new THREE.Fog(DEEP, 24, 62);
  scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x14304a, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 3.2);
  sun.position.set(8, 20, 12);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);

  const seabed = makeSeabed();
  shapeSeabed(seabed, 0);
  scene.add(seabed);

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL("../assets/auv-01.glb", import.meta.url).href);
  const model = gltf.scene;
  model.traverse((item) => {
    if (item.isMesh) {
      item.material.vertexColors = false;
      finish(item.material);
    }
  });
  const size = new THREE.Box3().setFromObject(model);
  const extent = size.getSize(new THREE.Vector3());
  const long = Math.max(extent.x, extent.z);
  model.position.sub(size.getCenter(new THREE.Vector3()));
  const vehicle = new THREE.Group();
  vehicle.add(model);
  vehicle.scale.setScalar(10 / long);
  if (extent.z > extent.x) {
    vehicle.rotation.y = Math.PI / 2;
  }
  const craft = new THREE.Group();
  craft.add(vehicle);
  craft.position.y = 9;
  scene.add(craft);

  const fanMaterial = new THREE.MeshBasicMaterial({ color: 0x58b4ff, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
  const fan = new THREE.Mesh(new THREE.BufferGeometry(), fanMaterial);
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x3f9be6, transparent: true, opacity: 0.3, depthWrite: false }));
  strip.rotation.x = -Math.PI / 2;
  scene.add(fan, strip);

  const update = (plan, result) => {
    const half = Math.max(Math.tan((result.sonar.beamAngle * Math.PI) / 180) * 7.4, 0.05);
    fan.visible = strip.visible = result.sonar.usable;
    fan.geometry.setAttribute("position", new THREE.Float32BufferAttribute([
      0, 7.9, 0, -0.5, 0.6, -half, -0.5, 0.6, half,
      0, 7.9, 0, 0.5, 0.6, -half, 0.5, 0.6, half,
    ], 3));
    strip.scale.set(60, half * 2, 1);
    strip.position.set(-30, 1.7, 0);
    speed = plan.speed;
    draw();
  };

  let speed = 1.5;
  let travelled = 0;
  let last = 0;
  let visible = true;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const draw = () => {
    const sway = travelled * 0.12;
    craft.position.y = 9 + Math.sin(sway) * 0.16;
    craft.rotation.z = Math.sin(sway * 0.8) * 0.012;
    renderer.render(scene, camera);
  };
  const tick = (now) => {
    if (!visible || document.hidden || still.matches) {
      last = 0;
      return;
    }
    requestAnimationFrame(tick);
    if (last && now - last < 32) {
      return; // 30 frames a second is enough and keeps laptops cool
    }
    const step = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    travelled += step * speed * 1.6;
    shapeSeabed(seabed, travelled);
    draw();
  };
  const wake = () => { last = 0; requestAnimationFrame(tick); };

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = holder;
    if (!width || !height) {
      return;
    }
    renderer.setSize(width, height);
    camera.aspect = width / height;
    // Wide screens put the vehicle on the right, beside the heading.
    const wide = width > 860;
    camera.position.set(wide ? 9 : 12, 13, wide ? 25 : 34);
    camera.lookAt(wide ? -6.5 : 0, wide ? 6.2 : 7, 0);
    camera.updateProjectionMatrix();
    draw();
  };
  holder.replaceChildren(renderer.domElement);
  new ResizeObserver(resize).observe(holder);
  new IntersectionObserver(([entry]) => {
    const was = visible;
    visible = entry.isIntersecting;
    if (visible && !was) {
      wake();
    }
  }).observe(holder);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { wake(); } });
  page.listeners.add(update);
  const { evaluate } = await import("./planner.js");
  update(page.plan, evaluate(page.plan));
  resize();
  wake();
}

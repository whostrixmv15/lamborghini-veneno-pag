import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { DRACOLoader } from './vendor/loaders/DRACOLoader.js';
import { OrbitControls } from './vendor/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/environments/RoomEnvironment.js';

/* ============================================================================
   1. GLOBAL NAVIGATION, SCROLL PROGRESS & REVEAL ANIMATIONS
   ============================================================================ */
const progressFill = document.getElementById('scroll-progress-fill');
const subnavLinks = Array.from(document.querySelectorAll('.subnav-link'));
const trackedSections = subnavLinks
  .map((link) => {
    const id = link.getAttribute('href')?.slice(1);
    return id ? { id, link, el: document.getElementById(id) } : null;
  })
  .filter((item) => item && item.el);

function updateScrollChrome() {
  const scrollTop = window.scrollY;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const pct = Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100));
  if (progressFill) progressFill.style.width = `${pct.toFixed(2)}%`;

  // Update active subnav pill
  const probeY = scrollTop + window.innerHeight * 0.32;
  let activeId = trackedSections[0]?.id;
  for (const item of trackedSections) {
    if (item.el.offsetTop <= probeY) {
      activeId = item.id;
    }
  }
  for (const item of trackedSections) {
    item.link.classList.toggle('active', item.id === activeId);
  }
}

window.addEventListener('scroll', updateScrollChrome, { passive: true });
updateScrollChrome();

// Scroll reveal observer
const revealObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        revealObserver.unobserve(entry.target);
      }
    }
  },
  { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
);
document.querySelectorAll('.reveal').forEach((el) => revealObserver.observe(el));

/* ============================================================================
   2. 360° SCROLL-LINKED 3D SHOWCASE + LIVE 3D COLOR STUDIO (THREE.JS)
   ============================================================================ */
const ANGLE_CALLOUTS = [
  {
    min: 0,
    max: 42,
    step: '01 / VISTA FRONTAL',
    title: 'Frontal en Flecha y Faros en Y',
    desc: 'El frontal actúa como un gran alerón aerodinámico con canales que alimentan el radiador y los frenos carbocerámicos. Desplaza hacia abajo para girar el Veneno 360°.'
  },
  {
    min: 42,
    max: 88,
    step: '02 / AERODINÁMICA 3/4',
    title: 'Splitter en Carbono y Paso de Rueda LMP',
    desc: 'Las aletas separadas del chasis evocan los prototipos de Le Mans, redirigiendo el flujo de aire hacia los conductos laterales de refrigeración.'
  },
  {
    min: 88,
    max: 145,
    step: '03 / PERFIL LATERAL',
    title: 'Puertas de Tijera y Llantas con Anillo Aero',
    desc: 'Perfil en cuña radical con llantas forjadas de 20"/21" y anillo de fibra de carbono diseñado como turbina para extraer el calor de los discos.'
  },
  {
    min: 145,
    max: 218,
    step: '04 / ZAGA DE COMPETICIÓN',
    title: 'Aleta de Tiburón, Alerón y Escape Cuádruple',
    desc: 'La cubierta trasera optimiza el flujo hacia el alerón ajustable en 3 posiciones, rematado por un difusor integral y cuatro salidas de escape.'
  },
  {
    min: 218,
    max: 295,
    step: '05 / PERFIL CONTRARIO',
    title: 'Monocasco CFRP y Toma de Aire de Techo',
    desc: 'El snorkel sobre el techo canaliza aire fresco directamente hacia la admisión del V12 atmosférico de 6.5 litros montado en posición central trasera.'
  },
  {
    min: 295,
    max: 361,
    step: '06 / RETORNO AL FRONTAL',
    title: 'Escultura Funcional de 50º Aniversario',
    desc: 'Vuelta completa de 360° al frente agresivo del Veneno. Prueba los controles de Puertas de Tijera, Tapa del Motor y Alerón Activo en la derecha.'
  }
];

const mainCanvas = document.getElementById('veneno-3d-canvas');
const colorCanvas = document.getElementById('veneno-color-canvas');
const scroll360Section = document.getElementById('showcase-360');
const loaderOverlay = document.getElementById('webgl-loader');
const loaderBarFill = document.getElementById('loader-bar-fill');
const loaderStatus = document.getElementById('loader-status');

const calloutStepEl = document.getElementById('callout-step');
const calloutDegEl = document.getElementById('callout-deg');
const calloutTitleEl = document.getElementById('callout-title');
const calloutDescEl = document.getElementById('callout-desc');

const angleScrubber = document.getElementById('angle-scrubber');
const scrubberDegEl = document.getElementById('scrubber-deg');
const presetButtons = Array.from(document.querySelectorAll('.preset-btn'));
const btnModeScroll = document.getElementById('btn-mode-scroll');
const btnModeFree = document.getElementById('btn-mode-free');

const btnMechWing = document.getElementById('btn-mech-wing');
const btnMechHood = document.getElementById('btn-mech-hood');
const btnMechEngine = document.getElementById('btn-mech-engine');
const btnMechLights = document.getElementById('btn-mech-lights');
const btnMechExplode = document.getElementById('btn-mech-explode');

// Shared paint & light materials across BOTH 3D stages so Color Studio paints live
const paintMaterials = [];
const lightMaterials = [];
const frontLedLights = [];

let cameraMode = 'scroll'; // 'scroll' | 'free' | 'manual'
let targetAngleDeg = 0;
let currentAngleDeg = 0;
let currentCalloutKey = '';
let manualOverrideUntilScroll = false;
let lastScrollY = window.scrollY;

const mechState = {
  wing: false,
  hood: false,
  engine: false,
  lights: true,
  explode: false
};

const mechProgress = {
  wing: 0,
  hood: 0,
  engine: 0,
  explode: 0
};

// Procedural rig pivots for authentic 2013 Lamborghini Veneno (veneno-real.glb)
const venenoRig = {
  wingPivot: null,
  hoodPivot: null,
  enginePivot: null,
  explodeParts: [] // { pivot, basePos, offset }
};

function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return envTexture;
}

function createSoftCarShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');
  // Soft elliptical studio footprint shadow directly under the Veneno
  const grad = ctx.createRadialGradient(128, 256, 18, 128, 256, 120);
  grad.addColorStop(0, 'rgba(20, 21, 24, 0.34)');
  grad.addColorStop(0.58, 'rgba(20, 21, 24, 0.16)');
  grad.addColorStop(1, 'rgba(20, 21, 24, 0)');
  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function buildBrightShowroomScene(renderer) {
  const scene = new THREE.Scene();
  scene.environment = createStudioEnvironment(renderer);
  scene.environmentIntensity = 1.35;

  const hemi = new THREE.HemisphereLight(0xffffff, 0xeae3d6, 1.55);
  hemi.position.set(0, 12, 0);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffdf8, 2.45);
  keyLight.position.set(6, 9, 7);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xf6f8ff, 1.25);
  fillLight.position.set(-7, 5, -5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xfff2d6, 1.0);
  rimLight.position.set(0, 4, -8);
  scene.add(rimLight);

  // Zero-cost soft baked studio contact shadow under wheelbase
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 6.2),
    new THREE.MeshBasicMaterial({
      map: createSoftCarShadowTexture(),
      transparent: true,
      depthWrite: false
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.004;
  scene.add(shadowPlane);

  const studioRing = new THREE.Mesh(
    new THREE.RingGeometry(2.92, 2.95, 96),
    new THREE.MeshBasicMaterial({
      color: 0xb6840c,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide
    })
  );
  studioRing.rotation.x = -Math.PI / 2;
  studioRing.position.y = 0.003;
  scene.add(studioRing);

  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(3.42, 3.435, 96),
    new THREE.MeshBasicMaterial({
      color: 0x141518,
      transparent: true,
      opacity: 0.09,
      side: THREE.DoubleSide
    })
  );
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.002;
  scene.add(outerRing);

  return scene;
}

function createPivotForNodes(carWrapper, nodes, pivotPoint) {
  if (!nodes.length) return null;
  const pivot = new THREE.Group();
  pivot.position.copy(pivotPoint);
  carWrapper.add(pivot);
  carWrapper.updateMatrixWorld(true);
  for (const node of nodes) {
    pivot.attach(node);
  }
  return pivot;
}

function prepareVenenoModel(rawScene, buildInteractiveRig = true) {
  const wrapper = new THREE.Group();
  wrapper.add(rawScene);
  wrapper.updateMatrixWorld(true);

  // Measure and normalize authentic 2013 Veneno length to ~5.05m
  const initBox = new THREE.Box3().setFromObject(rawScene);
  const initSize = initBox.getSize(new THREE.Vector3());
  const maxDim = Math.max(initSize.x, initSize.y, initSize.z);
  if (maxDim > 0) {
    rawScene.scale.multiplyScalar(5.05 / maxDim);
  }

  wrapper.updateMatrixWorld(true);
  // Orient car cleanly along Z-axis with FRONT nose pointing toward +Z
  let frontPt = null;
  let rearPt = null;
  rawScene.traverse((obj) => {
    const n = (obj.name || '').toLowerCase();
    if ((n === 'front_logo' || n === 'hood') && !frontPt) {
      frontPt = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
    }
    if ((n === 'back_logo' || n === 'spoiler') && !rearPt) {
      rearPt = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
    }
  });
  if (frontPt && rearPt) {
    const dx = frontPt.x - rearPt.x;
    const dz = frontPt.z - rearPt.z;
    const currentYaw = Math.atan2(dx, dz);
    rawScene.rotation.y -= currentYaw;
  }

  wrapper.updateMatrixWorld(true);
  const finalBox = new THREE.Box3().setFromObject(rawScene);
  const center = finalBox.getCenter(new THREE.Vector3());
  rawScene.position.x -= center.x;
  rawScene.position.z -= center.z;
  rawScene.position.y -= finalBox.min.y;
  wrapper.updateMatrixWorld(true);

  // Upgrade PBR materials for luminous Sant'Agata gallery clearcoat & register paint on BOTH stages!
  const clonedMaterialMap = new Map();
  rawScene.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;

    const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const upgraded = srcMats.map((mat) => {
      if (!mat) return mat;
      const mName = mat.name || '';

      if (mName === 'VENENO') {
        if (!clonedMaterialMap.has(mat)) {
          const phys = new THREE.MeshPhysicalMaterial({
            name: 'VENENO',
            color: new THREE.Color('#A9AEB4'),
            metalness: 0.72,
            roughness: 0.18,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            envMapIntensity: 1.35
          });
          clonedMaterialMap.set(mat, phys);
          paintMaterials.push(phys);
        }
        return clonedMaterialMap.get(mat);
      }

      if (mName === 'carbon_fiber') {
        mat.roughness = 0.34;
        mat.metalness = 0.28;
      } else if (mName === 'rims') {
        mat.color.set('#22252A');
        mat.metalness = 0.8;
        mat.roughness = 0.22;
      } else if (mName === 'glass' || mName === 'headlight_glass' || mName === 'headlight_glass_back') {
        mat.roughness = 0.05;
        mat.metalness = 0.12;
        mat.transparent = true;
        mat.opacity = 0.36;
      } else if (/headlight_emitter|front_light_bar|directional_light_emitter/i.test(mName)) {
        if (!lightMaterials.includes(mat)) lightMaterials.push(mat);
        if (mat.emissive) {
          mat.emissive.set('#FFF8E7');
          mat.emissiveIntensity = mechState.lights ? 3.2 : 0.08;
        }
      } else if (/brake_lights/i.test(mName)) {
        if (!lightMaterials.includes(mat)) lightMaterials.push(mat);
        if (mat.emissive) {
          mat.emissive.set('#FF1E2A');
          mat.emissiveIntensity = mechState.lights ? 2.6 : 0.08;
        }
      }
      return mat;
    });

    obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];
  });

  // Build procedural animations on the primary showcase car's real named nodes
  if (buildInteractiveRig) {
    const byName = new Map();
    rawScene.traverse((obj) => {
      if (obj.name && !byName.has(obj.name)) {
        byName.set(obj.name, obj);
      }
    });

    const spoilerNode = byName.get('spoiler');
    const hoodNode = byName.get('hood');
    const trunkNode = byName.get('back_trunk');
    const roofNode = byName.get('roof');
    const doorsNode = byName.get('doors');

    if (spoilerNode) {
      const b = new THREE.Box3().setFromObject(spoilerNode);
      const c = b.getCenter(new THREE.Vector3());
      venenoRig.wingPivot = createPivotForNodes(wrapper, [spoilerNode], c);
      venenoRig.explodeParts.push({
        pivot: venenoRig.wingPivot,
        basePos: venenoRig.wingPivot.position.clone(),
        offset: new THREE.Vector3(0, 0.38, -0.35)
      });
    }

    if (hoodNode) {
      const b = new THREE.Box3().setFromObject(hoodNode);
      // Hinge along rear edge of hood (closest to windshield)
      const hinge = new THREE.Vector3(0, b.max.y - 0.02, b.min.z + 0.04);
      venenoRig.hoodPivot = createPivotForNodes(wrapper, [hoodNode], hinge);
      venenoRig.explodeParts.push({
        pivot: venenoRig.hoodPivot,
        basePos: venenoRig.hoodPivot.position.clone(),
        offset: new THREE.Vector3(0, 0.44, 0.28)
      });
    }

    if (trunkNode) {
      const b = new THREE.Box3().setFromObject(trunkNode);
      // Hinge along front upper edge of V12 rear engine deck
      const hinge = new THREE.Vector3(0, b.max.y - 0.02, b.max.z - 0.04);
      venenoRig.enginePivot = createPivotForNodes(wrapper, [trunkNode], hinge);
      venenoRig.explodeParts.push({
        pivot: venenoRig.enginePivot,
        basePos: venenoRig.enginePivot.position.clone(),
        offset: new THREE.Vector3(0, 0.46, -0.26)
      });
    }

    if (roofNode) {
      const c = new THREE.Box3().setFromObject(roofNode).getCenter(new THREE.Vector3());
      const p = createPivotForNodes(wrapper, [roofNode], c);
      if (p) {
        venenoRig.explodeParts.push({
          pivot: p,
          basePos: p.position.clone(),
          offset: new THREE.Vector3(0, 0.56, 0)
        });
      }
    }

    if (doorsNode) {
      const c = new THREE.Box3().setFromObject(doorsNode).getCenter(new THREE.Vector3());
      const p = createPivotForNodes(wrapper, [doorsNode], c);
      if (p) {
        venenoRig.explodeParts.push({
          pivot: p,
          basePos: p.position.clone(),
          offset: new THREE.Vector3(0, 0.22, 0)
        });
      }
    }

    // Crisp LED headlight & taillight illumination points
    const fl = new THREE.PointLight(0xfffaf0, mechState.lights ? 2.0 : 0, 2.8);
    fl.position.set(0.76, 0.58, 2.3);
    const fr = new THREE.PointLight(0xfffaf0, mechState.lights ? 2.0 : 0, 2.8);
    fr.position.set(-0.76, 0.58, 2.3);
    const rl = new THREE.PointLight(0xff2b36, mechState.lights ? 1.5 : 0, 2.4);
    rl.position.set(0.7, 0.66, -2.35);
    const rr = new THREE.PointLight(0xff2b36, mechState.lights ? 1.5 : 0, 2.4);
    rr.position.set(-0.7, 0.66, -2.35);
    wrapper.add(fl, fr, rl, rr);
    frontLedLights.push(fl, fr, rl, rr);
  }

  return wrapper;
}

function applyPaintColor(hex, metalness = 0.65, roughness = 0.18) {
  for (const mat of paintMaterials) {
    mat.color.set(hex);
    mat.metalness = metalness;
    mat.roughness = roughness;
    if ('clearcoat' in mat) {
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.035;
    }
    mat.needsUpdate = true;
  }
}

// Initialize Main 360° Renderer & Color Studio Renderer
let mainRenderer, mainScene, mainCamera, mainControls;
let colorRenderer, colorScene, colorCamera, colorControls;
let colorCarRoot = null;
const clock = new THREE.Clock();

function init3DStudios() {
  if (!mainCanvas) return;

  mainRenderer = new THREE.WebGLRenderer({
    canvas: mainCanvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  });
  mainRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  mainRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  mainRenderer.toneMappingExposure = 1.15;

  mainScene = buildBrightShowroomScene(mainRenderer);
  mainCamera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 80);
  mainCamera.position.set(0, 1.18, 6.25);

  mainControls = new OrbitControls(mainCamera, mainCanvas);
  mainControls.target.set(0, 0.56, 0);
  mainControls.enableDamping = true;
  mainControls.dampingFactor = 0.07;
  mainControls.enablePan = false;
  mainControls.enableZoom = false;
  mainControls.minDistance = 4.2;
  mainControls.maxDistance = 9.2;
  mainControls.maxPolarAngle = Math.PI * 0.485;
  mainControls.minPolarAngle = Math.PI * 0.12;
  mainControls.enabled = false;
  mainControls.addEventListener('change', requestMainRender);

  mainCanvas.addEventListener('pointerdown', () => {
    if (cameraMode !== 'free') {
      setCameraMode('free');
    }
    requestMainRender();
  });

  if (colorCanvas) {
    colorRenderer = new THREE.WebGLRenderer({
      canvas: colorCanvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    colorRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    colorRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    colorRenderer.toneMappingExposure = 1.16;

    colorScene = buildBrightShowroomScene(colorRenderer);
    colorCamera = new THREE.PerspectiveCamera(34, 16 / 10, 0.1, 80);
    colorCamera.position.set(4.55, 1.48, 4.75);

    colorControls = new OrbitControls(colorCamera, colorCanvas);
    colorControls.target.set(0, 0.56, 0);
    colorControls.enableDamping = true;
    colorControls.dampingFactor = 0.08;
    colorControls.enablePan = false;
    colorControls.enableZoom = false;
    colorControls.autoRotate = false;
    colorControls.maxPolarAngle = Math.PI * 0.48;
    colorControls.addEventListener('change', requestColorRender);
  }

  resizeRenderers();
  window.addEventListener('resize', resizeRenderers);

  // Load authentic Draco-compressed 2013 Lamborghini Veneno LP 750-4
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./vendor/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);

  loader.load(
    './assets/models/veneno-real.glb?v=3',
    (gltf) => {
      const colorCloneRaw = gltf.scene.clone(true);
      const mainCar = prepareVenenoModel(gltf.scene, true);
      mainScene.add(mainCar);

      if (colorScene) {
        colorCarRoot = prepareVenenoModel(colorCloneRaw, false);
        colorScene.add(colorCarRoot);
      }

      mainNeedsRender = true;
      colorNeedsRender = true;
      if (loaderBarFill) loaderBarFill.style.width = '100%';
      if (loaderStatus) loaderStatus.textContent = 'Veneno LP 750-4 Listo';
      setTimeout(() => {
        loaderOverlay?.classList.add('hidden');
      }, 200);
    },
    (xhr) => {
      if (xhr.total > 0 && loaderBarFill) {
        const pct = Math.min(96, Math.round((xhr.loaded / xhr.total) * 100));
        loaderBarFill.style.width = `${pct}%`;
        if (loaderStatus) loaderStatus.textContent = `Cargando Veneno 2013 3D · ${pct}%`;
      }
    },
    (err) => {
      console.error('Error loading veneno-real.glb:', err);
      if (loaderStatus) {
        loaderStatus.textContent = 'No se pudo cargar el modelo 3D.';
      }
    }
  );

  animate3D();
}

function resizeRenderers() {
  if (mainRenderer && mainCanvas && mainCanvas.parentElement) {
    const w = mainCanvas.parentElement.clientWidth;
    const h = mainCanvas.parentElement.clientHeight;
    if (w > 0 && h > 0) {
      mainCamera.aspect = w / h;
      mainCamera.updateProjectionMatrix();
      mainRenderer.setSize(w, h, false);
    }
  }
  if (colorRenderer && colorCanvas && colorCanvas.parentElement) {
    const w = colorCanvas.parentElement.clientWidth;
    const h = colorCanvas.parentElement.clientHeight;
    if (w > 0 && h > 0) {
      colorCamera.aspect = w / h;
      colorCamera.updateProjectionMatrix();
      colorRenderer.setSize(w, h, false);
    }
  }
}

function setCameraMode(mode) {
  cameraMode = mode;
  btnModeScroll?.classList.toggle('active', mode !== 'free');
  btnModeFree?.classList.toggle('active', mode === 'free');
  if (mainControls) {
    mainControls.enabled = mode === 'free';
    mainControls.enableZoom = mode === 'free';
  }
}

function updateCalloutForAngle(deg) {
  const norm = ((deg % 360) + 360) % 360;
  const rounded = Math.round(norm);

  if (calloutDegEl) calloutDegEl.textContent = `${rounded}°`;
  if (scrubberDegEl) scrubberDegEl.textContent = `${String(rounded).padStart(3, '0')}°`;
  if (angleScrubber && document.activeElement !== angleScrubber) {
    angleScrubber.value = String(rounded);
  }

  presetButtons.forEach((btn) => {
    const presetAngle = Number(btn.dataset.angle);
    const diff = Math.min(Math.abs(norm - presetAngle), 360 - Math.abs(norm - presetAngle));
    btn.classList.toggle('active', diff < 22);
  });

  const info = ANGLE_CALLOUTS.find((c) => norm >= c.min && norm < c.max) || ANGLE_CALLOUTS[0];
  if (info.step !== currentCalloutKey) {
    currentCalloutKey = info.step;
    if (calloutStepEl) calloutStepEl.textContent = info.step;
    if (calloutTitleEl) calloutTitleEl.textContent = info.title;
    if (calloutDescEl) calloutDescEl.textContent = info.desc;
  }
}

function computeScroll360Angle() {
  if (!scroll360Section) return 0;
  const rect = scroll360Section.getBoundingClientRect();
  const scrollableDistance = Math.max(1, rect.height - window.innerHeight);
  const progress = Math.min(1, Math.max(0, -rect.top / scrollableDistance));
  return progress * 360;
}

window.addEventListener(
  'scroll',
  () => {
    const delta = Math.abs(window.scrollY - lastScrollY);
    lastScrollY = window.scrollY;
    if (delta > 6 && manualOverrideUntilScroll) {
      manualOverrideUntilScroll = false;
      if (cameraMode === 'manual') cameraMode = 'scroll';
    }
    if (cameraMode === 'scroll') {
      targetAngleDeg = computeScroll360Angle();
    }
  },
  { passive: true }
);

btnModeScroll?.addEventListener('click', () => {
  manualOverrideUntilScroll = false;
  setCameraMode('scroll');
  targetAngleDeg = computeScroll360Angle();
});

btnModeFree?.addEventListener('click', () => {
  setCameraMode('free');
});

angleScrubber?.addEventListener('input', (e) => {
  const val = Number(e.target.value);
  cameraMode = 'manual';
  manualOverrideUntilScroll = true;
  if (mainControls) {
    mainControls.enabled = false;
    mainControls.enableZoom = false;
  }
  btnModeScroll?.classList.add('active');
  btnModeFree?.classList.remove('active');
  targetAngleDeg = val;
});

presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const val = Number(btn.dataset.angle);
    cameraMode = 'manual';
    manualOverrideUntilScroll = true;
    if (mainControls) {
      mainControls.enabled = false;
      mainControls.enableZoom = false;
    }
    btnModeScroll?.classList.add('active');
    btnModeFree?.classList.remove('active');
    targetAngleDeg = val;
  });
});

// Mechanical interactive controls on the authentic 2013 Veneno
btnMechWing?.addEventListener('click', () => {
  mechState.wing = !mechState.wing;
  btnMechWing.classList.toggle('active', mechState.wing);
});

btnMechHood?.addEventListener('click', () => {
  mechState.hood = !mechState.hood;
  btnMechHood.classList.toggle('active', mechState.hood);
});

btnMechEngine?.addEventListener('click', () => {
  mechState.engine = !mechState.engine;
  btnMechEngine.classList.toggle('active', mechState.engine);
});

btnMechLights?.addEventListener('click', () => {
  mechState.lights = !mechState.lights;
  btnMechLights.classList.toggle('active', mechState.lights);
  lightMaterials.forEach((mat) => {
    if (mat.emissive) {
      mat.emissiveIntensity = mechState.lights ? (/brake/i.test(mat.name) ? 2.6 : 3.2) : 0.08;
    }
  });
  frontLedLights.forEach((pt, idx) => {
    pt.intensity = mechState.lights ? (idx < 2 ? 2.0 : 1.5) : 0;
  });
});

btnMechExplode?.addEventListener('click', () => {
  mechState.explode = !mechState.explode;
  btnMechExplode.classList.toggle('active', mechState.explode);
});

// Interior CTA: scroll cleanly to 3D showcase and activate aerodynamic exploded showcase
document.getElementById('btn-interior-open-doors')?.addEventListener('click', () => {
  scroll360Section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => {
    cameraMode = 'manual';
    manualOverrideUntilScroll = true;
    targetAngleDeg = 52;
    if (!mechState.explode) {
      mechState.explode = true;
      btnMechExplode?.classList.add('active');
    }
  }, 500);
});

// Live 3D Color Studio Swatches (repaints BOTH main showcase and Color Studio live!)
const swatchButtons = Array.from(document.querySelectorAll('.swatch-btn'));
const colorActiveDot = document.getElementById('color-active-dot');
const colorActiveName = document.getElementById('color-active-name');

swatchButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    swatchButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    const tint = btn.dataset.tint || '#A9AEB4';
    const swatch = btn.dataset.swatch || tint;
    const metal = Number(btn.dataset.metal || 0.65);
    const rough = Number(btn.dataset.rough || 0.18);
    const name = btn.dataset.name || 'Grigio Metalluro';

    applyPaintColor(tint, metal, rough);
    if (colorActiveDot) colorActiveDot.style.background = swatch;
    if (colorActiveName) colorActiveName.textContent = name;
  });
});

let mainCanvasVisible = true;
let colorCanvasVisible = false;
let mainNeedsRender = true;
let colorNeedsRender = true;

function requestMainRender() { mainNeedsRender = true; }
function requestColorRender() { colorNeedsRender = true; }

if (typeof IntersectionObserver !== 'undefined') {
  const visObs = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.target === mainCanvas) {
          mainCanvasVisible = entry.isIntersecting;
          if (mainCanvasVisible) mainNeedsRender = true;
        }
        if (entry.target === colorCanvas) {
          colorCanvasVisible = entry.isIntersecting;
          if (colorCanvasVisible) colorNeedsRender = true;
        }
      }
    },
    { rootMargin: '120px 0px' }
  );
  if (mainCanvas) visObs.observe(mainCanvas);
  if (colorCanvas) visObs.observe(colorCanvas);
}

// Re-render on user interactions
window.addEventListener('scroll', () => { if (mainCanvasVisible) mainNeedsRender = true; }, { passive: true });
window.addEventListener('resize', () => { mainNeedsRender = true; colorNeedsRender = true; });
[btnMechWing, btnMechHood, btnMechEngine, btnMechLights, btnMechExplode, btnModeScroll, btnModeFree, angleScrubber, ...presetButtons].forEach((el) => {
  el?.addEventListener('click', requestMainRender);
  el?.addEventListener('input', requestMainRender);
});
swatchButtons.forEach((b) => {
  b.addEventListener('click', () => {
    mainNeedsRender = true;
    colorNeedsRender = true;
  });
});

function animate3D() {
  requestAnimationFrame(animate3D);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (mainRenderer && mainScene && mainCamera && mainCanvasVisible) {
    const damp = 1 - Math.exp(-8.5 * dt);
    const wingDiff = (mechState.wing ? 1 : 0) - mechProgress.wing;
    const hoodDiff = (mechState.hood ? 1 : 0) - mechProgress.hood;
    const engDiff = (mechState.engine ? 1 : 0) - mechProgress.engine;
    const expDiff = (mechState.explode ? 1 : 0) - mechProgress.explode;
    const mechMoving =
      Math.abs(wingDiff) > 0.002 ||
      Math.abs(hoodDiff) > 0.002 ||
      Math.abs(engDiff) > 0.002 ||
      Math.abs(expDiff) > 0.002;

    if (mechMoving) {
      mechProgress.wing += wingDiff * damp;
      mechProgress.hood += hoodDiff * damp;
      mechProgress.engine += engDiff * damp;
      mechProgress.explode += expDiff * damp;

      for (const part of venenoRig.explodeParts) {
        part.pivot.position.set(
          part.basePos.x + part.offset.x * mechProgress.explode,
          part.basePos.y + part.offset.y * mechProgress.explode,
          part.basePos.z + part.offset.z * mechProgress.explode
        );
      }

      if (venenoRig.wingPivot) {
        venenoRig.wingPivot.position.y += mechProgress.wing * 0.14;
        venenoRig.wingPivot.rotation.x = -mechProgress.wing * 0.24;
      }
      if (venenoRig.hoodPivot) {
        venenoRig.hoodPivot.rotation.x = -mechProgress.hood * 0.48;
      }
      if (venenoRig.enginePivot) {
        venenoRig.enginePivot.rotation.x = mechProgress.engine * 0.52;
      }
      mainNeedsRender = true;
    }

    if (cameraMode === 'scroll' || cameraMode === 'manual') {
      const angDiff = targetAngleDeg - currentAngleDeg;
      if (Math.abs(angDiff) > 0.35) {
        currentAngleDeg += angDiff * 0.24;
        mainNeedsRender = true;
      } else if (Math.abs(angDiff) > 0) {
        currentAngleDeg = targetAngleDeg;
        mainNeedsRender = true;
      }

      if (mainNeedsRender) {
        const rad = THREE.MathUtils.degToRad(currentAngleDeg);
        const radius = 6.2 + Math.sin(rad * 2) * 0.34;
        const height = 1.18 + (1 - Math.cos(rad * 2)) * 0.18;

        mainCamera.position.set(
          Math.sin(rad) * radius,
          height,
          Math.cos(rad) * radius
        );
        mainCamera.lookAt(0, 0.56, 0);
        updateCalloutForAngle(currentAngleDeg);
      }
    } else if (mainControls) {
      if (mainControls.update()) mainNeedsRender = true;
      const az = THREE.MathUtils.radToDeg(Math.atan2(mainCamera.position.x, mainCamera.position.z));
      updateCalloutForAngle(az);
    }

    if (mainNeedsRender) {
      mainRenderer.render(mainScene, mainCamera);
      mainNeedsRender = false;
    }
  }

  if (colorRenderer && colorScene && colorCamera && colorControls && colorCarRoot) {
    if (colorCanvasVisible) {
      if (colorControls.update()) colorNeedsRender = true;
    }
    if (colorNeedsRender) {
      colorRenderer.render(colorScene, colorCamera);
      colorNeedsRender = false;
    }
  }
}

init3DStudios();

/* ============================================================================
   3. MOTOR V12 6.5L SEAMLESS PNG KINETIC STAGE & WEB AUDIO SYNTHESIZER
   ============================================================================ */
const rpmNumEl = document.getElementById('rpm-num');
const v12DbEl = document.getElementById('v12-db-readout');
const v12TempEl = document.getElementById('v12-temp-readout');
const rpmSegmentsWrap = document.getElementById('rpm-segments');
const ignitionHousing = document.getElementById('ignition-housing');
const btnV12Flap = document.getElementById('btn-v12-flap');
const btnV12Start = document.getElementById('btn-v12-start');
const v12StartLabel = document.getElementById('v12-start-label');
const v12StatusHeadline = document.getElementById('v12-status-headline');
const v12StatusSub = document.getElementById('v12-status-sub');
const btnV12Rev = document.getElementById('btn-v12-rev');
const btnV12Blip = document.getElementById('btn-v12-blip');
const v12EngineRig = document.getElementById('v12-engine-rig');
const v12HeatBloom = document.getElementById('v12-heat-bloom');
const v12FloorShadow = document.getElementById('v12-floor-shadow');
const v12AuraCanvas = document.getElementById('v12-aura-canvas');
const v12AuraCtx = v12AuraCanvas?.getContext('2d');
const waveCanvas = document.getElementById('audio-wave-canvas');
const waveCtx = waveCanvas?.getContext('2d');
const exhaustPills = Array.from(document.querySelectorAll('.exhaust-pill'));

// Real Lamborghini V12 60° firing sequence
const V12_FIRING_ORDER = [1, 7, 4, 10, 2, 8, 6, 12, 3, 9, 5, 11];
const cylDotMap = new Map();
document.querySelectorAll('.v12-cyl-dot[data-cyl]').forEach((el) => {
  cylDotMap.set(Number(el.dataset.cyl), el);
});

// Build 20 tachometer LED segments
const rpmSegEls = [];
if (rpmSegmentsWrap) {
  for (let i = 0; i < 20; i++) {
    const seg = document.createElement('div');
    seg.className = 'rpm-seg';
    seg.style.height = `${44 + i * 2.8}%`;
    rpmSegmentsWrap.appendChild(seg);
    rpmSegEls.push(seg);
  }
}

const EXHAUST_PROFILES = {
  strada: { cutoffMult: 0.72, volMult: 0.85, q: 1.8, pops: false },
  sport: { cutoffMult: 1.0, volMult: 1.0, q: 2.6, pops: true },
  corsa: { cutoffMult: 1.32, volMult: 1.15, q: 3.4, pops: true }
};

class VenenoV12Experience {
  constructor() {
    this.ctx = null;
    this.state = 'off'; // 'off' | 'cranking' | 'running'
    this.revving = false;
    this.blipTimer = 0;
    this.exhaustMode = 'corsa';
    this.rpm = 0;
    this.prevRpm = 0;
    this.tempC = 24;
    this.crankPhase = 0;
    this.firingAccum = 0;
    this.firingIdx = 0;
    this.torqueTwist = 0;
    this.oscs = [];
    this.masterGain = null;
    this.filter = null;
    this.analyser = null;
    this.pulses = [];
    this.lastPulseTs = 0;
    this.popCooldown = 0;
  }

  ensureContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  playMechanicalClick() {
    this.ensureContext();
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.045);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playOverrunPop() {
    if (!this.ctx || !EXHAUST_PROFILES[this.exhaustMode].pops) return;
    const now = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.08);
    const buf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 180 + Math.random() * 140;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    noise.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    noise.start(now);

    this.spawnPulse(1.15, '#CD212A');
  }

  spawnPulse(strength = 0.6, color = '#C89212') {
    this.pulses.push({
      radius: 0.22,
      alpha: Math.min(0.52, 0.16 + strength * 0.34),
      speed: 0.008 + strength * 0.012,
      color
    });
    if (this.pulses.length > 10) this.pulses.shift();
  }

  start() {
    if (this.state !== 'off') return;
    this.ensureContext();
    this.state = 'cranking';
    this.crankPhase = 0;
    this.rpm = 240;

    // Synthesize authentic 0.55s starter motor crank
    const now = this.ctx.currentTime;
    const starterOsc = this.ctx.createOscillator();
    const starterLfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const sGain = this.ctx.createGain();
    starterOsc.type = 'sawtooth';
    starterOsc.frequency.setValueAtTime(52, now);
    starterOsc.frequency.linearRampToValueAtTime(66, now + 0.52);
    starterLfo.frequency.value = 9.5;
    lfoGain.gain.value = 0.09;
    sGain.gain.setValueAtTime(0.14, now);
    sGain.gain.linearRampToValueAtTime(0.001, now + 0.58);
    starterLfo.connect(lfoGain);
    lfoGain.connect(sGain.gain);
    starterOsc.connect(sGain);
    sGain.connect(this.ctx.destination);
    starterOsc.start(now);
    starterLfo.start(now);
    starterOsc.stop(now + 0.6);
    starterLfo.stop(now + 0.6);

    // Ignite the 12-cylinder synthesis engine right after starter crank
    setTimeout(() => {
      if (this.state !== 'cranking') return;
      this.igniteV12();
    }, 520);
  }

  igniteV12() {
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.001, this.ctx.currentTime);
    this.masterGain.gain.exponentialRampToValueAtTime(0.26, this.ctx.currentTime + 0.18);

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 650;
    this.filter.Q.value = EXHAUST_PROFILES[this.exhaustMode].q;

    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = ((3 + 14) * x * 20 * (Math.PI / 180)) / (Math.PI + 14 * Math.abs(x));
    }
    shaper.curve = curve;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;

    this.filter.connect(shaper);
    shaper.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    // 60° V12 rich harmonic stack
    const harmonics = [
      { mult: 0.5, type: 'triangle', gain: 0.22 },
      { mult: 1.0, type: 'sawtooth', gain: 0.32 },
      { mult: 1.5, type: 'triangle', gain: 0.25 },
      { mult: 2.0, type: 'sawtooth', gain: 0.24 },
      { mult: 3.0, type: 'sawtooth', gain: 0.22 },
      { mult: 6.0, type: 'triangle', gain: 0.18 }
    ];

    this.oscs = harmonics.map((h) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = h.type;
      g.gain.value = h.gain;
      osc.connect(g);
      g.connect(this.filter);
      osc.start();
      return { osc, mult: h.mult };
    });

    this.state = 'running';
    // Dramatic cold-start flare to 3,000 RPM + torque kick!
    this.rpm = 3050;
    this.torqueTwist = -3.4;
    this.spawnPulse(1.0, '#E8AC00');
    this.spawnPulse(0.75, '#B6840C');

    if (btnV12Rev) btnV12Rev.disabled = false;
    if (btnV12Blip) btnV12Blip.disabled = false;
    if (v12StatusHeadline) v12StatusHeadline.textContent = 'V12 Atmosférico en Marcha';
    if (v12StatusSub) {
      v12StatusSub.innerHTML = 'Mantén <strong>Acelerar V12</strong> o pulsa <strong>Golpe de Gas</strong> para sentir el par, el calor de los colectores y los 12 cilindros.';
    }
  }

  blip() {
    if (this.state !== 'running') return;
    this.blipTimer = 0.38;
    this.torqueTwist = -2.8;
    this.spawnPulse(0.95, '#E8AC00');
  }

  stop() {
    if (this.state === 'off') return;
    this.state = 'off';
    this.revving = false;
    this.blipTimer = 0;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.25);
    }
    setTimeout(() => {
      this.oscs.forEach((o) => {
        try { o.osc.stop(); } catch (_) {}
      });
      this.oscs = [];
    }, 280);
    if (btnV12Rev) btnV12Rev.disabled = true;
    if (btnV12Blip) btnV12Blip.disabled = true;
  }

  update(dt) {
    const nowMs = performance.now();
    this.prevRpm = this.rpm;

    if (this.blipTimer > 0) {
      this.blipTimer = Math.max(0, this.blipTimer - dt);
    }
    if (this.popCooldown > 0) {
      this.popCooldown = Math.max(0, this.popCooldown - dt);
    }

    const throttleOn = this.state === 'running' && (this.revving || this.blipTimer > 0);
    const targetRpm =
      this.state === 'off'
        ? 0
        : this.state === 'cranking'
          ? 340
          : this.revving
            ? 8400
            : this.blipTimer > 0
              ? 7100
              : 950;

    const rate = throttleOn ? 0.105 : this.state === 'running' ? 0.045 : 0.14;
    this.rpm += (targetRpm - this.rpm) * rate;
    if (this.state === 'off' && this.rpm < 20) this.rpm = 0;

    // Detect rapid throttle lift-off from high RPM -> trigger Corsa/Sport exhaust crackle pop!
    const dRpm = this.rpm - this.prevRpm;
    if (this.state === 'running' && !throttleOn && dRpm < -90 && this.rpm > 4400 && this.popCooldown <= 0) {
      this.playOverrunPop();
      this.popCooldown = 0.24 + Math.random() * 0.18;
    }

    // Exhaust manifold temperature physics (24°C ambient -> 680°C at sustained 8400 rpm)
    const targetTemp = this.state === 'off' ? 24 : 180 + (this.rpm / 8400) * 520;
    this.tempC += (targetTemp - this.tempC) * (throttleOn ? 0.025 : 0.008);

    const flutter = this.state === 'running' && !throttleOn ? Math.sin(nowMs * 0.019) * 20 : 0;
    const displayRpm = Math.max(0, Math.round(this.rpm + flutter));

    // Update Web Audio frequencies & exhaust valve profile
    if (this.state === 'running' && this.ctx && this.filter && this.masterGain) {
      const prof = EXHAUST_PROFILES[this.exhaustMode];
      const baseFreq = (Math.max(400, displayRpm) / 60) * 1.14;
      const now = this.ctx.currentTime;
      this.oscs.forEach(({ osc, mult }) => {
        osc.frequency.setTargetAtTime(baseFreq * mult, now, 0.025);
      });
      const cutoff = (320 + (displayRpm / 8400) * 2850) * prof.cutoffMult;
      this.filter.frequency.setTargetAtTime(cutoff, now, 0.035);
      this.filter.Q.setTargetAtTime(prof.q, now, 0.06);
      const vol = (0.14 + (displayRpm / 8400) * 0.17) * prof.volMult;
      this.masterGain.gain.setTargetAtTime(vol, now, 0.04);
    }

    // Emit periodic golden acoustic aura rings while running
    if (this.state === 'running') {
      const intervalMs = Math.max(150, 760 - (displayRpm / 8400) * 610);
      if (nowMs - this.lastPulseTs > intervalMs) {
        this.lastPulseTs = nowMs;
        const intensity = Math.min(1, displayRpm / 8400);
        this.spawnPulse(intensity, displayRpm > 6600 ? '#CD212A' : '#C89212');
      }
    }

    // Kinetic 3D-like vibration & torque-roll directly on the floating transparent PNG V12!
    if (v12EngineRig) {
      if (this.state === 'off') {
        v12EngineRig.classList.remove('engine-active');
        v12EngineRig.style.transform = '';
      } else {
        v12EngineRig.classList.add('engine-active');
        // Torque twist reacts sharply to acceleration spikes (dRpm > 0)
        const targetTwist = Math.max(-3.6, Math.min(1.6, -dRpm * 0.012));
        this.torqueTwist += (targetTwist - this.torqueTwist) * 0.18;

        const norm = displayRpm / 8400;
        const amp = this.state === 'cranking' ? 3.4 : 0.45 + norm * 3.1;
        const freq = this.state === 'cranking' ? 0.055 : 0.065 + norm * 0.18;
        const tx = Math.sin(nowMs * freq * 1.13) * amp;
        const ty = Math.cos(nowMs * freq * 1.47) * (amp * 0.72);
        const scale = 1 + norm * 0.032 + Math.abs(this.torqueTwist) * 0.005;

        v12EngineRig.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${this.torqueTwist.toFixed(2)}deg) scale(${scale.toFixed(4)})`;

        if (v12FloorShadow) {
          v12FloorShadow.style.transform = `translateX(${(tx * 0.6).toFixed(2)}px) scaleX(${(1 + norm * 0.06).toFixed(3)})`;
          v12FloorShadow.style.opacity = String((0.75 + norm * 0.25).toFixed(2));
        }
      }
    }

    // Warm exhaust manifold thermal glow over the titanium 6-into-1 headers
    if (v12HeatBloom) {
      const heatRatio = Math.max(0, Math.min(1, (this.tempC - 160) / 500));
      v12HeatBloom.style.opacity = (heatRatio * 0.92).toFixed(2);
      v12HeatBloom.style.transform = `scale(${(0.92 + heatRatio * 0.24).toFixed(3)})`;
    }

    // Real-time 12-cylinder firing sequence indicator
    if (this.state !== 'off' && displayRpm > 120) {
      // Visual firing cadence scaled smoothly so human eye sees authentic V12 bank alternation
      const stepsPerSec = 4 + (displayRpm / 8400) * 34;
      this.firingAccum += dt * stepsPerSec;
      if (this.firingAccum >= 1) {
        this.firingAccum %= 1;
        this.firingIdx = (this.firingIdx + 1) % V12_FIRING_ORDER.length;
        const activeCyl = V12_FIRING_ORDER[this.firingIdx];
        const prevCyl = V12_FIRING_ORDER[(this.firingIdx - 1 + 12) % 12];
        const redline = displayRpm > 6600;
        cylDotMap.forEach((el, num) => {
          el.classList.remove('firing', 'firing-red');
          if (num === activeCyl || (displayRpm > 3600 && num === prevCyl)) {
            el.classList.add(redline ? 'firing-red' : 'firing');
          }
        });
      }
    } else {
      cylDotMap.forEach((el) => el.classList.remove('firing', 'firing-red'));
    }

    // Update numeric telemetry readouts & tachometer bar
    if (rpmNumEl) rpmNumEl.textContent = displayRpm.toLocaleString('es-ES');
    if (v12TempEl) v12TempEl.textContent = `Escape ${Math.round(this.tempC)} °C`;
    if (v12DbEl) {
      if (this.state === 'off') v12DbEl.textContent = 'Apagado';
      else if (this.state === 'cranking') v12DbEl.textContent = 'Arranque…';
      else if (displayRpm > 6600) v12DbEl.textContent = '114 dB · Línea Roja';
      else if (displayRpm > 2500) v12DbEl.textContent = '101 dB · Válvulas Abiertas';
      else v12DbEl.textContent = '79 dB · Ralentí V12';
    }

    const litCount = Math.round((displayRpm / 8400) * rpmSegEls.length);
    rpmSegEls.forEach((seg, idx) => {
      seg.classList.remove('lit-gold', 'lit-amber', 'lit-red');
      if (idx < litCount) {
        if (idx >= 16) seg.classList.add('lit-red');
        else if (idx >= 12) seg.classList.add('lit-amber');
        else seg.classList.add('lit-gold');
      }
    });

    this.drawAuraRings();
    this.drawWave(displayRpm);
  }

  drawAuraRings() {
    if (!v12AuraCtx || !v12AuraCanvas) return;
    const rect = v12AuraCanvas.getBoundingClientRect();
    if (v12AuraCanvas.width !== Math.round(rect.width) || v12AuraCanvas.height !== Math.round(rect.height)) {
      v12AuraCanvas.width = Math.max(300, Math.round(rect.width));
      v12AuraCanvas.height = Math.max(240, Math.round(rect.height));
    }
    const w = v12AuraCanvas.width;
    const h = v12AuraCanvas.height;
    v12AuraCtx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.44;
    const maxR = Math.min(w, h) * 0.48;

    // Subtle constant warm radial gallery halo behind the transparent V12 PNG
    const halo = v12AuraCtx.createRadialGradient(cx, cy, maxR * 0.08, cx, cy, maxR);
    halo.addColorStop(0, 'rgba(232, 172, 0, 0.11)');
    halo.addColorStop(0.55, 'rgba(235, 224, 200, 0.18)');
    halo.addColorStop(1, 'rgba(250, 249, 246, 0)');
    v12AuraCtx.fillStyle = halo;
    v12AuraCtx.fillRect(0, 0, w, h);

    // Expanding acoustic shockwave rings
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.radius += p.speed;
      p.alpha *= 0.965;
      if (p.alpha < 0.015 || p.radius > 1.05) {
        this.pulses.splice(i, 1);
        continue;
      }
      v12AuraCtx.save();
      v12AuraCtx.beginPath();
      v12AuraCtx.arc(cx, cy, p.radius * maxR, 0, Math.PI * 2);
      v12AuraCtx.strokeStyle = p.color;
      v12AuraCtx.globalAlpha = p.alpha;
      v12AuraCtx.lineWidth = 2;
      v12AuraCtx.stroke();
      v12AuraCtx.restore();
    }
  }

  drawWave(displayRpm) {
    if (!waveCtx || !waveCanvas) return;
    const w = waveCanvas.width;
    const h = waveCanvas.height;
    waveCtx.clearRect(0, 0, w, h);

    waveCtx.strokeStyle = 'rgba(20, 21, 24, 0.08)';
    waveCtx.lineWidth = 1;
    waveCtx.beginPath();
    waveCtx.moveTo(0, h / 2);
    waveCtx.lineTo(w, h / 2);
    waveCtx.stroke();

    if (this.state === 'running' && this.analyser) {
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteTimeDomainData(data);
      waveCtx.strokeStyle = displayRpm > 6600 ? '#CD212A' : '#B6840C';
      waveCtx.lineWidth = 2.2;
      waveCtx.beginPath();
      const slice = w / data.length;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        const y = h / 2 + v * (h * 0.44);
        if (i === 0) waveCtx.moveTo(0, y);
        else waveCtx.lineTo(i * slice, y);
      }
      waveCtx.stroke();
    }
  }
}

let v12SectionVisible = false;
const motorSectionEl = document.getElementById('motor');
if (typeof IntersectionObserver !== 'undefined' && motorSectionEl) {
  new IntersectionObserver(
    (entries) => {
      v12SectionVisible = entries[0].isIntersecting;
    },
    { rootMargin: '150px 0px' }
  ).observe(motorSectionEl);
}

const v12Audio = new VenenoV12Experience();
let lastV12Ts = performance.now();
function loopV12(ts) {
  const dt = Math.min((ts - lastV12Ts) / 1000, 0.05);
  lastV12Ts = ts;
  if (v12SectionVisible || v12Audio.state !== 'off') {
    v12Audio.update(dt);
  }
  requestAnimationFrame(loopV12);
}
requestAnimationFrame(loopV12);

// Step 1: Flip open the iconic red Lamborghini aviation safety flap
btnV12Flap?.addEventListener('click', () => {
  ignitionHousing?.classList.add('cover-open');
  v12Audio.playMechanicalClick();
  if (v12StatusHeadline) v12StatusHeadline.textContent = '2. Pulsa START ENGINE para arrancar';
  if (v12StatusSub) {
    v12StatusSub.innerHTML = 'Cubierta de aviación abierta. Presiona el botón central para iniciar el motor <strong>V12 de 6.5 litros</strong>.';
  }
});

// Step 2: Start / Stop the V12
btnV12Start?.addEventListener('click', () => {
  ignitionHousing?.classList.add('cover-open');
  if (v12Audio.state === 'off') {
    v12Audio.start();
    btnV12Start.classList.add('running');
    if (v12StartLabel) v12StartLabel.textContent = 'STOP';
    if (v12StatusHeadline) v12StatusHeadline.textContent = 'Encendiendo V12 6.5L…';
  } else {
    v12Audio.stop();
    btnV12Start.classList.remove('running');
    if (v12StartLabel) v12StartLabel.textContent = 'START';
    if (v12StatusHeadline) v12StatusHeadline.textContent = 'Motor V12 Apagado';
    if (v12StatusSub) {
      v12StatusSub.innerHTML = 'Pulsa <strong>START ENGINE</strong> cuando quieras volver a despertar los 750 CV del Veneno.';
    }
  }
});

// Hold-to-Rev & Quick Throttle Blip ("Golpe de Gas")
if (btnV12Rev) {
  const startRev = () => {
    if (v12Audio.state === 'running') {
      v12Audio.revving = true;
      btnV12Rev.classList.add('revving');
    }
  };
  const stopRev = () => {
    v12Audio.revving = false;
    btnV12Rev.classList.remove('revving');
  };
  btnV12Rev.addEventListener('pointerdown', startRev);
  window.addEventListener('pointerup', stopRev);
  btnV12Rev.addEventListener('pointerleave', stopRev);
}

btnV12Blip?.addEventListener('click', () => {
  v12Audio.blip();
});

// Exhaust Valve Acoustic Modes (Strada / Sport / Corsa)
exhaustPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    exhaustPills.forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    v12Audio.exhaustMode = pill.dataset.exhaust || 'corsa';
    if (v12Audio.state === 'running') {
      v12Audio.playMechanicalClick();
    }
  });
});

/* ============================================================================
   4. MONOCOQUE COMPOSITE MATERIAL TABS
   ============================================================================ */
const MATERIAL_DATA = {
  cfrp: {
    title: 'Célula Monocasco de Fibra de Carbono (CFRP)',
    desc: 'Con un peso estructural de apenas 147,5 kg y rigidez torsional superior a 35.000 Nm/grado, el monocasco se une a subchasis delantero y trasero de aluminio para una precisión milimétrica en curva.'
  },
  forged: {
    title: 'Forged Composites® en Asientos y Estructura',
    desc: 'Material compuesto patentado por Automobili Lamborghini: fibras cortas de carbono comprimidas a alta presión para moldear los asientos tipo baquet y piezas estructurales con geometrías complejas y peso mínimo.'
  },
  carbonskin: {
    title: 'CarbonSkin® Flexible en Cabina',
    desc: 'Tejido de fibra de carbono impregnado con una resina especial que conserva su flexibilidad natural, permitiendo tapizar el techo, el salpicadero y la consola con estética técnica y ligereza extrema.'
  }
};

const matTabs = Array.from(document.querySelectorAll('.mat-tab'));
const matTitleEl = document.getElementById('mat-title');
const matDescEl = document.getElementById('mat-desc');

matTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    matTabs.forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    const data = MATERIAL_DATA[tab.dataset.mat];
    if (data) {
      if (matTitleEl) matTitleEl.textContent = data.title;
      if (matDescEl) matDescEl.textContent = data.desc;
    }
  });
});

/* ============================================================================
   5. HOLD-SPACEBAR LAUNCH CONTROL SIMULATOR (0 → 355 KM/H)
   ============================================================================ */
const launchCard = document.getElementById('launch-cluster-card');
const launchGearEl = document.getElementById('launch-gear');
const launchSpeedEl = document.getElementById('launch-speed');
const launchTimerEl = document.getElementById('launch-timer');
const launchRpmEl = document.getElementById('launch-rpm');
const launchGEl = document.getElementById('launch-gforce');
const launchDfEl = document.getElementById('launch-downforce');
const launchProgressEl = document.getElementById('launch-progress-fill');
const btnHoldLaunch = document.getElementById('btn-hold-launch');
const btnResetLaunch = document.getElementById('btn-reset-launch');
const mile100 = document.getElementById('mile-100');
const mile200 = document.getElementById('mile-200');
const mile355 = document.getElementById('mile-355');

const GEAR_LIMITS = [74, 126, 178, 228, 276, 318, 355];

let launchHolding = false;
let launchSpeed = 0;
let launchTime = 0;
let lastLaunchTs = performance.now();

function resetLaunch() {
  launchHolding = false;
  launchSpeed = 0;
  launchTime = 0;
  btnHoldLaunch?.classList.remove('pressed');
  launchCard?.classList.remove('launching');
  mile100?.classList.remove('reached');
  mile200?.classList.remove('reached');
  mile355?.classList.remove('reached');
  renderLaunchCluster(0, 950, 0, 'N');
}

function renderLaunchCluster(speed, rpm, gForce, gear) {
  if (launchSpeedEl) launchSpeedEl.textContent = String(Math.round(speed));
  if (launchGearEl) launchGearEl.textContent = String(gear);
  if (launchTimerEl) launchTimerEl.textContent = `${launchTime.toFixed(2)} s`;
  if (launchRpmEl) launchRpmEl.textContent = `${Math.round(rpm).toLocaleString('es-ES')} RPM`;
  if (launchGEl) launchGEl.textContent = `${gForce.toFixed(2)} G`;
  const downforceKg = Math.round((speed / 355) ** 2 * 785);
  if (launchDfEl) launchDfEl.textContent = `${downforceKg} kg`;
  if (launchProgressEl) launchProgressEl.style.width = `${Math.min(100, (speed / 355) * 100)}%`;
}

function tickLaunch(ts) {
  const dt = Math.min((ts - lastLaunchTs) / 1000, 0.05);
  lastLaunchTs = ts;

  if (launchHolding && launchSpeed < 355) {
    launchTime += dt;
    // Realistic Veneno acceleration curve: 0-100 in 2.8s, 0-200 in 8.6s, Vmax 355 km/h
    const speedRatio = launchSpeed / 355;
    const accelKmhPerSec = Math.max(4.5, 42.5 * Math.pow(1 - speedRatio, 1.38) + 2.2);
    launchSpeed = Math.min(355, launchSpeed + accelKmhPerSec * dt);

    // Gear & RPM calculation
    let gearIdx = GEAR_LIMITS.findIndex((lim) => launchSpeed <= lim);
    if (gearIdx === -1) gearIdx = 6;
    const prevLim = gearIdx === 0 ? 0 : GEAR_LIMITS[gearIdx - 1];
    const gearSpan = GEAR_LIMITS[gearIdx] - prevLim;
    const gearPct = Math.min(1, Math.max(0, (launchSpeed - prevLim) / gearSpan));
    const rpm = gearIdx === 0 ? 3600 + gearPct * 4800 : 5400 + gearPct * 3000;
    const gForce = (accelKmhPerSec / 3.6) / 9.81;

    if (launchSpeed >= 100) mile100?.classList.add('reached');
    if (launchSpeed >= 200) mile200?.classList.add('reached');
    if (launchSpeed >= 355) mile355?.classList.add('reached');

    renderLaunchCluster(launchSpeed, rpm, gForce, gearIdx + 1);
  } else if (!launchHolding && launchSpeed > 0) {
    // Aerodynamic & carbon-ceramic braking coastdown
    launchSpeed = Math.max(0, launchSpeed - (38 + launchSpeed * 0.42) * dt);
    const rpm = launchSpeed < 2 ? 950 : 1200 + (launchSpeed / 355) * 4200;
    const gear = launchSpeed < 2 ? 'N' : Math.max(1, GEAR_LIMITS.findIndex((l) => launchSpeed <= l) + 1);
    renderLaunchCluster(launchSpeed, rpm, 0, gear);
    if (launchSpeed === 0) launchTime = 0;
  }

  requestAnimationFrame(tickLaunch);
}
requestAnimationFrame(tickLaunch);

function setLaunchHold(active) {
  launchHolding = active;
  btnHoldLaunch?.classList.toggle('pressed', active);
  launchCard?.classList.toggle('launching', active);
}

if (btnHoldLaunch) {
  btnHoldLaunch.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    setLaunchHold(true);
  });
  window.addEventListener('pointerup', () => setLaunchHold(false));
  btnHoldLaunch.addEventListener('pointerleave', () => setLaunchHold(false));
}
btnResetLaunch?.addEventListener('click', resetLaunch);

// Spacebar shortcut when Launch section is visible on screen
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && launchCard) {
    const rect = launchCard.getBoundingClientRect();
    const inView = rect.top < window.innerHeight * 0.85 && rect.bottom > window.innerHeight * 0.15;
    if (inView) {
      e.preventDefault();
      if (!launchHolding) setLaunchHold(true);
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && launchHolding) {
    setLaunchHold(false);
  }
});

/* ============================================================================
   6. DRIVING MODES TELEMETRY (STRADA · SPORT · CORSA)
   ============================================================================ */
const DRIVE_MODES = {
  strada: {
    title: 'Modo STRADA',
    desc: 'Calibrado para el uso en carretera abierta: la transmisión ISR realiza cambios suaves, la tracción integral Haldex prioriza la estabilidad y los amortiguadores horizontales push-rod absorben las irregularidades con precisión.',
    bars: [
      { label: 'Reparto de Par Trasero (AWD)', value: '60%', pct: 60 },
      { label: 'Velocidad de Cambio ISR', value: '120 ms · Suave', pct: 52 },
      { label: 'Rigidez Suspensión Push-Rod', value: 'Confort Dinámico', pct: 48 },
      { label: 'Apertura Válvulas Escape V12', value: 'Progresiva', pct: 55 }
    ]
  },
  sport: {
    title: 'Modo SPORT',
    desc: 'Despierta el carácter más visceral del Veneno: hasta el 90% del par se canaliza al eje posterior para una agilidad felina, la dirección Servotronic se endurece y el V12 resuena con válvulas abiertas.',
    bars: [
      { label: 'Reparto de Par Trasero (AWD)', value: '90% · Ágil', pct: 90 },
      { label: 'Velocidad de Cambio ISR', value: '80 ms · Directo', pct: 78 },
      { label: 'Rigidez Suspensión Push-Rod', value: 'Deportiva', pct: 76 },
      { label: 'Apertura Válvulas Escape V12', value: 'Abierta', pct: 85 }
    ]
  },
  corsa: {
    title: 'Modo CORSA',
    desc: 'Configuración de circuito puro: cambios ISR ultrarrápidos en 50 milisegundos, reparto equilibrado para máxima tracción a la salida de curva, control de estabilidad en umbral pista y Launch Control habilitado.',
    bars: [
      { label: 'Reparto de Par Trasero (AWD)', value: '80% · Pista', pct: 80 },
      { label: 'Velocidad de Cambio ISR', value: '50 ms · Extremo', pct: 100 },
      { label: 'Rigidez Suspensión Push-Rod', value: 'Circuito LMP', pct: 98 },
      { label: 'Apertura Válvulas Escape V12', value: '100% Abierta', pct: 100 }
    ]
  }
};

const modeCards = Array.from(document.querySelectorAll('.drive-mode-card'));
const modeTitleEl = document.getElementById('mode-active-title');
const modeDescEl = document.getElementById('mode-active-desc');
const modeBarsEl = document.getElementById('mode-bars-list');

function renderDriveMode(key) {
  const data = DRIVE_MODES[key];
  if (!data) return;
  if (modeTitleEl) modeTitleEl.textContent = data.title;
  if (modeDescEl) modeDescEl.textContent = data.desc;
  if (modeBarsEl) {
    modeBarsEl.innerHTML = data.bars
      .map(
        (b) => `
        <div class="mode-bar-row">
          <div class="mode-bar-head">
            <span>${b.label}</span>
            <span class="mono" style="color: var(--lambo-gold-deep);">${b.value}</span>
          </div>
          <div class="mode-bar-track">
            <div class="mode-bar-fill" style="width: ${b.pct}%;"></div>
          </div>
        </div>`
      )
      .join('');
  }
}

modeCards.forEach((card) => {
  card.addEventListener('click', () => {
    modeCards.forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    renderDriveMode(card.dataset.mode);
  });
});
renderDriveMode('strada');

/* ============================================================================
   7. INTERACTIVE WIND TUNNEL CFD STREAMLINES CANVAS
   ============================================================================ */
const windCanvas = document.getElementById('wind-tunnel-canvas');
const windCtx = windCanvas?.getContext('2d');
const windSpeedSlider = document.getElementById('wind-speed-slider');
const windSpeedVal = document.getElementById('wind-speed-val');
const wingButtons = Array.from(document.querySelectorAll('.wing-btn'));
const aeroDownforceVal = document.getElementById('aero-downforce-val');
const aeroBalanceVal = document.getElementById('aero-balance-val');
const aeroDragVal = document.getElementById('aero-drag-val');

const WING_CONFIGS = {
  1: { dfMult: 0.78, balance: '42 / 58%', cx: '0.33 Cx', wakeLift: -0.02 },
  2: { dfMult: 1.0, balance: '38 / 62%', cx: '0.37 Cx', wakeLift: -0.065 },
  3: { dfMult: 1.24, balance: '34 / 66%', cx: '0.42 Cx', wakeLift: -0.125 }
};

let windSpeedKmh = 240;
let activeWingPos = 2;

function updateAeroReadouts() {
  const cfg = WING_CONFIGS[activeWingPos];
  const baseDf = Math.pow(windSpeedKmh / 240, 2) * 362;
  const totalDf = Math.round(baseDf * cfg.dfMult);
  if (windSpeedVal) windSpeedVal.textContent = `${windSpeedKmh} km/h`;
  if (aeroDownforceVal) aeroDownforceVal.textContent = `${totalDf} kg`;
  if (aeroBalanceVal) aeroBalanceVal.textContent = cfg.balance;
  if (aeroDragVal) aeroDragVal.textContent = cfg.cx;
}

windSpeedSlider?.addEventListener('input', (e) => {
  windSpeedKmh = Number(e.target.value);
  updateAeroReadouts();
});

wingButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    wingButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeWingPos = Number(btn.dataset.wing);
    updateAeroReadouts();
  });
});
updateAeroReadouts();

// Animated aerodynamic streamlines wrapping over the Veneno side profile (facing left)
const STREAMLINES = Array.from({ length: 16 }, (_, i) => ({
  lane: i / 15, // 0 = top streamline, 1 = lower splitter/underbody
  phase: Math.random(),
  speedOffset: 0.85 + Math.random() * 0.35
}));

function sampleVenenoUpperContour(t, lane, wakeLift) {
  // t goes 0 (left nose) -> 1 (right tail & wake)
  // Profile silhouette of the Veneno facing left in side-profile.jpg
  let bodyY = 0.72;
  if (t < 0.08) {
    bodyY = 0.70;
  } else if (t < 0.25) {
    // Low aggressive nose & front fender rise
    const u = (t - 0.08) / 0.17;
    bodyY = 0.70 - Math.sin(u * Math.PI * 0.5) * 0.21;
  } else if (t < 0.48) {
    // Raked windshield to roof scoop
    const u = (t - 0.25) / 0.23;
    bodyY = 0.49 - Math.sin(u * Math.PI * 0.5) * 0.15;
  } else if (t < 0.82) {
    // Roof scoop -> shark fin -> LMP rear wing plane
    const u = (t - 0.48) / 0.34;
    bodyY = 0.34 + u * 0.045;
  } else {
    // Rear wing upwash wake (deflected upward based on wing angle!)
    const u = (t - 0.82) / 0.18;
    bodyY = 0.385 + u * wakeLift;
  }

  // Spread streamlines smoothly above the contour
  const offsetAbove = 0.03 + lane * 0.26;
  return Math.max(0.06, bodyY - offsetAbove * (1 - lane * 0.35));
}

let windCanvasVisible = false;
if (typeof IntersectionObserver !== 'undefined' && windCanvas) {
  new IntersectionObserver(
    (entries) => {
      windCanvasVisible = entries[0].isIntersecting;
    },
    { rootMargin: '120px 0px' }
  ).observe(windCanvas);
}

function renderWindTunnel() {
  if (windCtx && windCanvas && windCanvasVisible) {
    const rect = windCanvas.getBoundingClientRect();
    if (windCanvas.width !== Math.round(rect.width) || windCanvas.height !== Math.round(rect.height)) {
      windCanvas.width = Math.max(300, Math.round(rect.width));
      windCanvas.height = Math.max(160, Math.round(rect.height));
    }

    const w = windCanvas.width;
    const h = windCanvas.height;
    windCtx.clearRect(0, 0, w, h);

    const cfg = WING_CONFIGS[activeWingPos];
    const flowRate = (windSpeedKmh / 355) * 0.015;

    STREAMLINES.forEach((s, idx) => {
      s.phase = (s.phase + flowRate * s.speedOffset) % 1;
      const isUnderbody = idx >= 13;

      // Subtle continuous guide streamline
      windCtx.beginPath();
      const steps = 44;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const x = t * w;
        const yNorm = isUnderbody
          ? 0.77 + (idx - 13) * 0.025 + (t > 0.78 ? (t - 0.78) * -0.14 : 0)
          : sampleVenenoUpperContour(t, s.lane, cfg.wakeLift);
        const y = yNorm * h;
        if (k === 0) windCtx.moveTo(x, y);
        else windCtx.lineTo(x, y);
      }
      windCtx.strokeStyle = isUnderbody
        ? 'rgba(0, 140, 69, 0.14)'
        : idx < 5
          ? 'rgba(182, 132, 12, 0.16)'
          : 'rgba(205, 33, 42, 0.14)';
      windCtx.lineWidth = 1.25;
      windCtx.stroke();

      // Animated high-velocity glowing airflow packet along the streamline
      const segLen = 0.22;
      const tStart = s.phase;
      const tEnd = Math.min(1, tStart + segLen);
      windCtx.beginPath();
      for (let k = 0; k <= 16; k++) {
        const t = tStart + (tEnd - tStart) * (k / 16);
        const x = t * w;
        const yNorm = isUnderbody
          ? 0.77 + (idx - 13) * 0.025 + (t > 0.78 ? (t - 0.78) * -0.14 : 0)
          : sampleVenenoUpperContour(t, s.lane, cfg.wakeLift);
        const y = yNorm * h;
        if (k === 0) windCtx.moveTo(x, y);
        else windCtx.lineTo(x, y);
      }
      const grad = windCtx.createLinearGradient(tStart * w, 0, tEnd * w, 0);
      if (isUnderbody) {
        grad.addColorStop(0, 'rgba(0, 140, 69, 0)');
        grad.addColorStop(1, 'rgba(0, 140, 69, 0.75)');
      } else if (activeWingPos === 3 && tEnd > 0.72) {
        grad.addColorStop(0, 'rgba(232, 172, 0, 0)');
        grad.addColorStop(1, 'rgba(205, 33, 42, 0.85)');
      } else {
        grad.addColorStop(0, 'rgba(182, 132, 12, 0)');
        grad.addColorStop(1, 'rgba(182, 132, 12, 0.82)');
      }
      windCtx.strokeStyle = grad;
      windCtx.lineWidth = 2.6;
      windCtx.lineCap = 'round';
      windCtx.stroke();
    });
  }
  requestAnimationFrame(renderWindTunnel);
}
requestAnimationFrame(renderWindTunnel);

/* ============================================================================
   8. TECHNICAL SPECIFICATIONS TABBED TABLE
   ============================================================================ */
const SPECS_DATA = {
  motor: [
    ['Configuración', 'V12 a 60°, atmosférico, MPI'],
    ['Cilindrada', '6.498 cc'],
    ['Potencia máxima', '750 CV (552 kW) a 8.400 rpm'],
    ['Par máximo', '690 Nm a 5.500 rpm'],
    ['Diámetro × Carrera', '95 mm × 76,4 mm'],
    ['Relación de compresión', '11,8 : 1'],
    ['Lubricación', 'Cárter seco'],
    ['Distribución', '4 válvulas por cilindro, doble árbol en cabeza']
  ],
  prestaciones: [
    ['Velocidad máxima', '355 km/h'],
    ['Aceleración 0–100 km/h', '2,8 segundos'],
    ['Aceleración 0–200 km/h', '8,6 segundos'],
    ['Relación peso / potencia', '1,93 kg/CV'],
    ['Frenado 100–0 km/h', '30 metros'],
    ['Modos de conducción', 'STRADA · SPORT · CORSA']
  ],
  chasis: [
    ['Monocasco', 'Fibra de carbono (CFRP) con subchasis de aluminio'],
    ['Carrocería', 'Paneles integrales en fibra de carbono'],
    ['Suspensión', 'Doble horquilla con sistema horizontal Push-Rod'],
    ['Frenos', 'Discos carbocerámicos ventilados (400 mm del. / 380 mm tras.)'],
    ['Aerodinámica trasera', 'Alerón LMP ajustable manualmente en 3 posiciones'],
    ['Estabilidad direccional', 'Aleta central dorsal (Shark Fin) y fondo plano carenado']
  ],
  dimensiones: [
    ['Longitud', '5.020 mm'],
    ['Anchura (sin espejos)', '2.075 mm'],
    ['Altura', '1.165 mm'],
    ['Distancia entre ejes', '2.700 mm'],
    ['Peso en seco (Coupé)', '1.450 kg'],
    ['Distribución de peso', '43% Delante / 57% Detrás'],
    ['Capacidad depósito', '90 litros'],
    ['Producción Coupé', '3 unidades clientes + 1 prototipo + 1 Museo MUDETEC']
  ],
  transmision: [
    ['Caja de cambios', 'ISR (Independent Shifting Rods) de 7 velocidades'],
    ['Tiempo de cambio', '50 ms en modo CORSA'],
    ['Tracción', 'Integral permanente Haldex 4ª generación'],
    ['Llantas delanteras', '20" forjadas con anillo aerodinámico de carbono'],
    ['Llantas traseras', '21" forjadas con anillo aerodinámico de carbono'],
    ['Neumáticos delanteros', 'Pirelli P Zero 255/30 ZR20'],
    ['Neumáticos traseros', 'Pirelli P Zero 355/25 ZR21'],
    ['Dirección', 'Asistida hidráulica Servotronic']
  ]
};

const specTabBtns = Array.from(document.querySelectorAll('.spec-tab-btn'));
const specsGridEl = document.getElementById('specs-grid');

function renderSpecs(category) {
  const rows = SPECS_DATA[category] || SPECS_DATA.motor;
  if (!specsGridEl) return;
  specsGridEl.innerHTML = rows
    .map(
      ([k, v]) => `
      <div class="spec-row">
        <span class="spec-key">${k}</span>
        <span class="spec-val mono">${v}</span>
      </div>`
    )
    .join('');
}

specTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    specTabBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderSpecs(btn.dataset.spec);
  });
});
renderSpecs('motor');

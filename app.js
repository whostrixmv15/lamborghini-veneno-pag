import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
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

const btnMechDoors = document.getElementById('btn-mech-doors');
const btnMechEngine = document.getElementById('btn-mech-engine');
const btnMechWing = document.getElementById('btn-mech-wing');
const btnMechLights = document.getElementById('btn-mech-lights');

// Shared paint materials so Color Studio paints both 3D cars live
const paintMaterials = [];
const lightMaterials = [];
const headlightGlowNodes = [];

let cameraMode = 'scroll'; // 'scroll' | 'free' | 'manual'
let targetAngleDeg = 0;
let currentAngleDeg = 0;
let currentCalloutKey = '';
let manualOverrideUntilScroll = false;
let lastScrollY = window.scrollY;

// Mechanical toggle states
const mechState = {
  doors: false,
  engine: false,
  wing: false,
  lights: true
};

let mainMixer = null;
let mainClips = {};

function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return envTexture;
}

function buildBrightShowroomScene(renderer) {
  const scene = new THREE.Scene();
  scene.environment = createStudioEnvironment(renderer);
  scene.environmentIntensity = 1.15;

  // Bright, airy Sant'Agata daylight gallery lighting
  const hemi = new THREE.HemisphereLight(0xffffff, 0xe8e1d4, 1.35);
  hemi.position.set(0, 12, 0);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffdf8, 2.2);
  keyLight.position.set(6, 9, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 25;
  keyLight.shadow.camera.left = -4;
  keyLight.shadow.camera.right = 4;
  keyLight.shadow.camera.top = 4;
  keyLight.shadow.camera.bottom = -4;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.radius = 4;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xf6f8ff, 1.15);
  fillLight.position.set(-7, 5, -5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xfff2d6, 0.9);
  rimLight.position.set(0, 4, -8);
  scene.add(rimLight);

  // Subtle architectural studio turntable ring + soft contact shadow receiver
  const shadowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.ShadowMaterial({ opacity: 0.16, color: 0x1b1c20 })
  );
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.y = 0.001;
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  const ringGeo = new THREE.RingGeometry(2.68, 2.71, 96);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xb6840c,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide
  });
  const studioRing = new THREE.Mesh(ringGeo, ringMat);
  studioRing.rotation.x = -Math.PI / 2;
  studioRing.position.y = 0.003;
  scene.add(studioRing);

  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(3.15, 3.165, 96),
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

function prepareVenenoModel(root, collectPaint = true) {
  // Normalize ground placement and hide game-only FX nodes
  const hiddenPatterns = [/nitro/i, /collision/i, /indicator/i, /brake_glow/i, /lod/i];

  root.traverse((obj) => {
    const name = obj.name || '';
    if (hiddenPatterns.some((rx) => rx.test(name))) {
      obj.visible = false;
      return;
    }

    if (/headlight_glow/i.test(name)) {
      headlightGlowNodes.push(obj);
      obj.visible = mechState.lights;
    }

    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => {
        if (!mat) return;
        const mName = mat.name || '';

        if (mName === 'Paint_Solar') {
          // Convert body paint into crisp Geneva 2013 Grigio Metalluro clearcoat
          mat.map = null;
          mat.color.set('#B9BDC2');
          mat.metalness = 0.62;
          mat.roughness = 0.22;
          if ('clearcoat' in mat) {
            mat.clearcoat = 1.0;
            mat.clearcoatRoughness = 0.04;
          }
          mat.needsUpdate = true;
          if (collectPaint && !paintMaterials.includes(mat)) {
            paintMaterials.push(mat);
          }
        } else if (mName === 'Carbon') {
          mat.roughness = 0.36;
          mat.metalness = 0.25;
        } else if (mName === 'Glass' || mName === 'Glass_Clear') {
          mat.roughness = 0.06;
          mat.metalness = 0.12;
        } else if (mName === 'LED' || mName === 'Glow_Head' || mName === 'LED_Red') {
          if (!lightMaterials.includes(mat)) {
            lightMaterials.push(mat);
          }
          if (mat.emissive) {
            mat.emissiveIntensity = mechState.lights ? 2.4 : 0.08;
          }
        }
      });
    }
  });

  // Compute bounding box and rest tires flush on y = 0, centered on XZ
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
}

function applyPaintColor(hex, metalness = 0.55, roughness = 0.2) {
  for (const mat of paintMaterials) {
    mat.map = null;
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

function playVenenoAnimation(openName, closeName, isOpen) {
  if (!mainMixer) return;
  const openClip = mainClips[openName];
  const closeClip = mainClips[closeName];
  if (!openClip && !closeClip) return;

  if (openClip) {
    const aOpen = mainMixer.clipAction(openClip);
    aOpen.stop();
  }
  if (closeClip) {
    const aClose = mainMixer.clipAction(closeClip);
    aClose.stop();
  }

  const targetClip = isOpen ? openClip : closeClip;
  if (targetClip) {
    const action = mainMixer.clipAction(targetClip);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = 1.15;
    action.play();
  }
}

// Initialize Main 360° Renderer & Color Studio Renderer
let mainRenderer, mainScene, mainCamera, mainControls;
let colorRenderer, colorScene, colorCamera, colorControls;
let colorCarRoot = null;
const clock = new THREE.Clock();

function init3DStudios() {
  if (!mainCanvas) return;

  // Main 360° Stage
  mainRenderer = new THREE.WebGLRenderer({
    canvas: mainCanvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  });
  mainRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  mainRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  mainRenderer.toneMappingExposure = 1.08;
  mainRenderer.shadowMap.enabled = true;
  mainRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

  mainScene = buildBrightShowroomScene(mainRenderer);
  mainCamera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 80);
  // Start directly on the dramatic FRONTAL view (+Z is front of veneno.glb)
  mainCamera.position.set(0, 1.08, 5.45);

  mainControls = new OrbitControls(mainCamera, mainCanvas);
  mainControls.target.set(0, 0.52, 0);
  mainControls.enableDamping = true;
  mainControls.dampingFactor = 0.07;
  mainControls.enablePan = false;
  mainControls.enableZoom = false; // Keep page scrolling smooth unless Free Mode
  mainControls.minDistance = 3.6;
  mainControls.maxDistance = 8.2;
  mainControls.maxPolarAngle = Math.PI * 0.485;
  mainControls.minPolarAngle = Math.PI * 0.12;
  mainControls.enabled = false;

  // Dragging directly on the canvas immediately enables free 360° interaction!
  mainCanvas.addEventListener('pointerdown', () => {
    if (cameraMode !== 'free') {
      setCameraMode('free');
    }
  });

  // Secondary 3D Color Studio Stage
  if (colorCanvas) {
    colorRenderer = new THREE.WebGLRenderer({
      canvas: colorCanvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    colorRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    colorRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    colorRenderer.toneMappingExposure = 1.1;
    colorRenderer.shadowMap.enabled = true;
    colorRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

    colorScene = buildBrightShowroomScene(colorRenderer);
    colorCamera = new THREE.PerspectiveCamera(34, 16 / 10, 0.1, 80);
    colorCamera.position.set(3.8, 1.35, 4.1);

    colorControls = new OrbitControls(colorCamera, colorCanvas);
    colorControls.target.set(0, 0.52, 0);
    colorControls.enableDamping = true;
    colorControls.dampingFactor = 0.06;
    colorControls.enablePan = false;
    colorControls.enableZoom = false;
    colorControls.autoRotate = true;
    colorControls.autoRotateSpeed = 1.1;
    colorControls.maxPolarAngle = Math.PI * 0.48;
  }

  resizeRenderers();
  window.addEventListener('resize', resizeRenderers);

  // Load real Lamborghini Veneno GLB once and mount into both studios
  const loader = new GLTFLoader();
  loader.load(
    './assets/models/veneno.glb',
    (gltf) => {
      const mainCar = gltf.scene;
      prepareVenenoModel(mainCar, true);
      mainScene.add(mainCar);

      // Setup built-in animation clips (Doors, Engine Cover, Rear Wing)
      if (gltf.animations && gltf.animations.length > 0) {
        mainMixer = new THREE.AnimationMixer(mainCar);
        gltf.animations.forEach((clip) => {
          mainClips[clip.name] = clip;
        });
      }

      // Clone cleanly for the Color Studio viewer
      if (colorScene) {
        colorCarRoot = mainCar.clone(true);
        // Share paint material references (clone already keeps material references by default)
        colorScene.add(colorCarRoot);
      }

      if (loaderBarFill) loaderBarFill.style.width = '100%';
      if (loaderStatus) loaderStatus.textContent = 'Veneno LP 750-4 Listo';
      setTimeout(() => {
        loaderOverlay?.classList.add('hidden');
      }, 260);
    },
    (xhr) => {
      if (xhr.total > 0 && loaderBarFill) {
        const pct = Math.min(96, Math.round((xhr.loaded / xhr.total) * 100));
        loaderBarFill.style.width = `${pct}%`;
        if (loaderStatus) loaderStatus.textContent = `Cargando Modelo 3D · ${pct}%`;
      }
    },
    (err) => {
      console.error('Error loading veneno.glb:', err);
      if (loaderStatus) {
        loaderStatus.textContent = 'No se pudo cargar el modelo 3D. Verifica el servidor local.';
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

  // Highlight nearest preset button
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

// Mechanical interactive triggers on the 3D Lamborghini Veneno
btnMechDoors?.addEventListener('click', () => {
  mechState.doors = !mechState.doors;
  btnMechDoors.classList.toggle('active', mechState.doors);
  playVenenoAnimation('Open Doors', 'Close Doors', mechState.doors);
});

btnMechEngine?.addEventListener('click', () => {
  mechState.engine = !mechState.engine;
  btnMechEngine.classList.toggle('active', mechState.engine);
  playVenenoAnimation('Open Engine Cover', 'Close Engine Cover', mechState.engine);
});

btnMechWing?.addEventListener('click', () => {
  mechState.wing = !mechState.wing;
  btnMechWing.classList.toggle('active', mechState.wing);
  playVenenoAnimation('Wing Up', 'Wing Down', mechState.wing);
});

btnMechLights?.addEventListener('click', () => {
  mechState.lights = !mechState.lights;
  btnMechLights.classList.toggle('active', mechState.lights);
  headlightGlowNodes.forEach((n) => (n.visible = mechState.lights));
  lightMaterials.forEach((mat) => {
    if (mat.emissive) {
      mat.emissiveIntensity = mechState.lights ? 2.4 : 0.08;
    }
  });
});

// Interior CTA: scroll up to 3D showcase and swing scissor doors open!
document.getElementById('btn-interior-open-doors')?.addEventListener('click', () => {
  scroll360Section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => {
    cameraMode = 'manual';
    manualOverrideUntilScroll = true;
    targetAngleDeg = 52; // Crisp front 3/4 view to appreciate open scissor doors
    if (!mechState.doors) {
      mechState.doors = true;
      btnMechDoors?.classList.add('active');
      playVenenoAnimation('Open Doors', 'Close Doors', true);
    }
  }, 550);
});

// Live 3D Color Studio Swatches
const swatchButtons = Array.from(document.querySelectorAll('.swatch-btn'));
const colorActiveDot = document.getElementById('color-active-dot');
const colorActiveName = document.getElementById('color-active-name');

swatchButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    swatchButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    const hex = btn.dataset.color || '#B9BDC2';
    const metal = Number(btn.dataset.metal || 0.55);
    const rough = Number(btn.dataset.rough || 0.2);
    const name = btn.dataset.name || 'Grigio Metalluro';

    applyPaintColor(hex, metal, rough);
    if (colorActiveDot) colorActiveDot.style.background = hex;
    if (colorActiveName) colorActiveName.textContent = name;
  });
});

let mainCanvasVisible = true;
let colorCanvasVisible = false;
let colorInitialRendered = false;

if (typeof IntersectionObserver !== 'undefined') {
  const visObs = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.target === mainCanvas) mainCanvasVisible = entry.isIntersecting;
        if (entry.target === colorCanvas) colorCanvasVisible = entry.isIntersecting;
      }
    },
    { rootMargin: '120px 0px' }
  );
  if (mainCanvas) visObs.observe(mainCanvas);
  if (colorCanvas) visObs.observe(colorCanvas);
}

function animate3D() {
  requestAnimationFrame(animate3D);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (mainMixer && mainCanvasVisible) {
    mainMixer.update(dt);
  }

  if (mainRenderer && mainScene && mainCamera && mainCanvasVisible) {
    if (cameraMode === 'scroll' || cameraMode === 'manual') {
      // Smooth spring-like angular damping
      currentAngleDeg += (targetAngleDeg - currentAngleDeg) * 0.11;
      const rad = THREE.MathUtils.degToRad(currentAngleDeg);

      // Subtle dynamic cinematic camera height & zoom breathing around the 360° orbit
      const radius = 5.35 + Math.sin(rad * 2) * 0.28;
      const height = 1.06 + (1 - Math.cos(rad * 2)) * 0.16;

      mainCamera.position.set(
        Math.sin(rad) * radius,
        height,
        Math.cos(rad) * radius
      );
      mainCamera.lookAt(0, 0.52, 0);
      updateCalloutForAngle(currentAngleDeg);
    } else if (mainControls) {
      mainControls.update();
      // Reflect free orbit azimuth in readout
      const az = THREE.MathUtils.radToDeg(Math.atan2(mainCamera.position.x, mainCamera.position.z));
      updateCalloutForAngle(az);
    }

    mainRenderer.render(mainScene, mainCamera);
  }

  if (colorRenderer && colorScene && colorCamera && colorControls && (colorCanvasVisible || (!colorInitialRendered && colorCarRoot))) {
    colorControls.update();
    colorRenderer.render(colorScene, colorCamera);
    if (colorCarRoot) colorInitialRendered = true;
  }
}

init3DStudios();

/* ============================================================================
   3. MOTOR V12 6.5L WEB AUDIO SYNTHESIZER & LIVE TACHOMETER
   ============================================================================ */
const rpmNumEl = document.getElementById('rpm-num');
const v12DbEl = document.getElementById('v12-db-readout');
const rpmSegmentsWrap = document.getElementById('rpm-segments');
const btnV12Start = document.getElementById('btn-v12-start');
const btnV12Rev = document.getElementById('btn-v12-rev');
const v12PhotoWrap = document.getElementById('v12-photo-wrap');
const waveCanvas = document.getElementById('audio-wave-canvas');
const waveCtx = waveCanvas?.getContext('2d');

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

class VenenoV12Audio {
  constructor() {
    this.ctx = null;
    this.running = false;
    this.revving = false;
    this.rpm = 0;
    this.oscs = [];
    this.masterGain = null;
    this.filter = null;
    this.analyser = null;
  }

  start() {
    if (this.running) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') this.ctx.resume();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.001, this.ctx.currentTime);
    this.masterGain.gain.exponentialRampToValueAtTime(0.22, this.ctx.currentTime + 0.45);

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 340;
    this.filter.Q.value = 2.6;

    // Warm saturation for naturally aspirated exhaust bark
    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = ((3 + 12) * x * 20 * (Math.PI / 180)) / (Math.PI + 12 * Math.abs(x));
    }
    shaper.curve = curve;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;

    this.filter.connect(shaper);
    shaper.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    // 60° V12 harmonic ratios (firing order 6x engine speed + rich sub & overtones)
    const harmonics = [
      { mult: 1.0, type: 'sawtooth', gain: 0.34 },
      { mult: 1.5, type: 'triangle', gain: 0.28 },
      { mult: 2.0, type: 'sawtooth', gain: 0.24 },
      { mult: 3.0, type: 'sawtooth', gain: 0.22 },
      { mult: 6.0, type: 'triangle', gain: 0.16 }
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

    this.running = true;
    // Ignition bark flare up to 2,600 RPM then settle to 950 RPM idle
    this.rpm = 2700;
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.revving = false;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.25);
    }
    setTimeout(() => {
      this.oscs.forEach((o) => {
        try { o.osc.stop(); } catch (_) {}
      });
      this.oscs = [];
    }, 280);
  }

  update() {
    const targetRpm = !this.running ? 0 : this.revving ? 8400 : 950;
    const rate = this.revving ? 0.085 : this.running ? 0.045 : 0.12;
    this.rpm += (targetRpm - this.rpm) * rate;
    if (!this.running && this.rpm < 25) this.rpm = 0;

    // Slight natural idle flutter
    const flutter = this.running && !this.revving ? Math.sin(performance.now() * 0.018) * 18 : 0;
    const displayRpm = Math.max(0, Math.round(this.rpm + flutter));

    if (this.running && this.ctx) {
      // Base frequency derived from RPM (60° V12 scream at 8400 RPM)
      const baseFreq = (Math.max(400, displayRpm) / 60) * 1.12;
      const now = this.ctx.currentTime;
      this.oscs.forEach(({ osc, mult }) => {
        osc.frequency.setTargetAtTime(baseFreq * mult, now, 0.03);
      });
      const cutoff = 280 + (displayRpm / 8400) * 2600;
      this.filter.frequency.setTargetAtTime(cutoff, now, 0.04);
      const vol = 0.16 + (displayRpm / 8400) * 0.16;
      this.masterGain.gain.setTargetAtTime(vol, now, 0.05);
    }

    // Update UI tachometer
    if (rpmNumEl) rpmNumEl.textContent = displayRpm.toLocaleString('es-ES');
    if (v12DbEl) {
      if (!this.running) v12DbEl.textContent = 'Apagado';
      else if (displayRpm > 6500) v12DbEl.textContent = '112 dB · Línea Roja';
      else if (displayRpm > 2500) v12DbEl.textContent = '98 dB · Escape Abierto';
      else v12DbEl.textContent = '78 dB · Ralentí V12';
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

    v12PhotoWrap?.classList.toggle('revving', this.running && displayRpm > 3200);
    this.drawWave(displayRpm);
  }

  drawWave(displayRpm) {
    if (!waveCtx || !waveCanvas) return;
    const w = waveCanvas.width;
    const h = waveCanvas.height;
    waveCtx.clearRect(0, 0, w, h);

    // Subtle center axis
    waveCtx.strokeStyle = 'rgba(20, 21, 24, 0.08)';
    waveCtx.lineWidth = 1;
    waveCtx.beginPath();
    waveCtx.moveTo(0, h / 2);
    waveCtx.lineTo(w, h / 2);
    waveCtx.stroke();

    if (this.running && this.analyser) {
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteTimeDomainData(data);
      waveCtx.strokeStyle = displayRpm > 6800 ? '#CD212A' : '#B6840C';
      waveCtx.lineWidth = 2;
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

const v12Audio = new VenenoV12Audio();
function loopV12() {
  v12Audio.update();
  requestAnimationFrame(loopV12);
}
loopV12();

btnV12Start?.addEventListener('click', () => {
  if (!v12Audio.running) {
    v12Audio.start();
    btnV12Start.classList.add('running');
    btnV12Start.querySelector('span').textContent = 'Apagar Motor';
    if (btnV12Rev) btnV12Rev.disabled = false;
  } else {
    v12Audio.stop();
    btnV12Start.classList.remove('running');
    btnV12Start.querySelector('span').textContent = 'Arrancar Motor';
    if (btnV12Rev) btnV12Rev.disabled = true;
  }
});

if (btnV12Rev) {
  const startRev = () => { if (v12Audio.running) v12Audio.revving = true; };
  const stopRev = () => { v12Audio.revving = false; };
  btnV12Rev.addEventListener('pointerdown', startRev);
  window.addEventListener('pointerup', stopRev);
  btnV12Rev.addEventListener('pointerleave', stopRev);
}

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

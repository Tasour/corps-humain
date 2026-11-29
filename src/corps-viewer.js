/* Corps humain — champions figés, sélection par raycast, popup et contour turquoise. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import CameraControls from 'camera-controls';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
CameraControls.install({ THREE });
import { t, getI18nLang } from './i18n.js';

const BUILD = document.documentElement.dataset.build || 'DEV';
const versioned = (url) => `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(BUILD)}`;
const LAYERS = ['skin', 'muscles', 'skeleton', 'organs', 'vessels', 'nerves', 'cosmetic'];
const REFERENCE_LAYERS = ['pregnancy'];
const ALL_LAYERS = [...LAYERS, ...REFERENCE_LAYERS];
const FEMALE_OVERRIDES = { G_FJ2811: 'skin' };
const THIN_LAYERS = new Set(['nerves', 'vessels', 'cosmetic']);
/* Couches strictement sous-cutanées : invisibles à travers une peau opaque. */
const UNDER_SKIN = new Set(['vessels', 'nerves']);
const RENDER_ORDER = { pregnancy: 0, organs: 1, skeleton: 2, vessels: 3,
  nerves: 4, muscles: 5, skin: 6, cosmetic: 7 };
const MAP = {
  skeletal: 'skeleton', joints: 'skeleton', ligaments: 'skeleton', skeleton: 'skeleton',
  muscular: 'muscles', muscles: 'muscles', 'donor-muscle': 'muscles', connective: 'muscles',
  integumentary: 'skin', skin: 'skin',
  arterial: 'vessels', venous: 'vessels', cardiovascular: 'vessels',
  arteries: 'vessels', veins: 'vessels', vessels: 'vessels',
  nervous: 'nerves', nerves: 'nerves',
  cardiac: 'organs', respiratory: 'organs', digestive: 'organs', urinary: 'organs',
  sensory: 'organs', endocrine: 'organs', lymphatic: 'organs', reproductive: 'organs',
  pregnancy: 'pregnancy', visceral: 'organs', heart: 'organs', organs: 'organs',
  brain: 'organs', borrowed: 'organs', renal: 'organs',
};
const MALE = {
  id: 'seema',
  label: '3D Human Body Anatomy',
  license: 'CC BY-SA 4.0',
  kind: 'glbset', dir: './docs/models/male/',
  files: { skin: ['skin.glb'], muscles: ['muscles.glb'], skeleton: ['skeleton.glb'],
    organs: ['organs.glb'], vessels: ['arteries.glb', 'veins.glb'], nerves: ['nerves.glb'] },
};
/* Niveaux de détail : même structure de pièces, moitié des triangles.
 * Mesuré sur mobile bridé : LOD1 = 5,16 s / -1,3 Mo contre LOD0 = 6,57 s. */
const MALE_LOD = {
  id: 'seema',
  dir: './docs/models/male-lod/',
  files: {
    skin: ['skin-lod1.glb'], muscles: ['muscles-lod1.glb'], skeleton: ['skeleton-lod1.glb'],
    organs: ['organs-lod1.glb'], vessels: ['arteries-lod1.glb', 'veins-lod1.glb'],
    nerves: ['nerves-lod1.glb'],
  },
};
const MALE_GENITALIA = {
  dir: './docs/models/male-genitalia/',
  manifest: 'male-genitalia.json',
  chunk: 'male-genitalia.bin.gz',
};
/* Compléments issus de la référence masculine : jamais fusionnés avec le HRA,
 * chaque pièce reste sélectionnable et étiquetée comme adaptation. */
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const FACIAL_TOKENS = ['frontalis', 'orbicularisoculi', 'orbicularisoris', 'masseter',
  'temporalis', 'zygomaticus', 'risorius', 'levatorlabii', 'depressorlabii',
  'depressoranguli', 'mentalis', 'corrugator', 'procerus', 'nasalis'];
const TRUNK_TOKENS = ['latissimusdorsi', 'rectusabdominis', 'quadratuslumborum',
  'internaloblique', 'transversusabdominis'];
const HAIR_TOKENS = ['hairsofhead', 'hairsofeyebrow', 'eyebrow'];
const matches = (name, tokens) => {
  const n = norm(name);
  return tokens.some((t) => n.includes(t));
};

export function initCorpsViewer() {
  const host = document.getElementById('cp-view');
  if (!host) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x161a20);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  camera.position.set(0, 1.45, 4);
  camera.lookAt(0, 0.85, 0);
  const capture = new URLSearchParams(location.search).has('capture');
  /* Palier appareil : capacité réelle uniquement. L'user-agent ne sert plus de
   * critère — il classait tout téléphone, y compris un flagship, comme faible,
   * ce qui coupait l'anticrénelage et bridait le DPR à 1 (rendu flou). */
  const cores = navigator.hardwareConcurrency || 0;
  const memory = navigator.deviceMemory || 0;
  const lowPower = (memory > 0 && memory <= 4) || (cores > 0 && cores <= 4);
  const renderer = new THREE.WebGLRenderer({
    antialias: true, preserveDrawingBuffer: capture, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  /* Rendu photométrique : sans tone mapping ni environnement, une peau unie
   * paraît plastique. ACES + un studio suffisent à changer la perception. */
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  host.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 0.7));
  for (const [x, z, i] of [[2, 3, 1.1], [-2, -1, 0.45]]) {
    const l = new THREE.DirectionalLight(0xffffff, i);
    l.position.set(x, -2, z); scene.add(l);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  /* camera-controls : transitions amorties, zoom vers le curseur, truck/tour
   * et gestes tactiles. reduced-motion supprime l'amortissement. */
  const cc = new CameraControls(camera, renderer.domElement);
  cc.setLookAt(0, 1.45, 0, 0, 0.85, 0, false);
  cc.smoothTime = reduced ? 0 : 0.22;
  cc.draggingSmoothTime = reduced ? 0 : 0.09;
  cc.minZoom = 0.5;
  cc.maxZoom = 20;
  cc.dollySpeed = 4.0;
  cc.mouseButtons.left = CameraControls.ACTION.ROTATE;
  cc.mouseButtons.middle = CameraControls.ACTION.TRUCK;
  cc.mouseButtons.right = CameraControls.ACTION.TRUCK;
  cc.touches.one = CameraControls.ACTION.TOUCH_ROTATE;
  /* Caméra orthographique : la doc impose Touch_Zoom_Truck. Touch_Dolly_Truck
   * n'y zoome pas du tout (mesuré ×1,00) : ma mesure précédente était polluée
   * par l'événement simulé du seuil de glissement. */
  cc.touches.two = CameraControls.ACTION.TOUCH_ZOOM_TRUCK;
  cc.touches.three = CameraControls.ACTION.TOUCH_TRUCK;
  /* Bornes : on peut voir le sommet du crâne et effleurer le dessous des pieds,
   * mais jamais passer sous le sol (95° laisse la caméra au-dessus du plan). */
  cc.minPolarAngle = 0.25;
  cc.maxPolarAngle = 1.66;
  cc.dollyToCursor = true;
  const ccTarget = () => cc.getTarget(new THREE.Vector3());
  const setLook = (pos, target) => cc.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, false);
  /* camera-controls ne lit pas les modificateurs du glisser : on bascule
   * l'action du bouton gauche dans keydown/keyup, avant son propre handler. */
  const PAN_MOD = (e) => e.shiftKey || e.ctrlKey || e.metaKey;
  const applyPanModifier = (e) => {
    cc.mouseButtons.left = PAN_MOD(e) ? CameraControls.ACTION.TRUCK : CameraControls.ACTION.ROTATE;
  };
  window.addEventListener('keydown', applyPanModifier);
  window.addEventListener('keyup', (e) => { if (!PAN_MOD(e)) applyPanModifier(e); });
  window.addEventListener('blur', () => { cc.mouseButtons.left = CameraControls.ACTION.ROTATE; });

  /* camera-controls n'expose pas de propriété zoom : on passe par zoomTo(). */
  const setZoom = (z) => {
    const v = Math.max(0.5, Math.min(cc.maxZoom, z));
    cc.zoomTo(v, false);
    camera.zoom = v;
    camera.updateProjectionMatrix();
  };
  const controls = {
    get target() { return ccTarget(); },
    minZoom: cc.minZoom, maxZoom: cc.maxZoom,
    update() { cc.update(1 / 60); },
    addEventListener(type, fn) { cc.addEventListener(type === 'change' ? 'update' : type, fn); },
  };

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('./draco/');
  loader.setDRACOLoader(draco);
  draco.preload();

  const boxes = [...document.querySelectorAll('#cp-couches input[data-layer]')];
  const master = document.getElementById('cp-couche-all');
  const mats = new Map();
  const extraMats = new Map();
  const colors = { skin: '#c99b7c', muscles: '#a9584c', skeleton: '#e4dcc0',
    organs: '#bb9068', vessels: '#c24b3f', nerves: '#d9b45f', pregnancy: '#bb9068',
    cosmetic: '#4a3529', hair: '#4a3529',
    /* L'œil est déjà modélisé (sclère, iris, cornée) mais tout était peint en
     * couleur de peau : iris invisible. Trois matières suffisent. */
    sclera: '#e9e4da', iris: '#7a5236', cornea: '#e3edf2', pupil: '#0d0b0a',
    cartilage: '#d9d0ba', lid: '#b9857a', limbus: '#4a2c1a' };
  for (const [k, c] of Object.entries(colors)) {
    if (k === 'skin') {
      /* Une peau n'est pas du plastique : sa rétrodiffusion adoucit les
       * transitions ombre-lumière (sheen chaud), sans coût de SSS complet. */
      mats.set(k, new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(c), roughness: 0.52, sheen: 0.55,
        sheenRoughness: 0.75, sheenColor: new THREE.Color('#ff9d7a'),
        specularIntensity: 0.45,
      }));
      continue;
    }
    mats.set(k, new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.62 }));
  }
  /* La cornée translucide blanchit l'iris : on la rend presque invisible. */
  mats.get('cornea').transparent = true;
  mats.get('cornea').opacity = 0.1;
  mats.get('cornea').depthWrite = false;
  mats.get('cornea').roughness = 0.1;
  /* Micro-relief de peau sans texture ni UV : bruit procédural triplanaire
   * (pores fins + marbrures larges), rugosité variable et légère rougeur.
   * Le motif précédent (sinus sur les coordonnées écran) était un placage
   * fixe à l'écran, pas une matière. */
  const SKIN_NOISE = `
    float h13(vec3 p){ p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vnoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z); }
  `;
  /* Pores réels : une texture de matière générée localement (Z-Image Turbo,
   * Apache-2.0), haute fréquence passe-bas retiré, échantillonnée en
   * triplanaire — le maillage n'a aucun UV. D'abord un gris neutre 1×1, puis
   * la vraie texture remplace l'uniforme quand elle arrive : pas de recompile,
   * et jamais de noir si le fichier tarde. */
  const detailUniform = { value: new THREE.DataTexture(new Uint8Array([128]), 1, 1, THREE.RedFormat) };
  detailUniform.value.needsUpdate = true;
  const SKIN_POSES = 25.0;                       // tuiles de 4 cm par mètre
  const SKIN_NOISE_TEX = `
    uniform sampler2D uDetail;
    float poreH(vec3 p, vec3 n){
      vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
      return texture2D(uDetail, p.zy * ${SKIN_POSES.toFixed(1)}).r * w.x
           + texture2D(uDetail, p.xz * ${SKIN_POSES.toFixed(1)}).r * w.y
           + texture2D(uDetail, p.xy * ${SKIN_POSES.toFixed(1)}).r * w.z;
    }
  `;
  const skinDetail = (material, strength = 0.0022, textured = false) => {
    material.onBeforeCompile = (shader) => {
      if (textured) shader.uniforms.uDetail = detailUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;' +
          (textured ? '\nvarying vec3 vWNrm;' : ''))
        .replace('#include <begin_vertex>',
          '#include <begin_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;' +
          (textured ? '\n  vWNrm = normalize(mat3(modelMatrix) * objectNormal);' : ''));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;' +
          (textured ? '\nvarying vec3 vWNrm;\n' + SKIN_NOISE + SKIN_NOISE_TEX : '\n' + SKIN_NOISE))
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= 0.965 + 0.05 * vnoise(vWPos * 26.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.03, 0.97, 0.95),
            0.12 * vnoise(vWPos * 60.0));
          ${textured ? `
          float hp = poreH(vWPos, vWNrm);
          diffuseColor.rgb *= 0.985 + 0.03 * hp;` : ''}
          /* Lèvres : la bouche est à une position fixe du modèle, un masque
           * ellipsoïdal serré suffit ; les joues et le menton restent hors champ. */
          {
            float mx = vWPos.x / 0.016;
            float my = (vWPos.y - 1.529) / 0.011;
            float mz = (vWPos.z - 0.096) / 0.010;
            float lip = exp(-0.5 * (mx * mx + my * my + mz * mz));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 0.85, 0.83),
              0.4 * lip);
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor * (0.94 + 0.12 * vnoise(vWPos * 90.0))${textured ? ' * (1.08 - 0.32 * hp)' : ''}, 0.04, 1.0);`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        {
          vec3 nW = normalize(normal * mat3(viewMatrix));
          /* Fréquence bornée à ~8 mm : au-delà, l'échantillonnage par pixel
           * transformait les pores en striures verticales (aspect bois). */
          ${textured
            ? `float h = mix(hp, vnoise(vWPos * 120.0) * 0.65 + vnoise(vWPos * 42.0) * 0.35, 0.25);`
            : `float h = vnoise(vWPos * 120.0) * 0.65 + vnoise(vWPos * 42.0) * 0.35;`}
          vec3 dp1 = dFdx(vWPos); vec3 dp2 = dFdy(vWPos);
          float hx = dFdx(h); float hy = dFdy(h);
          vec3 R1 = cross(dp2, nW); vec3 R2 = cross(nW, dp1);
          float det = dot(dp1, R1);
          vec3 grad = sign(det) * (hx * R1 + hy * R2);
          vec3 nPert = normalize(abs(det) * nW - grad * ${strength.toFixed(5)});
          normal = normalize(mat3(viewMatrix) * nPert);
        }`);
    };
    material.needsUpdate = true;
    return material;
  };
  /* Amplitude volontairement très faible : le maillage est à ~1 cm, un relief
   * de 1 mm sous-échantillonné produit un motif d'écorce. On casse le plastique
   * sans dessiner de motif. */
  skinDetail(mats.get('skin'), 0.00025, true);
  skinDetail(mats.get('organs'), 0.00022);
  skinDetail(mats.get('muscles'), 0.00028);
  /* 4 cm par tuile à 512 px : un pore tombe à ~0,3 mm, comme en vrai. */
  new THREE.TextureLoader().load('./docs/models/male/skin-detail-512.webp', (t) => {
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.anisotropy = Math.min(4, renderer.capabilities?.getMaxAnisotropy?.() || 1);
    t.generateMipmaps = true;
    t.needsUpdate = true;
    detailUniform.value = t;
    need = true; wake();
  });
  let xray = false;
  const xrayButton = document.getElementById('cp-preset-xray');
  const setXray = (on) => {
    xray = on;
    xrayButton.setAttribute('aria-pressed', String(on));
  };
  setXray(false);
  const syncSceneTheme = () => {
    const theme = document.documentElement.dataset.theme;
    const dark = theme === 'dark' || (theme !== 'light' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
    scene.background.set(dark ? '#161a20' : '#e9edf1');
  };
  syncSceneTheme();
  window.addEventListener('corps:theme', syncSceneTheme);
  const matFor = (hex) => {
    if (!extraMats.has(hex)) extraMats.set(hex, new THREE.MeshStandardMaterial({
      color: new THREE.Color(hex), roughness: 0.62 }));
    return extraMats.get(hex);
  };
  const organColor = (name) => {
    const n = name.toLowerCase();
    if (/heart|cardiac/.test(n)) return '#b23b3b';
    if (/lung|pulmon|bronch/.test(n)) return '#d99aa6';
    if (/liver|hepat/.test(n)) return '#8b4a3a';
    if (/kidney|renal|urinar|bladder/.test(n)) return '#a05a6a';
    if (/intestin|stomach|digest|esophag|colon|rectum/.test(n)) return '#c99a63';
    if (/uter|vagin|ovar|reproduct|clitor|fallop|breast|mammar/.test(n)) return '#b98aa0';
    return '#bb8f68';
  };
  let need = true, token = 0, ctrl = null;
  let rafId = 0;
  const deferredStarters = [];
  const wake = () => { if (!rafId) rafId = requestAnimationFrame(frame); };
  let pivotBody = 'both';
  let activeSex = 'male';
  const pivotIndicator = document.getElementById('pivot-indicator');
  const PIVOT_KEYS = { both: 'pivotBoth', male: 'pivotMale',
    female: 'pivotFemale', item: 'pivotItem' };
  const REGION_KEYS = { head: 'regionHead', neck: 'regionNeck', arms: 'regionArms',
    hands: 'regionHands', torso: 'regionTorso', abdomen: 'regionAbdomen',
    pelvis: 'regionPelvis', thighs: 'regionThighs', legs: 'regionLegs', feet: 'regionFeet' };
  const updatePivotIndicator = () => {
    if (!pivotIndicator) return;
    if (REGION_KEYS[pivotBody]) {
      pivotIndicator.textContent = t('regionObserved', { r: t(REGION_KEYS[pivotBody]) });
      pivotIndicator.setAttribute('aria-label', t('returnBody'));
      pivotIndicator.title = t('returnBody');
      return;
    }
    pivotIndicator.textContent = t(PIVOT_KEYS[pivotBody] || 'pivotBoth');
    pivotIndicator.setAttribute('aria-label', t('returnBody'));
    pivotIndicator.title = t('returnBody');
  };
  const bodyFromObject = (object) => {
    let cur = object;
    while (cur) { if (cur === maleModel) return 'male'; cur = cur.parent; }
    return null;
  };
  const bodyCenter = () => {
    if (!maleModel) return null;
    return new THREE.Box3().setFromObject(maleModel).getCenter(new THREE.Vector3());
  };
  const setPivotBody = (which) => {
    const center = bodyCenter(which);
    if (!center) return;
    const offset = camera.position.clone().sub(ccTarget());
    setLook(center.clone().add(offset), center);
    pivotBody = which;
    updatePivotIndicator();
    cc.update(1 / 60); need = true;
  };
  updatePivotIndicator();
  let descriptions = { seema: {} };
  let descAlias = { seema: {} };
  const alpha = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
  const buildAlias = () => {
    for (const source of Object.keys(descriptions)) {
      descAlias[source] = {};
      for (const [key, value] of Object.entries(descriptions[source])) {
        descAlias[source][alpha(key)] = value;
      }
    }
  };

  const bodies = new THREE.Group(); scene.add(bodies);
  let maleModel = null;
  const allBodies = () => [maleModel].filter(Boolean);
  const activeBodies = allBodies;

  // Sélection et contour.
  const outlineGroup = new THREE.Group(); scene.add(outlineGroup);
  const popup = document.getElementById('selection-popup');
  const popupName = document.getElementById('selection-name');
  let selection = null;

  function clearOutline() {
    while (outlineGroup.children.length) {
      const o = outlineGroup.children.pop();
      if (!o.userData.sharedGeometry) o.geometry.dispose();
      o.material.dispose();
    }
  }
  function clearSelection() {
    clearTimeout(popupTimer);
    selection = null;
    clearOutline();
    popup.hidden = true;
    if (window.__corps) window.__corps.selection = null;
    need = true;
  }
  function outlineFor(mesh) {
    const edges = new THREE.EdgesGeometry(mesh.geometry, 25);
    const edgeCount = edges.getAttribute('position').count;
    const thin = THIN_LAYERS.has(mesh.userData.layer) || matches(mesh.name, HAIR_TOKENS);
    if (edgeCount <= 6000 && !thin) {
      return new THREE.LineSegments(edges, new THREE.LineBasicMaterial({
        color: 0x40f0e0, transparent: true, opacity: reduced ? 0.9 : 0.6,
        blending: THREE.AdditiveBlending, depthTest: true,
      }));
    }
    // Maillages fins ou denses : liseré Fresnel sur la surface elle-même,
    // sans hull inversé qui se recouvre sur les mèches et les vaisseaux.
    edges.dispose();
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0x40f0e0) },
        uOpacity: { value: reduced ? 0.9 : 0.6 },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vViewW;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewW = normalize(cameraPosition - world.xyz);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vNormalW;
        varying vec3 vViewW;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewW))), 2.0);
          float alpha = rim * uOpacity;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(uColor, alpha);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const overlay = new THREE.Mesh(mesh.geometry, material);
    overlay.userData.sharedGeometry = true;
    overlay.userData.outlineKind = 'fresnel';
    return overlay;
  }
  const localizedField = (entry, field, fallback) => {
    const lang = getI18nLang();
    if (field === 'latin') return entry?.name_latin || entry?.name || fallback || '';
    return entry?.[`${field}_${lang}`] || entry?.[field] || fallback || '';
  };
  const refreshSourceNote = () => {
    document.querySelector('.source-label').textContent = 'Modèle unique';
    document.getElementById('source-sexe-note').textContent = `${MALE.label} — ${MALE.license}`;
  };
  const refreshLocale = () => {
    updatePivotIndicator();
    refreshSourceNote();
    if (!selection) return;
    const entry = selection.mesh?.userData?.selectionEntry || {};
    popupName.textContent = localizedField(entry, 'name', 'Structure');
  };
  window.addEventListener('corps:lang', refreshLocale);
  function select(mesh, clientX, clientY) {
    clearOutline();
    scene.updateMatrixWorld(true);
    const outline = outlineFor(mesh);
    outline.matrixAutoUpdate = false;
    outline.matrix.copy(mesh.matrixWorld);
    outline.matrixWorldNeedsUpdate = true;
    outlineGroup.add(outline);
    const entry = mesh.userData.selectionEntry || {};
    popupName.textContent = localizedField(entry, 'name', mesh.userData.selectionLabel || 'Structure');
    const section = host.parentElement.getBoundingClientRect();
    const x = Math.min(clientX - section.left + 12, section.width - 300);
    const y = Math.min(clientY - section.top + 12, section.height - 180);
    popup.style.left = Math.max(12, x) + 'px';
    popup.style.top = Math.max(12, y) + 'px';
    popup.hidden = false;
    selection = { mesh, id: mesh.userData.selectionId, source: mesh.userData.selectionSource };
    const boutonIsolement = document.getElementById('selection-isolate');
    if (boutonIsolement) {
      const organe = organeDe(mesh);
      boutonIsolement.hidden = !organe;
      boutonIsolement.setAttribute('aria-pressed', isolationOrgane === organe ? 'true' : 'false');
      boutonIsolement.textContent = isolationOrgane === organe ? t('leaveIsolation') : t('isolateOrgan');
    }
    if (window.__corps) window.__corps.selection = selection;
    need = true;
  }

  cc.addEventListener('update', () => { need = true; });
  new IntersectionObserver((e) => { if (e[0].isIntersecting) need = true; }, { threshold: 0.01 }).observe(host);

  const sync = () => {
    const n = boxes.filter((b) => LAYERS.includes(b.dataset.layer) && b.checked).length;
    master.checked = n === LAYERS.length;
    master.indeterminate = n > 0 && n < LAYERS.length;
  };
  const readUrl = () => {
    const q = new URLSearchParams(location.search);
    const l = q.get('layers');
    if (!l) {
      /* Par défaut : toutes les couches actives. Le rail les retire ensuite
       * une à une, de l'extérieur vers l'intérieur. */
      for (const b of boxes) b.checked = ALL_LAYERS.includes(b.dataset.layer);
      sync();
      return;
    }
    const want = new Set(l === 'all' ? ALL_LAYERS : l.split(','));
    for (const b of boxes) b.checked = want.has(b.dataset.layer);
    sync();
  };
  const writeUrl = () => {
    const u = new URL(location.href);
    const active = boxes.filter((b) => b.checked).map((b) => b.dataset.layer);
    if (active.length === LAYERS.length) u.searchParams.delete('layers');
    else u.searchParams.set('layers', active.join(','));
    history.replaceState(null, '', u);
  };
  let lastWidth = 0, lastHeight = 0;
  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || (w === lastWidth && h === lastHeight)) return;
    lastWidth = w; lastHeight = h;
    renderer.setSize(w, h);
    const a = w / h, s = a < 0.85 ? 1.05 : 1.12;
    camera.left = -s * a; camera.right = s * a; camera.top = s; camera.bottom = -s;
    camera.updateProjectionMatrix();
  };
  /* BodyParts3D étiquette ces 4 muscles du pouce du mauvais côté :
   * « Left » est en X négatif, « Right » en X positif. On corrige à l'affichage. */
  const SIDE_LABEL_FIX = {
    'Left flexor pollicis brevis': 'Right flexor pollicis brevis',
    'Right flexor pollicis brevis': 'Left flexor pollicis brevis',
    'Superficial head of left flexor pollicis brevis': 'Superficial head of right flexor pollicis brevis',
    'Superficial head of right flexor pollicis brevis': 'Superficial head of left flexor pollicis brevis',
  };
  const mark = (o, sys, source, id, forceLayer) => {
    const fixed = SIDE_LABEL_FIX[id] || id;
    o.userData.layer = forceLayer || FEMALE_OVERRIDES[id] || MAP[sys] || sys || 'organs';
    o.renderOrder = RENDER_ORDER[o.userData.layer] ?? 0;
    o.userData.selectionSource = source;
    o.userData.selectionId = fixed || o.name;
    o.userData.selectionLabel = fixed || o.name;
    const rawId = fixed || o.name;
    const entry = descriptions[source]?.[rawId] || descAlias[source]?.[alpha(rawId)];
    if (entry) o.userData.selectionEntry = entry;
    return o;
  };
  const bodyBox = () => {
    const b = new THREE.Box3();
    for (const m of activeBodies()) b.union(new THREE.Box3().setFromObject(m));
    return b;
  };

  /* Régions d'observation : chaque région devient son propre centre de rotation. */
  const REGIONS = [
    { key: 'head', test: (x, y) => y > 1.44 },
    { key: 'neck', test: (x, y) => y > 1.37 && y <= 1.44 },
    { key: 'hands', test: (x, y) => Math.abs(x) > 0.36 && y > 0.76 && y <= 0.98 },
    { key: 'arms', test: (x, y) => Math.abs(x) > 0.16 && y > 0.98 },
    { key: 'torso', test: (x, y) => y > 1.18 && y <= 1.37 && Math.abs(x) <= 0.2 },
    { key: 'abdomen', test: (x, y) => y > 0.97 && y <= 1.18 && Math.abs(x) <= 0.18 },
    { key: 'pelvis', test: (x, y) => y > 0.74 && y <= 0.97 && Math.abs(x) <= 0.24 },
    { key: 'thighs', test: (x, y) => y > 0.44 && y <= 0.74 && Math.abs(x) <= 0.22 },
    { key: 'legs', test: (x, y) => y > 0.08 && y <= 0.44 && Math.abs(x) <= 0.22 },
    { key: 'feet', test: (x, y) => y <= 0.08 },
  ];
  const regionBoxCache = new Map();
  const regionBox = (key) => {
    const cacheKey = `${activeSex}:${key}`;
    if (regionBoxCache.has(cacheKey)) return regionBoxCache.get(cacheKey);
    const region = REGIONS.find((r) => r.key === key);
    const box = new THREE.Box3();
    if (region) {
      for (const body of activeBodies()) {
        body.traverse((o) => {
          if (!o.isBatchedMesh) return;
          const layer = o.userData.batchLayer;
          if (layer !== 'skin') return;
          const a = o.geometry.getAttribute('position').array;
          for (let i = 0; i < a.length; i += 3) {
            const x = a[i], y = a[i + 1], z = a[i + 2];
            if (!region.test(x, y, z)) continue;
            if (x < box.min.x) box.min.x = x;
            if (y < box.min.y) box.min.y = y;
            if (z < box.min.z) box.min.z = z;
            if (x > box.max.x) box.max.x = x;
            if (y > box.max.y) box.max.y = y;
            if (z > box.max.z) box.max.z = z;
          }
        });
      }
    }
    regionBoxCache.set(cacheKey, box);
    return box;
  };
  const regionAt = (point) => {
    for (const region of REGIONS) if (region.test(point.x, point.y, point.z)) return region.key;
    let best = null, bestD = Infinity;
    for (const region of REGIONS) {
      const b = regionBox(region.key);
      if (b.isEmpty()) continue;
      const d = b.distanceToPoint(point);
      if (d < bestD) { bestD = d; best = region.key; }
    }
    return best;
  };
  /* Rail latéral : l'ordre extérieur → intérieur pilote un écorché progressif.
   * Cheveux et sourcils sont fusionnés avec la peau. Un double-tap sur une
   * pastille isole la couche, un second double-tap restaure l'état d'avant. */
  const LAYER_ORDER = ['skin', 'muscles', 'vessels', 'nerves', 'skeleton', 'organs'];
  const rail = document.getElementById('layer-rail');
  const railSlider = document.getElementById('layer-rail-slider');
  const railStatus = document.getElementById('layer-rail-status');
  const railSteps = [...document.querySelectorAll('#layer-rail-steps button')];
  let railSaved = null;

  const railSet = (removedCount) => {
    const removed = new Set(LAYER_ORDER.slice(0, removedCount));
    for (const b of boxes) {
      const layer = b.dataset.layer;
      if (layer === 'pregnancy') continue;
      /* Les cheveux suivent la peau : une seule entrée dans le rail. */
      const shown = layer === 'cosmetic' ? !removed.has('skin') : !removed.has(layer);
      if (LAYER_ORDER.includes(layer) || layer === 'cosmetic') b.checked = shown;
    }
    sync(); writeUrl(); apply();
  };
  const railSync = () => {
    if (!railSlider) return;
    let n = 0;
    for (const layer of LAYER_ORDER) {
      const box = boxes.find((b) => b.dataset.layer === layer);
      if (box && !box.checked) n++; else break;
    }
    railSlider.value = String(n);
    railSteps.forEach((btn) => {
      const box = boxes.find((b) => b.dataset.layer === btn.dataset.layerStep);
      btn.setAttribute('aria-pressed', String(!!box?.checked));
    });
    const labels = LAYER_ORDER.slice(0, n).map((l) => railSteps.find((b) => b.dataset.layerStep === l)?.textContent?.trim() || l);
    railStatus.textContent = n === 0 ? 'Toutes les couches'
      : (labels.length > 1 ? `${labels.join(', ')} masqués` : `${labels[0]} masquée`);
  };

  const railToggle = document.getElementById('layer-rail-toggle');
  /* Sur téléphone le rail démarre replié : une poignée discrète, on l'ouvre
   * au tap. Ouvert en permanence, il recouvrait le bras. */
  if (rail && railToggle && window.matchMedia('(max-width:700px)').matches) {
    rail.classList.add('collapsed');
    railToggle.textContent = '‹';
    railToggle.setAttribute('aria-expanded', 'false');
    railToggle.setAttribute('aria-label', 'Déplier les couches');
    railToggle.title = 'Déplier les couches';
  }
  if (railToggle) {
    railToggle.addEventListener('click', () => {
      const collapsed = rail.classList.toggle('collapsed');
      railToggle.textContent = collapsed ? '‹' : '›';
      railToggle.setAttribute('aria-expanded', String(!collapsed));
      const label = collapsed ? 'Déplier les couches' : 'Replier les couches';
      railToggle.setAttribute('aria-label', label);
      railToggle.title = label;
      /* On décale la vue d'une demi-largeur de rail sans toucher au zoom :
       * recadrer complètement ferait perdre le zoom de l'utilisateur. */
      const width = rail.getBoundingClientRect().width + 16;
      const viewWidth = (camera.right - camera.left) / Math.max(camera.zoom, 0.001);
      const dx = ((collapsed ? -1 : 1) * (width / 2) / (host.clientWidth || 1)) * viewWidth;
      const target = ccTarget(); target.x += dx;
      setLook(camera.position.clone().add(new THREE.Vector3(dx, 0, 0)), target);
      cc.update(1 / 60); need = true; wake();
    });
  }

  if (railSlider) {
    railSlider.addEventListener('input', () => { railSaved = null; railSet(Number(railSlider.value)); railSync(); });
    railSlider.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp') e.preventDefault(); });
    railSteps.forEach((btn) => {
      btn.addEventListener('dblclick', () => {
        const layer = btn.dataset.layerStep;
        if (railSaved) { railSet(railSaved.n); railStatus.textContent = railSaved.label; railSaved = null; railSync(); return; }
        const before = Number(railSlider.value);
        railSaved = { n: before, label: railStatus.textContent };
        for (const b of boxes) {
          const l = b.dataset.layer;
          if (l === 'pregnancy') continue;
          b.checked = l === layer || (l === 'cosmetic' && layer === 'skin');
        }
        sync(); writeUrl(); apply();
        railStatus.textContent = `Isolé : ${btn.textContent.trim()}`;
      });
    });
  }

  /* Organe isolé (mode isolement depuis la popup) : null = vue normale. */
  let isolationOrgane = null;
  let isolationEtat = null;
  const organeParNom = new Map();
  const apply = () => {
    const active = new Set(boxes.filter((b) => b.checked).map((b) => b.dataset.layer));
    let n = 0;
    for (const m of activeBodies()) m.traverse((o) => {
      /* Vaisseaux et nerfs courent sous la peau : avec une peau opaque, ils
       * ne peuvent pas être vus, et les quelques-uns qui affleurent perçaient
       * la surface (traits rouges sur les mollets). On les masque tant que la
       * peau est opaque ; la vue radio les rétablit. */
      const opaque = active.has('skin') && !xray;
      if (o.isBatchedMesh) {
        const under = UNDER_SKIN.has(o.userData.batchLayer) && opaque;
        o.visible = o.userData.altForSkin
          ? !isolationOrgane && !active.has('skin') && (active.has('skeleton') || active.has('organs'))
          : active.has(o.userData.batchLayer) &&
            !(o.userData.hideWithSkin && active.has('skin')) && !under &&
            !(isolationOrgane && o.userData.batchLayer === 'organs');
        /* Os du crâne classés dans la couche organes : ils ne doivent pas
         * apparaître autour du cerveau, mais restent dans le squelette. */
        if (o.userData.batchLayer === 'organs' && horsOrganesSet.size) {
          const parts = o.userData.parts || {};
          const dejaMasques = new Set(detailMasques.get(o) || []);
          const squelette = active.has('skeleton');
          for (const id of Object.keys(parts)) {
            const cle = cleNom(parts[id]?.name);
            if (!cle || dejaMasques.has(Number(id))) continue;
            o.setVisibleAt(Number(id), squelette || !horsOrganesSet.has(cle));
          }
        }
        if (o.visible) n += o.userData.parts?.length || 0;
        return;
      }
      if (!o.isMesh) return;
      if (o.userData.organeDetaille) {
        const pedicule = !!o.userData.pedicule;
        const garde = o.userData.representation !== 'original';
        o.visible = active.has('organs') && garde && (pedicule
          ? isolationOrgane === 'coeur'
          : (!isolationOrgane || o.userData.organeDetaille === isolationOrgane));
        if (o.visible) n++;
        return;
      }
      /* Isolation : les maillages d'organes non regroupés en lots (les
       * cartilages d'oreille, par exemple) restaient visibles autour du
       * cerveau isolé. */
      if (isolationOrgane && o.userData.layer === 'organs') { o.visible = false; return; }
      o.visible = o.userData.altForSkin
        ? !isolationOrgane && !active.has('skin') && (active.has('skeleton') || active.has('organs'))
        : active.has(o.userData.layer);
      if (o.visible) n++;
    });
    if (maleModel) maleModel.visible = activeSex === 'male';
    const skin = mats.get('skin');
    skin.transparent = xray; skin.opacity = xray ? 0.16 : 1;
    skin.depthWrite = !xray; skin.side = xray ? THREE.FrontSide : THREE.DoubleSide;
    skin.needsUpdate = true;
    const muscle = mats.get('muscles'); muscle.transparent = xray; muscle.opacity = xray ? 0.6 : 1; muscle.depthWrite = !xray;
    const hair = mats.get('hair'); hair.transparent = xray; hair.opacity = xray ? 0.55 : 1; hair.depthWrite = !xray;
    if (window.__corps) window.__corps.activeLayers = [...active];
    /* Les organes détaillés suivent l'état réel des couches, pas seulement le
     * preset. Dès que les organes sont exposés (peau masquée), on charge le
     * maillage détaillé : sans cela, isoler les organes par les curseurs de
     * couches n'affichait que les coques d'origine, beiges et sans texture.
     * Le premier rendu reste intact : toutes les couches sont visibles au
     * départ, donc la peau est présente et rien n'est chargé. */
    if (active.has('organs') && !active.has('skin')) {
      queueMicrotask(() => { if (detailAuto && !detailActif && !detailEnCours) activerDetails(); });
    }
    document.getElementById('corps-info').textContent = t('meshesVisible', { n });
    need = true;
  };
  const updateLayerAvailability = () => {};
  /* Largeur occupée par le rail des couches quand il est ouvert. */
  const railInset = () => {
    const r = document.getElementById('layer-rail');
    if (!r || r.classList.contains('collapsed')) return 0;
    return r.getBoundingClientRect().width + 16;
  };
  const fitView = () => {
    tween = null;
    activeRegion = null;
    const b = bodyBox();
    if (b.isEmpty()) return;
    const c = b.getCenter(new THREE.Vector3());
    const s = b.getSize(new THREE.Vector3());
    pivotBody = activeSex; updatePivotIndicator();
    const a = (host.clientWidth || 1) / (host.clientHeight || 1);
    const span = a < 0.85 ? 1.05 : 1.12;
    const zoom = Math.min((2 * span * a) / Math.max(s.x, 0.1), (2 * span) / Math.max(s.y, 0.1)) * 0.85;
    setZoom(zoom);
    /* Le rail ouvert recouvrait le bras : on décale le corps vers la gauche
     * d'une demi-largeur de rail, en unités monde de la vue courante. */
    const inset = railInset();
    const viewWidth = (camera.right - camera.left) / Math.max(camera.zoom, 0.001);
    const shift = inset ? (inset / (host.clientWidth || 1)) * viewWidth / 2 : 0;
    const target = c.clone().add(new THREE.Vector3(shift, 0, 0));
    setLook(new THREE.Vector3(target.x, target.y + 0.6, 4), target);
    cc.update(1 / 60); need = true;
  };
  const resetView = () => {
    tween = null;
    activeRegion = null;
    const b = bodyBox();
    const c = b.isEmpty() ? new THREE.Vector3(0, 0.85, 0) : b.getCenter(new THREE.Vector3());
    setLook(new THREE.Vector3(c.x, c.y + 0.6, 4), c);
    pivotBody = activeSex; updatePivotIndicator();
    setZoom(1);
    cc.update(1 / 60); need = true;
  };
  const focusPoint = (p) => {
    const off = camera.position.clone().sub(ccTarget());
    setLook(p.clone().add(off), p);
    pivotBody = 'item'; updatePivotIndicator();
    cc.update(1 / 60); need = true;
  };
  let activeRegion = null;
  let tween = null;
  const fitZoomFor = (box) => {
    const size = box.getSize(new THREE.Vector3());
    const a = (host.clientWidth || 1) / (host.clientHeight || 1);
    const span = a < 0.85 ? 1.05 : 1.12;
    const zoom = Math.min((2 * span * a) / Math.max(size.x, 0.1),
      (2 * span) / Math.max(size.y, 0.1)) * 0.8;
    return Math.max(0.5, Math.min(cc.maxZoom, zoom));
  };
  const observe = (key) => {
    const box = regionBox(key);
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      const offset = camera.position.clone().sub(ccTarget());
      const dir = offset.lengthSq() > 1e-6 ? offset.normalize() : new THREE.Vector3(0, 0, 1);
      const to = {
        target: center,
        position: center.clone().add(dir.clone().multiplyScalar(4)),
        zoom: fitZoomFor(box),
      };
      tween = reduced ? null : {
        t0: performance.now(), dur: 700,
        from: { target: ccTarget(), position: camera.position.clone(), zoom: camera.zoom },
        to,
      };
      if (reduced) {
        setLook(to.position, to.target);
        setZoom(to.zoom);
        cc.update(1 / 60);
      }
    }
    activeRegion = key;
    pivotBody = key;
    updatePivotIndicator();
    need = true;
  };
  const cycleRegion = (dir) => {
    const keys = REGIONS.map((r) => r.key);
    const i = activeRegion ? keys.indexOf(activeRegion) : -1;
    observe(keys[(i + dir + keys.length) % keys.length]);
  };
  const applyTween = (now) => {
    if (!tween) return false;
    const k = Math.min(1, (now - tween.t0) / tween.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    setLook(new THREE.Vector3().lerpVectors(tween.from.position, tween.to.position, e),
      new THREE.Vector3().lerpVectors(tween.from.target, tween.to.target, e));
    setZoom(tween.from.zoom + (tween.to.zoom - tween.from.zoom) * e);
    if (k >= 1) tween = null;
    return true;
  };
  /* Un pas de flèche = 5 % de la hauteur vue, quel que soit le zoom. */
  const panStep = () => {
    const h = (camera.top - camera.bottom) / Math.max(camera.zoom, 0.001);
    return h * 0.05;
  };
  const zoomBy = (f) => {
    setZoom(camera.zoom * f); need = true;
  };
  const orbitBy = (t, p) => {
    const t0 = ccTarget();
    const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(t0));
    sph.theta += t; sph.phi = Math.max(0.15, Math.min(Math.PI - 0.15, sph.phi + p));
    setLook(t0.clone().add(new THREE.Vector3().setFromSpherical(sph)), t0);
    cc.update(1 / 60); need = true;
  };
  const panBy = (dx, dy) => {
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).multiplyScalar(dx);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1).multiplyScalar(dy);
    const d = right.add(up);
    const old = ccTarget();
    const t0 = clampTarget(old.clone().add(d));
    setLook(camera.position.clone().add(t0.clone().sub(old)), t0);
    cc.update(1 / 60); need = true; wake();
  };
  const presetView = (n) => {
    const presets = [[0, Math.PI / 2], [Math.PI, Math.PI / 2], [Math.PI / 2, Math.PI / 2],
      [-Math.PI / 2, Math.PI / 2], [0, 0.2], [0, Math.PI - 0.2]];
    const p = presets[n - 1]; if (!p) return;
    const t0 = ccTarget();
    const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(t0));
    sph.theta = p[0]; sph.phi = p[1];
    setLook(t0.clone().add(new THREE.Vector3().setFromSpherical(sph)), t0);
    cc.update(1 / 60); need = true;
  };

  const validateGeometry = (geo, label) => {
    const pos = geo.getAttribute('position');
    if (!pos || pos.count === 0) throw new Error(`Géométrie vide : ${label}`);
    const idx = geo.getIndex();
    if (!idx) return;
    for (const value of idx.array) {
      if (!Number.isInteger(value) || value < 0 || value >= pos.count) {
        throw new Error(`Indice invalide (${value}) dans ${label} — cache ou manifeste périmé`);
      }
    }
  };
  const assertRange = (part, buffer, label) => {
    const end = Math.max(part.positions + part.vertexCount * 12,
      part.normals + part.vertexCount * 12, part.indices + part.indexCount * 4);
    if (end > buffer.byteLength) {
      throw new Error(`Offsets hors du chunk pour ${label} — cache ou manifeste périmé`);
    }
  };
  async function chunkFetch(chunk) {
    const use = !!chunk.gzip && typeof DecompressionStream !== 'undefined';
    const r = await fetch(use ? versioned(chunk.gzip) : versioned(chunk.url));
    if (!r.ok) throw new Error('chunk absent');
    let buf = await r.arrayBuffer();
    const h = new Uint8Array(buf, 0, 2);
    if (use && h[0] === 0x1f && h[1] === 0x8b) {
      buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }
    return buf;
  }
  let decodeWorkers = null;
  let decodeChains = null;
  let decodeRequest = 0;
  const ensureDecodeWorkers = () => {
    if (decodeWorkers) return;
    decodeWorkers = [0, 1, 2].map(() =>
      new Worker(new URL('./decode-worker.js', import.meta.url), { type: 'module' }));
    decodeChains = decodeWorkers.map(() => Promise.resolve());
  };
  const decodeChunk = (buffer, parts) => {
    ensureDecodeWorkers();
    const slot = decodeRequest++ % decodeChains.length;
    const task = decodeChains[slot].then(() => new Promise((resolve, reject) => {
      const worker = decodeWorkers[slot];
      const id = decodeRequest;
      const onMessage = (event) => {
        if (event.data.id !== id) return;
        worker.removeEventListener('message', onMessage);
        resolve(event.data.results);
      };
      const onError = (error) => {
        worker.removeEventListener('error', onError);
        reject(error);
      };
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({ id, buffer, parts }, [buffer]);
    }));
    decodeChains[slot] = task.then(() => {}, () => {});
    return task;
  };

  /* La peau est livrée en une centaine de zones distinctes (front, joue,
   * menton…). À chaque couture, les deux zones ont leurs propres sommets et
   * leurs propres normales : l'éclairage casse et dessine des arêtes
   * verticales — c'est la première cause de l'aspect « cartoon ». On moyenne
   * les normales des sommets confondus, sans fusionner les maillages pour
   * que chaque zone reste sélectionnable. */
  const smoothSeams = (root) => {
    root.updateMatrixWorld(true);
    const q = 1e4;                       // 0,1 mm : les coutures sont exactes
    const buckets = new Map();
    const items = [];
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry?.getAttribute) return;
      const pos = o.geometry.getAttribute('position');
      const nor = o.geometry.getAttribute('normal');
      if (!pos || !nor || !o.matrixWorld) return;
      const nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
      const keys = new Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        const key = `${Math.round(v.x * q)},${Math.round(v.y * q)},${Math.round(v.z * q)}`;
        keys[i] = key;
        const b = buckets.get(key);
        if (b) b.push(n.x, n.y, n.z);
        else buckets.set(key, [n.x, n.y, n.z]);
      }
      items.push({ o, keys, nm });
    });
    const own = new THREE.Vector3();
    for (const { o, keys, nm } of items) {
      const nor = o.geometry.getAttribute('normal');
      const inv = new THREE.Matrix3().copy(nm).invert();
      for (let i = 0; i < keys.length; i++) {
        const b = buckets.get(keys[i]);
        if (!b || b.length < 3) continue;
        /* On n'agrège que les normales du même côté de la surface : près d'un
         * pli (paupière, aile du nez) deux sommets confondus peuvent porter
         * des normales opposées, et leur moyenne fabriquerait un faux méplat. */
        own.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < b.length; k += 3) {
          if (own.x * b[k] + own.y * b[k + 1] + own.z * b[k + 2] < 0.4) continue;
          sx += b[k]; sy += b[k + 1]; sz += b[k + 2];
        }
        n.set(sx, sy, sz);
        if (n.lengthSq() < 1e-12) continue;
        n.normalize().applyMatrix3(inv).normalize();
        nor.setXYZ(i, n.x, n.y, n.z);
      }
      nor.needsUpdate = true;
    }
  };

  /* Le « Modesty cover » du modèle est une coque qui flotte à 6–16 mm au-dessus
   * de la peau (mesuré sommet par sommet) : à l'écran, ce décalage dessine une
   * culotte avec un rebord net. On plaque la coque à 1,5 mm de la surface du
   * corps : chaque sommet s'avance le long de sa normale d'un écart mesuré,
   * puis lissé sur le maillage pour ne pas suivre le grain des sommets de peau. */
  const conformCover = (root) => {
    const cover = [];
    root.traverse((o) => { if (o.isMesh && /modesty[ _]?cover/i.test(o.name || '')) cover.push(o); });
    if (!cover.length) return;
    root.updateMatrixWorld(true);
    const cell = 0.02;
    const grid = new Map();
    const v = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh || /modesty[ _]?cover/i.test(o.name || '')) return;
      const pos = o.geometry?.getAttribute?.('position');
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        const key = `${Math.floor(v.x / cell)},${Math.floor(v.y / cell)},${Math.floor(v.z / cell)}`;
        const list = grid.get(key);
        if (list) list.push(v.x, v.y, v.z);
        else grid.set(key, [v.x, v.y, v.z]);
      }
    });
    const GUARD = 0.0015;
    for (const o of cover) {
      const pos = o.geometry.getAttribute('position');
      const nor = o.geometry.getAttribute('normal');
      const index = o.geometry.getIndex();
      if (!pos || !nor || !index) continue;
      const local = o.matrixWorld.clone().invert();
      const near = new THREE.Vector3();
      const nrm = new THREE.Vector3();
      const gap = new Float64Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        const cx = Math.floor(v.x / cell), cy = Math.floor(v.y / cell), cz = Math.floor(v.z / cell);
        let best = Infinity;
        for (let dx = -2; dx <= 2; dx++) {
          for (let dy = -2; dy <= 2; dy++) {
            for (let dz = -2; dz <= 2; dz++) {
              const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
              if (!list) continue;
              for (let k = 0; k < list.length; k += 3) {
                const d = (list[k] - v.x) ** 2 + (list[k + 1] - v.y) ** 2 + (list[k + 2] - v.z) ** 2;
                if (d < best) best = d;
              }
            }
          }
        }
        gap[i] = Number.isFinite(best) && best <= 0.04 * 0.04 ? Math.sqrt(best) : 0;
      }
      /* Adjacence par arêtes, pour lisser le champ d'écart sans casser la forme. */
      const adj = new Map();
      for (let t = 0; t < index.count; t += 3) {
        const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
        for (let e = 0; e < 3; e++) {
          const a = tri[e], b = tri[(e + 1) % 3];
          if (!adj.has(a)) adj.set(a, new Set());
          adj.get(a).add(b);
          if (!adj.has(b)) adj.set(b, new Set());
          adj.get(b).add(a);
        }
      }
      const smooth = Float64Array.from(gap);
      for (let pass = 0; pass < 2; pass++) {
        for (const [i, nb] of adj) {
          if (!nb.size) continue;
          let sum = 0;
          for (const j of nb) sum += gap[j];
          smooth[i] = gap[i] * 0.5 + (sum / nb.size) * 0.5;
        }
        gap.set(smooth);
      }
      for (let i = 0; i < pos.count; i++) {
        if (gap[i] <= GUARD) continue;
        nrm.fromBufferAttribute(nor, i).transformDirection(o.matrixWorld).normalize();
        const move = Math.min(gap[i] - GUARD, 0.012);
        v.fromBufferAttribute(pos, i).addScaledVector(nrm, -move).applyMatrix4(local);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
      pos.needsUpdate = true;
      /* Le pli inguinal de la coque, une fois plaquée, devient une arête sombre :
       * un léger lissage laplacien l'adoucit sans effacer le pli. */
      const rings = new Map();
      for (let t = 0; t < index.count; t += 3) {
        const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
        for (let e = 0; e < 3; e++) {
          const a = tri[e], b = tri[(e + 1) % 3];
          if (!rings.has(a)) rings.set(a, []);
          rings.get(a).push(b);
          if (!rings.has(b)) rings.set(b, []);
          rings.get(b).push(a);
        }
      }
      const avg = new Float64Array(pos.count * 3);
      const cur = pos.array.slice();
      for (let pass = 0; pass < 3; pass++) {
        for (const [i, nb] of rings) {
          if (!nb.length) continue;
          let sx = 0, sy = 0, sz = 0;
          for (const j of nb) { sx += cur[j * 3]; sy += cur[j * 3 + 1]; sz += cur[j * 3 + 2]; }
          avg[i * 3] = cur[i * 3] * 0.75 + (sx / nb.length) * 0.25;
          avg[i * 3 + 1] = cur[i * 3 + 1] * 0.75 + (sy / nb.length) * 0.25;
          avg[i * 3 + 2] = cur[i * 3 + 2] * 0.75 + (sz / nb.length) * 0.25;
        }
        for (let i = 0; i < avg.length; i++) cur[i] = avg[i];
      }
      pos.array.set(cur);
      pos.needsUpdate = true;
      o.geometry.computeVertexNormals();
    }
  };

  async function buildGlbSet(cfg, { defer = true } = {}) {
    draco.setDecoderPath('./draco/');
    const g = new THREE.Group();
    const entries = Object.entries(cfg.files).flatMap(([layer, files]) =>
      files.map((f) => ({ layer, f })));
    const priority = new Set(['skin', 'muscles', 'skeleton']);
    const ingest = async ({ layer, f }) => {
      const gltf = await loader.loadAsync(cfg.dir + f);
      const doomed = [];
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        /* Le « Modesty cover » du modèle est la seule surface propre de la
         * région génitale : le patch découpé qui le remplaçait laissait un trou
         * en étoile et des lambeaux. On le garde tel quel, dans la peau. */
        if (/modesty[ _]?cover/i.test(o.name || '')) {
          o.userData.selectionLabel = 'Peau de la région génitale';
          o.userData.selectionId = o.name;
        }
        const eye = /^(sclera|iris|cornea)/i.exec(o.name || '')?.[1]?.toLowerCase();
        /* Le GLB organes contient une seconde copie exacte de l'œil : elle
         * z-fightait avec celle de la peau. On ne garde que la copie cutanée. */
        if (eye && layer !== 'skin') { doomed.push(o); return; }
        o.userData.file = f;
        const cosmetic = matches(o.name, HAIR_TOKENS) || /eyelash|^eyebrow/i.test(o.name || '');
        /* Le bord libre de la paupière laissait voir le muscle rouge : on lui
         * donne la teinte d'une muqueuse, sinon le regard paraît injecté. */
        const lid = /palpebral_part_of_orbicularis/i.test(o.name || '');
        /* Les muscles oculomoteurs remplissent l'orbite derrière le globe :
         * avec la peau, ils apparaissaient en rouge dans l'ouverture
         * palpébrale (regard injecté). On les masque tant que la peau est là. */
        if (/(lateral|medial|superior|inferior)_rectus_muscle|(superior|inferior)_oblique_muscle|levator_palpebrae/i.test(o.name || '')) {
          o.geometry.computeBoundingBox();
          const bb = o.geometry.boundingBox;
          if (bb && (bb.min.y + bb.max.y) / 2 > 1.4) o.userData.hideWithSkin = true;
        }
        o.material = mats.get(eye || (cosmetic ? 'hair' : (lid ? 'lid' : layer)));
        mark(o, layer, cfg.id, o.name, cosmetic ? 'cosmetic' : undefined);
      });
      for (const o of doomed) o.parent.remove(o);
      if (layer === 'skin') {
        if (!/noconform/.test(location.search)) conformCover(gltf.scene);
        if (!/nosmooth/.test(location.search)) smoothSeams(gltf.scene);
      }
      /* Le modèle fournit l'iris mais pas la pupille : un disque de 40 % du
       * rayon de l'iris, posé 0,8 mm devant, suffit à donner un regard. */
      gltf.scene.traverse((o) => {
        if (!o.isMesh || !/^iris/i.test(o.name || '')) return;
        o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox;
        const r = Math.max(b.max.x - b.min.x, b.max.y - b.min.y) * 0.32;
        const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2;
        const pupil = new THREE.Mesh(new THREE.CircleGeometry(r, 28), mats.get('pupil'));
        pupil.name = (o.name || 'iris').replace(/^iris/i, 'Pupil');
        pupil.position.set(cx, cy, b.max.z + 0.0008);
        mark(pupil, 'skin', cfg.id, pupil.name);
        o.add(pupil);
        /* L'iris du modèle est un disque uni : l'anneau limbique sombre, posé
         * à son bord, suffit à donner un regard net. */
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(r * 1.02, r * 2.95 / 3, 32), mats.get('limbus'));
        ring.name = (o.name || 'iris').replace(/^iris/i, 'Limbus');
        ring.position.set(cx, cy, b.max.z + 0.0004);
        mark(ring, 'skin', cfg.id, ring.name);
        o.add(ring);
      });
      /* Oreilles : le modèle les met dans la peau. On en crée une copie
       * cartilage, montrée seulement quand la peau est retirée, et rattachée
       * au squelette ET aux organes pour qu'elle survive aux deux couches. */
      if (layer === 'skin') {
        const EAR = /auricle|^(helix|antihelix|tragus|antitragus|lobule|concha|cavity of concha|scapha|cymba)/i;
        gltf.scene.traverse((o) => {
          if (!o.isMesh || !EAR.test(o.name || '') || /nasal|nose/i.test(o.name || '')) return;
          const clone = new THREE.Mesh(o.geometry, mats.get('cartilage'));
          clone.name = (o.name || 'auricle') + '-cart';
          clone.position.copy(o.position);
          clone.quaternion.copy(o.quaternion);
          clone.scale.copy(o.scale);
          mark(clone, 'skeleton', cfg.id, clone.name);
          clone.userData.altForSkin = true;
          o.parent?.add(clone);
        });
      }
      g.add(gltf.scene);
    };
    /* Premier rendu : silhouette, muscles et squelette. Le reste arrive en
     * tâche idle, sans bloquer l'interaction ni le premier affineur de vue. */
    await Promise.all(entries.filter((e) => priority.has(e.layer)).map(ingest));
    const rest = entries.filter((e) => !priority.has(e.layer));
    if (rest.length && defer) {
      /* Les couches non prioritaires démarrent APRÈS le premier rendu réel :
       * lancées avant, elles volent la bande passante au chemin critique. */
      g.userData.startDeferred = () => {
        if (g.userData.deferredStarted) return;
        g.userData.deferredStarted = true;
        g.userData.deferred = Promise.all(rest.map(ingest)).then(() => g.userData.onDeferred?.())
          .catch(() => {});
      };
      deferredStarters.push(g.userData.startDeferred);
    } else if (rest.length) {
      await Promise.all(rest.map(ingest));
    }
    return g;
  }
  function batchModel(model) {
    const meshes = [];
    model.traverse((o) => { if (o.isMesh && !o.isBatchedMesh && !o.userData.batchedPart) meshes.push(o); });
    if (!meshes.length) return model;
    model.updateMatrixWorld(true);
    const inverse = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const groups = new Map();
    for (const mesh of meshes) {
      const geo = mesh.geometry.clone();
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
      const normal = geo.getAttribute('normal');
      if (normal && normal.array instanceof Int16Array) {
        const floats = new Float32Array(normal.count * 3);
        for (let i = 0; i < normal.count; i++) {
          floats[i * 3] = normal.getX(i);
          floats[i * 3 + 1] = normal.getY(i);
          floats[i * 3 + 2] = normal.getZ(i);
        }
        geo.setAttribute('normal', new THREE.BufferAttribute(floats, 3));
      }
      const layer = mesh.userData.layer || 'organs';
      /* Clé = couche + matériau : sans cela, l'iris et la cornée seraient
       * fusionnés dans le lot de peau et perdraient leur couleur. */
      const key = layer + '|' + (mesh.material?.uuid || 'default') +
        (mesh.userData.hideWithSkin ? '|hidden' : '');
      if (!groups.has(key)) {
        groups.set(key, { material: mesh.material, layer, hideWithSkin: !!mesh.userData.hideWithSkin,
          geometries: [], metas: [] });
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const group = groups.get(key);
      group.geometries.push(geo);
      group.metas.push({
        name: mesh.name,
        geometry: geo,
        userData: mesh.userData,
      });
    }
    const batches = [];
    for (const [, group] of groups) {
      const layer = group.layer;
      const vertices = group.geometries.reduce((sum, g) => sum + g.getAttribute('position').count, 0);
      const indices = group.geometries.reduce((sum, g) => sum + (g.index?.count || 0), 0);
      const batch = new THREE.BatchedMesh(group.geometries.length, vertices, indices, group.material);
      batch.userData.batchLayer = layer;
      batch.userData.altForSkin = group.metas.every((m) => m.userData.altForSkin);
      batch.userData.hideWithSkin = group.hideWithSkin;
      batch.userData.parts = [];
      batch.renderOrder = RENDER_ORDER[layer] ?? 0;
      const identity = new THREE.Matrix4();
      group.geometries.forEach((geo, i) => {
        const geometryId = batch.addGeometry(geo);
        const instanceId = batch.addInstance(geometryId);
        batch.setMatrixAt(instanceId, identity);
        batch.userData.parts[instanceId] = group.metas[i];
      });
      batch.computeBoundingBox();
      batch.computeBoundingSphere();
      batches.push(batch);
    }
    for (const mesh of meshes) { mesh.userData.batchedPart = true; mesh.parent?.remove(mesh); }
    for (const batch of batches) model.add(batch);
    model.userData.batched = true;
    return model;
  }

  /* Recalage par pièce, limité aux membres et à la tête : chaque pièce qui
   * dépasse la peau de sa région est ramenée dans l'enveloppe cutanée par une
   * transformation propre (échelle uniforme + translation), appliquée à
   * l'instance du lot. On ne touche jamais au torse, à l'abdomen ni au bassin
   * pour ne pas déplacer les organes. */
  const LIMB_REGIONS = new Set(['head', 'neck', 'arms', 'hands', 'thighs', 'legs', 'feet']);
  const alignPartsToSkin = (model, reference = model) => {
    const batches = [];
    model.traverse((o) => { if (o.isBatchedMesh) batches.push(o); });
    const skinBatches = [];
    reference.traverse((o) => { if (o.isBatchedMesh && o.userData.batchLayer === 'skin') skinBatches.push(o); });
    if (!skinBatches.length) return;
    const boxes = new Map();
    const regionOf = (p) => {
      for (const r of REGIONS) if (r.test(p.x, p.y, p.z)) return r.key;
      return 'torso';
    };
    const point = new THREE.Vector3();
    for (const sb of skinBatches) for (const part of sb.userData.parts) {
      const a = part.geometry.getAttribute('position').array;
      for (let i = 0; i < a.length; i += 3) {
        point.set(a[i], a[i + 1], a[i + 2]);
        const key = regionOf(point);
        if (!boxes.has(key)) boxes.set(key, new THREE.Box3(point.clone(), point.clone()));
        else boxes.get(key).expandByPoint(point);
      }
    }
    const matrix = new THREE.Matrix4();
    for (const batch of batches) {
      const layer = batch.userData.batchLayer;
      if (layer === 'skin' || layer === 'cosmetic') continue;
      let touched = false;
      batch.userData.parts.forEach((part, i) => {
        if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
        const b = part.geometry.boundingBox;
        const center = b.getCenter(new THREE.Vector3());
        const region = regionOf(center);
        if (!LIMB_REGIONS.has(region)) return;
        const sb = boxes.get(region);
        if (!sb) return;
        const bs = b.getSize(new THREE.Vector3());
        const ss = sb.getSize(new THREE.Vector3());
        let beyond = 0;
        for (const k of ['x', 'y', 'z']) {
          beyond = Math.max(beyond, sb.min[k] - b.min[k], b.max[k] - sb.max[k]);
        }
        if (beyond <= 0.002) return;
        let s = 1;
        for (const k of ['x', 'y', 'z']) {
          if (bs[k] > 1e-6) s = Math.min(s, (ss[k] - 0.012) / bs[k]);
        }
        s = Math.max(0.5, Math.min(1, s)) * 0.985;
        const t = sb.getCenter(new THREE.Vector3()).sub(center);
        if (t.length() > 0.03) t.setLength(0.03);
        matrix.makeScale(s, s, s);
        matrix.setPosition((1 - s) * center.x + t.x, (1 - s) * center.y + t.y, (1 - s) * center.z + t.z);
        batch.setMatrixAt(i, matrix);
        touched = true;
      });
      if (touched) {
        if (batch._matricesTexture) batch._matricesTexture.needsUpdate = true;
        batch.computeBoundingBox();
        batch.computeBoundingSphere();
      }
    }
  };

  const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const centerOf = (bounds) => new THREE.Vector3(
    (bounds[0][0] + bounds[1][0]) / 2,
    (bounds[0][1] + bounds[1][1]) / 2,
    (bounds[0][2] + bounds[1][2]) / 2);
  const femaleCenter = () => null;
  const maleCenter = (pattern, side, exact) => {
    let found = null;
    maleModel.updateMatrixWorld(true);
    const wanted = normName(exact || pattern + (side || ''));
    maleModel.traverse((o) => {
      if (found || !o.isMesh) return;
      const n = normName(o.name);
      const ok = exact ? n === wanted : n.includes(normName(pattern)) && (!side || n.endsWith(normName(side)));
      if (!ok) return;
      found = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).sub(maleModel.position);
    });
    return found;
  };
  const buildLandmarks = () => {
    const pairs = [];
    const add = (male, female) => {
      if (male && female) pairs.push([male, female]);
    };
    add(maleCenter('sclera', 'r001'), femaleCenter('VH_F_sclera_R'));
    add(maleCenter('sclera', 'l001'), femaleCenter('VH_F_sclera_L'));
    add(maleCenter('mandible'), femaleCenter('G_FJ3289'));
    add(maleCenter('frontalbone'), femaleCenter('G_FJ3200'));
    add(maleCenter('bodyofsternum'), femaleCenter('G_FJ3178'));
    add(maleCenter('humerus', 'r001'), femaleCenter('G_FJ3368'));
    add(maleCenter('humerus', 'l001'), femaleCenter('G_FJ3262'));
    add(maleCenter('radius', 'r001'), femaleCenter('G_FJ3349'));
    add(maleCenter('radius', 'l001'), femaleCenter('G_FJ3277'));
    add(maleCenter(null, null, 'femurr001'), femaleCenter('VH_F_femur_R'));
    add(maleCenter(null, null, 'femurl001'), femaleCenter('VH_F_femur_L'));
    add(maleCenter(null, null, 'tibiar001'), femaleCenter('VH_F_tibia_R'));
    add(maleCenter(null, null, 'tibial001'), femaleCenter('VH_F_tibia_L'));
    add(maleCenter('sacrum'), femaleCenter('VH_F_sacrum'));
    return pairs;
  };
  const makeWarp = (pairs) => (p) => {
    if (!pairs.length) return p.clone();
    let sx = 0, sy = 0, sz = 0, sw = 0;
    for (const [male, female] of pairs) {
      const d2 = p.distanceToSquared(male);
      const w = 1 / (d2 * d2 + 1e-5);
      sx += (female.x - male.x) * w;
      sy += (female.y - male.y) * w;
      sz += (female.z - male.z) * w;
      sw += w;
    }
    return new THREE.Vector3(p.x + sx / sw, p.y + sy / sw, p.z + sz / sw);
  };
  const solveLinear = (matrix, rhs) => {
    const n = rhs.length;
    const a = matrix.map((row, i) => [...row, rhs[i]]);
    for (let i = 0; i < n; i++) {
      let pivot = i;
      for (let r = i + 1; r < n; r++) {
        if (Math.abs(a[r][i]) > Math.abs(a[pivot][i])) pivot = r;
      }
      [a[i], a[pivot]] = [a[pivot], a[i]];
      const d = a[i][i];
      if (!Number.isFinite(d) || Math.abs(d) < 1e-14) return null;
      for (let k = i; k <= n; k++) a[i][k] /= d;
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = a[r][i];
        for (let k = i; k <= n; k++) a[r][k] -= f * a[i][k];
      }
    }
    return a.map((row) => row[n]);
  };
  const fitAffine = (pairs) => {
    if (pairs.length < 4) return null;
    const ata = Array.from({ length: 12 }, () => Array(12).fill(0));
    const atb = Array(12).fill(0);
    for (const [from, to] of pairs) {
      const v = [from.x, from.y, from.z, 1];
      const t = [to.x, to.y, to.z];
      for (let c = 0; c < 3; c++) {
        for (let j = 0; j < 4; j++) {
          atb[c * 4 + j] += v[j] * t[c];
          for (let k = 0; k < 4; k++) ata[c * 4 + j][c * 4 + k] += v[j] * v[k];
        }
      }
    }
    const m = solveLinear(ata, atb);
    if (!m || m.some((v) => !Number.isFinite(v))) return null;
    const apply = (p) => new THREE.Vector3(
      m[0] * p.x + m[1] * p.y + m[2] * p.z + m[3],
      m[4] * p.x + m[5] * p.y + m[6] * p.z + m[7],
      m[8] * p.x + m[9] * p.y + m[10] * p.z + m[11]);
    const det = m[0] * (m[5] * m[10] - m[6] * m[9])
      - m[1] * (m[4] * m[10] - m[6] * m[8])
      + m[2] * (m[4] * m[9] - m[5] * m[8]);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-8) return null;
    let maxResidualMm = 0;
    for (const [from, to] of pairs) {
      maxResidualMm = Math.max(maxResidualMm, apply(from).distanceTo(to) * 1000);
    }
    return { apply, maxResidualMm, det };
  };
  const fitTps = (pairs) => {
    const n = pairs.length;
    if (n < 4) return null;
    const size = n + 4;
    const m = Array.from({ length: size }, () => Array(size).fill(0));
    for (let i = 0; i < n; i++) {
      const pi = pairs[i][0];
      const hom = [1, pi.x, pi.y, pi.z];
      for (let j = 0; j < n; j++) {
        const pj = pairs[j][0];
        const r = Math.hypot(pi.x - pj.x, pi.y - pj.y, pi.z - pj.z);
        m[i][j] = i === j ? 1e-8 : r;
      }
      for (let k = 0; k < 4; k++) {
        m[i][n + k] = hom[k];
        m[n + k][i] = hom[k];
      }
    }
    const solutions = [0, 1, 2].map((c) => {
      const rhs = Array(size).fill(0);
      for (let i = 0; i < n; i++) rhs[i] = pairs[i][1].getComponent(c);
      return solveLinear(m, rhs);
    });
    if (solutions.some((s) => !s || s.some((v) => !Number.isFinite(v)))) return null;
    const apply = (p) => {
      const out = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const s = solutions[c];
        let v = s[n] + s[n + 1] * p.x + s[n + 2] * p.y + s[n + 3] * p.z;
        for (let i = 0; i < n; i++) {
          const pi = pairs[i][0];
          v += s[i] * Math.hypot(p.x - pi.x, p.y - pi.y, p.z - pi.z);
        }
        out[c] = v;
      }
      return new THREE.Vector3(out[0], out[1], out[2]);
    };
    let maxResidualMm = 0;
    for (const [from, to] of pairs) maxResidualMm = Math.max(maxResidualMm, apply(from).distanceTo(to) * 1000);
    return { apply, maxResidualMm };
  };
  const extremePoints = (geometry) => {
    const pos = geometry.getAttribute('position');
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    const minIdx = [0, 0, 0], maxIdx = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      for (let a = 0; a < 3; a++) {
        const v = pos.getComponent(i, a);
        if (v < mn[a]) { mn[a] = v; minIdx[a] = i; }
        if (v > mx[a]) { mx[a] = v; maxIdx[a] = i; }
      }
    }
    const at = (i) => new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
    return [at(minIdx[0]), at(maxIdx[0]), at(minIdx[1]), at(maxIdx[1]), at(minIdx[2]), at(maxIdx[2])];
  };
  const femalePartPoints = (partId) => {
    let mesh = null;
    null?.traverse((o) => {
      if (!mesh && o.isMesh && o.userData.selectionId === partId) mesh = o;
    });
    if (!mesh) return null;
    const pos = mesh.geometry.getAttribute('position');
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.count; i++) {
      for (let a = 0; a < 3; a++) {
        const v = pos.getComponent(i, a);
        mn[a] = Math.min(mn[a], v); mx[a] = Math.max(mx[a], v);
      }
    }
    const nearest = (target, axis) => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const d = Math.abs(pos.getComponent(i, axis) - target);
        if (d < bd) { bd = d; best = i; }
      }
      return new THREE.Vector3(pos.getX(best), pos.getY(best), pos.getZ(best));
    };
    return [nearest(mn[0], 0), nearest(mx[0], 0),
      nearest(mn[1], 1), nearest(mx[1], 1),
      nearest(mn[2], 2), nearest(mx[2], 2)];
  };
  const HEAD_PAIRS = [
    ['sclera', 'r001', null, 'VH_F_sclera_R'],
    ['sclera', 'l001', null, 'VH_F_sclera_L'],
    ['mandible', null, null, 'G_FJ3289'],
    ['frontalbone', null, null, 'G_FJ3200'],
    [null, null, 'maxillar001', 'G_FJ3375'],
    [null, null, 'maxillal001', 'G_FJ3269'],
    [null, null, 'zygomaticboner001', 'G_FJ3392'],
    [null, null, 'zygomaticbonel001', 'G_FJ3287'],
    [null, null, 'temporalboner001', 'G_FJ3386'],
    [null, null, 'temporalbonel001', 'G_FJ3281'],
    ['occipitalbone', null, null, 'G_FJ3309'],
    [null, null, 'nasalboner001', 'G_FJ3378'],
    [null, null, 'nasalbonel001', 'G_FJ3272'],
  ];
  const headAffine = () => {
    const pairs = [];
    for (const [pattern, side, exact, femaleId] of HEAD_PAIRS) {
      const male = maleCenter(pattern, side, exact);
      const female = femaleCenter(femaleId);
      if (male && female) pairs.push([male, female]);
    }
    const tps = fitTps(pairs);
    const affine = fitAffine(pairs);
    return tps && tps.maxResidualMm <= 0.1 ? tps : affine;
  };
  const headPartFor = (name) => {
    const n = norm(name);
    const left = n.endsWith('l001');
    if (/frontalis|corrugator|procerus/.test(n)) return 'G_FJ3200';
    if (/orbicularisoculi/.test(n)) return left ? 'VH_F_sclera_L' : 'VH_F_sclera_R';
    if (/orbicularisoris|risorius|levatorlabii|depressorlabii|depressoranguli|mentalis|zygomaticus/.test(n)) {
      return left ? 'G_FJ3269' : 'G_FJ3375';
    }
    if (/masseter|temporalis/.test(n)) return left ? 'G_FJ3281' : 'G_FJ3386';
    return 'G_FJ3200';
  };
  const cleanName = (name) => {
    const raw = String(name || '');
    const side = raw.match(/[._]?([rl])\d+$/i)?.[1]?.toLowerCase();
    const base = raw.replace(/[._]?[rl]?\d+$/i, '').replace(/_/g, ' ').trim();
    return side ? `${base} — ${side === 'l' ? 'gauche' : 'droite'}` : base;
  };
  const supplementEntry = (name, kind) => ({
    name: cleanName(name),
    description: `${cleanName(name)} — ${kind} de la référence masculine (Z-Anatomy), recalé sur la morphologie féminine. Ce n'est pas une donnée issue de la femme scanée.`,
    source: 'Z-Anatomy via 3D Human Body Anatomy (SeemaBansal1)',
    license: 'CC BY-SA 4.0',
    origin: 'référence masculine adaptée',
  });

  async function buildMaleGenitalia() {
    const at = await (await fetch(versioned(MALE_GENITALIA.dir + MALE_GENITALIA.manifest))).json();
    const buffer = await chunkFetch({ url: MALE_GENITALIA.dir + MALE_GENITALIA.chunk.replace('.gz', ''),
      gzip: MALE_GENITALIA.dir + MALE_GENITALIA.chunk });
    const g = new THREE.Group();
    for (const p of at.parts) {
      assertRange(p, buffer, p.id);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(
        new Float32Array(buffer, p.positions, p.vertexCount * 3), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(
        new Float32Array(buffer, p.normals, p.vertexCount * 3), 3));
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array(buffer, p.indices, p.indexCount), 1));
      validateGeometry(geo, p.id);
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mats.get('organs'));
      m.name = p.id;
      mark(m, 'reproductive', MALE.id, p.id, 'organs');
      /* Organes génitaux externes : la peau (et son couvreur) les recouvre.
       * Sans cela ils traversaient la surface cutanée au bassin. */
      m.userData.hideWithSkin = true;
      m.userData.selectionLabel = p.name;
      m.userData.selectionSource = MALE.id;
      m.userData.selectionEntry = descriptions[MALE.id]?.[p.id] || {
        name: p.name,
        description: `${p.name} — organe du système reproducteur masculin (BodyParts3D, CC BY 4.0).`,
        source: 'BodyParts3D', license: 'CC BY 4.0', origin: 'référence masculine',
      };
      g.add(m);
    }
    g.userData.count = at.parts.length;
    return g;
  }

  const modelCache = new Map();
  const loading = new Map();
  const descriptionSources = new Set();
  const applyEntries = (model) => {
    if (!model) return;
    const source = model.userData?.source || MALE.id;
    const attach = (userData, fallbackName) => {
      if (!userData || userData.origin) return;
      const raw = userData.selectionId || fallbackName;
      const entry = descriptions[source]?.[raw] || descAlias[source]?.[alpha(raw)];
      if (entry) userData.selectionEntry = entry;
    };
    model.traverse((o) => {
      if (o.isBatchedMesh) {
        for (const part of o.userData.parts || []) attach(part.userData, part.name);
        return;
      }
      if (!o.isMesh) return;
      attach(o.userData, o.name);
    });
  };
  async function loadDescriptions() {
    for (const source of ['seema']) {
      if (descriptionSources.has(source)) continue;
      /* Le JSON pèse 2,35 Mo ; la variante gzip (~0,4 Mo) est servie en
       * priorité quand le navigateur sait décompresser. */
      let data = null;
      if (typeof DecompressionStream === 'function') {
        try {
          const gz = await fetch(versioned(`./docs/models/selection-descriptions-${source}.json.gz`));
          if (gz.ok) {
            const buf = await new Response(
              gz.body.pipeThrough(new DecompressionStream('gzip'))).text();
            data = JSON.parse(buf);
          }
        } catch { data = null; }   // serveur qui décompresse déjà : repli sur le JSON
      }
      if (!data) {
        const response = await fetch(versioned(`./docs/models/selection-descriptions-${source}.json`));
        if (!response.ok) continue;
        data = await response.json();
      }
      descriptions[source] = data.descriptions?.[source] || {};
      descAlias[source] = {};
      for (const [key, value] of Object.entries(descriptions[source])) {
        descAlias[source][alpha(key)] = value;
      }
      descriptionSources.add(source);
    }
    for (const model of modelCache.values()) applyEntries(model);
  }
  /* Frontière de navigation : la cible ne peut pas sortir d'une boîte trois
   * fois plus grande que le corps, donc on ne perd jamais le modèle de vue. */
  const navBox = new THREE.Box3();
  const clampTarget = (v) => { if (!navBox.isEmpty()) navBox.clampPoint(v, v); return v; };
  const setNavBoundary = (model) => {
    const b = new THREE.Box3().setFromObject(model);
    if (b.isEmpty()) return;
    const size = b.getSize(new THREE.Vector3()).multiplyScalar(3);
    navBox.setFromCenterAndSize(b.getCenter(new THREE.Vector3()), size);
    cc.setBoundary(navBox);
  };

  /* Fabrique un modèle masculin complet (peau, muscles, squelette, organes,
   * vaisseaux, nerfs + génitalité et patch cutané), déjà groupé en lots. */
  async function createMaleModel(cfg, { defer = true } = {}) {
    const model = await buildGlbSet(cfg, { defer });
    model.userData.source = MALE.id;
    if (defer) {
      model.userData.onDeferred = () => {
        batchModel(model); applyEntries(model);
        setNavBoundary(model);
        /* Indispensable : les lots créés par le chargement différé naissent
         * visibles. Sans ce apply(), organes, vaisseaux et nerfs s'affichent
         * même quand leurs cases sont décochées — d'où l'artère carotide rouge
         * visible au coin de l'œil en mode peau seule. */
        apply();
        need = true; wake();
      };
    }
    const genitalia = await buildMaleGenitalia();
    for (const child of [...genitalia.children]) model.add(child);
    model.position.x = 0;
    batchModel(model);
    setNavBoundary(model);
    applyEntries(model);
    return model;
  }

  let quality = lowPower ? 'standard' : 'max';
  let upgrading = false;
  const setQuality = (state) => {
    const status = document.getElementById('quality-status');
    const button = document.getElementById('quality-retry');
    quality = state === 'max' ? 'max' : 'standard';
    if (!status || !button) return;
    const labels = {
      standard: 'Qualité standard (LOD1)',
      upgrading: 'Passage en qualité maximale…',
      max: 'Qualité maximale (LOD0)',
      fallback: 'Qualité standard — amélioration indisponible',
    };
    status.textContent = labels[state] || labels.standard;
    status.dataset.state = state;
    button.hidden = state === 'max' || state === 'upgrading';
    button.textContent = state === 'fallback' ? 'Réessayer' : 'Qualité maximale';
  };

  /* Montée en LOD0 : le modèle complet est construit hors scène, puis échangé
   * d'un seul geste. Un échec laisse le LOD1 intact, sans état partiel. */
  async function upgradeToMax() {
    if (upgrading || quality === 'max') return;
    const previous = modelCache.get('male');
    upgrading = true;
    setQuality('upgrading');
    try {
      const fresh = await createMaleModel(MALE, { defer: false });
      fresh.visible = true;
      bodies.add(fresh);
      bodies.remove(previous);
      modelCache.set('male', fresh);
      maleModel = fresh;
      previous.traverse((o) => { if (o.isBatchedMesh && o !== fresh) o.dispose?.(); });
      applyEntries(fresh);
      setQuality('max');
      apply(); fitView(); need = true; wake();
    } catch (error) {
      console.warn('LOD0 indisponible, repli sur LOD1 :', error?.message || error);
      setQuality('fallback');
    } finally {
      upgrading = false;
    }
  }

  async function loadModel() {
    if (modelCache.has('male')) return modelCache.get('male');
    if (loading.has('male')) return loading.get('male');
    const task = (async () => {
      /* Chargement progressif dans les deux cas : seules les trois couches
       * prioritaires (peau, muscles, squelette) bloquent le premier rendu.
       * defer:false est réservé à la montée en qualité, qui doit être atomique. */
      const cfg = lowPower ? MALE_LOD : MALE;
      const model = await createMaleModel(cfg, { defer: true });
      model.visible = true;
      bodies.add(model);
      modelCache.set('male', model);
      setQuality(quality);
      return model;
    })();
    loading.set('male', task);
    return task;
  }
  const ensureApi = () => {
    if (window.__corps) return;
    window.__corps = {
      THREE, scene, camera, controls, renderer, outlineGroup, mats, fitView, resetView, focusPoint,
      setLookAt: (px, py, pz, tx, ty, tz) => {
        setLook(new THREE.Vector3(px, py, pz), new THREE.Vector3(tx, ty, tz));
        need = true;
      },
      observe, cycleRegion, regionBox, regions: REGIONS,
      stepTween: (ms) => { if (!tween) return false; const moved = applyTween(tween ? tween.t0 + ms : performance.now()); need = true; return moved; },
      renderNow: () => { renderer.render(scene, camera); },
      bodyBox, zoomBy, orbitBy, panBy, presetView, select, clearSelection, setPreset, apply,
      setPivotBody, bodyCenter,
      get maleModel() { return modelCache.get('male') || null; },
      get pivotBody() { return pivotBody; }, get activeSex() { return activeSex; },
      get prefetched() { return [...modelCache.keys()]; },
      loaders: { GLTFLoader, DRACOLoader }, get xray() { return xray; },
    };
  };
  async function activate(fit = true) {
    const myToken = ++token;
    await loadDescriptions();
    await loadModel();
    if (myToken !== token) return;
    activeSex = 'male';
    maleModel = modelCache.get('male') || null;
    ensureApi();
    refreshSourceNote();
    clearSelection();
    updateLayerAvailability();
    apply(); resize();
    if (fit) fitView();
    else { pivotBody = 'male'; updatePivotIndicator(); }
    need = true; wake();
  }
  /* Camera-controls tourne dès le premier pixel : on désactive l'action du
   * bouton gauche pendant un tap, puis on simule le pointerdown une fois le
   * seuil dépassé, avec le vrai pointerId pour que le pointerup corresponde. */
  let dragArmed = false;
  /* Capture sur window : camera-controls a enregistré ses handlers avant nous
   * et, au niveau cible, l'ordre d'enregistrement décide. isTrusted évite de
   * recapturer l'événement pointerdown que l'on simule soi-même. */
  window.addEventListener('pointerdown', (e) => {
    if (!e.isTrusted || e.pointerType !== 'mouse') return;
    if (!renderer.domElement.contains(e.target)) return;
    dragArmed = false;
    cc.mouseButtons.left = CameraControls.ACTION.NONE;
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!down || dragArmed || e.pointerType !== 'mouse') return;
    if (e.pointerId !== down.id) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 6) return;
    dragArmed = true;
    applyPanModifier(e);
    renderer.domElement.dispatchEvent(new PointerEvent('pointerdown', {
      pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY,
      button: 0, buttons: 1, bubbles: true, isPrimary: true,
    }));
  });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') return;
    applyPanModifier(e);
  });

  function pick(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(activeBodies(), true);
    const visible = (o) => {
      let cur = o;
      while (cur) { if (!cur.visible) return false; cur = cur.parent; }
      return true;
    };
    const hit = hits.find((h) => visible(h.object));
    if (!hit) return null;
    if (hit.object.isBatchedMesh) {
      const part = hit.object.userData.parts?.[hit.batchId];
      if (!part) return null;
      return {
        isMesh: true,
        name: part.name,
        geometry: part.geometry,
        matrixWorld: hit.object.matrixWorld,
        material: hit.object.material,
        userData: part.userData,
      };
    }
    return hit.object;
  }
  const pointFromClient = (x, y) => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1,
      -((y - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera);
    const visible = (o) => {
      let cur = o;
      while (cur) { if (!cur.visible) return false; cur = cur.parent; }
      return true;
    };
    const hit = ray.intersectObjects(activeBodies(), true).find((h) => visible(h.object));
    return hit ? hit.point : null;
  };
  const zoomAtPoint = (x, y, factor) => {
    const p = pointFromClient(x, y) || ccTarget();
    const offset = camera.position.clone().sub(ccTarget());
    setLook(p.clone().add(offset), p);
    setZoom(camera.zoom * factor);
    pivotBody = activeSex; updatePivotIndicator();
    cc.update(1 / 60); need = true;
  };
  let down = null;
  let lastTap = { t: 0, x: 0, y: 0 };
  let popupTimer = 0;
  window.addEventListener('wheel', (e) => {
    if (!e.isTrusted || !e.shiftKey || !e.deltaY) return;
    if (!renderer.domElement.contains(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    panBy((e.deltaY > 0 ? -1 : 1) * panStep() * 1.5, 0);
  }, { capture: true, passive: false });

  renderer.domElement.addEventListener('pointerdown', (e) => {
    tween = null;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return;
    const now = Date.now();
    if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
      lastTap = { t: 0, x: 0, y: 0 };
      clearTimeout(popupTimer);
      clearSelection();
      const hit = pointFromClient(e.clientX, e.clientY);
      const key = hit ? regionAt(hit) : null;
      if (key) observe(key);
      else zoomAtPoint(e.clientX, e.clientY, 2.5);
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    const mesh = pick(e.clientX, e.clientY);
    if (mesh) popupTimer = setTimeout(() => select(mesh, e.clientX, e.clientY), 220);
    else { clearTimeout(popupTimer); clearSelection(); }
  });
  document.getElementById('selection-close').addEventListener('click', clearSelection);
  document.getElementById('pivot-indicator').addEventListener('click', resetView);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { clearSelection(); return; }
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement?.tagName)) return;
    switch (e.key) {
      case 'f': case 'F': fitView(); break;
      case 'r': case 'R': resetView(); break;
      case '+': case '=': zoomBy(1.5); break;
      case '-': case '_': zoomBy(1 / 1.5); break;
      case 'ArrowLeft': panBy(-panStep(), 0); break;
      case 'ArrowRight': panBy(panStep(), 0); break;
      case 'ArrowUp': panBy(0, panStep()); break;
      case 'ArrowDown': panBy(0, -panStep()); break;
      case '?': {
        const d = document.getElementById('shortcuts-help');
        const btn = document.querySelector('[data-panel="reglages"]');
        if (d && btn) { btn.click(); d.open = !d.open; }
        break;
      }
      case '[': cycleRegion(-1); break;
      case ']': cycleRegion(1); break;
      case 'a': case 'A': orbitBy(-0.15, 0); break;
      case 'd': case 'D': orbitBy(0.15, 0); break;
      case 'w': case 'W': orbitBy(0, -0.15); break;
      case 's': case 'S': orbitBy(0, 0.15); break;
      default:
        if (/^[1-6]$/.test(e.key)) presetView(Number(e.key));
        else return;
    }
    e.preventDefault();
  });
  for (const b of boxes) b.addEventListener('change', () => {
    railSaved = null;   // un réglage manuel annule l'isolement mémorisé
    sync(); writeUrl(); apply(); railSync();
  });
  master.addEventListener('change', () => {
    for (const b of boxes) {
      if (LAYERS.includes(b.dataset.layer)) b.checked = master.checked;
    }
    master.indeterminate = false; writeUrl(); apply();
  });
  const presets = {
    skin: ['skin', 'cosmetic'],
    muscles: ['muscles'],
    skeleton: ['skeleton'],
    organs: ['organs'],
    xray: LAYERS,
  };
  const setPreset = (kind) => {
    const want = new Set(presets[kind] || []);
    for (const b of boxes) b.checked = want.has(b.dataset.layer);
    setXray(kind === 'xray');
    sync(); writeUrl(); apply(); railSync();
  };
  for (const [kind, id] of Object.entries({
    skin: 'cp-preset-skin', muscles: 'cp-preset-muscles',
    skeleton: 'cp-preset-skeleton', organs: 'cp-preset-organs', xray: 'cp-preset-xray',
  })) {
    document.getElementById(id).addEventListener('click', () => {
      setPreset(kind);
      /* Le preset « Organes » charge les organes détaillés : c'est ce qu'on
       * veut voir à ce moment-là, sans avoir à trouver le bouton Réglages. */
      if (kind === 'organs') { detailAuto = true; if (detailActif) cadrerOrganes(); else activerDetails(); }
    });
  }
  document.getElementById('quality-retry')?.addEventListener('click', () => upgradeToMax());
  /* ---- Organes détaillés (2026-11-29) ----
   * Sept organes publiés disposent d'un maillage détaillé découpé selon NOS
   * noms de structures. Ils ne remplacent pas les coques : on masque les
   * instances de même nom dans les lots et on affiche les pièces détaillées,
   * dont le userData de sélection est recopié depuis la coque. Chargement à la
   * demande, un organe à la fois, jamais dans le premier rendu. */
  const DETAIL_BASE = './docs/models/organes-detailles/';
  const detailChargeur = new GLTFLoader();
  detailChargeur.setDRACOLoader(draco);
  let detailGroup = null;
  let detailActif = false;
  let detailEnCours = false;
  /* false = l'utilisateur a désactivé les organes détaillés à la main : on ne
   * les réactive pas tout seul au prochain apply(). */
  let detailAuto = true;
  const detailCache = new Map();
  const detailMasques = new Map();
  /* Représentation retenue par pièce et structures osseuses à ne pas montrer
   * en vue organes : toutes deux viennent du manifeste publié. */
  const representationParPiece = new Map();
  let horsOrganesSet = new Set();
  let detailPedicule = null;
  const setDetailStatut = (texte, etat) => {
    const el = document.getElementById('detail-status');
    if (!el) return;
    el.textContent = texte;
    if (etat) el.dataset.state = etat; else delete el.dataset.state;
  };
  /* three assainit les noms au chargement (« Kidney.l » → « Kidneyl »,
   * « Frontal region.001 » → « Frontal_region001 ») : la correspondance entre
   * pièces détaillées et coques se fait sur une forme canonique. */
  const cleNom = (nom) => String(nom || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
  const metaParNom = () => {
    const map = new Map();
    for (const corps of activeBodies()) {
      corps.traverse((o) => {
        if (!o.isBatchedMesh) return;
        const parts = o.userData.parts || {};
        for (const id of Object.keys(parts)) {
          const part = parts[id];
          const cle = cleNom(part?.name);
          if (cle && !map.has(cle)) map.set(cle, part.userData);
        }
      });
    }
    return map;
  };
  function chargerOrgane(organe) {
    if (detailCache.has(organe)) return Promise.resolve(detailCache.get(organe));
    return new Promise((resolve, reject) => {
      detailChargeur.load(DETAIL_BASE + organe + '.glb', (gltf) => {
        const metas = metaParNom();
        const groupe = new THREE.Group();
        groupe.name = 'detail-' + organe;
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const meta = metas.get(cleNom(o.name));
          if (meta) {
            o.userData.selectionId = meta.selectionId;
            o.userData.selectionSource = meta.selectionSource;
            o.userData.selectionLabel = meta.selectionLabel;
            o.userData.selectionEntry = meta.selectionEntry;
          }
          o.userData.layer = 'organs';
          o.userData.organeDetaille = organe;
          if (representationParPiece.get(organe + '|' + cleNom(o.name)) === 'original') o.userData.representation = 'original';
          o.renderOrder = RENDER_ORDER.organs ?? 1;
          if (o.material) { o.material.metalness = 0; o.material.roughness = 0.62; o.material.side = THREE.DoubleSide; }
        });
        groupe.add(gltf.scene);
        detailCache.set(organe, groupe);
        resolve(groupe);
      }, undefined, reject);
    });
  }
  function masquerCoques(noms) {
    for (const corps of activeBodies()) {
      corps.traverse((o) => {
        if (!o.isBatchedMesh) return;
        const parts = o.userData.parts || {};
        for (const id of Object.keys(parts)) {
          const part = parts[id];
          if (!part?.name || !noms.has(cleNom(part.name))) continue;
          const liste = detailMasques.get(o) || [];
          liste.push(Number(id));
          detailMasques.set(o, liste);
          o.setVisibleAt(Number(id), false);
        }
      });
    }
  }
  /* Famille anatomique : cerveau, cervelet, trachée d'origine portent des
   * noms différents des pièces détaillées, donc l'appariement par nom exact
   * les laissait visibles (organe en double). On masque la famille déclarée
   * par le manifeste, uniquement dans la couche des organes. */
  function masquerFamille(canons) {
    if (!canons || !canons.size) return 0;
    let n = 0;
    for (const corps of activeBodies()) {
      corps.traverse((o) => {
        if (!o.isBatchedMesh || o.userData.batchLayer !== 'organs') return;
        const parts = o.userData.parts || {};
        for (const id of Object.keys(parts)) {
          const part = parts[id];
          if (!part?.name || !canons.has(cleNom(part.name))) continue;
          const liste = detailMasques.get(o) || [];
          if (liste.includes(Number(id))) continue;
          liste.push(Number(id));
          detailMasques.set(o, liste);
          o.setVisibleAt(Number(id), false);
          n++;
        }
      });
    }
    return n;
  }
  function restaurerCoques() {
    for (const [batch, ids] of detailMasques) for (const id of ids) batch.setVisibleAt(id, true);
    detailMasques.clear();
  }
  async function activerDetails() {
    if (detailActif || detailEnCours) return;
    detailEnCours = true;
    detailActif = true;
    const bouton = document.getElementById('detail-toggle');
    if (bouton) bouton.setAttribute('aria-pressed', 'true');
    try {
      const manifeste = await (await fetch(DETAIL_BASE + 'manifest.json')).json();
      for (const entree of manifeste.organes) {
        for (const nom of entree.noms || []) organeParNom.set(cleNom(nom), entree.organe);
        for (const nom of entree.famille || []) organeParNom.set(cleNom(nom), entree.organe);
        for (const piece of entree.piecesDetail || []) {
          representationParPiece.set(entree.organe + '|' + cleNom(piece.nom), piece.representation);
        }
        for (const nom of entree.horsOrganes || []) horsOrganesSet.add(nom);
      }
      if (!detailGroup) detailGroup = new THREE.Group();
      detailGroup.name = 'organes-detailles';
      const modele = modelCache.get('male');
      if (modele && detailGroup.parent !== modele) modele.add(detailGroup);
      let octets = 0;
      for (const entree of manifeste.organes) {
        setDetailStatut('Chargement ' + entree.organe + '…', 'chargement');
        const groupe = await chargerOrgane(entree.organe);
        if (!groupe.parent) detailGroup.add(groupe);
        masquerCoques(new Set(entree.noms.map(cleNom)));
        masquerFamille(new Set((entree.famille || []).map(cleNom)));
        octets += entree.octets;
        setDetailStatut(entree.organe + ' chargé (' + Math.round(octets / 1024) + ' Ko)', 'chargement');
        need = true; wake();
      }
      /* Pédicule cardiaque : gros vaisseaux d'origine, affichés uniquement en
       * isolement du cœur pour ne pas laisser l'aorte en manchons coupés. */
      if (manifeste.pedicule && !detailPedicule) {
        try {
          const gltf = await detailChargeur.loadAsync('./docs/models/' + manifeste.pedicule.fichier);
          detailPedicule = new THREE.Group();
          detailPedicule.name = 'detail-pedicule-coeur';
          gltf.scene.traverse((o) => {
            if (!o.isMesh) return;
            o.userData.layer = 'organs';
            o.userData.organeDetaille = 'coeur';
            o.userData.pedicule = true;
            o.renderOrder = RENDER_ORDER.organs ?? 1;
            /* Les vaisseaux d'origine n'ont pas de matériau (couleur portée par
             * les sommets, perdue à l'extraction) : on distingue artères et
             * veines pour ne pas afficher un cylindre blanc. */
            const veine = /vein|vena cava/i.test(o.name || '');
            o.material = new THREE.MeshStandardMaterial({
              color: veine ? 0x4a6fa5 : 0xb2453f,
              metalness: 0, roughness: 0.62, side: THREE.DoubleSide,
            });
          });
          detailPedicule.add(gltf.scene);
          detailGroup.add(detailPedicule);
        } catch (erreur) {
          detailPedicule = null;
          console.warn('Pédicule cardiaque indisponible :', erreur?.message || erreur);
        }
      }
      /* Preuve de texture : un GLB peut se charger sans que three applique
       * sa carte (extension webp refusée, matériau écrasé). On le dit. */
      let pieces = 0, texturees = 0;
      detailGroup.traverse((o) => { if (!o.isMesh) return; pieces++; if (o.material?.map?.image) texturees++; });
      if (pieces && texturees === 0) console.warn('[organes] aucune carte de couleur appliquée sur', pieces, 'pièces');
      const note = pieces ? ' · textures ' + texturees + '/' + pieces : '';
      setDetailStatut(manifeste.organes.length + ' organes détaillés · ' + (manifeste.totalKo / 1024).toFixed(1) + ' Mo' + note, 'actif');
      /* Les visibilités (représentation retenue, os hors organes, pédicule)
       * ne s'appliquent qu'au prochain apply : on le force ici, sinon coques
       * d'origine et pièces détaillées se superposent au premier affichage. */
      apply();
      if (window.__corps) window.__corps.details = {
        actif: true, organes: manifeste.organes.map((o) => o.organe),
        pedicule: !!manifeste.pedicule, originaux: manifeste.organes.reduce((a, o) => a + (o.originaux?.length || 0), 0),
      };
      cadrerOrganes();
    } catch (error) {
      detailActif = false;
      if (bouton) bouton.setAttribute('aria-pressed', 'false');
      setDetailStatut('Indisponible : ' + (error?.message || 'erreur de chargement'), 'erreur');
      console.warn('Organes détaillés indisponibles :', error?.message || error);
    } finally {
      detailEnCours = false;
      need = true; wake();
    }
  }
  /* Cadre la vue sur les organes : sans cela ils restent petits au centre du
   * corps et l'utilisateur croit qu'ils n'ont pas changé. */
  function cadrerBoite(boite) {
    if (!boite || boite.isEmpty()) return;
    const centre = boite.getCenter(new THREE.Vector3());
    const taille = boite.getSize(new THREE.Vector3());
    const offset = camera.position.clone().sub(ccTarget());
    const dir = offset.lengthSq() > 1e-6 ? offset.normalize() : new THREE.Vector3(0, 0, 1);
    const distance = Math.max(0.9, taille.length() * 1.15);
    setLook(centre.clone().add(dir.clone().multiplyScalar(distance)), centre);
    setZoom(fitZoomFor(boite));
    pivotBody = 'item'; updatePivotIndicator();
    need = true; wake();
  }
  function cadrerOrganes() {
    if (!detailGroup) return;
    const boite = new THREE.Box3();
    detailGroup.traverse((o) => { if (o.isMesh && o.visible) boite.expandByObject(o); });
    cadrerBoite(boite);
  }
  /* ---- Mode isolement d'un organe -------------------------------------
   * Depuis la popup de sélection : on ne garde que l'organe détaillé cliqué,
   * on masque tout le reste, la caméra le cadre, et un bouton « Retour » en
   * haut à gauche restaure exactement l'état précédent (couches, caméra,
   * pivot). */
  function organeDe(mesh) {
    if (!mesh) return null;
    const direct = mesh.userData?.organeDetaille;
    if (direct) return direct;
    const nom = cleNom(mesh.name || mesh.userData?.selectionLabel);
    return organeParNom.get(nom) || null;
  }
  async function isolerOrgane(organe, mesh = null) {
    if (!organe) return;
    if (!detailActif) await activerDetails();
    if (!detailActif) return;
    if (!isolationOrgane) {
      isolationEtat = {
        layers: boxes.filter((b) => b.checked).map((b) => b.dataset.layer),
        pos: camera.position.clone(),
        cible: ccTarget().clone(),
        zoom: camera.zoom,
        pivot: pivotBody,
      };
    }
    isolationOrgane = organe;
    for (const b of boxes) b.checked = b.dataset.layer === 'organs';
    sync(); writeUrl(); railSync(); apply();
    /* On cadre la pièce cliquée quand elle est connue : demander le cervelet
     * ne doit pas recadrer tout l'encéphale. */
    const boite = new THREE.Box3();
    detailCache.get(organe)?.traverse((o) => { if (o.isMesh && o.visible) boite.expandByObject(o); });
    if (organe === 'coeur') detailPedicule?.traverse((o) => { if (o.isMesh) boite.expandByObject(o); });
    cadrerBoite(boite);
    const popup = document.getElementById('selection-popup');
    if (popup) popup.hidden = true;
    /* Le contour de sélection resterait dessiné sur l'organe isolé (taches
     * turquoise) : on le retire en même temps que la popup. */
    clearSelection();
    const retour = document.getElementById('isolation-back');
    if (retour) { retour.hidden = false; retour.focus({ preventScroll: true }); }
    const bouton = document.getElementById('selection-isolate');
    if (bouton) { bouton.setAttribute('aria-pressed', 'true'); bouton.textContent = t('leaveIsolation'); }
    if (window.__corps) window.__corps.isolation = { organe };
    need = true; wake();
  }
  function quitterIsolement() {
    if (!isolationOrgane) return;
    const etat = isolationEtat;
    isolationOrgane = null;
    isolationEtat = null;
    if (etat) {
      for (const b of boxes) b.checked = etat.layers.includes(b.dataset.layer);
      sync(); writeUrl(); railSync();
    }
    apply();
    if (etat) {
      setLook(etat.pos.clone(), etat.cible.clone());
      setZoom(etat.zoom);
      pivotBody = etat.pivot; updatePivotIndicator();
    }
    const retour = document.getElementById('isolation-back');
    if (retour) retour.hidden = true;
    const bouton = document.getElementById('selection-isolate');
    if (bouton) { bouton.setAttribute('aria-pressed', 'false'); bouton.textContent = t('isolateOrgan'); }
    if (window.__corps) window.__corps.isolation = null;
    need = true; wake();
  }
  document.getElementById('isolation-back')?.addEventListener('click', () => quitterIsolement());
  document.getElementById('selection-isolate')?.addEventListener('click', () => {
    const mesh = selection?.mesh;
    const organe = organeDe(mesh);
    if (isolationOrgane) quitterIsolement(); else if (organe) isolerOrgane(organe, mesh);
  });
  function desactiverDetails(manuel = true) {
    if (manuel) detailAuto = false;
    if (isolationOrgane) quitterIsolement();
    detailActif = false;
    const bouton = document.getElementById('detail-toggle');
    if (bouton) bouton.setAttribute('aria-pressed', 'false');
    restaurerCoques();
    if (detailGroup?.parent) detailGroup.parent.remove(detailGroup);
    setDetailStatut('Chargés à la demande, un organe à la fois');
    if (window.__corps) window.__corps.details = { actif: false };
    need = true; wake();
  }
  document.getElementById('detail-toggle')?.addEventListener('click', () => {
    if (detailActif) desactiverDetails(); else { detailAuto = true; activerDetails(); }
  });
  document.getElementById('zoom-in')?.addEventListener('click', () => zoomBy(1.35));
  document.getElementById('zoom-out')?.addEventListener('click', () => zoomBy(1 / 1.35));
  window.addEventListener('resize', () => { resize(); need = true; wake(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  ['pointerdown', 'pointermove', 'wheel', 'keydown', 'keyup', 'click', 'change', 'touchstart']
    .forEach((t) => window.addEventListener(t, wake, { passive: true }));
  /* Veille à 4 Hz : un `need` posé par le chargement, une sélection ou un thème
   * relance la boucle sans coût de rendu. Sans elle, la suspension du rAF
   * pouvait laisser un modèle chargé jamais dessiné. */
  setInterval(() => { if (need && !rafId) wake(); }, 250);

  let lastPulse = 0;
  function frame() {
    rafId = 0;
    if (document.hidden) return;
    if (applyTween(performance.now())) need = true;
    const changed = cc.update(1 / 60);
    const now = performance.now();
    let pulsed = false;
    if (selection && !reduced && now - lastPulse > 33) {
      lastPulse = now;
      pulsed = true;
      const op = 0.5 + 0.5 * Math.sin(now / 1200 * Math.PI * 2);
      for (const o of outlineGroup.children) {
        if (o.material.uniforms?.uOpacity) o.material.uniforms.uOpacity.value = op;
        else o.material.opacity = op;
      }
    }
    if (changed || need || pulsed) {
      renderer.render(scene, camera); need = false;
      if (!window.__firstRenderAt && maleModel) {
        window.__firstRenderAt = performance.now();
        try { performance.mark('corps-first-render'); } catch { /* ignoré */ }
      }
      if (deferredStarters.length) deferredStarters.splice(0).forEach((fn) => fn());
      rafId = requestAnimationFrame(frame);
    }
  }
  resize(); wake();
  readUrl(); railSync();
  const maleUrls = Object.values(MALE.files).flat().map((f) => MALE.dir + f);
  activate().then(() => {
    navigator.serviceWorker?.controller?.postMessage({ type: 'PRECACHE_MODELS', urls: maleUrls });
  }).catch((error) => {
    const info = document.getElementById('corps-info');
    info.textContent = `${t('modelError')} — ${error.message}`;
    window.dispatchEvent(new CustomEvent('corps:error', { detail: { message: error.message } }));
    console.error(error);
  });
}

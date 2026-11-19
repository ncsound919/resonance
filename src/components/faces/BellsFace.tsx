import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BellFamily,
  BellMallet,
  BellPartial,
  DspSnapshot,
  ParameterDef,
  TierceMode,
} from '../../bridge/types';
import { MacroDrawer } from '../shared/MacroDrawer';
import { HardwareSlider } from '../shared/HardwareSlider';
import { SegmentedControl, TactileButton } from '../shared/HardwareButton';
import { BellsInternal } from '../internals/BellsInternal';
import { AnalyzerMode, UniformAnalyzer } from '../shared/UniformAnalyzer';

interface BellsFaceProps {
  params: Record<string, number>;
  paramDefs: ParameterDef[];
  onParamChange: (id: string, value: number) => void;
  snapshot: DspSnapshot | null;
  presetName: string;
  bellFamily: BellFamily;
  onChangeBellFamily: (fam: BellFamily) => void;
  bellMallet?: BellMallet;
  onChangeBellMallet?: (mallet: BellMallet) => void;
  tierceMode: TierceMode;
  onChangeTierceMode: (mode: TierceMode) => void;
  bellPartials: BellPartial[];
  onUpdatePartial: (id: string, patch: Partial<BellPartial>) => void;
  onTriggerBellStrike: (note: number, vel: number, strikeZoneNorm: number) => void;
  midiLearnActive: boolean;
  armedParamId: string | null;
  getMidiCC: (paramId: string) => number | undefined;
  onArmMidi: (paramId: string) => void;
  reducedMotion: boolean;
}

const CHANGE_SEQUENCES: Record<string, number[]> = {
  'Plain Hunt': [60, 62, 64, 65, 64, 62, 60, 59],
  Grandsire: [60, 64, 62, 65, 67, 65, 64, 60],
  'Westminster Quarters': [64, 62, 60, 55, 60, 64, 62, 55],
  'Stedman Doubles': [60, 62, 65, 64, 67, 65, 62, 60],
};

function createInscriptionTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#4A3B24';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle verdigris patina band
  ctx.fillStyle = 'rgba(75, 127, 114, 0.3)';
  ctx.fillRect(0, 0, canvas.width, 18);
  ctx.fillRect(0, canvas.height - 18, canvas.width, 18);

  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 16, canvas.width - 8, canvas.height - 32);

  ctx.font = '700 42px "Cormorant Garamond", Georgia, serif';
  ctx.fillStyle = '#F5D77F';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const engraved = `${text.toUpperCase()}  ·  ANNO MMXXVI`;
  ctx.fillText(engraved, canvas.width / 2, canvas.height / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function buildBellProfile(family: BellFamily): THREE.Vector2[] {
  if (family === 'tubular') {
    return [
      new THREE.Vector2(0.01, 1.55),
      new THREE.Vector2(0.18, 1.55),
      new THREE.Vector2(0.18, -1.25),
      new THREE.Vector2(0.15, -1.25),
      new THREE.Vector2(0.15, 1.48),
      new THREE.Vector2(0.01, 1.48),
    ];
  }
  if (family === 'glock') {
    return [
      new THREE.Vector2(0.01, 0.45),
      new THREE.Vector2(0.85, 0.45),
      new THREE.Vector2(0.88, 0.25),
      new THREE.Vector2(0.85, 0.05),
      new THREE.Vector2(0.01, 0.05),
    ];
  }
  if (family === 'steelpan') {
    // 55-gallon oil drum concave dish basin + cylindrical skirt
    return [
      new THREE.Vector2(0.01, -0.38),
      new THREE.Vector2(0.22, -0.36),
      new THREE.Vector2(0.5, -0.28),
      new THREE.Vector2(0.82, -0.12),
      new THREE.Vector2(1.08, 0.08),
      new THREE.Vector2(1.18, 0.16),  // Rim top curl
      new THREE.Vector2(1.22, 0.12),  // Rim outer edge
      new THREE.Vector2(1.22, -0.75), // Drum skirt outer
      new THREE.Vector2(1.18, -0.75), // Drum skirt wall thickness
      new THREE.Vector2(1.18, 0.06),  // Skirt inner transition
      new THREE.Vector2(1.04, -0.02),
      new THREE.Vector2(0.78, -0.18),
      new THREE.Vector2(0.48, -0.31),
      new THREE.Vector2(0.2, -0.38),
      new THREE.Vector2(0.01, -0.4),
    ];
  }
  if (family === 'tropical') {
    // Tropical balafon/gamelan bell with raised central striking boss and flared skirt
    return [
      new THREE.Vector2(0.01, 0.42),  // Central striking boss
      new THREE.Vector2(0.18, 0.38),
      new THREE.Vector2(0.28, 0.22),  // Boss step down
      new THREE.Vector2(0.42, 0.16),  // Flat face
      new THREE.Vector2(0.75, 0.05),
      new THREE.Vector2(1.05, -0.2),  // Flared shoulder
      new THREE.Vector2(1.16, -0.48), // Flared rim
      new THREE.Vector2(1.18, -0.82), // Turned-down skirt
      new THREE.Vector2(1.12, -0.82), // Skirt thickness
      new THREE.Vector2(1.11, -0.46),
      new THREE.Vector2(1.0, -0.18),
      new THREE.Vector2(0.72, 0.02),
      new THREE.Vector2(0.38, 0.12),
      new THREE.Vector2(0.24, 0.18),
      new THREE.Vector2(0.14, 0.34),
      new THREE.Vector2(0.01, 0.38),
    ];
  }
  // True flared church / carillon bell profile (crown -> waist -> sound bow -> lip)
  return [
    new THREE.Vector2(0.01, 1.2),
    new THREE.Vector2(0.42, 1.18),
    new THREE.Vector2(0.47, 1.05),
    new THREE.Vector2(0.51, 0.65),
    new THREE.Vector2(0.58, 0.25),
    new THREE.Vector2(0.72, -0.25),
    new THREE.Vector2(0.95, -0.75),
    new THREE.Vector2(1.06, -0.95), // Sound bow
    new THREE.Vector2(1.09, -1.04), // Lip outer
    new THREE.Vector2(0.96, -1.04), // Lip thickness
    new THREE.Vector2(0.86, -0.75),
    new THREE.Vector2(0.62, -0.22),
    new THREE.Vector2(0.44, 0.45),
    new THREE.Vector2(0.36, 1.08),
    new THREE.Vector2(0.01, 1.1),
  ];
}

export const BellsFace: React.FC<BellsFaceProps> = ({
  params,
  paramDefs,
  onParamChange,
  snapshot,
  presetName,
  bellFamily,
  onChangeBellFamily,
  bellMallet,
  onChangeBellMallet,
  tierceMode,
  onChangeTierceMode,
  bellPartials,
  onUpdatePartial,
  onTriggerBellStrike,
  midiLearnActive,
  armedParamId,
  getMidiCC,
  onArmMidi,
  reducedMotion,
}) => {
  const [labOpen, setLabOpen] = useState(false);
  const [labTab, setLabTab] = useState<'foundry' | 'partials'>('foundry');
  const [internalMallet, setInternalMallet] = useState<BellMallet>('iron_clapper');
  const currentMallet = bellMallet ?? internalMallet;

  const [contextLost, setContextLost] = useState(false);
  const [seqPlaying, setSeqPlaying] = useState(false);
  const [seqPattern, setSeqPattern] = useState<keyof typeof CHANGE_SEQUENCES>('Plain Hunt');
  const [seqStep, setSeqStep] = useState(0);
  const [analyzerMode, setAnalyzerMode] = useState<AnalyzerMode>('split');

  const mountRef = useRef<HTMLDivElement>(null);
  const snapRef = useRef<DspSnapshot | null>(snapshot);
  snapRef.current = snapshot;
  const strikeCbRef = useRef(onTriggerBellStrike);
  strikeCbRef.current = onTriggerBellStrike;
  const paramCbRef = useRef(onParamChange);
  paramCbRef.current = onParamChange;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const voiceParams = paramDefs.filter((p) => p.depth === 'voice');
  const strikePos = params['bells.strike_pos'] ?? 22;
  const belfryDist = params['bells.belfry_distance'] ?? 14;
  const clapperMass = params['bells.clapper_mass'] ?? 18;
  const bronzeDecay = params['bells.decay_scale'] ?? 7.5;

  // WebGL Uniforms and part references
  const uniformsRef = useRef<{
    uRipplePhase: { value: number };
    uStrikeY: { value: number };
    uModeEnergy: { value: number };
    uModeColorShift: { value: number };
    uChladniMod: { value: number };
  }>({
    uRipplePhase: { value: 0 },
    uStrikeY: { value: -0.7 },
    uModeEnergy: { value: 0 },
    uModeColorShift: { value: 0 },
    uChladniMod: { value: 4.0 },
  });
  const bellGroupRef = useRef<THREE.Group | null>(null);
  const bellMeshRef = useRef<THREE.Mesh | null>(null);
  const headstockGroupRef = useRef<THREE.Group | null>(null);
  const clapperPivotRef = useRef<THREE.Group | null>(null);
  const inscriptionMeshRef = useRef<THREE.Mesh | null>(null);
  const tubularStandRef = useRef<THREE.Group | null>(null);
  const steelpanStandRef = useRef<THREE.Group | null>(null);
  const pedestalStandRef = useRef<THREE.Group | null>(null);
  const churchFrameRef = useRef<THREE.Group | null>(null);
  const sparkMeshRef = useRef<THREE.Mesh | null>(null);
  const sparkMaterialRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const louversGroupRef = useRef<THREE.Group | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  // Initialize Three.js Scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0A0E0D');
    scene.fog = new THREE.FogExp2('#0A0E0D', 0.07);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 70);
    camera.position.set(0.45, 0.45, 4.3);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    container.appendChild(renderer.domElement);

    const handleLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', handleLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleRestored);

    // Studio Environment Reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // 3-Point Candlelit Belfry Lighting
    const hemi = new THREE.HemisphereLight('#528A7D', '#151310', 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFE0A3', 2.6);
    keyLight.position.set(3.4, 4.8, 3.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#3A8E7D', 1.6);
    rimLight.position.set(-3.5, 1.6, -2.4);
    scene.add(rimLight);

    // Grounded Belfry Stone Plinth
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#1C201F',
      roughness: 0.88,
      metalness: 0.08,
    });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.05, 0.3, 36), plinthMat);
    plinth.position.y = -1.55;
    plinth.receiveShadow = true;
    scene.add(plinth);

    // Gothic Belfry Louvers in the Background (open/close with belfry distance)
    const louversGroup = new THREE.Group();
    louversGroup.position.set(0, 0.3, -2.8);
    louversGroupRef.current = louversGroup;
    scene.add(louversGroup);

    const louverMat = new THREE.MeshStandardMaterial({
      color: '#242928',
      roughness: 0.8,
      metalness: 0.15,
    });
    // 6 Gothic stone louver slats
    for (let li = 0; li < 6; li++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 0.45), louverMat);
      slat.position.y = -0.8 + li * 0.42;
      slat.rotation.x = 0.35; // Tilt
      louversGroup.add(slat);
    }

    // Bell Composite Assembly
    const bellGroup = new THREE.Group();
    bellGroupRef.current = bellGroup;
    scene.add(bellGroup);

    // 1. Bronze Bell Body with Custom Chladni Nodal Shader
    const bellMat = new THREE.MeshPhysicalMaterial({
      color: '#8A6D3B',
      metalness: 0.88,
      roughness: 0.32,
      clearcoat: 0.3,
      clearcoatRoughness: 0.35,
    });

    const uRefs = uniformsRef.current;
    bellMat.onBeforeCompile = (shader) => {
      shader.uniforms.uRipplePhase = uRefs.uRipplePhase;
      shader.uniforms.uStrikeY = uRefs.uStrikeY;
      shader.uniforms.uModeEnergy = uRefs.uModeEnergy;
      shader.uniforms.uModeColorShift = uRefs.uModeColorShift;
      shader.uniforms.uChladniMod = uRefs.uChladniMod;

      shader.vertexShader =
        `
        uniform float uRipplePhase;
        uniform float uStrikeY;
        uniform float uModeEnergy;
        uniform float uChladniMod;
        varying float vLocalY;
        varying float vAzimuth;
        ` + shader.vertexShader;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vLocalY = position.y;
        vAzimuth = atan(position.z, position.x);
        float distY = abs(position.y - uStrikeY);
        float ripple = sin(distY * 18.0 - (1.0 - uRipplePhase) * 26.0) * exp(-distY * 2.2) * uRipplePhase;
        // Chladni modal displacement: nodal meridians (sin m*theta) and circumferential rings
        float chladni = sin(vAzimuth * uChladniMod) * sin(position.y * 5.0) * uModeEnergy * 0.024;
        transformed += normal * (ripple * 0.026 + chladni);
        `
      );

      shader.fragmentShader =
        `
        uniform float uRipplePhase;
        uniform float uStrikeY;
        uniform float uModeEnergy;
        uniform float uModeColorShift;
        uniform float uChladniMod;
        varying float vLocalY;
        varying float vAzimuth;
        ` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        // Verdigris patina near crown
        float patinaMix = smoothstep(-0.25, 1.1, vLocalY) * 0.44;
        vec3 patinaCol = vec3(0.28, 0.52, 0.46);
        diffuseColor.rgb = mix(diffuseColor.rgb, patinaCol, patinaMix);

        // Chladni nodal line pattern visualization
        float chladniLine = abs(sin(vAzimuth * uChladniMod) * sin(vLocalY * 5.0));
        float ringGlow = exp(-abs(vLocalY - uStrikeY) * 3.8) * uRipplePhase;

        // Anti-nodes luminesce with golden/amber resonance
        diffuseColor.rgb += vec3(0.96, 0.70, 0.30) * ringGlow * 0.75;
        diffuseColor.rgb += vec3(0.35, 0.85, 0.72) * chladniLine * uModeEnergy * 0.45;
        `
      );
    };

    const bellGeo = new THREE.LatheGeometry(buildBellProfile('church'), 52);
    bellGeo.computeVertexNormals();
    const bellMesh = new THREE.Mesh(bellGeo, bellMat);
    bellMesh.castShadow = !isSoftwareGl;
    bellMesh.layers.enable(1);
    bellMeshRef.current = bellMesh;
    bellGroup.add(bellMesh);

    // 2. Inscribed Shoulder Band with active Preset Name
    const insTex = createInscriptionTexture(presetName);
    insTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const insMat = new THREE.MeshStandardMaterial({
      map: insTex,
      metalness: 0.74,
      roughness: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const insGeo = new THREE.CylinderGeometry(0.555, 0.575, 0.16, 52, 1, true);
    const insMesh = new THREE.Mesh(insGeo, insMat);
    insMesh.position.y = 0.42;
    inscriptionMeshRef.current = insMesh;
    bellGroup.add(insMesh);

    // 3. Crown Cannons & Cast Oak Headstock
    const headstockGroup = new THREE.Group();
    const oakMat = new THREE.MeshStandardMaterial({
      color: '#342216',
      roughness: 0.85,
      metalness: 0.05,
    });
    const headstock = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.25, 0.36), oakMat);
    headstock.position.y = 1.38;
    headstock.castShadow = !isSoftwareGl;
    headstockGroup.add(headstock);

    const ironMat = new THREE.MeshStandardMaterial({
      color: '#282B30',
      roughness: 0.52,
      metalness: 0.82,
    });
    for (const dx of [-0.18, 0.18]) {
      const cannon = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 10, 22), ironMat);
      cannon.position.set(dx, 1.22, 0);
      headstockGroup.add(cannon);
    }
    headstockGroupRef.current = headstockGroup;
    bellGroup.add(headstockGroup);

    // 4. Forged Iron Clapper Assembly (pivoting inside bell)
    const clapperPivot = new THREE.Group();
    clapperPivot.position.y = 1.0;
    const clapperShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 1.85, 14), ironMat);
    clapperShaft.position.y = -0.92;
    const clapperBall = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), ironMat);
    clapperBall.position.y = -1.78;
    clapperPivot.add(clapperShaft, clapperBall);
    clapperPivotRef.current = clapperPivot;
    bellGroup.add(clapperPivot);

    // 4b. Family-specific Grounded Support Stands (anchored down to plinth top at y = -1.40)
    const standMat = new THREE.MeshStandardMaterial({
      color: '#2A2F33',
      roughness: 0.48,
      metalness: 0.78,
    });

    // Church/Carillon Timber Belfry A-Frame Uprights (connect headstock ends down to stone plinth)
    const churchFrame = new THREE.Group();
    for (const sx of [-0.74, 0.74]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.75, 0.16), oakMat);
      post.position.set(sx, -0.02, 0);
      post.castShadow = !isSoftwareGl;
      churchFrame.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.36), ironMat);
      foot.position.set(sx, -1.34, 0);
      churchFrame.add(foot);
    }
    churchFrameRef.current = churchFrame;
    scene.add(churchFrame);

    // Tubular Rack Stand (chrome frame crossbar + twin upright tubes)
    const tubularStand = new THREE.Group();
    const tCross = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 14), standMat);
    tCross.rotation.z = Math.PI / 2;
    tCross.position.y = 1.66;
    tubularStand.add(tCross);
    const tCord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 10), ironMat);
    tCord.position.y = 1.59;
    tubularStand.add(tCord);
    for (const sx of [-0.55, 0.55]) {
      const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 3.06, 12), standMat);
      upright.position.set(sx, 0.13, 0);
      tubularStand.add(upright);
    }
    tubularStand.visible = false;
    tubularStandRef.current = tubularStand;
    scene.add(tubularStand);

    // Steelpan Tripod Stand + Concentric Note-Groove Rings inside dish
    const steelpanStand = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 1.05, 10), standMat);
      leg.position.set(Math.cos(a) * 0.72, -0.96, Math.sin(a) * 0.72);
      leg.rotation.z = Math.cos(a) * 0.25;
      leg.rotation.x = -Math.sin(a) * 0.25;
      steelpanStand.add(leg);
    }
    for (const [r, y] of [
      [0.42, -0.31],
      [0.78, -0.13],
    ]) {
      const groove = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 8, 42), standMat);
      groove.rotation.x = Math.PI / 2;
      groove.position.y = y;
      steelpanStand.add(groove);
    }
    steelpanStand.visible = false;
    steelpanStandRef.current = steelpanStand;
    bellGroup.add(steelpanStand);

    // Glock / Tropical Carved Pedestal Column connecting underside down to plinth
    const pedestalStand = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 1.45, 18), oakMat);
    stem.position.y = -0.7;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.1, 18), ironMat);
    collar.position.y = -1.35;
    pedestalStand.add(stem, collar);
    pedestalStand.visible = false;
    pedestalStandRef.current = pedestalStand;
    scene.add(pedestalStand);

    // 5. Strike Impact Spark Flash (glows upon hammer strike)
    const sparkGeo = new THREE.SphereGeometry(0.06, 12, 12);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#FFE29A',
      transparent: true,
      opacity: 0,
    });
    const sparkMesh = new THREE.Mesh(sparkGeo, sparkMat);
    sparkMesh.position.set(0, -0.7, 1.0);
    sparkMeshRef.current = sparkMesh;
    sparkMaterialRef.current = sparkMat;
    scene.add(sparkMesh);

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.6;
    controls.maxDistance = 7.5;
    controls.target.set(0, 0.05, 0);
    controlsRef.current = controls;

    // Raycaster for striking 3D Bell
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const targetMesh = bellMeshRef.current;
      if (!targetMesh) return;
      const hits = raycaster.intersectObject(targetMesh, false);
      if (hits.length > 0) {
        const hitPoint = hits[0].point;
        const hitY = hitPoint.y;
        // Position spark flash at exact strike coordinate
        if (sparkMeshRef.current && sparkMaterialRef.current) {
          sparkMeshRef.current.position.copy(hitPoint);
          sparkMaterialRef.current.opacity = 1.0;
        }
        const zoneNorm = Math.max(0, Math.min(1, (hitY + 1.04) / 2.14));
        uniformsRef.current.uStrikeY.value = hitY;
        paramCbRef.current('bells.strike_pos', Math.round(zoneNorm * 100));
        strikeCbRef.current(60, 110, zoneNorm);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const nw = Math.max(300, container.clientWidth);
      const nh = Math.max(220, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const snap = snapRef.current;

      // Spark fade out
      if (sparkMaterialRef.current && sparkMaterialRef.current.opacity > 0) {
        sparkMaterialRef.current.opacity = Math.max(0, sparkMaterialRef.current.opacity - dt * 4.5);
      }

      if (snap) {
        uRefs.uRipplePhase.value = reducedMotionRef.current ? 0 : snap.bells.strikeRipplePhase;
        const modeSum = snap.bells.modeAmplitudes.reduce((a, b) => a + b, 0) / 8;
        uRefs.uModeEnergy.value = reducedMotionRef.current ? 0 : modeSum;
        uRefs.uModeColorShift.value = elapsed * 2.4;

        if (clapperPivotRef.current) {
          clapperPivotRef.current.rotation.z = reducedMotionRef.current
            ? 0
            : snap.bells.clapperAngleRad;
        }
        if (bellGroupRef.current) {
          const targetSwing = reducedMotionRef.current
            ? 0
            : Math.sin(elapsed * 2.8) * snap.bells.strikeRipplePhase * 0.08;
          bellGroupRef.current.rotation.z = THREE.MathUtils.damp(
            bellGroupRef.current.rotation.z,
            targetSwing,
            6,
            dt
          );
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleRestored);
      controls.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
        }
      });
      bellMat.dispose();
      insMat.dispose();
      insTex.dispose();
      plinthMat.dispose();
      oakMat.dispose();
      ironMat.dispose();
      sparkMat.dispose();
      louverMat.dispose();
      standMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update Belfry Louvers tilt with Belfry Distance
  useEffect(() => {
    const lg = louversGroupRef.current;
    if (!lg) return;
    const openAngle = 0.2 + (belfryDist / 85) * 0.9;
    lg.children.forEach((child) => {
      child.rotation.x = openAngle;
    });
  }, [belfryDist]);

  // Update Bell Geometry, Support Stand, Camera Target & Materials when Bell Family changes
  useEffect(() => {
    const mesh = bellMeshRef.current;
    const insMesh = inscriptionMeshRef.current;
    const hg = headstockGroupRef.current;
    const cp = clapperPivotRef.current;
    const cf = churchFrameRef.current;
    const ts = tubularStandRef.current;
    const ss = steelpanStandRef.current;
    const ps = pedestalStandRef.current;
    const ctrls = controlsRef.current;
    if (!mesh) return;

    const nextGeo = new THREE.LatheGeometry(buildBellProfile(bellFamily), 52);
    nextGeo.computeVertexNormals();
    mesh.geometry.dispose();
    mesh.geometry = nextGeo;

    const isChurchCarillon = bellFamily === 'church' || bellFamily === 'carillon';
    if (insMesh) insMesh.visible = isChurchCarillon;
    if (hg) hg.visible = isChurchCarillon;
    if (cp) cp.visible = isChurchCarillon;
    if (cf) cf.visible = isChurchCarillon;
    if (ts) ts.visible = bellFamily === 'tubular';
    if (ss) ss.visible = bellFamily === 'steelpan';
    if (ps) ps.visible = bellFamily === 'glock' || bellFamily === 'tropical';

    if (ctrls) {
      const targetY =
        bellFamily === 'steelpan' || bellFamily === 'tropical'
          ? -0.32
          : bellFamily === 'glock'
          ? -0.18
          : 0.08;
      ctrls.target.set(0, targetY, 0);
      ctrls.update();
    }

    // Material surface tuning per instrument family
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    if (mat) {
      if (bellFamily === 'steelpan') {
        mat.color.set('#6B8394');
        mat.metalness = 0.92;
        mat.roughness = 0.28;
      } else if (bellFamily === 'tropical') {
        mat.color.set('#B58832');
        mat.metalness = 0.86;
        mat.roughness = 0.32;
      } else if (bellFamily === 'glock') {
        mat.color.set('#A2B2BA');
        mat.metalness = 0.95;
        mat.roughness = 0.2;
      } else {
        mat.color.set('#8A6D3B');
        mat.metalness = 0.88;
        mat.roughness = 0.32;
      }
    }
  }, [bellFamily]);

  // Update Inscription Texture when Preset Name changes
  useEffect(() => {
    const insMesh = inscriptionMeshRef.current;
    const renderer = rendererRef.current;
    if (!insMesh || !renderer) return;
    const mat = insMesh.material as THREE.MeshStandardMaterial;
    const oldTex = mat.map;
    const nextTex = createInscriptionTexture(presetName);
    nextTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    mat.map = nextTex;
    mat.needsUpdate = true;
    oldTex?.dispose();
  }, [presetName]);

  // Change-Ringing Sequencer Loop
  useEffect(() => {
    if (!seqPlaying) return;
    const notes = CHANGE_SEQUENCES[seqPattern];
    const id = window.setInterval(() => {
      setSeqStep((prev) => {
        const nextIdx = (prev + 1) % notes.length;
        onTriggerBellStrike(notes[nextIdx], 102, strikePos / 100);
        return nextIdx;
      });
    }, 520);
    return () => clearInterval(id);
  }, [onTriggerBellStrike, seqPattern, seqPlaying, strikePos]);

  const strikeZoneLabel =
    strikePos < 15 ? 'Lip' : strikePos < 42 ? 'Sound Bow' : strikePos < 72 ? 'Waist' : 'Shoulder';

  const partialBars = bellPartials.slice(0, 6).map((p, idx) => {
    const liveAmp = snapshot?.bells.modeAmplitudes[idx] ?? 0;
    const baseRatio = Math.min(1, p.decaySec / 14);
    return {
      label: p.name.slice(0, 5),
      value: Math.max(baseRatio * 0.22, Math.min(1, liveAmp * 0.92 + baseRatio * 0.28)),
      highlight: p.id === 'tierce' || liveAmp > 0.25,
    };
  });

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0B0E0D]">
      {/* 50/50 Split Down the Middle: 3D Foundry + Belfry Console */}
      <div className="flex-1 min-h-0 grid grid-cols-2 chassis-split-seam">
        {/* Left Half: 3D WebGL Belfry Bell Foundry */}
        <div className="relative bg-[#080B0A] overflow-hidden flex flex-col min-h-0 chassis-stage-frame">
          {/* Top Bar: Single-Row Bell Acoustic Family Selector */}
          <div className="px-3 py-1.5 bg-[#101514] border-b border-[#2E3D39] chassis-bevel flex items-center justify-between gap-2 z-10 shrink-0">
            <span className="font-regal text-[11.5px] uppercase text-[#E6DFD3] font-semibold whitespace-nowrap">
              3D Foundry
            </span>
            <SegmentedControl
              size="xs"
              accentColor="#4B9F8D"
              ariaLabel="Bell Acoustic Family"
              value={bellFamily}
              onChange={onChangeBellFamily}
              options={[
                { value: 'church', label: 'Church' },
                { value: 'carillon', label: 'Carillon' },
                { value: 'tubular', label: 'Tubular' },
                { value: 'glock', label: 'Glock' },
                { value: 'steelpan', label: 'Steelpan' },
                { value: 'tropical', label: 'Tropical' },
              ]}
            />
          </div>

          {/* Three.js Canvas Mount */}
          <div ref={mountRef} className="w-full flex-1 min-h-0 relative cursor-pointer" title="Click anywhere on the 3D bell to strike with hammer">
            {contextLost && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#080B0A] text-xs text-zinc-300">
                WebGL Context Restoring…
              </div>
            )}
          </div>

          {/* Slim Bottom Strike Telemetry Bar */}
          <div className="px-3 py-1.5 bg-[#0F1413] border-t border-[#2E3D39] flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-300 shrink-0">
            <span>
              Strike Zone: <strong className="text-[#C79B52] font-bold">{strikeZoneLabel}</strong> ({strikePos}%)
            </span>
            <span className="text-[#4B9F8D] font-regal text-[10.5px] tracking-wide">
              {presetName}
            </span>
          </div>
        </div>

        {/* Right Half: Split Analyzer + Focused Foundry & Belfry Controls */}
        <div className="bg-[#101514] flex flex-col divide-y divide-[#2E3D39] min-h-0 overflow-hidden chassis-stage-frame">
          {/* Zone 1: Uniform Signal & Modal Partial Spectrum */}
          <UniformAnalyzer
            title="Belfry · Modal Decay"
            accentColor="#4B9F8D"
            secondaryColor="#E5A952"
            readout={`Decay ${bronzeDecay.toFixed(1)} s`}
            mode={analyzerMode}
            onModeChange={setAnalyzerMode}
            waveform={snapshot?.outputScope}
            waveLegend="Cast Bronze Transient"
            spectrumLegend={`Named Partials (${tierceMode.toUpperCase()} Tierce)`}
            spectrumBars={partialBars}
            fillHeight
            reducedMotion={reducedMotion}
          />

          {/* Zone 2: Focused Foundry Excitation, Belfry Space & Change-Ringing */}
          <div className="flex-[5.5_1_0%] min-h-0 px-3 py-2.5 flex flex-col bg-[#0D1211] overflow-hidden gap-2">
            {/* Upper Foundry Excitation & Spatial Resonance Bay */}
            <div className="flex-[1.35_1_0%] min-h-0 px-2.5 py-2 bg-[#090D0C] chassis-well border-[#2E3D39] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-regal text-[11px] uppercase text-[#E6DFD3] font-semibold">
                  Foundry & Belfry
                </h3>
                <span className="text-[9.5px] font-mono text-[#4B9F8D]/85 uppercase">
                  Chladni Modal
                </span>
              </div>

              {/* Mallet & Tierce Tuning */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 shrink-0">Mallet</span>
                  <select
                    value={currentMallet}
                    onChange={(e) => {
                      const m = e.target.value as BellMallet;
                      if (onChangeBellMallet) onChangeBellMallet(m);
                      else setInternalMallet(m);
                    }}
                    aria-label="Excitation Mallet"
                    className="bg-[#060807] chassis-well border-[#2E3D39] text-[10px] text-[#4B9F8D] font-mono font-semibold rounded-[2px] px-2 py-0.5 focus:outline-none focus:border-[#4B9F8D]"
                  >
                    <option value="iron_clapper">Iron Clapper</option>
                    <option value="hard_rubber">Hard Rubber</option>
                    <option value="soft_yarn">Soft Yarn</option>
                    <option value="rosewood">Rosewood</option>
                    <option value="brass_beater">Brass Beater</option>
                  </select>
                </div>

                <SegmentedControl
                  size="xs"
                  accentColor="#C79B52"
                  ariaLabel="Bell Tierce Tuning"
                  value={tierceMode}
                  onChange={onChangeTierceMode}
                  options={[
                    { value: 'minor', label: 'Minor' },
                    { value: 'neutral', label: 'Neutral' },
                    { value: 'major', label: 'Major' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <HardwareSlider
                  label="Belfry Reverb"
                  value={belfryDist}
                  min={0.5}
                  max={85}
                  step={0.5}
                  defaultValue={12}
                  variant="brass"
                  accentColor="#4B9F8D"
                  compact
                  onChange={(val) => onParamChange('bells.belfry_distance', val)}
                  formatValue={(val) =>
                    `${val.toFixed(1)} m · ${
                      val < 6
                        ? 'Chamber'
                        : val < 22
                        ? 'Louvers'
                        : val < 50
                        ? 'Courtyard'
                        : 'Town'
                    }`
                  }
                />

                <HardwareSlider
                  label="Strike Position"
                  value={strikePos}
                  min={5}
                  max={95}
                  step={1}
                  defaultValue={22}
                  variant="brass"
                  accentColor="#C79B52"
                  compact
                  formatValue={(val) => `${val.toFixed(0)}% · ${strikeZoneLabel}`}
                  onChange={(val) => onParamChange('bells.strike_pos', val)}
                />
              </div>
            </div>

            {/* Lower Campanology Change-Ringing Bay */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#090D0C] chassis-well border-[#2E3D39] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-regal text-[10.5px] uppercase text-[#E6DFD3] font-semibold">
                  Campanology Change-Ringing
                </span>
                <span className="text-[9.5px] font-mono tabular-nums text-zinc-400">
                  Clapper {clapperMass} kg
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TactileButton
                    active={seqPlaying}
                    accentColor="#C79B52"
                    ledIndicator
                    onClick={() => setSeqPlaying((s) => !s)}
                  >
                    <span>{seqPlaying ? 'Stop Ringing' : 'Change-Ringing'}</span>
                  </TactileButton>
                  <select
                    value={seqPattern}
                    onChange={(e) => setSeqPattern(e.target.value as keyof typeof CHANGE_SEQUENCES)}
                    aria-label="Change-Ringing Pattern"
                    className="bg-[#060807] chassis-well border-[#2E3D39] text-[10px] text-zinc-200 rounded-[2px] px-2 py-1 font-mono font-semibold focus:outline-none focus:border-[#4B9F8D]"
                  >
                    {Object.keys(CHANGE_SEQUENCES).map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 8-Step Sequence Step Pips */}
                <div className="flex items-center gap-1" aria-label="Change-Ringing Step">
                  {Array.from({ length: 8 }, (_, idx) => {
                    const isCurrent = seqPlaying && seqStep === idx;
                    return (
                      <div
                        key={idx}
                        className="w-2.5 h-2 rounded-[1px] border transition-colors"
                        style={{
                          backgroundColor: isCurrent ? '#E5A952' : '#0D1311',
                          borderColor: isCurrent ? '#FCD34D' : '#2E3D39',
                          boxShadow: isCurrent ? '0 0 6px rgba(229,169,82,0.8)' : 'none',
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Voice Macros & Lab Drawer */}
      <MacroDrawer
        title="The Belfry"
        subtitle="Oxidized Bronze · Patina · Stone"
        accentColor="#4B9F8D"
        knobVariant="brass"
        voiceParams={voiceParams}
        allParams={params}
        onParamChange={onParamChange}
        labOpen={labOpen}
        onToggleLab={() => setLabOpen((o) => !o)}
        midiLearnActive={midiLearnActive}
        armedParamId={armedParamId}
        getMidiCC={getMidiCC}
        onArmMidi={onArmMidi}
        labContent={
          <div className="space-y-3">
            {/* Lab Sub-tab Switcher */}
            <div className="flex items-center justify-between border-b border-[#212E2A] pb-2">
              <SegmentedControl
                size="xs"
                accentColor="#4B9F8D"
                ariaLabel="Bells Lab View"
                value={labTab}
                onChange={setLabTab}
                options={[
                  { value: 'foundry', label: 'Acoustic Foundry Profile & Mallets' },
                  { value: 'partials', label: 'Modal Partial Synthesis Table' },
                ]}
              />

              <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
                <span>Family: <strong className="text-[#4B9F8D]">{bellFamily.toUpperCase()}</strong></span>
                <span>·</span>
                <span>Mallet: <strong className="text-[#C79B52]">{currentMallet.replace('_', ' ').toUpperCase()}</strong></span>
              </div>
            </div>

            {labTab === 'foundry' ? (
              <BellsInternal
                bellFamily={bellFamily}
                bellMallet={currentMallet}
                onMalletChange={(m) => {
                  if (onChangeBellMallet) onChangeBellMallet(m);
                  else setInternalMallet(m);
                }}
                strikePos={strikePos}
                clapperMass={clapperMass}
                onTriggerStrike={() => onTriggerBellStrike(60, 110, strikePos / 100)}
                reducedMotion={reducedMotion}
                isActive={Boolean(snapshot && snapshot.activeVoices.length > 0)}
              />
            ) : (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#E6DFD3]">
                  Modal Partial Synthesis Table ({bellFamily.toUpperCase()} · {tierceMode.toUpperCase()} Tierce)
                </div>
                <div className="grid grid-cols-5 gap-2 text-[11px] font-mono text-zinc-400 border-b border-zinc-800 pb-1">
                  <span>Partial</span>
                  <span>Freq Ratio</span>
                  <span>Decay (s)</span>
                  <span>Level (dB)</span>
                  <span>Pair Split (ct)</span>
                </div>
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {bellPartials.map((p) => (
                    <div
                      key={p.id}
                      className="grid grid-cols-5 gap-2 items-center text-[11px] font-mono tabular-nums text-zinc-300 px-1 py-0.5"
                    >
                      <span className="text-[#C79B52] font-bold">{p.name}</span>
                      <input
                        type="number"
                        step={0.005}
                        value={p.ratio}
                        onChange={(e) => onUpdatePartial(p.id, { ratio: Number(e.target.value) })}
                        className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-20"
                      />
                      <input
                        type="number"
                        step={0.1}
                        value={p.decaySec}
                        onChange={(e) => onUpdatePartial(p.id, { decaySec: Number(e.target.value) })}
                        className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-16"
                      />
                      <input
                        type="number"
                        step={0.5}
                        value={p.levelDb}
                        onChange={(e) => onUpdatePartial(p.id, { levelDb: Number(e.target.value) })}
                        className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-16"
                      />
                      <input
                        type="number"
                        step={0.2}
                        value={p.splitCents}
                        onChange={(e) => onUpdatePartial(p.id, { splitCents: Number(e.target.value) })}
                        className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-16"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        }
      />
    </div>
  );
};

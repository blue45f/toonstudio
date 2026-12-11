import {
  Box3, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, TorusKnotGeometry,
  Vector3, WebGLRenderer,
} from "three";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { CLAY_SIZE } from "./creative-clay-export";
import { frameClayGroup, loadClayGroup, releaseClayGeometry } from "./creative-clay-model";

const t = (ko: string, en: string) => translateBilingualPair("studio.creative.clay", ko, en);
// 출력용 재질과 조명은 편집기 테마에 따라 변하지 않는다.
const TONES = { chalk: 0xeee8df, terracotta: 0xcf8065, slate: 0x809bad };
export interface ClayView {
  readonly yaw: number;
  readonly elevation: number;
  readonly zoom: number;
  readonly tone: keyof typeof TONES;
  readonly light: number;
}
export const INITIAL_CLAY_VIEW: ClayView = { yaw: 24, elevation: 12, zoom: 100, tone: "chalk", light: -40 };

function sampleGroup(material: MeshStandardMaterial) {
  const group = new Group();
  const sample = new Mesh(new TorusKnotGeometry(0.74, 0.26, 224, 36, 2, 3), material);
  sample.castShadow = true;
  sample.receiveShadow = true;
  group.add(sample);
  return frameClayGroup(group);
}

/** 한 번의 미리보기와 모든 출력 프레임이 같은 장면, 조명, 투영을 사용한다. */
export function openClayScene(bytes: Uint8Array | null, onContextLost: () => void) {
  const material = new MeshStandardMaterial({ color: TONES.chalk, roughness: 0.88, metalness: 0, side: DoubleSide });
  const scene = new Scene();
  scene.background = new Color(0xedf0f3);
  const camera = new PerspectiveCamera(36, 1, 0.1, 40);
  const key = new DirectionalLight(0xfff4e6, 2.5);
  const rim = new DirectionalLight(0xe4ecff, 1.7);
  const pedestal = new Group();
  const shadow = new Mesh(new PlaneGeometry(12, 12), new ShadowMaterial({ opacity: 0.16 }));
  const canvas = document.createElement("canvas");
  let renderer: WebGLRenderer | undefined;
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    canvas.removeEventListener("webglcontextlost", onContextLost);
    releaseClayGeometry(pedestal);
    material.dispose();
    shadow.material.dispose();
    shadow.geometry.dispose();
    key.shadow.dispose();
    scene.clear();
    renderer?.dispose();
    renderer?.forceContextLoss();
    canvas.remove();
    canvas.width = 0;
    canvas.height = 0;
  };
  const gpuError = () => t("이 기기에서 3D 미리보기를 열 수 없어요. WebGL 2 지원과 하드웨어 가속을 확인해 주세요.", "The preview needs WebGL 2. Check that hardware acceleration is enabled.");
  try {
    const model = bytes ? loadClayGroup(bytes, material) : sampleGroup(material);
    pedestal.add(model);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = new Box3().setFromObject(model).min.y - 0.004;
    shadow.receiveShadow = true;
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.1, far: 15 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.008;
    key.shadow.bias = -0.00025;
    rim.position.set(2, 3, -4);
    scene.add(pedestal, key, rim, shadow, new HemisphereLight(0xf8faff, 0xdac7bc, 1.55));
    const context = canvas.getContext("webgl2", { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!context) throw new Error(gpuError());
    renderer = new WebGLRenderer({ canvas, context, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(CLAY_SIZE, CLAY_SIZE, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    canvas.className = "block h-full w-full";
    canvas.setAttribute("aria-hidden", "true");
    canvas.addEventListener("webglcontextlost", onContextLost);
    // 모델을 둘러싼 단위 구의 접선으로 최소 여백을 둔 기본 거리를 구한다.
    const fit = 1.04 / Math.sin(camera.fov * Math.PI / 360);
    const focus = new Vector3();
    function draw(view: ClayView, angle = 0) {
      if (closing || !renderer || renderer.getContext().isContextLost()) throw new Error(gpuError());
      const rad = Math.PI / 180;
      const elevation = view.elevation * rad;
      const distance = fit * 100 / view.zoom;
      camera.position.set(0, Math.sin(elevation) * distance, Math.cos(elevation) * distance);
      camera.lookAt(focus);
      pedestal.rotation.y = (view.yaw + angle) * rad;
      material.color.setHex(TONES[view.tone]);
      key.position.set(Math.sin(view.light * rad) * 4, 4, Math.cos(view.light * rad) * 4);
      shadow.visible = view.elevation >= 0;
      renderer.render(scene, camera);
      return canvas;
    }
    draw(INITIAL_CLAY_VIEW);
    return { canvas, draw, close };
  } catch (cause) {
    close();
    throw cause;
  }
}

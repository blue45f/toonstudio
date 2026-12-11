import { CanvasTexture, Euler, LinearFilter, OrthographicCamera, PerspectiveCamera, SRGBColorSpace, Vector4 } from "three";
import type { Scene, Texture, WebGLRenderer } from "three";
import { parseStudioBg3dBackplateSettings, type StudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { decodeStudioBg3dBackplateImage } from "./studio-bg3d-backplate-image";
import { readStudioBg3dBackplateBytes } from "./studio-bg3d-backplate-storage";
import { registerStudioBg3dBackgroundHook } from "./studio-bg3d-render-effects-background-hook";
import { studioBg3dBackplateMatrix } from "./studio-bg3d-backplate-transform";
import { claimStudioBg3dEnvironmentSlots } from "./studio-bg3d-environment-slot-owner";

export interface StudioBg3dBackplateBinding {
  readonly ready: Promise<boolean>;
  readonly texture: Texture | null;
  isApplied(): boolean;
  dispose(): void;
}

export function mountStudioBg3dBackplate(scene: Scene, renderer: { readonly capabilities: Pick<WebGLRenderer["capabilities"], "maxTextureSize"> }, input: StudioBg3dBackplateSettings,
  backgroundColor: string, onError: (message: string) => void,
  readBytes: typeof readStudioBg3dBackplateBytes = readStudioBg3dBackplateBytes): StudioBg3dBackplateBinding {
  const settings = parseStudioBg3dBackplateSettings(input);
  if (!settings?.enabled) throw new TypeError("표시할 배경 이미지 설정이 없어요.");
  if (!/^#[0-9a-f]{6}$/u.test(backgroundColor)) throw new TypeError("배경 이미지의 바탕색이 올바르지 않아요.");
  const owner = claimStudioBg3dEnvironmentSlots(scene, { environment: false, background: true });
  const controller = new AbortController();
  let texture: CanvasTexture | null = null, canvas: HTMLCanvasElement | null = null, active = true;
  const previous = scene.onBeforeRender;
  const viewport = new Vector4();
  const before: typeof scene.onBeforeRender = (...args) => {
    previous.apply(scene, args);
    if (!active || !texture || scene.background !== texture) return;
    const [gl, , camera] = args;
    gl.getCurrentViewport(viewport);
    if (viewport.z <= 0 || viewport.w <= 0) return;
    const view = camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera ? camera.view : null;
    const frame = { width: viewport.z, height: viewport.w, view };
    texture.matrix.set(...studioBg3dBackplateMatrix(settings, frame));
  };
  registerStudioBg3dBackgroundHook(before, previous);
  scene.onBeforeRender = before;
  const ready = (async () => {
    if (settings.asset.width + 2 > renderer.capabilities.maxTextureSize || settings.asset.height + 2 > renderer.capabilities.maxTextureSize) throw new TypeError("이 GPU에서 표시할 수 있는 배경 이미지 크기를 넘었어요. 이미지 크기를 줄여 주세요.");
    const bytes = await readBytes(settings.asset, { signal: controller.signal });
    const decoded = await decodeStudioBg3dBackplateImage(new Blob([bytes], { type: settings.asset.mime }), controller.signal);
    try {
      if (!active) return false;
      if (decoded.width !== settings.asset.width || decoded.height !== settings.asset.height) throw new TypeError("배경 이미지의 디코딩 크기가 정본 참조와 달라요.");
      canvas = document.createElement("canvas"); canvas.width = decoded.width + 2; canvas.height = decoded.height + 2;
      const context = canvas.getContext("2d");
      if (!context) throw new TypeError("배경 이미지 합성 캔버스를 사용할 수 없어요.");
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(decoded.image, 1, 1);
      if (settings.tintStrength > 0) {
        context.globalCompositeOperation = "source-atop"; context.globalAlpha = settings.tintStrength;
        context.fillStyle = settings.tint; context.fillRect(1, 1, decoded.width, decoded.height);
      }
      context.globalAlpha = 1; context.globalCompositeOperation = "destination-over";
      context.fillStyle = backgroundColor; context.fillRect(0, 0, canvas.width, canvas.height);
      texture = new CanvasTexture(canvas); texture.colorSpace = SRGBColorSpace; texture.matrixAutoUpdate = false;
      texture.generateMipmaps = false; texture.minFilter = LinearFilter;
      return owner.install({ background: { value: texture, intensity: 1, rotation: new Euler() } });
    } finally { decoded.close(); }
  })().catch((error: unknown) => {
    if (active) onError(error instanceof Error ? error.message : "배경 이미지를 준비하지 못했어요.");
    return false;
  });
  return {
    ready, get texture() { return texture; },
    isApplied: () => active && texture !== null && owner.isCurrent() && scene.background === texture,
    dispose() {
      if (!active) return;
      active = false; controller.abort();
      if (scene.onBeforeRender === before) scene.onBeforeRender = previous;
      owner.dispose({ retireValues: texture ? [texture] : [] }); texture?.dispose(); texture = null;
      if (canvas) { canvas.width = 0; canvas.height = 0; canvas = null; }
    },
  };
}

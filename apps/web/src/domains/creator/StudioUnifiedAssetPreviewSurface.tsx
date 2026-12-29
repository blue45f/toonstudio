import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { Box, Rotate3d, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";

import { StudioSceneTemplateMap } from "./catalog/StudioSceneTemplateMap";
import { svgToDataUrl } from "./contracts/character-model";
import { studioScenePropInitialYaw } from "./contracts/studio-floor-prop";

import type {
  StudioUnifiedAssetRichPreview,
  StudioUnifiedThreePreviewSource,
} from "./workspace/unified-asset-preview";
import type {
  Material,
  Object3D,
  Texture,
} from "three";

import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface ThreePosterCacheEntry {
  readonly value: string;
  readonly estimatedBytes: number;
}

const THREE_POSTER_CACHE = new Map<string, ThreePosterCacheEntry>();
const THREE_POSTER_CACHE_LIMIT = 96;
const THREE_POSTER_CACHE_MAX_ESTIMATED_BYTES = 8 * 1024 * 1024;
let threePosterCacheRetainedBytes = 0;

function deleteThreePoster(key: string): void {
  const cached = THREE_POSTER_CACHE.get(key);
  if (!cached) return;
  THREE_POSTER_CACHE.delete(key);
  threePosterCacheRetainedBytes = Math.max(
    0,
    threePosterCacheRetainedBytes - cached.estimatedBytes,
  );
}

function getThreePoster(key: string): string | null {
  return THREE_POSTER_CACHE.get(key)?.value ?? null;
}

function cacheThreePoster(key: string, value: string): void {
  deleteThreePoster(key);
  const estimatedBytes = 192 + value.length * 2;
  if (estimatedBytes > THREE_POSTER_CACHE_MAX_ESTIMATED_BYTES) return;
  THREE_POSTER_CACHE.set(key, { value, estimatedBytes });
  threePosterCacheRetainedBytes += estimatedBytes;
  while (
    THREE_POSTER_CACHE.size > THREE_POSTER_CACHE_LIMIT
    || threePosterCacheRetainedBytes > THREE_POSTER_CACHE_MAX_ESTIMATED_BYTES
  ) {
    const oldest = THREE_POSTER_CACHE.keys().next().value as string | undefined;
    if (!oldest) break;
    deleteThreePoster(oldest);
  }
}

async function canvasToDataUrlAsync(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<string> {
  if (typeof canvas.toBlob !== "function") return canvas.toDataURL(type, quality);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("3D preview poster encoding failed"));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error("3D preview poster read failed"));
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.readAsDataURL(blob);
    }, type, quality);
  });
}

function disposeMaterial(material: Material, textures: Set<Texture>): void {
  for (const value of Object.values(material)) {
    if (
      value
      && typeof value === "object"
      && "isTexture" in value
      && (value as Texture).isTexture
    ) {
      textures.add(value as Texture);
    }
  }
  material.dispose();
}

function disposeObject(root: Object3D): void {
  const geometries = new Set<{ dispose(): void }>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse((node) => {
    const mesh = node as Object3D & {
      geometry?: { dispose(): void };
      material?: Material | Material[];
    };
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (Array.isArray(mesh.material)) mesh.material.forEach(material => materials.add(material));
    else if (mesh.material) materials.add(mesh.material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) disposeMaterial(material, textures);
  for (const texture of textures) texture.dispose();
}

async function createThreePreviewObject(
  source: StudioUnifiedThreePreviewSource,
  cancelled: () => boolean,
): Promise<Object3D | null> {
  if (source.kind === "gltf") {
    const { createStudioBg3dGltfLoader } = await import("./bg3d/studio-bg3d-gltf-loader");
    if (cancelled()) return null;
    const loader = await createStudioBg3dGltfLoader({ catalogAssetUrl: source.url });
    if (cancelled()) return null;
    const loaded = await loader.loadAsync(source.url);
    if (loaded.animations?.length) loaded.scene.animations = loaded.animations;
    return loaded.scene;
  }

  if (source.kind === "scene-template") {
    const { buildPreviewScene } = await import("./workspace/unified-asset-preview-scene");
    const group = buildPreviewScene(source.templateId);
    if (!group) throw new Error(r3c07StatusText("studio.panelStatus.r3c07.unifiedPreview.templateSourceNotFound", "3D 장면 템플릿 원본을 찾지 못했어요."));
    return group;
  }

  const { buildPreviewModel } = await import("./workspace/unified-asset-preview-model");
  const object = buildPreviewModel(source);
  if (!object) throw new Error(r3c07StatusText("studio.panelStatus.r3c07.unifiedPreview.propSourceNotFound", "절차형 3D 소품 원본을 찾지 못했어요."));
  return object;
}

function fitCameraToObject(
  THREE: typeof import("three"),
  object: Object3D,
  camera: import("three").PerspectiveCamera,
): number {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  if (bounds.isEmpty()) {
    camera.position.set(2.2, 1.6, 2.8);
    camera.lookAt(0, 0, 0);
    return 1;
  }
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  object.position.sub(center);
  object.updateMatrixWorld(true);
  const radius = Math.max(size.x, size.y, size.z, 0.25);
  camera.near = Math.max(0.001, radius / 100);
  camera.far = Math.max(100, radius * 100);
  camera.position.set(radius * 1.45, radius * 0.95, radius * 1.65);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  return radius;
}

function useIntersectionActivation(
  target: RefObject<HTMLElement | null>,
  immediate: boolean,
): boolean {
  const [active, setActive] = useState(immediate);
  useEffect(() => {
    if (immediate) {
      setActive(true);
      return undefined;
    }
    const element = target.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setActive(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setActive(true);
          observer.disconnect();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [immediate, target]);
  return active;
}

function ThreePreview({
  preview,
  mode,
  className,
  retainThumbnailRenderer,
}: {
  readonly preview: Extract<StudioUnifiedAssetRichPreview, { kind: "three" }>;
  readonly mode: "thumbnail" | "interactive";
  readonly className?: string;
  readonly retainThumbnailRenderer: boolean;
}) {
  const bt = useBilingual("StudioUnifiedAssetPreviewSurface");
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const active = useIntersectionActivation(hostRef, mode === "interactive");
  // cacheKey가 바뀌면 새 미리보기로 교체된다. 같은 모델의 라벨·부모 렌더는 로드를 다시 시작하지 않는다.
  const { cacheKey } = preview;
  const [source] = useState(preview.source);
  const [poster, setPoster] = useState(() => mode === "thumbnail" ? getThreePoster(cacheKey) : null);
  const [scrubbing, setScrubbing] = useState(false);
  const [requested, setRequested] = useState(!poster);
  const [attempt, setAttempt] = useState(0);
  const [degrees, setDegrees] = useState(0);
  const thumbnailRotationRef = useRef(0);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const needsRenderer = active && (mode === "interactive"
    || (retainThumbnailRenderer ? requested : !poster || scrubbing));
  const initialAutoRotate = useMemo(() => {
    if (mode !== "interactive" || typeof window === "undefined") return false;
    return typeof window.matchMedia !== "function"
      || !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, [mode]);
  const [autoRotate, setAutoRotate] = useState(initialAutoRotate);
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;

  useEffect(() => {
    requestRenderRef.current?.();
  }, [autoRotate]);

  useEffect(() => {
    if (!needsRenderer) return undefined;
    const hostNode = canvasHostRef.current;
    if (!hostNode) return undefined;
    const host: HTMLDivElement = hostNode;
    let cancelled = false;
    let frame = 0;
    let resizeObserver: ResizeObserver | null = null;
    let cleanObject: Object3D | null = null;
    let releaseSurfaces: (() => void) | undefined;
    let renderer: import("three").WebGLRenderer | null = null;
    let controls: import("three/examples/jsm/controls/OrbitControls.js").OrbitControls | null = null;
    let detachControlEvents: (() => void) | null = null;

    function release(contextLost = false) {
      if (cancelled) return;
      cancelled = true;
      requestRenderRef.current = null;
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      resizeObserver = null;
      detachControlEvents?.();
      detachControlEvents = null;
      controls?.dispose();
      controls = null;
      releaseSurfaces?.();
      releaseSurfaces = undefined;
      if (cleanObject) disposeObject(cleanObject);
      cleanObject = null;
      renderer?.domElement.removeEventListener("webglcontextlost", fail);
      renderer?.dispose();
      if (!contextLost) renderer?.forceContextLoss();
      renderer = null;
      host.replaceChildren();
    }

    function fail(event?: Event) {
      if (cancelled) return;
      release(event?.type === "webglcontextlost");
      setState("error");
    }

    async function start(): Promise<void> {
      setState("loading");
      try {
        const THREE = await import("three");
        if (cancelled) return;
        renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: mode === "thumbnail",
          powerPreference: mode === "thumbnail" ? "low-power" : "high-performance",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mode === "thumbnail" ? 1.25 : 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        renderer.shadowMap.enabled = mode === "interactive";
        renderer.domElement.className = retainThumbnailRenderer ? "size-full pointer-events-none" : "size-full touch-none";
        renderer.domElement.setAttribute("aria-hidden", "true");
        renderer.domElement.addEventListener("webglcontextlost", fail);
        host.replaceChildren(renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(mode === "thumbnail" ? "#eef2f7" : "#e8edf4");
        const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 1_000);
        // 한 번만 그리는 정지 썸네일은 추가 모듈과 버퍼를 만들지 않는다.
        // 표시 모듈을 준비하는 동안 모델도 읽고, 한쪽이 실패해도 생성된 모델은 회수한다.
        const [model, display] = await Promise.allSettled([
          createThreePreviewObject(source, () => cancelled),
          source.kind === "gltf" && (mode === "interactive" || retainThumbnailRenderer)
            ? import("./bg3d/studio-stage-turntable") : undefined,
        ]);
        if (model.status === "rejected") throw model.reason;
        const object = model.value;
        if (!object) {
          fail();
          return;
        }
        if (cancelled) {
          disposeObject(object);
          return;
        }
        cleanObject = object;
        if (display.status === "rejected") throw display.reason;
        const prepareDisplay = display.value?.prepareStageTurntable;
        const initialYaw = source.kind === "gltf" ? studioScenePropInitialYaw(source.url) ?? 0 : 0;
        const turntable = retainThumbnailRenderer || initialYaw ? new THREE.Group() : object;
        if (turntable !== object) turntable.add(object);
        scene.add(turntable);
        const radius = fitCameraToObject(THREE, object, camera);
        if (source.kind === "gltf") {
          releaseSurfaces = prepareDisplay?.(source.url, object, turntable === object ? scene : turntable);
        }

        scene.add(new THREE.HemisphereLight(0xffffff, 0x75839a, 2.25));
        const key = new THREE.DirectionalLight(0xffffff, 3.2);
        key.position.set(radius * 2.2, radius * 3.1, radius * 2.4);
        key.castShadow = mode === "interactive";
        scene.add(key);
        const rim = new THREE.DirectionalLight(0x9bc4ff, 1.45);
        rim.position.set(-radius * 2, radius * 1.3, -radius * 1.5);
        scene.add(rim);

        const resize = () => {
          if (!renderer) return;
          const width = Math.max(1, host.clientWidth || (mode === "thumbnail" ? 280 : 420));
          const height = Math.max(1, host.clientHeight || (mode === "thumbnail" ? 210 : 360));
          renderer.setSize(width, height, false);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
        };
        const render = () => {
          renderer?.render(scene, camera);
        };
        resize();
        // 원본의 중심을 잡은 뒤 받침만 돌린다. 포스터와 회전 조작의 0°가 같은 면이다.
        if (initialYaw) turntable.rotation.y = initialYaw;

        if (mode === "thumbnail") {
          const cached = getThreePoster(cacheKey);
          if (cached) {
            setPoster(cached);
          } else {
            render();
            if (cancelled) return;
            // 포스터를 인코딩하는 동안에도 선택한 모델은 이미 회전할 수 있다.
            void canvasToDataUrlAsync(renderer.domElement, "image/webp", 0.86).then(nextPoster => {
              if (cancelled) return;
              cacheThreePoster(cacheKey, nextPoster);
              setPoster(nextPoster);
            }, () => {
              if (!retainThumbnailRenderer) fail();
            });
          }
          const renderThumbnail = () => {
            frame = 0;
            if (cancelled || !renderer) return;
            turntable.rotation.y = initialYaw + thumbnailRotationRef.current;
            try {
              render();
            } catch {
              fail();
            }
          };
          const requestThumbnailRender = () => {
            if (cancelled || frame !== 0) return;
            frame = requestAnimationFrame(renderThumbnail);
          };
          requestRenderRef.current = requestThumbnailRender;
          resizeObserver = typeof ResizeObserver === "undefined"
            ? null
            : new ResizeObserver(() => {
              if (cancelled) return;
              resize();
              requestThumbnailRender();
            });
          resizeObserver?.observe(host);
          setState("ready");
          if (cached || thumbnailRotationRef.current !== 0) renderThumbnail();
          return;
        }

        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        if (cancelled || !renderer) return;
        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.075;
        controls.enablePan = false;
        controls.minDistance = radius * 0.55;
        controls.maxDistance = radius * 8;
        controls.autoRotateSpeed = 1.25;
        controls.target.set(0, 0, 0);
        controls.update();

        let interacting = false;
        let dampingFramesRemaining = 0;
        const renderInteractiveFrame = (): void => {
          frame = 0;
          if (cancelled || !renderer || !controls) return;
          controls.autoRotate = autoRotateRef.current;
          controls.update();
          render();
          if (interacting) dampingFramesRemaining = 18;
          else if (!autoRotateRef.current && dampingFramesRemaining > 0) dampingFramesRemaining -= 1;
          if (autoRotateRef.current || interacting || dampingFramesRemaining > 0) {
            requestInteractiveRender();
          }
        };
        const requestInteractiveRender = (): void => {
          if (cancelled || frame !== 0) return;
          frame = requestAnimationFrame(renderInteractiveFrame);
        };
        const handleInteractionStart = () => {
          interacting = true;
          requestInteractiveRender();
        };
        const handleInteractionEnd = () => {
          interacting = false;
          dampingFramesRemaining = 18;
          requestInteractiveRender();
        };
        const handleControlsChange = () => render();
        controls.addEventListener("start", handleInteractionStart);
        controls.addEventListener("end", handleInteractionEnd);
        controls.addEventListener("change", handleControlsChange);
        detachControlEvents = () => {
          controls?.removeEventListener("start", handleInteractionStart);
          controls?.removeEventListener("end", handleInteractionEnd);
          controls?.removeEventListener("change", handleControlsChange);
        };
        requestRenderRef.current = requestInteractiveRender;
        resizeObserver = typeof ResizeObserver === "undefined"
          ? null
          : new ResizeObserver(() => {
            resize();
            requestInteractiveRender();
          });
        resizeObserver?.observe(host);
        setState("ready");
        requestInteractiveRender();
      } catch {
        fail();
      }
    }

    void start();
    return release;
  }, [needsRenderer, mode, cacheKey, source, retainThumbnailRenderer, attempt]);

  const rotating = retainThumbnailRenderer && state !== "error";
  const showPoster = state !== "ready" || (!retainThumbnailRenderer && !scrubbing);
  const displayState = poster && showPoster && state !== "error" ? "ready" : state;

  function rotate(next: number) {
    const clamped = Math.max(-180, Math.min(180, Math.round(next)));
    if (retainThumbnailRenderer) {
      setRequested(true);
      setDegrees(clamped);
    }
    thumbnailRotationRef.current = clamped * Math.PI / 180;
    requestRenderRef.current?.();
  }

  function rotateAtPointer(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width > 0) rotate((event.clientX - bounds.left) / bounds.width * 360 - 180);
  }

  return (
    <div
      ref={hostRef}
      className={cn(
        "relative grid size-full min-h-32 place-items-center overflow-hidden bg-gradient-to-br from-raised via-panel to-canvas",
        rotating && "touch-pan-y cursor-ew-resize focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
        className,
      )}
      role={rotating ? "slider" : mode === "thumbnail" && !retainThumbnailRenderer ? "img" : "group"}
      aria-label={rotating ? `${preview.alt} ${bt("회전", "rotation")}` : preview.alt}
      aria-valuemin={rotating ? -180 : undefined}
      aria-valuemax={rotating ? 180 : undefined}
      aria-valuenow={rotating ? degrees : undefined}
      aria-valuetext={rotating ? `${degrees}°` : undefined}
      tabIndex={rotating ? 0 : undefined}
      onKeyDown={rotating ? event => {
        let next: number;
        switch (event.key) {
          case "ArrowLeft": case "ArrowDown": next = degrees - 15; break;
          case "ArrowRight": case "ArrowUp": next = degrees + 15; break;
          case "Home": next = -180; break;
          case "End": next = 180; break;
          default: return;
        }
        event.preventDefault();
        event.stopPropagation();
        rotate(next);
      } : undefined}
      onPointerEnter={mode === "thumbnail" ? () => {
        if (!retainThumbnailRenderer && poster) setState("loading");
        setScrubbing(true);
      } : undefined}
      onPointerLeave={mode === "thumbnail" ? () => setScrubbing(false) : undefined}
      onPointerCancel={mode === "thumbnail" ? () => setScrubbing(false) : undefined}
      onPointerDown={rotating ? event => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        rotateAtPointer(event);
      } : undefined}
      onPointerMove={mode === "thumbnail" && state !== "error" ? rotateAtPointer : undefined}
      data-studio-three-preview={preview.cacheKey}
      data-preview-mode={mode}
      data-preview-state={displayState}
      data-preview-scrubbing={scrubbing ? "true" : "false"}
    >
      <div ref={canvasHostRef} className="absolute inset-0" aria-hidden />
      {showPoster && poster ? (
        <img src={poster} alt="" className="pointer-events-none absolute inset-0 size-full object-contain" draggable={false} />
      ) : null}
      {displayState === "idle" || displayState === "loading" ? (
        <div className="absolute inset-0 grid place-items-center text-fg-3" aria-hidden>
          {state === "loading" ? (
            <span data-slot="skeleton" className="skeleton block size-3/4 max-h-40 max-w-40 rounded-2xl" />
          ) : (
            <span className="grid size-14 place-items-center rounded-2xl border border-line bg-panel/70 shadow-sm">
              <Box size={24} />
            </span>
          )}
        </div>
      ) : null}
      {state === "error" ? (
        <div className={cn("absolute inset-0 grid justify-items-center gap-2 p-2 text-center text-xs text-fg-2 [word-break:keep-all]", poster ? "content-end" : "content-center")}>
          {!poster && (
            <div role="status">
              <TriangleAlert size={22} className="mx-auto mb-2 text-warn" aria-hidden />
              <p className="font-semibold">{r3c07StatusText("studio.panelStatus.r3c07.unifiedPreview.previewFailed", "3D 미리보기를 표시하지 못했어요")}</p>
              <p className="mt-1">{bt("선택한 모델은 3D 편집기에서 계속 열 수 있어요.", "You can still open this model in the 3D editor.")}</p>
            </div>
          )}
          {retainThumbnailRenderer && (
            <button
              type="button"
              className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent"
              onClick={() => setAttempt(value => value + 1)}
            >
              {poster ? bt("회전 다시 시도", "Retry rotation") : bt("미리보기 다시 시도", "Retry preview")}
            </button>
          )}
        </div>
      ) : null}
      {mode === "thumbnail" && displayState === "ready" ? (
        <span
          className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full border border-line bg-panel/80 px-2 py-1 text-xs font-bold text-fg-2 shadow-sm"
          aria-hidden
        >
          <ActionIcon icon={Rotate3d} size={18} />
          {scrubbing ? bt("좌우로 움직여 회전", "Move sideways to rotate") : "360°"}
        </span>
      ) : null}
      {mode === "interactive" && state === "ready" ? (
        <button
          type="button"
          onClick={() => {
            const next = !autoRotateRef.current;
            autoRotateRef.current = next;
            setAutoRotate(next);
          }}
          aria-pressed={autoRotate}
          className="absolute bottom-3 right-3 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel/85 px-3 text-xs font-semibold text-fg shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ActionIcon icon={Rotate3d} />
          {autoRotate ? bt("자동 회전 끄기", "Stop rotating") : bt("자동 회전", "Auto-rotate")}
        </button>
      ) : null}
    </div>
  );
}

function GeneratedPoster({
  preview,
}: {
  readonly preview: Extract<StudioUnifiedAssetRichPreview, { kind: "generated-poster" }>;
}) {
  return (
    <div
      className="relative grid size-full place-items-center overflow-hidden bg-gradient-to-br from-accent-soft via-card to-raised p-4 text-center"
      role="img"
      aria-label={preview.alt}
      data-studio-generated-asset-poster="true"
    >
      <div className="absolute -right-10 -top-10 size-32 rounded-full border-[18px] border-accent/10" aria-hidden />
      <div className="absolute -bottom-12 -left-10 size-36 rotate-12 rounded-3xl bg-accent/10" aria-hidden />
      <div className="relative">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-accent/20 bg-panel/80 text-accent shadow-sm">
          <Box size={25} aria-hidden />
        </span>
        <p className="mt-3 line-clamp-2 text-sm font-bold text-fg">{preview.label}</p>
        <p className="mt-1 text-xs font-semibold text-fg-3">{preview.category}</p>
      </div>
    </div>
  );
}

export function StudioUnifiedAssetPreviewSurface({
  preview,
  mode = "thumbnail",
  className,
  retainThumbnailRenderer = false,
}: {
  readonly preview: StudioUnifiedAssetRichPreview;
  readonly mode?: "thumbnail" | "interactive";
  readonly className?: string;
  /** 한 번에 하나만 여는 원본 GLB에만 사용한다. 목록은 포스터가 준비되면 즉시 해제한다. */
  readonly retainThumbnailRenderer?: boolean;
}) {
  if (preview.kind === "three") {
    const retain = retainThumbnailRenderer && mode === "thumbnail" && preview.source.kind === "gltf";
    return (
      <ThreePreview
        key={`${mode}:${retain}:${preview.cacheKey}`}
        preview={preview}
        mode={mode}
        className={className}
        retainThumbnailRenderer={retain}
      />
    );
  }
  if (preview.kind === "scene-template") {
    return (
      <div
        className={cn("size-full overflow-hidden bg-card p-2", className)}
        data-studio-template-preview="true"
      >
        <StudioSceneTemplateMap summary={preview.summary} label={preview.alt} />
      </div>
    );
  }
  if (preview.kind === "image") {
    return (
      <div className={cn("size-full overflow-hidden bg-canvas", className)}>
        <img
          src={preview.src}
          alt={preview.alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-contain"
        />
      </div>
    );
  }
  if (preview.kind === "svg") {
    // 벡터 요소는 원고 종이 위 잉크(#16100c) 선화라 어두운 바탕에서는 선이 사라진다.
    // 장면 템플릿 미리보기와 같이 테마와 무관한 흰 종이로 고정한다.
    return (
      <div className={cn("size-full overflow-hidden bg-card p-2", className)}>
        <img
          src={svgToDataUrl(preview.svg)}
          alt={preview.alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-contain"
        />
      </div>
    );
  }
  return <GeneratedPoster preview={preview} />;
}

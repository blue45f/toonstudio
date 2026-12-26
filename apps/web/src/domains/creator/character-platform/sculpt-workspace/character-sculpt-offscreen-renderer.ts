/**
 * 셰이퍼 카드 실제 렌더 썸네일의 공유 오프스크린 렌더러 — 헤어 카드(A-07)와 얼굴 파츠 카드(G11)가 같이 쓴다.
 *
 * - WebGL 컨텍스트는 화면 밖 캔버스 하나뿐이다. 작업마다 크기 · 톤 매핑만 맞춰 다시 쓴다.
 * - 요청은 한 줄로 세워 차례로 그린다. 작업 앞에서 한 프레임(얼굴 카드는 유휴 시간까지) 양보해 편집기 입력을
 *   막지 않고, 시작 전에 취소된 요청은 그리지 않고 건너뛴다.
 * - 결과 캐시는 키별 LRU 다. 밀려나거나 비울 때 객체 URL 을 해제한다.
 *
 * three.js 를 정적으로 가져오므로 카드 모듈은 이 파일을 처음 필요할 때만 지연 로드한다.
 */
import * as THREE from "three";

interface CharacterShaperOffscreenSize {
  readonly width: number;
  readonly height: number;
}

/** 시작 전에 취소된 작업의 결과. 캐시하지 않고, 다시 보이면 새로 요청한다. */
export const CHARACTER_SHAPER_OFFSCREEN_CANCELLED: unique symbol = Symbol("character-shaper-offscreen-cancelled");
type CharacterShaperOffscreenCancelled = typeof CHARACTER_SHAPER_OFFSCREEN_CANCELLED;

interface CharacterShaperOffscreenJobOptions {
  /** 시작 전에 abort 되면 작업을 건너뛴다(이미 시작한 작업은 끝까지 그린다). */
  readonly signal?: AbortSignal;
  /** true 면 프레임 양보 뒤 브라우저 유휴 시간까지 기다린다(첫 화면 렌더를 막지 않는 카드용). */
  readonly idle?: boolean;
}

let renderer: THREE.WebGLRenderer | null = null;
let rendererFailed = false;
let queue: Promise<unknown> = Promise.resolve();

/** 새 요청이 들어오면 직전 생성 실패만 해제한다. 사용 중인 얼굴·헤어 렌더러는 보존한다. */
export function allowCharacterShaperOffscreenRetry(): void {
  rendererFailed = false;
}

/**
 * 공유 렌더러를 돌려주고 캔버스를 `size` 로 맞춘다. WebGL 이 없는 환경이면 null(호출자는 도해를 유지).
 * 톤 매핑 · 색 공간은 작업마다 호출자가 정한다.
 */
export function acquireCharacterShaperOffscreenRenderer(size: CharacterShaperOffscreenSize): THREE.WebGLRenderer | null {
  if (renderer?.getContext().isContextLost()) {
    // 이미 소실된 컨텍스트에는 강제 해제를 다시 요청하지 않는다.
    renderer.dispose();
    renderer = null;
  }
  if (!renderer && !rendererFailed) {
    if (typeof document === "undefined") return null;
    let context: WebGL2RenderingContext | null = null;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      // 브라우저가 API를 노출해도 정책이나 장치 상태에 따라 컨텍스트 생성은 막힐 수 있다.
      const options = { alpha: true, antialias: true, preserveDrawingBuffer: true };
      const candidate = canvas.getContext("webgl2", options);
      if (!candidate || !("createVertexArray" in candidate)) {
        rendererFailed = true;
        return null;
      }
      context = candidate;
      renderer = new THREE.WebGLRenderer({ canvas, context, ...options });
      renderer.setPixelRatio(1);
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } catch (error) {
      // 생성 도중 실패해도 이 썸네일이 확보한 컨텍스트는 남겨두지 않는다.
      if (renderer) resetCharacterShaperOffscreenRenderer();
      else context?.getExtension("WEBGL_lose_context")?.loseContext();
      rendererFailed = true;
      console.warn("[character-shaper] 카드 썸네일 렌더러를 만들 수 없어 도해를 표시해요.", error);
      return null;
    }
  }
  if (!renderer) return null;
  const canvas = renderer.domElement;
  if (canvas.width !== size.width || canvas.height !== size.height) renderer.setSize(size.width, size.height, false);
  return renderer;
}

/**
 * 공유 컨텍스트를 버린다. 모델이 바뀌어 머리 복제본이 사라질 때 그 모델의 텍스처 · 버퍼를 이 컨텍스트에서 한 번에
 * 놓기 위해 쓴다. 다음 요청이 새 컨텍스트를 만든다. 반드시 큐 안에서(그리는 도중이 아닐 때) 부른다.
 */
export function resetCharacterShaperOffscreenRenderer(): void {
  const current = renderer;
  renderer = null;
  rendererFailed = false;
  if (!current) return;
  current.dispose();
  current.forceContextLoss();
}

let idleBatchCount = 0;

function waitForTurn(idle: boolean): Promise<void> {
  if (idle) {
    idleBatchCount = (idleBatchCount + 1) % 4;
    if (idleBatchCount !== 0) return Promise.resolve();
  }
  return new Promise((resolve) => {
    const afterFrame = () => resolve();
    // 4장 묶음마다 1프레임만 양보해 9~12장 얼굴·표정 카드가 ~150ms 안에 빠르게 완성되도록 한다.
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(afterFrame);
    else setTimeout(afterFrame, 0);
  });
}

/**
 * 작업을 공유 큐 끝에 세운다. 앞 작업이 끝나야 시작하고, 한 번에 하나만 돈다. 시작 전에 `signal` 이 abort 되면
 * 기다리지 않고 `CHARACTER_SHAPER_OFFSCREEN_CANCELLED` 로 끝난다. 작업이 던진 오류는 이 호출에만 전해지고 큐는 이어진다.
 */
export function enqueueCharacterShaperOffscreenJob<T>(
  job: () => T | Promise<T>,
  options: CharacterShaperOffscreenJobOptions = {},
): Promise<T | CharacterShaperOffscreenCancelled> {
  const { signal, idle = false } = options;
  const run = queue.then(async () => {
    if (signal?.aborted) return CHARACTER_SHAPER_OFFSCREEN_CANCELLED;
    await waitForTurn(idle);
    if (signal?.aborted) return CHARACTER_SHAPER_OFFSCREEN_CANCELLED;
    return job();
  });
  queue = run.catch(() => null);
  return run;
}

/** 카드의 사진을 데이터 URL로 인코딩한다. 객체 URL만 가능한 환경에서는 캐시가 해제를 맡는다. */
export async function encodeCharacterShaperCanvas(
  canvas: Partial<Pick<HTMLCanvasElement, "toBlob" | "toDataURL">>,
): Promise<string | null> {
  const canReadBlob = typeof FileReader === "function";
  if (typeof canvas.toBlob === "function" && (canReadBlob || typeof canvas.toDataURL !== "function")) {
    // 호출 즉시 현재 픽셀을 기록한다. 직렬 큐가 완료를 기다리므로 실패 시에도 같은 캔버스를 읽는다.
    const toBlob = canvas.toBlob.bind(canvas);
    const blob = await new Promise<Blob | null>((resolve) => toBlob(resolve, "image/webp", 0.9));
    if (blob?.size && canReadBlob) {
      const url = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.readAsDataURL(blob);
      });
      if (url) return url;
    }
    if (blob?.size && typeof canvas.toDataURL !== "function" && typeof URL !== "undefined"
      && typeof URL.createObjectURL === "function") return URL.createObjectURL(blob);
  }
  if (typeof canvas.toDataURL === "function") {
    const webp = canvas.toDataURL("image/webp", 0.9);
    if (webp && webp !== "data:,") return webp;
    const png = canvas.toDataURL("image/png");
    if (png && png !== "data:,") return png;
  }
  return null;
}

function revokeWhenSettled(pending: Promise<string | null>): void {
  void pending.then((url) => {
    if (url && url.startsWith("blob:") && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
  }, () => undefined);
}

/** 썸네일 URL 의 키별 LRU 캐시. 밀려나거나 지워진 항목의 객체 URL 은 결과가 나온 뒤 해제한다. */
export class CharacterShaperThumbnailCache {
  private readonly entries = new Map<string, Promise<string | null>>();

  constructor(private readonly limit: number) {}

  get size(): number {
    return this.entries.size;
  }

  /** 있으면 가장 최근으로 올리고 돌려준다. */
  get(key: string): Promise<string | null> | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, value: Promise<string | null>): void {
    const previous = this.entries.get(key);
    if (previous && previous !== value) revokeWhenSettled(previous);
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      const stale = this.entries.get(oldest);
      this.entries.delete(oldest);
      if (stale) revokeWhenSettled(stale);
    }
  }

  /** 항목을 빼고 객체 URL 을 해제한다(실패한 렌더를 다시 시도하게 할 때). */
  delete(key: string): void {
    const stale = this.entries.get(key);
    if (!stale) return;
    this.entries.delete(key);
    revokeWhenSettled(stale);
  }

  clear(): void {
    for (const stale of this.entries.values()) revokeWhenSettled(stale);
    this.entries.clear();
  }
}

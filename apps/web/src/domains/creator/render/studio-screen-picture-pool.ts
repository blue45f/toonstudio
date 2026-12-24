/**
 * 큰 그림을 화면에 필요한 만큼만 풀어 쥐고 있는 곳.
 *
 * 원고에 든 그림은 인쇄 해상도라 화면에 필요한 화소의 수십 배인 일이 흔하다. 브라우저는 그런 그림을 그릴 때 전체를 풀고 줄이는데, 푼 그림을 쥐는
 * 자리가 정해져 있어서 그림이 많으면 화면을 그릴 때마다 되풀이한다. 350dpi 원고 한 쪽(그림 41장, 10억 화소)에서는 한 번 그리는 데 몇 초가 들었다.
 *
 * 그림마다 두 장까지 쥔다. 전체를 작게 줄인 바탕은 늘 두고, 확대해서 모자라면 보이는 곳만 자세히 푼 그림을 하나 더 만든다. 푸는 일은 브라우저가 다른
 * 스레드에서 한다. 쥐는 화소의 합은 페이지 전체로 정해 두고, 넘으면 모두를 고르게 덜 자세히 만든다.
 */

/** 원본 화소로 잰 네모. */
export interface StudioPictureArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 원본의 `area`를 줄인 그림. */
export interface StudioPictureSheet {
  readonly bitmap: ImageBitmap;
  readonly area: StudioPictureArea;
  /** 원본 화소 하나에 둔 화소(한 변). */
  readonly share: number;
}

/** 화면에 보이는 곳과, 거기에 드는 비율. */
export interface StudioPictureNeed {
  readonly area: StudioPictureArea;
  readonly share: number;
}

/** 자세한 그림을 만들어 달라는 청. */
interface DetailRequest extends StudioPictureNeed {
  /** 채우려던 비율. 자리가 모자라 덜 자세히 만들어도 같은 것을 다시 만들지 않는다. */
  readonly wantedShare: number;
}

export interface StudioScreenPictureEntry {
  readonly src: string;
  /** 원본의 화소 수. */
  readonly width: number;
  readonly height: number;
  /** 다시 그릴 때가 되면 부른다. */
  readonly notify: () => void;
  /** 배율 1에서 놓인 자리를 채우는 화소 수. */
  wanted: number;
  base: StudioPictureSheet | null;
  detail: StudioPictureSheet | null;
  /** 마지막으로 그릴 때 바탕으로 모자랐던 곳. 모자라지 않았으면 null이다. */
  need: StudioPictureNeed | null;
  /** 마지막으로 청한 자세한 그림. */
  request: DetailRequest | null;
  /** 만들기를 마친 청. */
  made: DetailRequest | null;
  /** 지금 푸는 것. 바탕이면 `"base"`이다. */
  making: DetailRequest | "base" | null;
  /** 바탕을 만들지 못했으면 원본을 그린다. */
  isFailed: boolean;
  blob: Blob | null;
}

const PNG_DATA_URL = "data:image/png;base64,";
/** 이보다 작은 그림은 금방 풀리므로 맡지 않는다. */
const MIN_PIXELS = 262_144;
/** 맡은 그림의 원본 화소를 합쳐 이만큼(128MiB)이 안 되면 브라우저가 다 쥐고 있을 수 있어 원본을 그대로 그린다. */
const ACTIVE_PIXELS = 33_554_432;
/** 화면에서는 화소가 이 비율까지 모자라도 된다. */
export const STUDIO_PICTURE_TOLERANCE = 0.7;
/** 바탕 한 장의 최대 화소 수. 화면 하나를 채우고 남는다. */
const MAX_BASE_PIXELS = 4_194_304;
/** 보이는 곳의 둘레까지 자세히 만들어 두는 배수. 조금 옮겨도 다시 만들지 않는다. */
const MAX_MARGIN = 1.5;
/** 화면이 이만큼(ms) 가만히 있으면 자세한 그림을 만든다. 계속 움직여도 `MAX_WAIT`마다 한 번은 만든다. */
const SETTLE = 150;
const MAX_WAIT = 600;
/**
 * 그림이 이어서 만들어질 때, 다시 그린 뒤 쉬는 시간. 적어도 `REST`(ms)이고, 그리는 데 걸린 시간의 `REST_SHARE`배다.
 *
 * 큰 원고는 한 번 그리는 데 1초를 넘기도 한다. 하나 만들 때마다 그리면 화면만 막히고, 그동안에는 다음 그림도 청하지 못한다.
 */
const REST = 500;
const REST_SHARE = 3;

/** 메모리가 4GB 이하라고 알리는 기기인지. 알리지 않는 브라우저는 넉넉하다고 본다. */
function isSmallDevice(): boolean {
  const memory: unknown = Reflect.get(globalThis.navigator, "deviceMemory");
  return typeof memory === "number" && memory <= 4;
}
/** 쥐고 있는 화소의 최대(512MiB, 메모리가 작은 기기에서는 절반). */
const maxPixels = (): number => (isSmallDevice() ? 67_108_864 : 134_217_728);
/** 한꺼번에 푸는 그림의 수. 큰 그림 하나를 푸는 데 200MB쯤이 든다. */
const maxParallel = (): number => (isSmallDevice() ? 1 : 3);

const entries = new Set<StudioScreenPictureEntry>();
const changed = new Set<StudioScreenPictureEntry>();
let running = 0;
let isActive = false;
/** 알린 뒤 아직 화면이 그려지지 않았는지. */
let isDrawing = false;
let restUntil = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
let waitingSince = 0;

const pixelsOf = ({ bitmap }: StudioPictureSheet): number => bitmap.width * bitmap.height;
const sum = <T>(items: Iterable<T>, value: (item: T) => number): number => {
  let total = 0;
  for (const item of items) total += value(item);
  return total;
};
const covers = (outer: StudioPictureArea, inner: StudioPictureArea): boolean =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;

/** PNG 데이터 URL의 원본 크기. PNG가 아니거나 머리가 깨졌으면 null이다. */
export function readStudioPngSize(src: string): { readonly width: number; readonly height: number } | null {
  if (!src.startsWith(PNG_DATA_URL)) return null;
  let head: string;
  try { head = atob(src.slice(PNG_DATA_URL.length, PNG_DATA_URL.length + 32)); } catch { return null; }
  if (head.length < 24 || head.slice(1, 4) !== "PNG" || head.slice(12, 16) !== "IHDR") return null;
  const read = (at: number) => [0, 1, 2, 3].reduce((value, index) => value * 256 + head.charCodeAt(at + index), 0);
  const [width, height] = [read(16), read(20)];
  return width > 0 && height > 0 ? { width, height } : null;
}

/** 맡을 만한 그림인지. */
export function isStudioScreenPictureCandidate(size: { readonly width: number; readonly height: number } | null): boolean {
  return size !== null && size.width * size.height >= MIN_PIXELS && typeof createImageBitmap === "function";
}

function decodeBase64(text: string): Uint8Array<ArrayBuffer> {
  const native = Uint8Array as Uint8ArrayConstructor & { readonly fromBase64?: (text: string) => Uint8Array<ArrayBuffer> };
  if (native.fromBase64) return native.fromBase64(text);
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** 원본의 `area`를 `share`배로 줄여 푼다. <img>에서 바로 만들면 본 스레드에서 풀어 화면이 멈추므로 Blob에서 만든다. */
async function decode(entry: StudioScreenPictureEntry, { area, share }: StudioPictureNeed): Promise<StudioPictureSheet> {
  entry.blob ??= new Blob([decodeBase64(entry.src.slice(PNG_DATA_URL.length))], { type: "image/png" });
  const bitmap = await createImageBitmap(entry.blob, area.x, area.y, area.width, area.height, {
    resizeWidth: Math.max(1, Math.round(area.width * share)),
    resizeHeight: Math.max(1, Math.round(area.height * share)),
    resizeQuality: "medium",
  });
  return { bitmap, area, share };
}

/** 바탕의 크기. 페이지의 바탕을 모두 합쳐 한도의 절반을 넘지 않게 고르게 줄인다. */
function basePlan(entry: StudioScreenPictureEntry): StudioPictureNeed {
  const wanted = ({ wanted }: StudioScreenPictureEntry) => Math.min(wanted, MAX_BASE_PIXELS);
  const room = Math.min(1, maxPixels() / 2 / Math.max(1, sum(entries, wanted)));
  return {
    area: { x: 0, y: 0, width: entry.width, height: entry.height },
    share: Math.min(1, Math.sqrt((wanted(entry) * room) / (entry.width * entry.height))),
  };
}

const nextFrame = (callback: () => void): void => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(callback);
  else setTimeout(callback, 16);
};

function flush(): void {
  const ready = [...changed];
  changed.clear();
  for (const entry of ready) entry.notify();
}

/** 만들던 것이 모두 끝났으면 바로, 이어지고 있으면 쉰 뒤에 알린다. */
function flushWhenDue(): void {
  const started = performance.now();
  if (changed.size === 0 || isDrawing || (running > 0 && started < restUntil)) return;
  isDrawing = true;
  flush();
  // 화면은 다음 프레임에 그린다. 그 뒤의 첫 작업에서 걸린 시간을 잰다.
  nextFrame(() => {
    setTimeout(() => {
      const ended = performance.now();
      isDrawing = false;
      restUntil = ended + Math.max(REST, (ended - started) * REST_SHARE);
      flushWhenDue();
    });
  });
}

/** 다음에 풀 것. 바탕이 먼저이고, 자세한 그림은 위에 놓인 것부터다. 글자와 선이 대개 위에 있어 흐린 것이 먼저 눈에 띈다. */
function nextWork(): { readonly entry: StudioScreenPictureEntry; readonly work: DetailRequest | "base" } | null {
  if (!isActive) return null;
  for (const entry of entries) if (entry.base === null && entry.making === null && !entry.isFailed) return { entry, work: "base" };
  for (const entry of [...entries].reverse()) {
    if (entry.request !== null && entry.request !== entry.made && entry.request !== entry.making) return { entry, work: entry.request };
  }
  return null;
}

async function make(entry: StudioScreenPictureEntry, work: DetailRequest | "base"): Promise<void> {
  entry.making = work;
  let sheet: StudioPictureSheet | null = null;
  try { sheet = await decode(entry, work === "base" ? basePlan(entry) : work); } catch { /* 아래에서 원본이나 바탕을 그대로 쓴다. */ }
  const isCurrent = entry.making === work;
  if (isCurrent) entry.making = null;
  // 푸는 동안 그림을 놓았거나, 화면이 바뀌어 다른 곳을 청했다.
  if (!isCurrent || !isActive || !entries.has(entry) || (work !== "base" && entry.request !== work)) { sheet?.bitmap.close(); return; }
  if (work === "base") {
    entry.base = sheet;
    entry.isFailed = sheet === null;
  } else {
    entry.made = work;
    if (sheet === null) return;
    entry.detail?.bitmap.close();
    entry.detail = sheet;
  }
  changed.add(entry);
}

function pump(): void {
  while (running < maxParallel()) {
    const next = nextWork();
    if (next === null) return;
    running += 1;
    void make(next.entry, next.work).then(() => {
      running -= 1;
      pump();
      flushWhenDue();
    });
  }
}

function dropDetail(entry: StudioScreenPictureEntry): void {
  entry.detail?.bitmap.close();
  entry.detail = null;
  entry.request = null;
  entry.made = null;
}

/** 지금 쥔 그림이나 만들고 있는 그림이 이만큼을 채우는지. */
const isMet = ({ request }: StudioScreenPictureEntry, need: StudioPictureNeed): boolean =>
  request !== null && covers(request.area, need.area) && need.share * STUDIO_PICTURE_TOLERANCE <= request.wantedShare;

function grow({ x, y, width, height }: StudioPictureArea, margin: number, entry: StudioScreenPictureEntry): StudioPictureArea {
  const [addX, addY] = [(width * (margin - 1)) / 2, (height * (margin - 1)) / 2];
  const [left, top] = [Math.max(0, Math.floor(x - addX)), Math.max(0, Math.floor(y - addY))];
  return {
    x: left, y: top,
    width: Math.min(entry.width, Math.ceil(x + width + addX)) - left,
    height: Math.min(entry.height, Math.ceil(y + height + addY)) - top,
  };
}

/** 화면이 멎으면 보이는 곳을 자세히 만들고, 확대를 풀어 필요 없어진 것은 놓는다. */
function settle(): void {
  settleTimer = undefined;
  const lacking: { readonly entry: StudioScreenPictureEntry; readonly need: StudioPictureNeed }[] = [];
  for (const entry of entries) {
    if (entry.need === null) dropDetail(entry);
    else lacking.push({ entry, need: entry.need });
  }
  const room = maxPixels() - sum(entries, ({ base }) => (base ? pixelsOf(base) : 0));
  const spare = room / Math.max(1, sum(lacking, ({ need: { area, share } }) => area.width * area.height * share ** 2));
  for (const { entry, need } of lacking) {
    if (isMet(entry, need)) continue;
    entry.request = {
      area: grow(need.area, Math.min(MAX_MARGIN, Math.max(1, Math.sqrt(spare))), entry),
      share: Math.min(1, need.share * Math.min(1, Math.sqrt(spare))),
      wantedShare: need.share,
    };
  }
  pump();
}

/** 그릴 때 보이는 곳과 필요한 비율을 알린다. 바탕으로 충분하면 null이다. */
export function noteStudioPictureNeed(entry: StudioScreenPictureEntry, need: StudioPictureNeed | null): void {
  entry.need = need;
  if (need === null ? entry.detail === null && entry.request === null : isMet(entry, need)) return;
  const now = performance.now();
  if (settleTimer === undefined) waitingSince = now;
  else clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, Math.max(0, Math.min(SETTLE, waitingSince + MAX_WAIT - now)));
}

/** 그림이 늘거나 줄어 켜지거나 꺼질 때를 살핀다. */
function reconsider(): void {
  const wasActive = isActive;
  isActive = sum(entries, ({ width, height }) => width * height) >= ACTIVE_PIXELS;
  // 같은 때에 놓인 그림들의 합을 보고 바탕의 크기를 정하도록, 모두 맡은 뒤에 시작한다.
  if (isActive) queueMicrotask(pump);
  if (isActive === wasActive) return;
  for (const entry of entries) {
    if (!isActive) releaseSheets(entry);
    changed.add(entry);
  }
  flush();
}

function releaseSheets(entry: StudioScreenPictureEntry): void {
  dropDetail(entry);
  entry.base?.bitmap.close();
  entry.base = null;
  entry.making = null;
}

/** 그림을 맡는다. 돌려준 함수로 놓는다. */
export function addStudioScreenPicture(entry: StudioScreenPictureEntry): () => void {
  entries.add(entry);
  reconsider();
  return () => {
    entries.delete(entry);
    changed.delete(entry);
    releaseSheets(entry);
    entry.need = null;
    entry.blob = null;
    reconsider();
  };
}

let holds = 0;

/** 출력이 페이지를 기다리는 동안에는 화면용 그림을 기다리지 않고 원본으로 보인다. 돌려준 함수로 끝낸다. */
export function holdStudioScreenPictures(): () => void {
  let isHeld = true;
  holds += 1;
  for (const entry of entries) changed.add(entry);
  flush();
  return () => {
    if (isHeld) holds -= 1;
    isHeld = false;
  };
}

/** 그림을 보여도 되는지. 큰 그림을 원본으로 먼저 그리면 그때마다 화면이 멈추므로, 바탕이 생길 때까지 기다린다. */
export function isStudioScreenPictureReady({ base, isFailed }: StudioScreenPictureEntry): boolean {
  return !isActive || holds > 0 || isFailed || base !== null;
}

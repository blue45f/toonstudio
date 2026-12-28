/**
 * 큰 그림을 화면에 필요한 만큼만 풀어 쥐고 있는 곳.
 *
 * 원고에 든 그림은 인쇄 해상도라 화면에 필요한 화소의 수십 배인 일이 흔하다. 브라우저는 그런 그림을 그릴 때 전체를 풀고 줄이는데, 푼 그림을 쥐는
 * 자리가 정해져 있어서 그림이 많으면 화면을 그릴 때마다 되풀이한다. 350dpi 원고 한 쪽(그림 41장, 10억 화소)에서는 한 번 그리는 데 몇 초가 들었다.
 *
 * 그림마다 두 장까지 쥔다. 전체를 작게 줄인 바탕은 늘 두고, 확대해서 모자라면 보이는 곳만 자세히 푼 그림을 하나 더 만든다. 푸는 일은 브라우저가 다른
 * 스레드에서 한다. 쥐는 화소의 합은 페이지 전체로 정해 두고, 넘으면 모두를 고르게 덜 자세히 만든다.
 *
 * 같은 그림을 그리는 노드들은 함께 쓴다. 클리핑의 기준은 자르는 모양으로도 그려지고, 같은 소재는 여러 번 놓인다. 마지막 노드가 사라져도 잠시 더 쥔다.
 * 지우개를 들거나 레이어를 껐다 켜면 노드가 새로 만들어지는데, 그때마다 다시 풀면 그림이 그동안 비어 보인다.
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

/** 화면에 보이는 곳과, 거기에 두고 싶은 비율(원본보다 자세할 수는 없으므로 1까지). */
export interface StudioPictureNeed {
  readonly area: StudioPictureArea;
  readonly share: number;
}

/** 자세한 그림을 만들어 달라는 청. */
interface DetailRequest extends StudioPictureNeed {
  /** 채우려던 비율. 자리가 모자라 덜 자세히 만들어도 같은 것을 다시 만들지 않는다. */
  readonly wantedShare: number;
}

/** 그림을 그리는 노드 하나. */
export interface StudioScreenPictureUser {
  readonly src: string;
  /** 원본의 화소 수. */
  readonly width: number;
  readonly height: number;
  /** 다시 그릴 때가 되면 부른다. */
  readonly notify: () => void;
  /** 배율 1에서 놓인 자리에 두고 싶은 화소 수. */
  wanted: number;
  /** 마지막으로 그릴 때 바탕으로 모자랐던 곳. 모자라지 않았으면 null이고, 놓인 뒤로 그린 적이 없으면 undefined다. */
  need: StudioPictureNeed | null | undefined;
}

/** 맡은 그림 하나. */
interface Picture extends Pick<StudioScreenPictureUser, "src" | "width" | "height"> {
  readonly users: Set<StudioScreenPictureUser>;
  base: StudioPictureSheet | null;
  detail: StudioPictureSheet | null;
  /** 마지막으로 청한 자세한 그림. */
  request: DetailRequest | null;
  /** 만들기를 마친 청. */
  made: DetailRequest | null;
  /** 지금 푸는 것. 바탕이면 `"base"`이다. */
  making: { readonly work: DetailRequest | "base" } | null;
  /** 바탕을 만들지 못했으면 원본을 그린다. */
  isFailed: boolean;
  blob: Blob | null;
  /** 마지막 노드가 사라진 뒤 놓을 때까지의 타이머. */
  leaving: ReturnType<typeof setTimeout> | undefined;
}

const PNG_DATA_URL = "data:image/png;base64,";
/** 이보다 작은 그림은 금방 풀리므로 맡지 않는다. */
const MIN_PIXELS = 262_144;
/** 맡은 그림의 원본 화소를 합쳐 이만큼(128MiB)이 안 되면 브라우저가 다 쥐고 있을 수 있어 원본을 그대로 그린다. */
const ACTIVE_PIXELS = 33_554_432;
/**
 * 자리를 꼭 채우는 화소의 이 배수(한 변)로 만들고 싶다. 자리가 모자라면 덜 촘촘해진다.
 *
 * 브라우저는 그림을 줄여 풀 때와 그것을 제자리에 놓을 때 이웃한 화소를 섞는다. 꼭 맞는 크기로 만들면 선과 글자가 원본을 바로 그린 것보다
 * 흐리고, 두 배로 만들면 그만큼 또렷하다.
 */
export const STUDIO_PICTURE_DENSITY = 2;
/**
 * 멎은 화면에서도 이 배수까지는 모자라거나 남아도 그대로 쓴다. 꼭 드는 화소의 1.6배는 있으니 눈에 띄지 않는다. 배율이나 그림의 수가 조금
 * 바뀔 때마다 모두 다시 풀지 않는다.
 */
export const STUDIO_PICTURE_SLACK = 1.25;
/** 움직이는 동안에는 이만큼까지 참는다. */
const MOVING_SLACK = 1.4;
/** 놓인 크기가 커져 바탕이 두고 싶은 것의 이만큼(한 변)도 안 되면 크게 다시 만든다. 움직이는 동안에는 바탕만 보이기도 한다. */
const LEAST_BASE = 1 / 3;
/** 화소 수를 반올림해 한도를 살짝 넘은 것은 넘은 것으로 보지 않는다. */
const ROUNDING = 1.02;
/** 바탕 한 장의 최대 화소 수. */
const MAX_BASE_PIXELS = 16_777_216;
/** 보이는 곳의 둘레까지 자세히 만들어 두는 배수. 자리가 모자라도 `MIN_MARGIN`은 둔다. 조금 옮길 때마다 모두 다시 풀면 멎을 때마다 몇 초씩 든다. */
const MIN_MARGIN = 1.2;
const MAX_MARGIN = 1.5;
/** 화면이 이만큼(ms) 가만히 있으면 자세한 그림을 만든다. 계속 움직여도 `MAX_WAIT`마다 한 번은 만든다. */
const SETTLE = 150;
const MAX_WAIT = 600;
/** 마지막 노드가 사라진 그림을 더 쥐는 시간(ms). 레이어를 껐다가 다시 켜도 비지 않는다. 자리가 모자라면 먼저 놓는다. */
const KEEP = 20_000;
const MAX_KEPT_ENTRIES = 16;
/** 노드가 떠난 원본 문자열과 Blob도 화소와 별개로 묶는다. */
const MAX_KEPT_SOURCE_BYTES = 32 * 1024 * 1024;
/**
 * 그림이 이어서 만들어질 때, 다시 그린 뒤 쉬는 시간. 적어도 `REST`(ms)이고, 그리는 데 걸린 시간의 `REST_SHARE`배다.
 *
 * 큰 원고는 한 번 그리는 데 1초를 넘기도 한다. 하나 만들 때마다 그리면 화면만 막히고, 그동안에는 다음 그림도 청하지 못한다.
 */
const REST = 500;
const REST_SHARE = 3;

/** 메모리가 4GB 이하라고 알리는 기기인지. 알리지 않는 브라우저에서는 손가락으로 쓰는 기기(iPad 따위)면 그렇다고 본다. */
function isSmallDevice(): boolean {
  const memory: unknown = Reflect.get(globalThis.navigator, "deviceMemory");
  return typeof memory === "number" ? memory <= 4 : globalThis.navigator.maxTouchPoints > 1;
}
/** 쥐고 있는 화소의 최대(512MiB, 메모리가 작은 기기에서는 절반). */
const maxPixels = (): number => (isSmallDevice() ? 67_108_864 : 134_217_728);
/** 한꺼번에 푸는 그림의 수. 큰 그림 하나를 푸는 데 200MB쯤이 든다. */
const maxParallel = (): number => (isSmallDevice() ? 1 : 3);

const pictures = new Map<string, Picture>();
/** 노드가 쓰는 그림. 그릴 때마다 수 MB짜리 글로 찾지 않는다. */
const pictureOf = new WeakMap<StudioScreenPictureUser, Picture>();
const changed = new Set<Picture>();
let running = 0;
let isActive = false;
/** 알린 뒤 아직 화면이 그려지지 않았는지. */
let isDrawing = false;
let restUntil = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
let waitingSince = 0;
/** 자세한 그림이 모자란다고 마지막으로 알린 때. */
let lackingAt = 0;

const pixelsOf = ({ bitmap }: StudioPictureSheet): number => bitmap.width * bitmap.height;
const sum = <T>(items: Iterable<T>, value: (item: T) => number): number => {
  let total = 0;
  for (const item of items) total += value(item);
  return total;
};
const isShown = ({ users }: Picture): boolean => users.size > 0;
const shownPictures = (): readonly Picture[] => [...pictures.values()].filter(isShown);
const heldPixels = ({ base, detail }: Picture): number => (base ? pixelsOf(base) : 0) + (detail ? pixelsOf(detail) : 0);
const requestedPixels = (need: StudioPictureNeed | null): number =>
  need ? Math.max(1, Math.round(need.area.width * need.share)) * Math.max(1, Math.round(need.area.height * need.share)) : 0;
const plannedPixels = ({ base, request }: Picture): number => (base ? pixelsOf(base) : 0) + requestedPixels(request);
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
async function decode(picture: Picture, { area, share }: StudioPictureNeed): Promise<StudioPictureSheet> {
  picture.blob ??= new Blob([decodeBase64(picture.src.slice(PNG_DATA_URL.length))], { type: "image/png" });
  const bitmap = await createImageBitmap(picture.blob, area.x, area.y, area.width, area.height, {
    resizeWidth: Math.max(1, Math.round(area.width * share)),
    resizeHeight: Math.max(1, Math.round(area.height * share)),
    resizeQuality: "medium",
  });
  return { bitmap, area, share };
}

/** 자리가 넉넉할 때 바탕에 둘 화소 수. */
const wantedOf = ({ users, width, height }: Picture): number => Math.min(MAX_BASE_PIXELS, width * height, Math.max(0, ...[...users].map(({ wanted }) => wanted)));

/** 바탕의 크기. 페이지의 바탕을 모두 합쳐 한도의 절반을 넘지 않게 고르게 줄인다. */
function planBases(): (picture: Picture) => StudioPictureNeed {
  const room = Math.min(1, maxPixels() / 2 / Math.max(1, sum(shownPictures(), wantedOf)));
  return (picture) => ({
    area: { x: 0, y: 0, width: picture.width, height: picture.height },
    share: Math.sqrt((wantedOf(picture) * room) / (picture.width * picture.height)),
  });
}

/** 바탕이 한참 모자란지. 작게 놓았던 그림을 키우면 그렇다. */
const isBaseShort = (picture: Picture, { share }: StudioPictureSheet): boolean =>
  share < Math.sqrt(wantedOf(picture) / (picture.width * picture.height)) * LEAST_BASE;

const nextFrame = (callback: () => void): void => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(callback);
  else setTimeout(callback, 16);
};

function flush(): void {
  const users = [...changed].flatMap((picture) => [...picture.users]);
  changed.clear();
  for (const user of users) user.notify();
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

type PictureWork = { readonly picture: Picture; readonly work: DetailRequest | "base" };

/** 작은 기기에서는 새 바탕의 자리를 미리 분배해, 더 작게 만들 그림을 먼저 교체한다. 기존 그림은 교체가 끝날 때까지 그대로 표시한다. */
function reserveBaseGrowth(shown: readonly Picture[], picture: Picture, next: StudioPictureNeed): PictureWork | null {
  const growth = requestedPixels(next) - (picture.base ? pixelsOf(picture.base) : 0);
  if (!isSmallDevice() || growth <= 0) return null;
  if (sum(shown, plannedPixels) + growth > maxPixels() * ROUNDING) {
    const lacking = shown.flatMap(item => {
      const need = needOf(item);
      return need ? [{ picture: item, need }] : [];
    });
    const basePixels = sum(shown, item => item.base ? pixelsOf(item.base) : 0) + growth;
    const spare = detailSpare(lacking, Math.max(0, maxPixels() - basePixels));
    for (const { picture: item, need } of lacking) {
      if (!item.base || !item.detail || !item.request) continue;
      const work = desiredDetailRequest(item, need, spare);
      // 바탕으로만 되돌리거나 새 자세한 그림을 만드는 일은 종전 정착 절차에서만 한다.
      if (work.share > item.base.share * STUDIO_PICTURE_SLACK && requestedPixels(work) < requestedPixels(item.request)) item.request = work;
    }
  }
  // 예약된 축소를 모두 끝낸 뒤 바탕을 추가한다. 실패한 청은 made로 표시되므로 되풀이하지 않는다.
  const shrinking = shown.flatMap(item => item.detail && item.request && item.making === null && item.request !== item.made && requestedPixels(item.request) < pixelsOf(item.detail)
    ? [{ picture: item, work: item.request }] : []);
  shrinking.sort((a, b) => requestedPixels(a.work) - requestedPixels(b.work));
  return shrinking[0] ?? null;
}

/** 다음에 풀 것. 바탕이 먼저이고, 자세한 그림은 위에 놓인 것부터다. 글자와 선이 대개 위에 있어 흐린 것이 먼저 눈에 띈다. */
function nextWork(): PictureWork | null {
  if (!isActive) return null;
  const shown = shownPictures();
  const plan = planBases();
  // 그림이 하나씩 늘면 먼저 만든 바탕이 제 몫보다 크다. 합이 한도를 넘었으면 그런 것부터 줄여 만든다.
  const isOver = sum(shown, ({ base }) => (base ? pixelsOf(base) : 0)) > (maxPixels() / 2) * ROUNDING;
  for (const picture of shown) {
    if (picture.making !== null || picture.isFailed) continue;
    const { base } = picture;
    if (base === null || (isOver && base.share > plan(picture).share * STUDIO_PICTURE_SLACK) || (isBaseShort(picture, base) && plan(picture).share > base.share * STUDIO_PICTURE_SLACK)) {
      return reserveBaseGrowth(shown, picture, plan(picture)) ?? { picture, work: "base" };
    }
  }
  for (const picture of [...shown].reverse()) {
    if (picture.request !== null && picture.request !== picture.made && picture.request !== picture.making?.work) return { picture, work: picture.request };
  }
  return null;
}

/** 그리는 노드가 없는 그림을, 쥔 화소가 `limit`을 넘지 않을 때까지 떠난 차례대로 놓는다. */
function freeKept(limit: number): void {
  let held = sum(pictures.values(), heldPixels);
  for (const picture of [...pictures.values()]) {
    if (held <= limit) return;
    if (isShown(picture)) continue;
    held -= heldPixels(picture);
    drop(picture);
  }
}

async function make(picture: Picture, work: DetailRequest | "base"): Promise<void> {
  const job = { work };
  picture.making = job;
  let sheet: StudioPictureSheet | null = null;
  try { sheet = await decode(picture, work === "base" ? planBases()(picture) : work); } catch { /* 아래에서 원본이나 바탕을 그대로 쓴다. */ }
  const isCurrent = picture.making === job;
  if (isCurrent) picture.making = null;
  // 푸는 동안 그림을 놓았거나, 화면이 바뀌어 다른 곳을 청했다.
  if (!isCurrent || !isActive || pictures.get(picture.src) !== picture || (work !== "base" && picture.request !== work)) { sheet?.bitmap.close(); return; }
  if (work === "base") {
    // 줄여 만들다 실패하면 먼저 만든 바탕을 그대로 쓴다. 다시 해도 같으므로 또 풀지 않는다.
    picture.isFailed = sheet === null;
    if (sheet !== null) {
      picture.base?.bitmap.close();
      picture.base = sheet;
      // 새 바탕이 이미 배정된 자세한 그림의 자리를 먹으면, 다음 확대 조작을 기다리지 않고 다시 나눈다.
      if (sum(shownPictures(), plannedPixels) > maxPixels() * ROUNDING) settleSoon();
    }
  } else {
    picture.made = work;
    if (sheet === null) return;
    picture.detail?.bitmap.close();
    picture.detail = sheet;
  }
  freeKept(maxPixels());
  trimKeptSources();
  if (pictures.get(picture.src) === picture) changed.add(picture);
}

function pump(): void {
  while (running < maxParallel()) {
    const next = nextWork();
    if (next === null) return;
    // 보이지 않는 따뜻한 캐시 때문에 디코딩 순간 메모리가 넘지 않도록 먼저 자리를 비운다.
    if (isSmallDevice()) freeKept(Math.max(0, maxPixels() - requestedPixels(next.work === "base" ? planBases()(next.picture) : next.work)));
    running += 1;
    void make(next.picture, next.work).then(() => {
      running -= 1;
      pump();
      flushWhenDue();
    });
  }
}

function dropDetail(picture: Picture): void {
  picture.detail?.bitmap.close();
  picture.detail = null;
  picture.request = null;
  picture.made = null;
}

function releaseSheets(picture: Picture): void {
  dropDetail(picture);
  picture.base?.bitmap.close();
  picture.base = null;
  picture.making = null;
  picture.isFailed = false;
}

function drop(picture: Picture): void {
  clearTimeout(picture.leaving);
  releaseSheets(picture);
  pictures.delete(picture.src);
  changed.delete(picture);
}

const unite = (a: StudioPictureNeed, b: StudioPictureNeed): StudioPictureNeed => {
  const [x, y] = [Math.min(a.area.x, b.area.x), Math.min(a.area.y, b.area.y)];
  const width = Math.max(a.area.x + a.area.width, b.area.x + b.area.width) - x;
  const height = Math.max(a.area.y + a.area.height, b.area.y + b.area.height) - y;
  return { area: { x, y, width, height }, share: Math.max(a.share, b.share) };
};
/** 그리는 노드 모두에 드는 것. 바탕으로 충분하면 null이고, 놓인 뒤로 그린 적이 없는 노드뿐이면 undefined다. */
function needOf({ users }: Picture): StudioPictureNeed | null | undefined {
  const needs = [...users].map(({ need }) => need);
  const lacking = needs.filter((need) => need !== null && need !== undefined);
  if (lacking.length > 0) return lacking.reduce(unite);
  return needs.includes(null) ? null : undefined;
}

/** 지금 쥔 그림이나 만들고 있는 그림이 이만큼을 채우는지. 자리가 모자라 덜 자세히 만든 것도 채운 것이다. */
const isMet = ({ request }: Picture, need: StudioPictureNeed, slack: number): boolean =>
  request !== null && covers(request.area, need.area) && need.share <= request.wantedShare * slack;

function grow({ x, y, width, height }: StudioPictureArea, margin: number, picture: Picture): StudioPictureArea {
  const [addX, addY] = [(width * (margin - 1)) / 2, (height * (margin - 1)) / 2];
  const [left, top] = [Math.max(0, Math.floor(x - addX)), Math.max(0, Math.floor(y - addY))];
  return {
    x: left, y: top,
    width: Math.min(picture.width, Math.ceil(x + width + addX)) - left,
    height: Math.min(picture.height, Math.ceil(y + height + addY)) - top,
  };
}

function detailSpare(lacking: readonly { readonly picture: Picture; readonly need: StudioPictureNeed }[], room: number): number {
  return Math.sqrt(room / Math.max(1, sum(lacking, ({ picture, need }) => {
    const { width, height } = grow(need.area, MIN_MARGIN, picture);
    return width * height * need.share ** 2;
  })));
}

function desiredDetailRequest(picture: Picture, need: StudioPictureNeed, spare: number): DetailRequest {
  return { area: grow(need.area, Math.min(MAX_MARGIN, MIN_MARGIN * Math.max(1, spare)), picture), share: need.share * Math.min(1, spare), wantedShare: need.share };
}

/** 화면이 멎으면 보이는 곳을 자세히 만들고, 확대를 풀어 필요 없어진 것은 놓는다. */
function settle(): void {
  settleTimer = undefined;
  const shown = shownPictures();
  const lacking: { readonly picture: Picture; readonly need: StudioPictureNeed }[] = [];
  for (const picture of shown) {
    const need = needOf(picture);
    if (need) lacking.push({ picture, need });
    else if (need === null) dropDetail(picture);
  }
  const isMoving = performance.now() - lackingAt < SETTLE - 10;
  const slack = isMoving ? MOVING_SLACK : STUDIO_PICTURE_SLACK;
  const room = Math.max(0, maxPixels() - sum(shown, ({ base }) => (base ? pixelsOf(base) : 0)));
  const overBudget = sum(shown, plannedPixels) > maxPixels() * ROUNDING;
  const spare = detailSpare(lacking, room);
  for (const { picture, need } of lacking) {
    const work = desiredDetailRequest(picture, need, spare);
    const { share, area } = work;
    const made = picture.request?.share ?? 0;
    // 평소에는 조금 더 자세한 그림을 그대로 쓰되, 실제로 자리가 모자라면 그 여유를 허용하지 않는다.
    const mustShrink = overBudget && requestedPixels({ area, share }) < requestedPixels(picture.request);
    if (!mustShrink && isMet(picture, need, slack) && share <= made * slack && (spare >= 1 || made <= share * slack)) continue;
    // 바탕이 아직 없거나, 자리가 모자라 바탕보다 나을 것이 별로 없다.
    if (picture.base === null || share <= picture.base.share * STUDIO_PICTURE_SLACK) { dropDetail(picture); continue; }
    picture.request = work;
  }
  pump();
  if (isMoving) settleSoon();
}

function settleSoon(): void {
  const now = performance.now();
  if (settleTimer === undefined) waitingSince = now;
  else clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, Math.max(0, Math.min(SETTLE, waitingSince + MAX_WAIT - now)));
}

/** 그릴 때 보이는 곳과 필요한 비율을 알린다. 바탕으로 충분하면 null이다. */
export function noteStudioPictureNeed(user: StudioScreenPictureUser, need: StudioPictureNeed | null): void {
  user.need = need;
  const picture = pictureOf.get(user);
  if (picture === undefined || (need === null ? picture.request === null : isMet(picture, need, STUDIO_PICTURE_SLACK))) return;
  if (need !== null) lackingAt = performance.now();
  settleSoon();
}

/** 그림이 놓인 크기가 바뀌었다. 화면이 멎으면 바탕이 모자라지 않는지 다시 본다. */
export function resizeStudioScreenPicture(user: StudioScreenPictureUser, wanted: number): void {
  user.wanted = wanted;
  if (isActive && pictureOf.has(user)) settleSoon();
}

/** 그림이 늘거나 줄어 켜지거나 꺼질 때를 살핀다. */
function reconsider(): void {
  const wasActive = isActive;
  // 끌 때는 잠시 더 쥔 그림까지 센다. 그림 하나를 고치는 사이에 꺼졌다 켜지면 모두 다시 풀게 된다.
  isActive = sum(wasActive ? pictures.values() : shownPictures(), ({ width, height }) => width * height) >= ACTIVE_PIXELS;
  // 같은 때에 놓인 그림들의 합을 보고 바탕의 크기를 정하도록, 모두 맡은 뒤에 시작한다.
  if (isActive) queueMicrotask(pump);
  if (isActive === wasActive) return;
  for (const picture of [...pictures.values()]) {
    if (!isActive) releaseSheets(picture);
    if (isShown(picture)) changed.add(picture);
    else drop(picture);
  }
  flush();
}

/** 아직 디코드하지 않은 그림도 긴 수명 동안 원본을 무제한 잡지 않게 한다. */
function trimKeptSources(): void {
  const kept = [...pictures.values()].filter(picture => !isShown(picture));
  const sourceBytes = ({ src, blob }: Picture) => 2 * src.length + (blob?.size ?? 0);
  let bytes = sum(kept, sourceBytes);
  let count = kept.length;
  for (const picture of kept) {
    if (count <= MAX_KEPT_ENTRIES && bytes <= MAX_KEPT_SOURCE_BYTES) break;
    count -= 1;
    bytes -= sourceBytes(picture);
    drop(picture);
  }
}

/** 마지막 노드가 사라진 그림을 조금 더 쥔다. */
function keep(picture: Picture): void {
  if (!isActive) { drop(picture); return; }
  // 떠난 차례대로 놓도록 맨 뒤로 옮긴다.
  pictures.delete(picture.src);
  pictures.set(picture.src, picture);
  picture.leaving = setTimeout(() => { drop(picture); reconsider(); }, KEEP);
  trimKeptSources();
}

/** 그림을 맡는다. 돌려준 함수로 놓는다. */
export function addStudioScreenPicture(user: StudioScreenPictureUser): () => void {
  const { src, width, height } = user;
  const picture = pictures.get(src)
    ?? { src, width, height, users: new Set(), base: null, detail: null, request: null, made: null, making: null, isFailed: false, blob: null, leaving: undefined };
  pictures.set(src, picture);
  clearTimeout(picture.leaving);
  picture.users.add(user);
  pictureOf.set(user, picture);
  user.need = undefined;
  reconsider();
  return () => {
    if (!picture.users.delete(user)) return;
    pictureOf.delete(user);
    if (!isShown(picture)) keep(picture);
    reconsider();
    // 자리가 났으니 덜 자세히 만들었던 것을 다시 본다.
    if (isActive && shownPictures().some(({ request }) => request !== null)) settleSoon();
  };
}

/** 노드가 그릴 그림. 아직 없으면 null이다. */
export function studioScreenPictureSheets(user: StudioScreenPictureUser): { readonly base: StudioPictureSheet | null; readonly detail: StudioPictureSheet | null } {
  return pictureOf.get(user) ?? { base: null, detail: null };
}

let holds = 0;

/** 출력이 페이지를 기다리는 동안에는 화면용 그림을 기다리지 않고 원본으로 보인다. 돌려준 함수로 끝낸다. */
export function holdStudioScreenPictures(): () => void {
  let isHeld = true;
  holds += 1;
  for (const picture of pictures.values()) changed.add(picture);
  flush();
  return () => {
    if (isHeld) holds -= 1;
    isHeld = false;
  };
}

const isPrepared = ({ base, isFailed }: Picture): boolean => isFailed || base !== null;

/** 그림을 보여도 되는지. 큰 그림을 원본으로 먼저 그리면 그때마다 화면이 멈추므로, 바탕이 생길 때까지 기다린다. */
export function isStudioScreenPictureReady(user: StudioScreenPictureUser): boolean {
  if (!isActive || holds > 0) return true;
  const picture = pictureOf.get(user) ?? pictures.get(user.src);
  return picture !== undefined && isPrepared(picture);
}

/** 탭이 백그라운드로 갈 때 보이지 않는 그림과 다시 만들 수 있는 Blob 캐시를 비워 Jetsam 압력을 줄인다. */
export function trimStudioScreenPicturePoolForBackground(): void {
  for (const picture of [...pictures.values()]) {
    if (!isShown(picture)) {
      drop(picture);
      continue;
    }
    picture.blob = null;
  }
}

/** 바탕을 기다리거나, 다 만들었지만 다시 그리기를 기다리느라 아직 보이지 않는 그림이 있는지. */
export function hasPendingStudioScreenPictures(): boolean {
  return isActive && holds === 0 && (changed.size > 0 || shownPictures().some((picture) => !isPrepared(picture)));
}

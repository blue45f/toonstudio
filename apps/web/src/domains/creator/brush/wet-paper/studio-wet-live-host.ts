/**
 * 그리는 획의 라이브 진행기 — 먹과 물감이 획을 그리는 동안 번지고, 획이 끝나면 정착 굽기의 그림으로 이어진다.
 *
 * 획(요소 id와 대칭 변형 번호)마다 세션 하나를 둔다. 초안 렌더가 새 dab을 가져오면 그 자리에서 놓고 그려 돌려주므로
 * 붓을 따라오는 그림에는 기다림이 없다. 흘리고 마르는 일만 타이머에서 조금씩 한다: 한 번에 8ms 안팎 일하고 그 두 배를
 * 쉬어, 다시 그리는 시간까지 합쳐도 입력을 막지 않는다.
 *
 * 정착 굽기는 끝난 획의 평균 굵기로 칸 크기를 정한다. 그리는 동안에는 평균을 모르므로 지금까지의 몸통 굵기로 정하되,
 * 펜이 닿으며 눌리는 획 초반에는 굵기가 달라질 때마다 칸을 다시 잡고 그동안의 번짐을 되풀이한다. 칸이 다르면 번지는
 * 폭도 달라, 손을 뗀 뒤 최종 그림으로 바뀔 때 획이 갑자기 넓어지거나 좁아진다.
 *
 * 갈필은 칸이 놓인 자리까지 결을 정한다. 단숨에 길게 그은 획은 첫 점만 보고 잡은 칸으로는 최종 그림과 다른 결이
 * 나오므로, 한 차례에 두 배 넘게 자라면 칸을 다시 잡는다. 천천히 자란 획은 이미 보인 결이 바뀌지 않게 그대로 둔다.
 *
 * 획이 커밋되면 같은 키로 찾아온 렌더가 세션을 이어받는다. 남은 dab을 놓고 마를 때까지 더 번지다가, 최종 그림이 준비돼
 * 있으면 서서히 바꾼 뒤 세션을 닫는다. 저장된 원고를 열 때는 세션이 없으므로 처음부터 최종 그림만 쓴다. 여기서 만든
 * 그림은 화면에만 쓰고, 최종 결과와 그 캐시에는 손대지 않는다.
 */

import { createStudioDryLiveStroke } from "./studio-dry-live-stroke";
import { createStudioWetLiveSpread } from "./studio-wet-live-spread";
import { createStudioWetLiveSurface, createWetLiveCanvas } from "./studio-wet-live-surface";
import { advanceWetPaperBristleFieldBuild } from "./studio-wet-paper-bristle";
import {
  normalizeStudioWetPaperBakeRequestKey,
  studioWetPaperBakeEnvironmentCacheSuffix,
} from "./studio-wet-paper-program-ids";

import type { StudioWetPaperEnvironment } from "@toonstudio/contracts/studio-wet-paper-environment";
import type { StudioWetLiveSource } from "./studio-wet-live-ink";
import type { StudioWetLiveSurface } from "./studio-wet-live-surface";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";
import type { StudioWetPaperCanvasBake } from "./studio-wet-paper-host";
import type { StudioWetPaperBakeProgramId } from "./studio-wet-paper-program-ids";

export interface StudioWetLiveStroke {
  /** 요소 id와 대칭 변형 번호. 초안과 커밋된 획이 같은 키를 쓴다. */
  readonly key: string;
  readonly programId: StudioWetPaperBakeProgramId;
  readonly seed: number;
  readonly color: string;
  readonly wetPaperEnvironment?: StudioWetPaperEnvironment;
  /** 레인 재질까지 적용한 dab 계획. */
  readonly dabs: readonly WetPaperInputDab[];
}

export interface StudioWetLiveDraft extends StudioWetLiveStroke {
  /** 앞에서부터 다시 바뀌지 않는 dab 수. 그 뒤는 미리보기 끝점이다. */
  readonly stableDabCount: number;
  /** 계획을 처음부터 다시 세울 때마다 바뀌는 번호. */
  readonly generation: number;
  /** 함께 그리는 대칭 획 수. */
  readonly copies: number;
}

export interface StudioWetLiveViewer {
  /** 이 그림을 쓰는 렌더(인스턴스와 변형 번호). */
  readonly id: string;
  /** 다른 그림으로 바뀌었다. 다시 렌더해 새 그림을 받아 간다. */
  readonly onChange: () => void;
  /** 받아 간 그림의 내용이 바뀌었다. 그 자리에서 다시 그린다. */
  readonly onFrame: () => void;
}

const STEP_MS = 1000 / 30;
/** 번진 모습을 화면에 옮기는 간격. */
const FRAME_MS = 66;
/** 밀린 스텝을 한꺼번에 따라잡는 상한. 넘으면 번짐이 느려질 뿐이다. */
const MAX_STEPS = 6;
const SLICE_MS = 8;
/** 일한 시간의 이만큼을 쉰다. */
const REST_RATIO = 2;
const PAINT_PIXELS = 8_192;
/** 최종 그림이 준비된 뒤에도 마를 때까지 기다려 주는 시간. */
const LINGER_MS = 2_500;
const FADE_FRAMES = 8;
/** 보는 화면이 없어진 뒤 이어받기를 기다리는 시간(초안과 커밋된 획은 서로 다른 렌더 인스턴스다). */
const GRACE_MS = 1_000;
/** 함께 번지게 하는 대칭 획 수. 넘으면 일부만 번지지 않도록 모두 기본 워시로 둔다. */
const MAX_COPIES = 4;
const MAX_SESSIONS = 8;
/** 획을 시작하고 이만큼 동안은 굵기가 달라지면 칸을 다시 잡는다. 그 뒤로는 되풀이할 번짐이 길어 그대로 둔다. */
const YOUNG_MS = 400;
/** 몸통 굵기가 칸을 정한 굵기에서 이만큼 벗어나면 다시 잡는다. 갈필은 칸이 바뀌면 결이 통째로 바뀌어 더 참는다. */
const RADIUS_TOLERANCE = 0.1;
const DRY_RADIUS_TOLERANCE = 0.25;
/** 갈필이 한 차례에 이 배수 넘게 자라면 칸을 다시 잡는다. */
const DRY_REGROWTH = 2;

interface LiveInk {
  readonly source: StudioWetLiveSource;
  place(dabs: readonly WetPaperInputDab[], stable: number): void;
  /** 붓을 뗐다. 끝난 획에 맞춰 모자란 물과 먹을 이어서 준다. */
  lift(dabs: readonly WetPaperInputDab[]): void;
  /** 한 스텝 흘린다. 더 흐를 것이 없으면 false 다. */
  step(): boolean;
}

type Picture = { -readonly [Field in keyof StudioWetPaperCanvasBake]: StudioWetPaperCanvasBake[Field] };

interface Session {
  readonly key: string;
  /** 프로그램·시드·환경·색. 하나라도 다르면 다른 획이다. */
  readonly identity: string;
  readonly generation: number;
  readonly openedAt: number;
  ink: LiveInk;
  surface: StudioWetLiveSurface;
  /** 칸을 정할 때의 몸통 굵기. */
  coreRadiusPx: number;
  /** 지난번에 그린 dab 수(미리보기 포함). */
  drawn: number;
  /** 지금까지 흘린 스텝 수. */
  flowed: number;
  readonly viewers: Map<string, StudioWetLiveViewer>;
  /** 화면이 들고 있는 그림. 캔버스를 넓혀도 같은 객체라, 받아 간 쪽은 언제나 지금 모습을 그린다. */
  picture: Picture | null;
  placed: number;
  firstDab: WetPaperInputDab | null;
  lastDab: WetPaperInputDab | null;
  settled: boolean;
  /** 마지막으로 렌더가 그림을 받아 간 때. */
  shownAt: number;
  steppedAt: number;
  /** 다음 차례. 할 일이 없으면 Infinity 다. */
  due: number;
  steps: number;
  dry: boolean;
  /** 그린 것 가운데 화면이 아직 보이지 않은 것이 있는가. */
  unseen: boolean;
  final: StudioWetPaperCanvasBake | null;
  finalAt: number;
  fade: { readonly blend: (share: number) => void; left: number } | null;
}

const sessions = new Map<string, Session>();
const notices = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let timerAt = 0;
let restUntil = 0;
let prepared: Promise<void> | null = null;

const now = (): number => globalThis.performance?.now() ?? 0;

function identityOf(stroke: StudioWetLiveStroke): string | null {
  if (!Number.isFinite(stroke.seed)) return null;
  const request = normalizeStudioWetPaperBakeRequestKey({
    seed: stroke.seed, phase: "settled", programId: stroke.programId, wetPaperEnvironment: stroke.wetPaperEnvironment,
  });
  return request && `${request.programId}|${request.seed}${studioWetPaperBakeEnvironmentCacheSuffix(request)}|${stroke.color}`;
}

/** `from`번째부터 센 core dab의 평균 굵기. */
function meanCore(dabs: readonly WetPaperInputDab[], from: number): number | null {
  let count = 0;
  let radius = 0;
  for (let index = from; index < dabs.length; index += 1) {
    const dab = dabs[index];
    if (dab?.role !== "core" || !(dab.radius > 0) || !Number.isFinite(dab.radius + dab.opacity)) continue;
    count += 1;
    radius += dab.radius;
  }
  return count > 0 ? radius / count : null;
}

/** 획 뒤쪽 절반의 평균 굵기. 펜이 닿으며 눌리는 구간과 dab마다의 흔들림을 거른다. */
const bodyCore = (dabs: readonly WetPaperInputDab[]): number | null =>
  meanCore(dabs, Math.floor(dabs.length / 2)) ?? meanCore(dabs, 0);

const isDry = (stroke: StudioWetLiveStroke): boolean => stroke.programId === "chu-tai-dry-brush";

function openInk(stroke: StudioWetLiveStroke, coreRadiusPx: number): LiveInk | null {
  const { programId, wetPaperEnvironment } = stroke;
  if (isDry(stroke)) {
    const dry = createStudioDryLiveStroke({ seed: Math.floor(stroke.seed) | 0, dabs: stroke.dabs });
    return dry && { source: dry, place: dry.place, lift: () => undefined, step: () => false };
  }
  const spread = createStudioWetLiveSpread({ programId, wetPaperEnvironment, coreRadiusPx });
  if (!spread) return null;
  let placed = 0;
  return {
    source: spread,
    place(dabs, stable) {
      spread.deposit(dabs, placed, stable);
      placed = Math.max(placed, stable);
    },
    lift: spread.lift,
    step: spread.step,
  };
}

function openSession(draft: StudioWetLiveDraft, identity: string, coreRadiusPx: number): Session | null {
  const surface = createStudioWetLiveSurface(draft.color);
  const ink = surface && openInk(draft, coreRadiusPx);
  if (!surface || !ink) return null;
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = [...sessions.values()].find((session) => session.settled || session.viewers.size === 0);
    if (!oldest) return null;
    // 렌더 도중이므로 그 자리에서 알리지 않는다.
    for (const viewer of oldest.viewers.values()) notices.add(viewer.onChange);
    sessions.delete(oldest.key);
  }
  const at = now();
  const session: Session = {
    key: draft.key, identity, generation: draft.generation, openedAt: at, ink, surface, coreRadiusPx,
    drawn: draft.dabs.length, flowed: 0, viewers: new Map(), picture: null, placed: 0, firstDab: null, lastDab: null, settled: false,
    shownAt: at, steppedAt: at, due: Infinity, steps: 0, dry: true, unseen: false,
    final: null, finalAt: 0, fade: null,
  };
  sessions.set(draft.key, session);
  return session;
}

function syncPicture(session: Session, bake: StudioWetPaperCanvasBake | null): void {
  if (!bake) session.picture = null;
  else if (session.picture) Object.assign(session.picture, bake);
  else session.picture = { ...bake };
}

function attach(session: Session, viewer: StudioWetLiveViewer): void {
  if (session.viewers.size === 0) session.due = Math.min(session.due, now());
  session.viewers.set(viewer.id, viewer);
  session.shownAt = now();
}

/** 획이 자라 지금 칸이 맞지 않는가. */
function outgrown(session: Session, stroke: StudioWetLiveStroke, coreRadiusPx: number): boolean {
  if (isDry(stroke) && stroke.dabs.length > DRY_REGROWTH * session.drawn) return true;
  if (now() - session.openedAt > YOUNG_MS) return false;
  return Math.abs(coreRadiusPx / session.coreRadiusPx - 1) > (isDry(stroke) ? DRY_RADIUS_TOLERANCE : RADIUS_TOLERANCE);
}

/** 칸이 맞지 않게 됐으면 다시 잡고, 지금까지 놓고 흘린 순서를 되풀이한다. */
function refit(session: Session, stroke: StudioWetLiveStroke, coreRadiusPx: number | null, stable: number): void {
  if (!coreRadiusPx || !outgrown(session, stroke, coreRadiusPx)) return;
  const surface = createStudioWetLiveSurface(stroke.color);
  const ink = surface && openInk(stroke, coreRadiusPx);
  if (!surface || !ink) return;
  for (let step = 1; step <= session.flowed; step += 1) {
    ink.place(stroke.dabs, Math.round((stable * step) / session.flowed));
    ink.step();
  }
  session.ink = ink;
  session.surface = surface;
  session.coreRadiusPx = coreRadiusPx;
}

/** 새 dab을 놓고 그 자리를 바로 그린다. */
function place(session: Session, dabs: readonly WetPaperInputDab[], stable: number): void {
  const { ink, surface } = session;
  ink.place(dabs, stable);
  session.drawn = dabs.length;
  const last = dabs[stable - 1];
  if (stable > session.placed && last) {
    session.firstDab ??= { ...(dabs[0] ?? last) };
    session.lastDab = { ...last };
    session.placed = stable;
  }
  surface.mark(ink.source, true);
  surface.paint(ink.source, 0);
  syncPicture(session, surface.bake());
  if (session.dry) {
    session.dry = false;
    session.steppedAt = now();
    session.due = session.steppedAt + STEP_MS;
  }
}

const sameDab = (left: WetPaperInputDab | null | undefined, right: WetPaperInputDab | null): boolean =>
  right === null || (left?.x === right.x && left.y === right.y && left.radius === right.radius
    && left.opacity === right.opacity && left.role === right.role);

/** 커밋된 계획이 이미 놓은 dab을 그대로 잇는가. */
function continuesPlan(session: Session, dabs: readonly WetPaperInputDab[]): boolean {
  return (session.settled ? dabs.length === session.placed : dabs.length >= session.placed)
    && sameDab(dabs[0], session.firstDab) && sameDab(dabs[session.placed - 1], session.lastDab);
}

/** 라이브 그림에서 최종 그림으로 넘어갈 캔버스를 만든다. 두 그림이 모두 들어가고 최종 그림의 픽셀 눈금을 쓴다. */
function startFade(session: Session, final: StudioWetPaperCanvasBake): boolean {
  const live = session.picture;
  const columns = "width" in final.image && typeof final.image.width === "number" ? final.image.width : 0;
  if (!live || columns <= 0) return false;
  const pixelPx = final.width / columns;
  const left = Math.max(0, Math.ceil((final.x - live.x) / pixelPx));
  const top = Math.max(0, Math.ceil((final.y - live.y) / pixelPx));
  const x = final.x - left * pixelPx;
  const y = final.y - top * pixelPx;
  const width = Math.ceil((Math.max(final.x + final.width, live.x + live.width) - x) / pixelPx);
  const height = Math.ceil((Math.max(final.y + final.height, live.y + live.height) - y) / pixelPx);
  const sheet = createWetLiveCanvas(width, height);
  if (!sheet) return false;
  const { canvas, context } = sheet;
  context.drawImage(live.image, (live.x - x) / pixelPx, (live.y - y) / pixelPx, live.width / pixelPx, live.height / pixelPx);
  session.fade = {
    left: FADE_FRAMES,
    // 지금 그림을 그만큼 걷어내고 최종 그림을 그만큼 더한다. 두 장을 겹쳐 그리면 가운데가 비쳐 보이지만, 한 장 안에서
    // 섞으면 알파의 합이 그대로여서 옅어졌다 돌아오지 않는다.
    blend(share) {
      context.globalAlpha = share;
      context.globalCompositeOperation = "destination-out";
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = "lighter";
      context.drawImage(final.image, left, top, final.width / pixelPx, final.height / pixelPx);
    },
  };
  syncPicture(session, { image: canvas, x, y, width: width * pixelPx, height: height * pixelPx });
  return true;
}

function closeAndTell(session: Session): void {
  sessions.delete(session.key);
  for (const viewer of session.viewers.values()) viewer.onChange();
}

/** 세션이 할 일 한 단위: 한 스텝, 블록 몇 개, 또는 화면에 옮기고 다음 차례 정하기. */
function advance(session: Session, at: number): void {
  const { ink, surface, fade } = session;
  if (session.viewers.size === 0) {
    sessions.delete(session.key);
    return;
  }
  if (session.steps > 0) {
    session.steps -= 1;
    if (ink.step()) {
      session.flowed += 1;
      surface.mark(ink.source);
    } else {
      session.steps = 0;
      session.dry = true;
    }
    return;
  }
  if (!fade && surface.pending() > 0) {
    if (surface.paint(ink.source, PAINT_PIXELS) > 0) session.unseen = true;
    syncPicture(session, surface.bake());
    return;
  }
  if (fade) {
    if (fade.left === 0) {
      closeAndTell(session);
      return;
    }
    // 남은 장면 수의 역수만큼씩 섞으면 처음부터 끝까지 고르게 바뀐다.
    fade.blend(1 / fade.left);
    fade.left -= 1;
    session.unseen = true;
  } else if (session.final && (session.dry || at - session.finalAt >= LINGER_MS)) {
    if (!startFade(session, session.final)) closeAndTell(session);
    return;
  }
  // 방금 렌더가 그림을 받아 갔으면(포인터가 움직이는 중) 다음 렌더가 보일 것이므로 따로 그리지 않는다.
  if (session.unseen && at - session.shownAt >= FRAME_MS) {
    session.unseen = false;
    for (const viewer of session.viewers.values()) viewer.onFrame();
  }
  if (session.dry && !session.unseen && !session.fade) {
    session.due = Infinity;
    return;
  }
  session.due = at + FRAME_MS;
  if (!session.dry && !session.fade) {
    session.steps = Math.min(MAX_STEPS, Math.max(1, Math.round((at + FRAME_MS - session.steppedAt) / STEP_MS)));
    session.steppedAt = at + FRAME_MS;
  }
}

function run(): void {
  timer = null;
  const start = now();
  const told = [...notices];
  notices.clear();
  for (const notify of told) notify();
  let clock = start;
  do {
    let next: Session | null = null;
    for (const session of sessions.values()) if (session.due <= clock && (!next || session.due < next.due)) next = session;
    if (!next) break;
    advance(next, clock);
    clock = now();
  } while (clock - start < SLICE_MS);
  restUntil = clock + (clock - start) * REST_RATIO;
  schedule();
}

function schedule(): void {
  let due = notices.size > 0 ? 0 : Infinity;
  for (const session of sessions.values()) due = Math.min(due, session.due);
  const at = Math.max(due, restUntil);
  if (timer !== null) {
    if (timerAt <= at) return;
    clearTimeout(timer);
    timer = null;
  }
  if (at === Infinity) return;
  timerAt = at;
  timer = setTimeout(run, Math.max(0, Math.ceil(at - now())));
}

/** 갈필의 강모 지도를 조금씩 만들어 둔다. 첫 획에서 멈칫하지 않는다. */
export function prewarmStudioWetLiveHost(): Promise<void> {
  prepared ??= new Promise((resolve) => {
    const build = (): void => {
      const start = now();
      do {
        if (advanceWetPaperBristleFieldBuild()) {
          resolve();
          return;
        }
      } while (now() - start < SLICE_MS);
      setTimeout(build, 0);
    };
    setTimeout(build, 0);
  });
  return prepared;
}

/** 초안 렌더: 늘어난 dab을 놓고 지금 그림을 돌려준다. 다룰 수 없는 획이면 null 이고 호출자는 기본 워시를 그린다. */
export function drawStudioWetLiveStroke(draft: StudioWetLiveDraft, viewer: StudioWetLiveViewer): StudioWetPaperCanvasBake | null {
  const identity = identityOf(draft);
  let session = sessions.get(draft.key) ?? null;
  const core = bodyCore(draft.dabs);
  if (session && (session.identity !== identity || session.generation !== draft.generation || !core)) {
    sessions.delete(draft.key);
    session = null;
  }
  if (session && !session.settled) refit(session, draft, core, draft.stableDabCount);
  if (!session && identity && core && draft.copies <= MAX_COPIES) session = openSession(draft, identity, core);
  if (session) {
    attach(session, viewer);
    if (!session.settled) place(session, draft.dabs, draft.stableDabCount);
  }
  schedule();
  return session?.picture ?? null;
}

/**
 * 커밋된 획의 렌더: 그리던 세션이 있으면 이어받아 그 그림을, 없으면 `final`을 그대로 돌려준다. `final`은 정착 굽기의
 * 그림이고 아직 굽는 중이면 null 이다.
 */
export function settleStudioWetLiveStroke(
  stroke: StudioWetLiveStroke,
  final: StudioWetPaperCanvasBake | null,
  viewer: StudioWetLiveViewer,
): StudioWetPaperCanvasBake | null {
  const session = sessions.get(stroke.key);
  if (!session) return final;
  if (session.identity !== identityOf(stroke) || !continuesPlan(session, stroke.dabs)) {
    sessions.delete(stroke.key);
    schedule();
    return final;
  }
  attach(session, viewer);
  if (!session.settled) {
    session.settled = true;
    refit(session, stroke, meanCore(stroke.dabs, 0), stroke.dabs.length);
    place(session, stroke.dabs, stroke.dabs.length);
    session.ink.lift(stroke.dabs);
  }
  if (final && !session.final) {
    session.final = final;
    session.finalAt = now();
    session.due = Math.min(session.due, session.finalAt);
  }
  schedule();
  return session.picture ?? final;
}

/** 커밋된 획의 라이브 그림을 바로 끝낸다(캡처·내보내기 직전). 그리고 있는 획은 그대로 둔다. */
export function finishStudioWetLiveStrokes(): void {
  for (const session of [...sessions.values()]) if (session.settled) closeAndTell(session);
  schedule();
}

/** 렌더 인스턴스가 떠났다. 보는 화면이 하나도 없으면 잠시 기다렸다가 버린다. */
export function releaseStudioWetLiveViewers(prefix: string): void {
  for (const session of sessions.values()) {
    if (session.viewers.size === 0) continue;
    for (const id of [...session.viewers.keys()]) if (id === prefix || id.startsWith(`${prefix}#`)) session.viewers.delete(id);
    if (session.viewers.size === 0) session.due = now() + GRACE_MS;
  }
  schedule();
}

/** 진행 중인 세션 수와, 그 가운데 커밋됐지만 아직 라이브 그림을 쓰는 획 수. */
export function studioWetLiveHostStats(): { sessions: number; settling: number } {
  return { sessions: sessions.size, settling: [...sessions.values()].filter((session) => session.settled).length };
}

/** 시험 격리: 세션과 예약을 비운다. */
export function resetStudioWetLiveHostForTests(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  timerAt = 0;
  restUntil = 0;
  sessions.clear();
  notices.clear();
}

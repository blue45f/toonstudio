/**
 * ToonOffice 2D 스테이지 확장:
 * - 원거리 경로 이동 가속(SoWork far_distance_speed_multiplier 벤치마크 F6)
 * - 저작 타일 이펙트(tileEffects) 바닥 렌더링 및 진입 발동(resolveTileEffectTrigger)
 * - 빌드 모드 배치 고정물(placedFixtures) 및 꾸미기(decorations) 2D 월드 렌더링
 * - 가구·오브젝트 상호작용 상태 전이(커피 추출·조명 토글·보드 동기화·교정지 출력) 및 전파(onObjectStateChange)
 * - 손 흔들기(waveActorIds) 및 가이드 투어(guideTourRequest) 연동
 * - 공간 테마(spaceTheme) 배경 외곽 톤 매핑
 */
import type { StudioBuildPlacedFixture } from "../studio-virtual-space-build-mode-vitality";
import { studioHuddleAudioFocusSnapshot } from "../../live/huddle/studio-p2p-huddle-audio-focus";
import type { StudioVirtualDecorationState, StudioVirtualDecorType } from "../studio-virtual-space-customization";
import type { StudioDayNightCycleConfig } from "../studio-virtual-space-engine-bridge";
import type { StudioInteractableStateKey } from "../studio-virtual-space-interactable-objects";
import type { StudioInteractionFxObjectStateChange } from "../studio-virtual-space-interaction-fx";
import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import {
  studioNpcGuideStops,
  type StudioNpcGuideStop,
  type StudioVirtualNpcGuideTourRequest,
  type StudioVirtualNpcGuideTourState,
} from "../studio-virtual-space-npc-guide";
import { isStudioSpaceThemeKey, studioSpaceTheme, type StudioSpaceThemeKey } from "../studio-virtual-space-theme";
import {
  resolveTileEffectTrigger,
  STUDIO_TILE_EFFECT_TILE_SIZE,
  type StudioTileEffectDefinition,
  type StudioTileEffectTrigger,
} from "../studio-virtual-space-tile-effects";
import type { StudioVirtualSpaceWorldManifest } from "../studio-virtual-space-world-manifest";
import type { Office2dActor } from "./office2d-actors";
import type { Office2dComicBurst } from "./office2d-backdrop-art";
import type { Office2dVisibleRect } from "./office2d-camera";
import { OFFICE2D_OVERLAY_FONT } from "./office2d-overlay";
import type { Office2dParticles } from "./office2d-particles";
import type { Office2dPhysicsWorld } from "./office2d-physics";
import { office2dRoundRect, type Office2dCanvas2D } from "./office2d-procedural-art";
import type { Office2dScene } from "./office2d-scene";
import { OFFICE2D_SPRITE_SPECS, type Office2dSpriteKey } from "./office2d-sprite-catalog";

const DEFAULT_OUTSIDE_COLOR = "#2b2420";
const NIGHT_OUTSIDE_RGB = [17, 22, 42] as const;
const FAR_DISTANCE_START_PX = 320;
const FAR_DISTANCE_FULL_PX = 960;
const FAR_DISTANCE_MAX_MULTIPLIER = 1.45;
export const OFFICE2D_PROP_KICK_REACH_PX = 82;

function parseHexRgb(hex: string): readonly [number, number, number] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(hex);
  if (!match) return null;
  return [
    Number.parseInt(match[1] ?? "0", 16),
    Number.parseInt(match[2] ?? "0", 16),
    Number.parseInt(match[3] ?? "0", 16),
  ];
}

/**
 * 클릭·미니맵 이동 시 남은 경로 거리가 멀면 보행 속도를 최대 1.45배까지 부드럽게 높이고,
 * 도착 지점 320px 안에서 원래 속도로 감속한다(SoWork far_distance_speed_multiplier 대응).
 */
export function office2dPathSpeedMultiplier(remainingDistancePx: number, sprint: boolean): number {
  if (sprint || !Number.isFinite(remainingDistancePx) || remainingDistancePx <= FAR_DISTANCE_START_PX) return 1;
  const t = Math.min(1, (remainingDistancePx - FAR_DISTANCE_START_PX) / (FAR_DISTANCE_FULL_PX - FAR_DISTANCE_START_PX));
  return 1 + t * (FAR_DISTANCE_MAX_MULTIPLIER - 1);
}

/** 공간 분위기(집중·균형·활기)에 따라 NPC·상주 동료의 이동·호흡 페이싱 배율을 돌려준다. */
export function office2dAtmospherePacing(atmosphere?: string | null): number {
  if (atmosphere === "focus") return 0.5;
  if (atmosphere === "lively") return 1.2;
  return 1;
}

/** 공간 테마(spaceTheme)와 주광 계수(daylight)에 맞는 캔버스 바깥 여백 색을 돌려준다(화면 전체 오버레이는 만들지 않는다). */
export function office2dOutsideColor(spaceTheme?: StudioSpaceThemeKey | null, daylight = 1): string {
  const base = !spaceTheme || !isStudioSpaceThemeKey(spaceTheme)
    ? DEFAULT_OUTSIDE_COLOR
    : studioSpaceTheme(spaceTheme).backgroundGradient[0] ?? DEFAULT_OUTSIDE_COLOR;
  const clampedDaylight = Number.isFinite(daylight) ? Math.max(0, Math.min(1, daylight)) : 1;
  if (clampedDaylight >= 0.99) return base;
  const rgb = parseHexRgb(base);
  if (!rgb) return base;
  const nightBlend = Math.max(0, Math.min(0.92, (1 - clampedDaylight) * 1.05));
  const mixed = rgb.map((channel, index) => Math.round(channel + (NIGHT_OUTSIDE_RGB[index]! - channel) * nightBlend));
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** 0(밤)~1(낮). 주야 사이클이 켜져 있으면 가상 시계를, 아니면 기기 시계를 쓴다. 밤에도 실내 조명 덕에 0.3 이상을 유지한다. */
export function office2dDaylight(cycle: StudioDayNightCycleConfig, nowMs: number): number {
  let hour: number;
  if (cycle.enabled) {
    const period = cycle.cycleMs && cycle.cycleMs > 0 ? cycle.cycleMs : 86_400_000;
    hour = ((((cycle.now - cycle.startMs) % period) + period) % period) / period * 24;
  } else {
    const date = new Date(nowMs);
    hour = date.getHours() + date.getMinutes() / 60;
  }
  const ramp = (value: number) => Math.max(0, Math.min(1, value));
  const day = hour < 12 ? ramp((hour - 5.5) / 2.5) : ramp((19.5 - hour) / 2.5);
  return 0.3 + day * 0.7;
}

/** 근처 작업실 동적 소품(빈백·화구 이동 카트 등)을 동선 밖으로 부드럽게 밀어내고 훅의 법칙으로 제자리 복귀시킨다. */
export function kickOffice2dNearbyProp(
  self: Office2dActor,
  physics: Office2dPhysicsWorld,
  scene: Office2dScene,
  particles: Office2dParticles,
  reducedMotion: boolean,
  soundMuted = false,
  targetPropId?: string,
): boolean {
  let chosenId: string | null = null;
  if (targetPropId) {
    const prefixedId = targetPropId.startsWith("prop:") ? targetPropId : `prop:${targetPropId}`;
    const candidate = physics.getBody(prefixedId) ?? physics.getBody(targetPropId);
    if (!candidate) return false;
    if (Math.hypot(candidate.x - self.x, candidate.y - self.y) > OFFICE2D_PROP_KICK_REACH_PX) return false;
    chosenId = candidate.id;
  } else {
    let closestDist = OFFICE2D_PROP_KICK_REACH_PX;
    for (const prop of scene.physicsProps) {
      const body = physics.getBody(`prop:${prop.id}`);
      if (!body) continue;
      const dist = Math.hypot(body.x - self.x, body.y - self.y);
      if (dist <= closestDist) {
        closestDist = dist;
        chosenId = body.id;
      }
    }
  }
  if (!chosenId) return false;
  const body = physics.getBody(chosenId);
  if (!body) return false;
  const dx = body.x - self.x;
  const dy = body.y - self.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const nx = dx / dist;
  const ny = dy / dist;
  const baseMass = body.invMass > 0 ? 1 / body.invMass : 10;
  const impulseMag = Math.min(860, Math.max(260, baseMass * 38));
  physics.applyImpulse(chosenId, nx * impulseMag, ny * impulseMag, { rx: -ny * 5, ry: nx * 5 }, baseMass * 2.2);
  self.squash = -0.045;
  if (!reducedMotion) {
    particles.emit("dust", body.x - nx * 8, body.y - ny * 8, 5, 0.9);
    particles.emit("ring", body.x, body.y, 1, 0.85);
  }
  playOffice2dSpatialCue("knock", { muted: soundMuted });
  return true;
}

const DECOR_TO_SPRITE: Readonly<Partial<Record<StudioVirtualDecorType, Office2dSpriteKey>>> = Object.freeze({
  tree: "plant-olive",
  "flower-bed": "plant-monstera",
  lamp: "floor-lamp",
  rug: "rug-round",
  "drawing-desk": "desk-artist",
  bookshelf: "bookshelf",
  "review-board": "kanban-board",
  sofa: "sofa",
});

const FIXTURE_TO_SPRITE: Readonly<Record<string, Office2dSpriteKey>> = Object.freeze({
  "light-switch": "floor-lamp",
  whiteboard: "kanban-board",
  youtube: "review-screen",
});

function decorSprite(type: StudioVirtualDecorType): Office2dSpriteKey {
  return DECOR_TO_SPRITE[type] ?? "plant-monstera";
}

function fixtureSprite(kind: StudioBuildPlacedFixture["kind"]): Office2dSpriteKey {
  return FIXTURE_TO_SPRITE[kind] ?? "floor-lamp";
}

/** 장면 manifest 밖의 꾸미기·고정물도 실제 렌더링과 같은 매핑으로 이미지를 준비한다. */
export function office2dPlacedDecorSpriteKeys(
  decorations: StudioVirtualDecorationState | undefined,
  placedFixtures: readonly StudioBuildPlacedFixture[] | undefined,
): readonly Office2dSpriteKey[] {
  return [...new Set([
    ...(decorations?.placements.map((item) => decorSprite(item.type)) ?? []),
    ...(placedFixtures?.map((fixture) => fixtureSprite(fixture.kind)) ?? []),
  ])];
}

export class Office2dStageExtensions {
  private readonly objectStates = new Map<string, { readonly stateKey: string; readonly changedAt: number }>();
  private readonly bursts: Office2dComicBurst[] = [];
  private burstSeq = 0;
  public schematicMode = false;
  public claimedSeatId: string | null = readOffice2dClaimedSeatId();
  private lastTriggeredTileEffectId: string | null = null;
  private lastFloorPropId: string | null = null;
  private lastYogaPose: "yoga-tree" | "yoga-warrior" = "yoga-warrior";
  private lastGymPose: "gymnastics-jump" | "gymnastics-handstand" = "gymnastics-handstand";
  private lastWaveSignature = "";
  private activeTour: {
    readonly requestId: string;
    readonly guideId: string;
    readonly stops: readonly StudioNpcGuideStop[];
    stopIndex: number;
    pauseUntil: number;
  } | null = null;

  get activeObjectStates(): ReadonlyMap<string, { readonly stateKey: string; readonly changedAt: number }> {
    return this.objectStates;
  }

  get comicBursts(): readonly Office2dComicBurst[] {
    return this.bursts;
  }

  pushComicBurst(text: string, color: string, x: number, y: number, nowMs = Date.now(), durationMs = 2400): void {
    this.burstSeq += 1;
    this.bursts.push({ id: this.burstSeq, text, color, x, y, createdAt: nowMs, durationMs });
    if (this.bursts.length > 16) {
      this.bursts.splice(0, this.bursts.length - 16);
    }
  }

  /** 상호작용 가구·소품 발동 시 로컬 상태 배지와 파티클을 일으키고 요가·체조·턴테이블 동작과 프레즌스 상태를 갱신한다. */
  interactWithObject(
    objectId: string,
    sprite: Office2dSpriteKey | null,
    x: number,
    y: number,
    nowMs: number,
    particles: Office2dParticles,
    onObjectStateChange?: (change: StudioInteractionFxObjectStateChange) => void,
    actions?: {
      readonly triggerEmote?: (kind: string) => void;
      readonly syncGroupDance?: () => void;
    },
  ): void {
    const prev = this.objectStates.get(objectId)?.stateKey;
    let nextState: StudioInteractableStateKey | "print:active" | null = null;

    if (sprite === "yoga-mat") {
      this.lastYogaPose = this.lastYogaPose === "yoga-tree" ? "yoga-warrior" : "yoga-tree";
      particles.emit("ring", x, y - 16, 2, 1.3);
      particles.emit("petal", x, y - 28, 6, 1.0);
      this.pushComicBurst(
        this.lastYogaPose === "yoga-tree" ? "나마스떼 🧘 요가 나무 자세!" : "호흡 집중 🧘 요가 전사 자세!",
        "#10b981",
        x,
        y - 54,
        nowMs,
      );
      actions?.triggerEmote?.(this.lastYogaPose);
    } else if (sprite === "gymnastics-pad") {
      this.lastGymPose = this.lastGymPose === "gymnastics-jump" ? "gymnastics-handstand" : "gymnastics-jump";
      particles.emit("starburst", x, y - 24, 6, 1.1);
      particles.emit("confetti", x, y - 28, 8, 0.9);
      this.pushComicBurst(
        this.lastGymPose === "gymnastics-jump" ? "체조 점프 🤸 활력 +100%!" : "물구나무 균형 🤸 코어 충전!",
        "#0ea5e9",
        x,
        y - 56,
        nowMs,
      );
      actions?.triggerEmote?.(this.lastGymPose);
    } else if (sprite === "dj-turntable") {
      nextState = "media:open";
      particles.emit("note", x, y - 56, 7, 1.15);
      particles.emitComboBurst("interaction", x, y - 36, 1.0);
      this.pushComicBurst("리듬 턴테이블 🎧 다 함께 그루브!", "#14b8a6", x, y - 62, nowMs);
      actions?.triggerEmote?.("dance-groove");
      actions?.syncGroupDance?.();
    } else if (sprite === "coffee-machine" || sprite === "espresso-bar") {
      nextState = prev === "coffee:brewing" ? "coffee:ready" : "coffee:brewing";
      particles.emit("steam", x, y - 56, 6, 1.3);
      particles.emitComboBurst("interaction", x, y - 36, 0.9);
      this.pushComicBurst(
        sprite === "espresso-bar" ? "에스프레소 집중 버프 ☕ +25%" : "보글보글 ☕ 에스프레소!",
        "#f59e0b",
        x,
        y - 58,
        nowMs,
      );
      if (sprite === "espresso-bar") actions?.triggerEmote?.("coffee");
    } else if (sprite === "floor-lamp") {
      nextState = prev === "light:off" ? "light:on" : "light:off";
      particles.emit("starburst", x, y - 64, 6, 1);
      particles.emit("spark", x, y - 64, 6, 0.9);
      this.pushComicBurst("찰칵 💡 스탠드 조명!", "#fbbf24", x, y - 64, nowMs);
    } else if (sprite === "kanban-board" || sprite === "storyboard-wall" || sprite === "review-screen" || sprite === "pd-review-board") {
      nextState = "media:open";
      particles.emit("note", x, y - 58, 5, 1);
      particles.emitComboBurst("interaction", x, y - 40, 0.95);
      this.pushComicBurst(
        sprite === "pd-review-board"
          ? "3D 컷 · PD 리뷰 보드 🧊 (/studio/bg3d)"
          : sprite === "review-screen"
            ? "승인 PASS ✅ 합평 스크린"
            : "번뜩—!! 📌 콘티·칸반 동기화",
        "#0ea5e9",
        x,
        y - 62,
        nowMs,
      );
    } else if (sprite === "printer-station" || sprite === "vending-machine") {
      nextState = "print:active";
      particles.emit("confetti", x, y - 48, 10, 0.85);
      particles.emit("starburst", x, y - 48, 5, 0.9);
      this.pushComicBurst("위이잉 🖨 교정지 출력 완료!", "#34d399", x, y - 56, nowMs);
    } else {
      particles.emitComboBurst("interaction", x, y - 32, 1);
      this.pushComicBurst(
        sprite === "tablet-desk" ? "액정 타블렛 작화 모드 ✒️ (/studio)" : "스슥— ✒️ 워크스테이션 가동!",
        "#0f766e",
        x,
        y - 52,
        nowMs,
      );
    }

    if (nextState) {
      this.objectStates.set(objectId, { stateKey: nextState, changedAt: nowMs });
      if (nextState !== "print:active") {
        onObjectStateChange?.({ objectId, stateKey: nextState, stateChangedAt: nowMs });
      }
    }
  }

  /** 요가 매트·체조 패드 등 보행 가능한 바닥 소품 위에 올라설 때 1회 자세를 발동한다. */
  stepFloorInteractiveProps(
    selfPoint: StudioVirtualSpacePoint,
    objects: readonly { readonly id: string; readonly sprite: Office2dSpriteKey | null; readonly x: number; readonly y: number; readonly footprint: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null }[],
    particles: Office2dParticles,
    nowMs: number,
    triggerEmote?: (kind: string) => void,
  ): void {
    const matched = objects.find((item) => {
      if (item.sprite !== "yoga-mat" && item.sprite !== "gymnastics-pad") return false;
      const box = item.footprint;
      if (!box) return false;
      return selfPoint.x >= box.x && selfPoint.x <= box.x + box.width && selfPoint.y >= box.y && selfPoint.y <= box.y + box.height;
    });
    const nextId = matched?.id ?? null;
    if (nextId === this.lastFloorPropId) return;
    this.lastFloorPropId = nextId;
    if (matched) {
      this.interactWithObject(matched.id, matched.sprite, matched.x, matched.y, nowMs, particles, undefined, { triggerEmote });
    }
  }

  /** 저작 타일 이펙트 진입 판정. 같은 타일에 머무는 동안에는 중복 호출하지 않는다. */
  stepTileEffects(
    selfPoint: StudioVirtualSpacePoint,
    tileEffects: readonly StudioTileEffectDefinition[] | undefined,
    particles: Office2dParticles,
    onTileEffectTrigger?: (trigger: StudioTileEffectTrigger) => void,
  ): void {
    if (!tileEffects || tileEffects.length === 0) {
      this.lastTriggeredTileEffectId = null;
      return;
    }
    const trigger = resolveTileEffectTrigger(tileEffects, selfPoint, STUDIO_TILE_EFFECT_TILE_SIZE);
    const nextId = trigger?.effect.id ?? null;
    if (nextId !== this.lastTriggeredTileEffectId) {
      this.lastTriggeredTileEffectId = nextId;
      if (trigger) {
        particles.emit("ring", selfPoint.x, selfPoint.y, 1, 1.4);
        onTileEffectTrigger?.(trigger);
      }
    }
  }

  /** waveActorIds가 바뀌면 해당 배우(나 또는 동료)가 손 흔들기 이모트·제스처를 재생한다. */
  syncWaveActors(
    waveActorIds: readonly string[] | undefined,
    self: Office2dActor,
    peers: ReadonlyMap<string, Office2dActor>,
    nowMs: number,
    showEmote: (actor: Office2dActor, kind: string, nowMs: number) => void,
  ): void {
    const signature = waveActorIds && waveActorIds.length > 0 ? waveActorIds.join(",") : "";
    if (signature === this.lastWaveSignature) return;
    this.lastWaveSignature = signature;
    if (!waveActorIds) return;
    for (const id of waveActorIds) {
      if (id === self.id || id === "local" || id === "self") {
        showEmote(self, "wave", nowMs);
        continue;
      }
      const peer = peers.get(id);
      if (peer) showEmote(peer, "wave", nowMs);
    }
  }

  /** NPC 가이드 투어 요청 처리: 콘티 → 작화 → 검수 → 자료실 순으로 안내한다. */
  stepGuideTour(
    selfPoint: StudioVirtualSpacePoint,
    manifest: StudioVirtualSpaceWorldManifest,
    request: StudioVirtualNpcGuideTourRequest | null | undefined,
    onGuideTourChange: ((state: StudioVirtualNpcGuideTourState) => void) | undefined,
    manualMoving: boolean,
    nowMs: number,
    approach: (point: StudioVirtualSpacePoint) => void,
  ): void {
    if (!request) {
      this.activeTour = null;
      return;
    }
    if (!this.activeTour || this.activeTour.requestId !== request.id) {
      const stops = studioNpcGuideStops(manifest, selfPoint);
      if (stops.length === 0) {
        onGuideTourChange?.({ requestId: request.id, guideId: request.guideId, status: "complete", stopIndex: 0, stopCount: 0 });
        return;
      }
      this.activeTour = { requestId: request.id, guideId: request.guideId, stops, stopIndex: 0, pauseUntil: 0 };
      const first = stops[0];
      if (first) {
        approach(first.point);
        onGuideTourChange?.({
          requestId: request.id,
          guideId: request.guideId,
          status: "walking",
          stopIndex: 0,
          stopCount: stops.length,
          stopAction: first.action,
        });
      }
      return;
    }

    const tour = this.activeTour;
    if (manualMoving) {
      this.activeTour = null;
      onGuideTourChange?.({
        requestId: tour.requestId,
        guideId: tour.guideId,
        status: "cancelled",
        stopIndex: tour.stopIndex,
        stopCount: tour.stops.length,
      });
      return;
    }

    const stop = tour.stops[tour.stopIndex];
    if (!stop) return;
    const dist = Math.hypot(stop.point.x - selfPoint.x, stop.point.y - selfPoint.y);
    if (tour.pauseUntil === 0 && dist <= 42) {
      tour.pauseUntil = nowMs + 1800;
      onGuideTourChange?.({
        requestId: tour.requestId,
        guideId: tour.guideId,
        status: "at-stop",
        stopIndex: tour.stopIndex,
        stopCount: tour.stops.length,
        stopAction: stop.action,
      });
    } else if (tour.pauseUntil > 0 && nowMs >= tour.pauseUntil) {
      tour.stopIndex += 1;
      tour.pauseUntil = 0;
      const next = tour.stops[tour.stopIndex];
      if (!next) {
        this.activeTour = null;
        onGuideTourChange?.({
          requestId: tour.requestId,
          guideId: tour.guideId,
          status: "complete",
          stopIndex: tour.stops.length - 1,
          stopCount: tour.stops.length,
        });
      } else {
        approach(next.point);
        onGuideTourChange?.({
          requestId: tour.requestId,
          guideId: tour.guideId,
          status: "walking",
          stopIndex: tour.stopIndex,
          stopCount: tour.stops.length,
          stopAction: next.action,
        });
      }
    }
  }

  /** 저작된 타일 이펙트를 바닥 위에 시각적으로 표시한다. */
  drawFloorTileEffects(
    ctx: Office2dCanvas2D,
    tileEffects: readonly StudioTileEffectDefinition[] | undefined,
    visible: Office2dVisibleRect,
    time: number,
    reducedMotion: boolean,
  ): void {
    if (!tileEffects || tileEffects.length === 0) return;
    const tileW = STUDIO_TILE_EFFECT_TILE_SIZE.width;
    const tileH = STUDIO_TILE_EFFECT_TILE_SIZE.height;
    ctx.save();
    for (const effect of tileEffects) {
      const x = effect.tileX * tileW;
      const y = effect.tileY * tileH;
      const w = Math.max(tileW, effect.width * tileW);
      const h = Math.max(tileH, effect.height * tileH);
      if (x + w < visible.minX || x > visible.maxX || y + h < visible.minY || y > visible.maxY) continue;
      const pulse = reducedMotion ? 0.65 : 0.55 + Math.sin(time * 3.2 + x * 0.02) * 0.25;
      const color = tileEffectColor(effect.kind);
      office2dRoundRect(ctx, x, y, w, h, 6);
      ctx.fillStyle = color.fill;
      ctx.fill();
      ctx.strokeStyle = color.stroke;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /** 빌드 모드 고정물(placedFixtures)과 사용자 꾸미기(decorations)를 2D 월드에 그린다. */
  drawPlacedFixturesAndDecor(
    ctx: Office2dCanvas2D,
    placedFixtures: readonly StudioBuildPlacedFixture[] | undefined,
    decorations: StudioVirtualDecorationState | undefined,
    visible: Office2dVisibleRect,
    language: "ko" | "en",
    drawSprite: (sprite: Office2dSpriteKey, x: number, y: number, width: number, tone: string) => number,
  ): void {
    if (decorations?.placements) {
      for (const item of decorations.placements) {
        if (item.x < visible.minX - 80 || item.x > visible.maxX + 80 || item.y < visible.minY - 80 || item.y > visible.maxY + 80) continue;
        const sprite = decorSprite(item.type);
        const width = Math.round(52 * Math.max(0.7, Math.min(1.5, item.scale || 1)));
        drawSprite(sprite, item.x, item.y, width, OFFICE2D_SPRITE_SPECS[sprite].tone);
      }
    }
    if (placedFixtures) {
      for (const fixture of placedFixtures) {
        const { x, y } = fixture.point;
        if (x < visible.minX - 80 || x > visible.maxX + 80 || y < visible.minY - 80 || y > visible.maxY + 80) continue;
        const sprite = fixtureSprite(fixture.kind);
        const width = sprite === "floor-lamp" ? 40 : 120;
        const spriteHeight = drawSprite(sprite, x, y, width, OFFICE2D_SPRITE_SPECS[sprite].tone);
        const label = language === "en" ? fixture.labelEn : fixture.labelKo;
        ctx.save();
        ctx.font = `700 9.5px ${OFFICE2D_OVERLAY_FONT}`;
        const pillW = ctx.measureText(label).width + 12;
        office2dRoundRect(ctx, x - pillW / 2, y - spriteHeight - 18, pillW, 15, 7.5);
        ctx.fillStyle = "rgba(38, 30, 24, 0.84)";
        ctx.fill();
        ctx.fillStyle = "#f8ecd6";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, x, y - spriteHeight - 10.5);
        ctx.restore();
      }
    }
  }
}

function tileEffectColor(kind: StudioTileEffectDefinition["kind"]): { readonly fill: string; readonly stroke: string } {
  switch (kind) {
    case "portal": return { fill: "rgba(92, 195, 201, 0.18)", stroke: "#5cc3c9" };
    case "spotlight": return { fill: "rgba(242, 184, 75, 0.2)", stroke: "#f2b84b" };
    case "zone": return { fill: "rgba(110, 231, 183, 0.16)", stroke: "#6ee7b7" };
    case "bgm": return { fill: "rgba(20, 184, 166, 0.16)", stroke: "#14b8a6" };
    default: return { fill: "rgba(240, 138, 126, 0.16)", stroke: "#f08a7e" };
  }
}

export const OFFICE2D_CLAIMED_SEAT_STORAGE_KEY = "toonstudio:office2d:my-seat-v1";
export const OFFICE2D_DEFAULT_CLAIMED_SEAT_ID: string | null = null;
export const OFFICE2D_SOUND_MUTED_STORAGE_KEY = "toonstudio:office2d:sound-muted-v1";

/** SoWork SetMyWorkSpotModal(ev_be107c29) + WA personalArea 기반 내 지정석 ID 조회. 미지정 시 null. */
export function readOffice2dClaimedSeatId(): string | null {
  try {
    const raw = globalThis.localStorage?.getItem(OFFICE2D_CLAIMED_SEAT_STORAGE_KEY)?.trim();
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

/** 내 지정석 ID를 로컬 스토리지에 영속화한다. 빈 값·null이면 지정석을 해제한다. */
export function writeOffice2dClaimedSeatId(seatId: string | null): string | null {
  const next = seatId?.trim() || null;
  try {
    if (next) globalThis.localStorage?.setItem(OFFICE2D_CLAIMED_SEAT_STORAGE_KEY, next);
    else globalThis.localStorage?.removeItem?.(OFFICE2D_CLAIMED_SEAT_STORAGE_KEY);
  } catch {
    // 스토리지 접근 불가 환경 무시
  }
  return next;
}

export function readOffice2dSoundMuted(): boolean {
  try {
    return globalThis.localStorage?.getItem(OFFICE2D_SOUND_MUTED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeOffice2dSoundMuted(muted: boolean): boolean {
  try {
    globalThis.localStorage?.setItem(OFFICE2D_SOUND_MUTED_STORAGE_KEY, muted ? "1" : "0");
  } catch {
    // 스토리지 접근 불가 환경 무시
  }
  return muted;
}

export interface Office2dQuickEmoteSpec {
  readonly digit: "1" | "2" | "3" | "4" | "5" | "6";
  readonly glyph: string;
  readonly sfxKo: string;
  readonly sfxEn: string;
  readonly color: string;
}

/** WorkAdventure EmoteStore(ev_c8d86099) 1~6 숫자키 즉시 이모트 + 웹툰 코믹 의성어 매핑. */
export const OFFICE2D_QUICK_EMOTES: readonly Office2dQuickEmoteSpec[] = Object.freeze([
  { digit: "1", glyph: "👋", sfxKo: "반가워요—!! 👋", sfxEn: "HELLO—!! 👋", color: "#38bdf8" },
  { digit: "2", glyph: "🔥", sfxKo: "마감 버닝—!! 🔥", sfxEn: "BURNING—!! 🔥", color: "#f97316" },
  { digit: "3", glyph: "👍", sfxKo: "컷 승인 PASS 👍", sfxEn: "APPROVED 👍", color: "#34d399" },
  { digit: "4", glyph: "💡", sfxKo: "번뜩— 유레카 💡", sfxEn: "EUREKA—!! 💡", color: "#fbbf24" },
  { digit: "5", glyph: "🎉", sfxKo: "탈고 만세—!! 🎉", sfxEn: "SHIPPED—!! 🎉", color: "#ec4899" },
  { digit: "6", glyph: "☕", sfxKo: "카페인 충전 ☕", sfxEn: "ESPRESSO ☕", color: "#f59e0b" },
]);

export function findOffice2dQuickEmote(codeOrKey: string): Office2dQuickEmoteSpec | null {
  const digit = codeOrKey.startsWith("Digit") ? codeOrKey.slice(5) : codeOrKey;
  return OFFICE2D_QUICK_EMOTES.find((item) => item.digit === digit) ?? null;
}

const ROOM_CHORD_HZ: Readonly<Record<string, readonly [number, number]>> = Object.freeze({
  "hq-story-room": [523.25, 659.25],
  "hq-ink-bay": [587.33, 880],
  "hq-color-lab": [659.25, 987.77],
  "hq-bg3d-lab": [440, 659.25],
  "hq-reference-library": [392, 523.25],
  "hq-focus-booths": [329.63, 493.88],
  "hq-lettering-desk": [698.46, 1046.5],
  "hq-review-room": [523.25, 783.99],
  "hq-war-room": [493.88, 739.99],
  "hq-lobby": [587.33, 783.99],
  "hq-lounge": [440, 554.37],
  "hq-meeting-room": [493.88, 659.25],
  "hq-publish-desk": [659.25, 1318.5],
});

let activeSpatialCueCount = 0;
const MAX_CONCURRENT_SPATIAL_CUES = 6;

/**
 * Gather LeakyDesks + Kumospace 공간 음향 + WA decreaseAudioPlayerVolumeWhileTalking(ev_c8d86099) +
 * SoWork AudioPool(ev_be107c29)을 결합한 절차적 WebAudio 마이크로 사운드스케이프.
 */
export function playOffice2dSpatialCue(
  kind: "room-enter" | "seat-sit" | "desk-claim" | "emote" | "schematic" | "knock",
  options?: { readonly roomId?: string | null; readonly muted?: boolean; readonly talking?: boolean },
): boolean {
  if (options?.muted || typeof window === "undefined") return false;
  if (activeSpatialCueCount >= MAX_CONCURRENT_SPATIAL_CUES) return false;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  let acquired = false;
  try {
    const ctx = new AudioCtx();
    activeSpatialCueCount += 1;
    acquired = true;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const duck = options?.talking || studioHuddleAudioFocusSnapshot() ? 0.25 : 1;
    const roomPair = (options?.roomId ? ROOM_CHORD_HZ[options.roomId] : undefined) ?? [523.25, 783.99];
    const [f0, f1] =
      kind === "desk-claim"
        ? [587.33, 1174.66]
        : kind === "seat-sit"
          ? [440, 659.25]
          : kind === "schematic"
            ? [659.25, 493.88]
            : kind === "knock"
              ? [220, 330]
              : roomPair;
    const dur = kind === "desk-claim" ? 0.22 : kind === "room-enter" ? 0.18 : 0.12;
    osc.type = kind === "knock" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f1, now + dur * 0.85);
    gain.gain.setValueAtTime(0.065 * duck, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
    globalThis.setTimeout(() => {
      activeSpatialCueCount = Math.max(0, activeSpatialCueCount - 1);
      void ctx.close().catch(() => undefined);
    }, 360);
    return true;
  } catch {
    if (acquired) activeSpatialCueCount = Math.max(0, activeSpatialCueCount - 1);
    return false;
  }
}

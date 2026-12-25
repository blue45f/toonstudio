/**
 * ToonOffice 2D 렌더러(Canvas 2D).
 *
 * 그리는 순서: ① 바닥 청크 캐시(재질·낮은 벽·러그·벽 그늘) → ② 접지 그림자 → ③ y 정렬 층(북쪽 벽·가구·의자·물리 소품·배우)
 * → ④ 상호작용 강조·목적지·안내선 → ⑤ 파티클 → ⑥ 조명(주야 + 모니터·스탠드 가산광 + 창문 빛줄기) → ⑦ 화면 좌표 오버레이(이름표·말풍선·이모트·키 힌트).
 */
import type { StudioBuildPlacedFixture } from "../studio-virtual-space-build-mode-vitality";
import type { StudioVirtualDecorationState } from "../studio-virtual-space-customization";
import { studioVirtualAvatarProfile, type StudioVirtualAvatarProfile, type StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import type {
  StudioVirtualDayPhasePreference,
  StudioVirtualWeather,
} from "../studio-virtual-space-environment-preference";
import type { StudioSpaceThemeKey } from "../studio-virtual-space-theme";
import type { StudioTileEffectDefinition } from "../studio-virtual-space-tile-effects";
import { isStudioCrewKey } from "../studio-virtual-space-crew-characters";
import { resolveStudioHdGroundContactSpec } from "../studio-virtual-space-hd-sprite-pipeline";
import { resolveCustomSpriteSheetImage } from "../studio-virtual-space-sprite-sheet";
import type { Office2dHoverTarget } from "./office2d-seat-selection";
import {
  OFFICE2D_GAIT_DISTANCE,
  office2dActorBlink,
  office2dActorBob,
  office2dActorFrame,
  office2dActorGaitKinematics,
  office2dActorOpacity,
  paintOffice2dActorMoodBadge,
  type Office2dActor,
} from "./office2d-actors";
import { OFFICE2D_ACTOR_HEIGHT, OFFICE2D_FOOT_RATIO, office2dActorRestTransform } from "./office2d-actor-geometry";
import { paintOffice2dAvatarAccessory, type Office2dAvatarAccessory } from "./office2d-avatar-appearance";
import { office2dAtlasDrawFrame, office2dAtlasImageMatches } from "./office2d-atlas-frames";
import { Office2dActorSmoothingCache, resolveOffice2dEmoteTransform } from "./office2d-emote-motion";
import {
  paintOffice2dActorAfterimages, paintOffice2dActorEyeBlink, paintOffice2dCustomSpriteActor,
  paintOffice2dHoverHalo, paintOffice2dHoverHintPill, paintOffice2dNearbyPropKeycap, paintOffice2dNearbyPropRing,
} from "./office2d-hover-and-custom-sprite-draw";
import {
  paintOffice2dLighting,
  paintOffice2dPortals,
  paintOffice2dPropVisual,
} from "./office2d-lighting-and-portals";
import { resolveOffice2dStandingExpression } from "./office2d-standing-expression";
import type { Office2dCamera } from "./office2d-camera";
import { paintOffice2dRouteGuide } from "./office2d-route-guide";
import { office2dSignAlpha, type Office2dLabelBox } from "./office2d-label-layout";
import { drawOffice2dKeycap, drawOffice2dOverlay, planOffice2dOverlay, type Office2dOverlayPlan } from "./office2d-overlay";
import type { Office2dParticles } from "./office2d-particles";
import { office2dPoseFrame } from "./office2d-poses";
import {
  office2dRoundRect, paintOffice2dFallbackActor, paintOffice2dFallbackObject,
  paintOffice2dFloor, paintOffice2dLowWall, paintOffice2dNorthWall, paintOffice2dShadow,
  paintOffice2dWallShade, paintOffice2dWallSign, type Office2dCanvas2D,
} from "./office2d-procedural-art";
import type { Office2dScene, Office2dSceneObject, Office2dWall } from "./office2d-scene";
import {
  OFFICE2D_CHARACTER_CELL,
  OFFICE2D_PROCEDURAL_ONLY_SPRITES,
  OFFICE2D_SPRITE_SPECS,
  office2dCharacterUrl,
  office2dObjectUrl,
  office2dWorkSheetUrl,
  office2dLegacyCharacterUrl,
  office2dLegacyWorkSheetUrl,
  type Office2dImageSource,
  type Office2dSpriteKey,
  OFFICE2D_CHARACTER_ROWS,
} from "./office2d-sprite-catalog";
import {
  paintOffice2dDynamicPoseActor,
  paintOffice2dStudioObjectArt,
  resolveOffice2dCanvasDynamicPose,
} from "./office2d-dynamic-pose-draw";
import { office2dOutsideColor, type Office2dStageExtensions } from "./office2d-stage-extensions";
import {
  office2dThemeFloorAccentColor,
  office2dThemeFloorColor,
  office2dThemeLowWallPalette,
  office2dThemeRoomAccent,
  office2dThemeWallTone,
} from "./office2d-theme-tint";
import {
  computeOffice2dObjectOcclusion,
  findOffice2dActionableObjectAhead,
  paintOffice2dComicBursts,
  paintOffice2dDoorwayAndSeatPreview,
  paintOffice2dNorthWallArtMural,
  paintOffice2dRoomAmbientEffects,
  paintOffice2dRoomFloorBackdrops,
  paintOffice2dSchematicOverlay,
  type Office2dComicBurst,
} from "./office2d-backdrop-art";
import {
  paintOffice2dActorSpatialAura,
  paintOffice2dFloorDetails,
  paintOffice2dObjectLiveOverlay,
  paintOffice2dPrivateRoomFocus,
  paintOffice2dWallDecorLive,
} from "./office2d-world-details";

export type Office2dDrawable = CanvasImageSource & Office2dImageSource;

export interface Office2dSurface {
  readonly canvas: Office2dDrawable;
  readonly context: Office2dCanvas2D;
}

export interface Office2dRendererHost {
  createSurface(width: number, height: number): Office2dSurface | null;
  image(url: string): Office2dDrawable | null;
  selfAvatarProfile?(): StudioVirtualAvatarProfile | null;
}

export interface Office2dPropVisual {
  readonly id: string;
  readonly sprite: Office2dSpriteKey;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly radius: number;
  readonly spin: number;
  readonly rolls: boolean;
  readonly angle?: number;
  readonly angularVelocity?: number;
  readonly impactSquash?: number;
  readonly vx?: number;
  readonly vy?: number;
}

export interface Office2dRenderFrame {
  readonly camera: Office2dCamera;
  readonly pixelRatio: number;
  readonly time: number;
  readonly now: number;
  readonly actors: readonly Office2dActor[];
  readonly selfId: string;
  readonly props: readonly Office2dPropVisual[];
  readonly nearbyInteractionId: string | null;
  readonly destination: StudioVirtualSpacePoint | null;
  readonly waypoints?: readonly StudioVirtualSpacePoint[];
  readonly locateTarget: StudioVirtualSpacePoint | null;
  readonly daylight: number;
  readonly reducedMotion: boolean;
  readonly language: "ko" | "en";
  readonly particles: Office2dParticles;
  readonly ghost: boolean;
  readonly atmosphere?: string | undefined;
  readonly spaceTheme?: StudioSpaceThemeKey | null | undefined;
  readonly dayPhase?: StudioVirtualDayPhasePreference | null | undefined;
  readonly weather?: StudioVirtualWeather | undefined;
  readonly tileEffects?: readonly StudioTileEffectDefinition[] | undefined;
  readonly placedFixtures?: readonly StudioBuildPlacedFixture[] | undefined;
  readonly decorations?: StudioVirtualDecorationState | undefined;
  readonly activeObjectStates?: ReadonlyMap<string, { readonly stateKey: string; readonly changedAt: number }> | undefined;
  readonly extensions?: Office2dStageExtensions | undefined;
  readonly schematicMode?: boolean | undefined;
  readonly comicBursts?: readonly Office2dComicBurst[] | undefined;
  readonly hoveredTarget?: Office2dHoverTarget | null | undefined;
  readonly pathSprintActive?: boolean | undefined;
  readonly nearbyPropId?: string | null | undefined;
  readonly viewVeil?: number | undefined;
}

const CHUNK = 512;
const ACTOR_HEIGHT = OFFICE2D_ACTOR_HEIGHT;
const FOOT_RATIO = OFFICE2D_FOOT_RATIO;
const TELEPORT_VEIL_COLOR = "#0f1218";
const SIGN_FONT = "700 13px Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif";

interface SortEntry {
  readonly y: number;
  readonly draw: () => void;
}

export function resolveOffice2dSeatSortY(seat: Pick<Office2dScene["seats"][number], "anchor" | "chair">): number {
  return seat.chair === "chair-back" ? seat.anchor.y + 6 : seat.anchor.y - 4;
}

export function resolveOffice2dActorBaseFacing(
  actor: Pick<Office2dActor, "seat" | "facing">,
  smoothedFacing: Office2dActor["facing"],
): Office2dActor["facing"] {
  return actor.seat ? actor.seat.facing : smoothedFacing;
}

const STAND_BESIDE_SEAT_X = 26;
const STAND_BESIDE_SEAT_Y = 4;

export class Office2dRenderer {
  private chunks = new Map<string, Office2dSurface | null>();
  private chunkScale = 0;
  private chunkTheme: StudioSpaceThemeKey | null | undefined = undefined;
  private readonly interactionObjects: ReadonlyMap<string, Office2dSceneObject>;
  private readonly roomStep: ReadonlyMap<string, number | null>;
  private readonly actorSmoothing = new Office2dActorSmoothingCache();

  constructor(private readonly scene: Office2dScene, private readonly host: Office2dRendererHost) {
    this.interactionObjects = new Map(scene.objects.filter((object) => object.interactionId).map((object) => [object.interactionId ?? object.id, object] as const));
    this.roomStep = new Map(scene.rooms.map((room) => [room.id, room.pipelineStep] as const));
  }

  private releaseChunks(): void {
    for (const surface of this.chunks.values()) {
      if (!surface) continue;
      const canvas = surface.canvas as { width?: number; height?: number };
      if (typeof canvas.width === "number") canvas.width = 0;
      if (typeof canvas.height === "number") canvas.height = 0;
    }
    this.chunks.clear();
  }

  invalidateFloor(): void {
    this.releaseChunks();
  }

  dispose(): void {
    this.releaseChunks();
  }

  render(ctx: Office2dCanvas2D, frame: Office2dRenderFrame): void {
    const { camera, pixelRatio } = frame;
    const viewport = camera.getViewport();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = office2dOutsideColor(frame.spaceTheme, frame.daylight);
    ctx.fillRect(0, 0, viewport.width * pixelRatio, viewport.height * pixelRatio);
    const scale = camera.zoom * pixelRatio;
    ctx.setTransform(scale, 0, 0, scale, (viewport.width / 2 - camera.x * camera.zoom) * pixelRatio, (viewport.height / 2 - camera.y * camera.zoom) * pixelRatio);
    ctx.imageSmoothingEnabled = true;
    const visible = camera.visibleRect(96);
    const selfActor = frame.actors.find((actor) => actor.id === frame.selfId) ?? null;
    const selfAvatarProfile = selfActor ? (this.host.selfAvatarProfile?.() ?? null) : null;
    const schematic = this.scene.kind === "toon-hq" && (frame.schematicMode ?? frame.extensions?.schematicMode);
    const routeOpts = { sprinting: frame.pathSprintActive === true, language: frame.language };
    this.actorSmoothing.beginFrame(frame.time, frame.now, frame.reducedMotion);
    const overlay = planOffice2dOverlay(ctx, frame);
    this.drawFloor(ctx, visible, scale, viewport, pixelRatio, camera, frame.language, frame.spaceTheme);
    this.drawPlacedFloorRugs(ctx, frame, visible);
    paintOffice2dRoomAmbientEffects(ctx, this.scene, visible, frame.time, frame.reducedMotion, (url) => this.host.image(url), frame.spaceTheme, frame.daylight);
    frame.extensions?.drawFloorTileEffects(ctx, frame.tileEffects, visible, frame.time, frame.reducedMotion);
    paintOffice2dPortals(ctx, this.scene, frame.time, frame.reducedMotion);
    if (!schematic && frame.destination && selfActor) {
      paintOffice2dRouteGuide(ctx, selfActor, frame.waypoints ?? [], frame.destination, visible, camera.zoom, frame.time, frame.reducedMotion, routeOpts);
    }
    this.drawShadows(ctx, frame, visible);
    this.drawSorted(ctx, frame, visible, overlay.boxes, selfAvatarProfile);
    this.actorSmoothing.endFrame();
    this.drawGuides(ctx, frame, selfActor);
    if (!frame.reducedMotion) frame.particles.draw(ctx, { excludeWeather: true });
    paintOffice2dLighting(ctx, this.scene, frame.daylight, frame.time, frame.reducedMotion, visible, frame.spaceTheme, frame.dayPhase);
    if (!frame.reducedMotion) frame.particles.drawWeather(ctx);
    paintOffice2dPrivateRoomFocus(ctx, this.scene, selfActor, visible, frame.reducedMotion);
    if (schematic) {
      paintOffice2dSchematicOverlay(ctx, this.scene, frame.actors, frame.selfId, frame.language, frame.extensions?.claimedSeatId ?? null);
      if (frame.destination && selfActor) paintOffice2dRouteGuide(ctx, selfActor, frame.waypoints ?? [], frame.destination, visible, camera.zoom, frame.time, frame.reducedMotion, routeOpts);
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    if (frame.viewVeil !== undefined && frame.viewVeil > 0.01) {
      ctx.globalAlpha = Math.min(1, frame.viewVeil);
      ctx.fillStyle = TELEPORT_VEIL_COLOR;
      ctx.fillRect(0, 0, viewport.width, viewport.height);
      ctx.globalAlpha = 1;
    }
    this.drawOverlay(ctx, frame, overlay, selfAvatarProfile?.accent ?? null);
  }

  private drawFloor(ctx: Office2dCanvas2D, visible: ReturnType<Office2dCamera["visibleRect"]>, scale: number, viewport: { readonly width: number; readonly height: number }, pixelRatio: number, camera: Office2dCamera, language: "ko" | "en" = "ko", spaceTheme?: StudioSpaceThemeKey | null): void {
    const bucket = Math.max(1, Math.min(4, Math.ceil(scale * 2) / 2));
    if (bucket !== this.chunkScale || spaceTheme !== this.chunkTheme) {
      this.chunkScale = bucket;
      this.chunkTheme = spaceTheme;
      this.releaseChunks();
    }
    const x0 = Math.max(0, Math.floor(visible.minX / CHUNK));
    const y0 = Math.max(0, Math.floor(visible.minY / CHUNK));
    const x1 = Math.min(Math.ceil(this.scene.width / CHUNK) - 1, Math.floor(visible.maxX / CHUNK));
    const y1 = Math.min(Math.ceil(this.scene.height / CHUNK) - 1, Math.floor(visible.maxY / CHUNK));
    const prevSmoothing = ctx.imageSmoothingEnabled;
    const overlap = 1 / Math.max(0.5, scale);
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, Math.round((viewport.width / 2 - camera.x * camera.zoom) * pixelRatio), Math.round((viewport.height / 2 - camera.y * camera.zoom) * pixelRatio));
    ctx.imageSmoothingEnabled = false;
    for (let cy = y0; cy <= y1; cy += 1) {
      for (let cx = x0; cx <= x1; cx += 1) {
        const key = `${cx}:${cy}:${language}:${spaceTheme ?? "default"}`;
        let surface = this.chunks.get(key);
        if (surface === undefined) {
          surface = this.host.createSurface(Math.ceil(CHUNK * bucket), Math.ceil(CHUNK * bucket));
          if (surface) {
            surface.context.imageSmoothingEnabled = false;
            surface.context.setTransform(bucket, 0, 0, bucket, -cx * CHUNK * bucket, -cy * CHUNK * bucket);
            this.paintFloorArea(surface.context, cx * CHUNK, cy * CHUNK, language, spaceTheme);
          }
          this.chunks.set(key, surface);
        }
        if (surface) ctx.drawImage(surface.canvas, cx * CHUNK, cy * CHUNK, CHUNK + overlap, CHUNK + overlap);
        else {
          ctx.save();
          ctx.beginPath();
          ctx.rect(cx * CHUNK, cy * CHUNK, CHUNK + overlap, CHUNK + overlap);
          ctx.clip();
          this.paintFloorArea(ctx, cx * CHUNK, cy * CHUNK, language, spaceTheme);
          ctx.restore();
        }
      }
    }
    ctx.restore();
    ctx.imageSmoothingEnabled = prevSmoothing;
  }

  private paintFloorArea(
    ctx: Office2dCanvas2D,
    originX: number,
    originY: number,
    language: "ko" | "en" = "ko",
    spaceTheme?: StudioSpaceThemeKey | null,
  ): void {
    const fillRight = Math.min(this.scene.width, originX + CHUNK);
    const fillBottom = Math.min(this.scene.height, originY + CHUNK);
    if (fillRight > originX && fillBottom > originY) {
      ctx.fillStyle = office2dOutsideColor(spaceTheme, 1);
      ctx.fillRect(originX, originY, fillRight - originX, fillBottom - originY);
    }
    const intersects = (rect: { x: number; y: number; width: number; height: number }) =>
      rect.x < originX + CHUNK && rect.x + rect.width > originX && rect.y < originY + CHUNK && rect.y + rect.height > originY;
    const background = this.scene.backgroundUrl ? this.host.image(this.scene.backgroundUrl) : null;
    if (background) {
      ctx.drawImage(background, 0, 0, this.scene.width, this.scene.height);
      if (spaceTheme && spaceTheme !== "modern-office" && fillRight > originX && fillBottom > originY) {
        const floorTint = office2dThemeFloorColor(spaceTheme, this.scene.floors[0]?.floor ?? "generic");
        if (floorTint) {
          ctx.save();
          const grad = ctx.createLinearGradient(0, 0, 0, this.scene.height);
          grad.addColorStop(0, office2dThemeWallTone(spaceTheme, floorTint));
          grad.addColorStop(0.35, floorTint);
          grad.addColorStop(1, floorTint);
          ctx.globalAlpha = 0.24;
          ctx.fillStyle = grad;
          ctx.fillRect(originX, originY, fillRight - originX, fillBottom - originY);
          ctx.restore();
        }
      }
    } else for (const floor of this.scene.floors) if (intersects(floor)) {
      const themeBase = office2dThemeFloorColor(spaceTheme, floor.floor);
      const themeAccent = office2dThemeFloorAccentColor(spaceTheme, floor.floor);
      paintOffice2dFloor(ctx, floor, "#e9e1d2", themeBase, themeAccent);
    }
    paintOffice2dRoomFloorBackdrops(ctx, this.scene, originX, originY, CHUNK, (url) => this.host.image(url), spaceTheme);
    for (const object of this.scene.objects) {
      if (object.layer !== "floor") continue;
      const drawnHeight = this.drawObjectSprite(ctx, object.sprite, object.imageUrl, object.x, object.y, object.width, object.height, object.tone, object.flip);
      if (spaceTheme && spaceTheme !== "modern-office" && (object.sprite === "rug-rect" || object.sprite === "rug-round")) {
        this.drawRugThemeTint(ctx, object.sprite, object.x, object.y, object.width, drawnHeight, object.tone, spaceTheme);
      }
    }
    paintOffice2dFloorDetails(ctx, this.scene, originX, originY, CHUNK, language, spaceTheme);
    const wallCaps = office2dThemeLowWallPalette(spaceTheme);
    for (const wall of this.scene.walls) {
      if (!intersects({ x: wall.x - 20, y: wall.y - 20, width: wall.width + 40, height: wall.height + 60 })) continue;
      paintOffice2dWallShade(ctx, wall);
      if (wall.side !== "north") paintOffice2dLowWall(ctx, wall, wallCaps);
    }
  }

  private drawPlacedFloorRugs(
    ctx: Office2dCanvas2D,
    frame: Office2dRenderFrame,
    visible: ReturnType<Office2dCamera["visibleRect"]>,
  ): void {
    const placements = frame.decorations?.placements;
    if (!placements || placements.length === 0) return;
    const tone = OFFICE2D_SPRITE_SPECS["rug-round"].tone;
    for (const item of placements) {
      if (item.type !== "rug") continue;
      if (item.x < visible.minX - 80 || item.x > visible.maxX + 80 || item.y < visible.minY - 80 || item.y > visible.maxY + 80) continue;
      const width = Math.round(52 * Math.max(0.7, Math.min(1.5, item.scale || 1)));
      const drawnHeight = this.drawObjectSprite(ctx, "rug-round", undefined, item.x, item.y, width, undefined, tone, false);
      if (frame.spaceTheme && frame.spaceTheme !== "modern-office") {
        this.drawRugThemeTint(ctx, "rug-round", item.x, item.y, width, drawnHeight, tone, frame.spaceTheme);
      }
    }
  }

  private drawRugThemeTint(
    ctx: Office2dCanvas2D,
    sprite: "rug-rect" | "rug-round",
    x: number,
    y: number,
    width: number,
    height: number,
    baseTone: string,
    spaceTheme: StudioSpaceThemeKey,
  ): void {
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = office2dThemeRoomAccent(spaceTheme, baseTone);
    if (sprite === "rug-round") {
      ctx.beginPath();
      ctx.ellipse(x, y - height / 2, width * 0.46, height * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      office2dRoundRect(ctx, x - width / 2 + 4, y - height + 4, Math.max(0, width - 8), Math.max(0, height - 8), 8);
      ctx.fill();
    }
    ctx.restore();
  }

  private spriteSize(sprite: Office2dSpriteKey | null, imageUrl: string | undefined, width: number, height?: number): { readonly image: Office2dDrawable | null; readonly height: number } {
    if (sprite && OFFICE2D_PROCEDURAL_ONLY_SPRITES.has(sprite)) {
      return { image: null, height: height ?? width * OFFICE2D_SPRITE_SPECS[sprite].fallbackAspect };
    }
    const url = sprite ? office2dObjectUrl(sprite) : imageUrl;
    const image = url ? this.host.image(url) : null;
    if (image) return { image, height: width * (image.height / image.width) };
    return { image: null, height: height ?? width * (sprite ? OFFICE2D_SPRITE_SPECS[sprite].fallbackAspect : 0.8) };
  }

  private drawObjectSprite(
    ctx: Office2dCanvas2D,
    sprite: Office2dSpriteKey | null,
    imageUrl: string | undefined,
    x: number,
    y: number,
    width: number,
    height: number | undefined,
    tone: string,
    flip: boolean,
    time = 0,
    reducedMotion = false,
  ): number {
    const size = this.spriteSize(sprite, imageUrl, width, height);
    if (size.image) {
      if (flip) {
        ctx.save();
        ctx.translate(x, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(size.image, -width / 2, y - size.height, width, size.height);
        ctx.restore();
      } else {
        ctx.drawImage(size.image, x - width / 2, y - size.height, width, size.height);
      }
    } else if (paintOffice2dStudioObjectArt(ctx, sprite, x, y, width, size.height, tone, time, reducedMotion)) {
      return size.height;
    } else if (sprite && OFFICE2D_SPRITE_SPECS[sprite].family !== "rug") {
      paintOffice2dFallbackObject(ctx, x, y, width, size.height, tone);
    } else if (sprite) {
      ctx.fillStyle = tone;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(x - width / 2, y - size.height, width, size.height);
      ctx.globalAlpha = 1;
    }
    return size.height;
  }

  private drawShadows(ctx: Office2dCanvas2D, frame: Office2dRenderFrame, visible: ReturnType<Office2dCamera["visibleRect"]>): void {
    for (const object of this.scene.objects) {
      if (object.layer !== "y-sort" || !object.sprite || !inside(object, visible)) continue;
      const ratio = OFFICE2D_SPRITE_SPECS[object.sprite].shadow;
      if (ratio > 0) paintOffice2dShadow(ctx, object.x, object.y - 2, (object.width * ratio) / 2, 9, 0.22);
    }
    for (const actor of frame.actors) {
      if (!inside(actor, visible) || actor.seat) continue;
      const smooth = this.actorSmoothing.resolveActor(actor, actor.id === frame.selfId);
      const bob = office2dActorBob(actor, frame.time, frame.reducedMotion);
      const gait = office2dActorGaitKinematics(actor, frame.time, frame.reducedMotion);
      const actorAlpha = office2dActorOpacity(actor, frame.now);
      const contact = resolveStudioHdGroundContactSpec({
        tier: "ultra", moving: actor.moving, seated: false, ghost: actor.id === frame.selfId && frame.ghost,
        reducedMotion: frame.reducedMotion, distance: actor.stride, stride: OFFICE2D_GAIT_DISTANCE,
      });
      if (!contact.visible) continue;
      const sScale = bob.shadowScale * gait.shadowBreathScale;
      paintOffice2dShadow(ctx, smooth.x, smooth.y + 1.5, 17 * sScale * contact.penumbraScaleX, 6.2 * sScale, contact.penumbraAlpha * actorAlpha);
      paintOffice2dShadow(ctx, smooth.x, smooth.y + 0.8, contact.coreWidth * 0.52 * sScale, contact.coreHeight * 0.55 * sScale, contact.coreAlpha * actorAlpha);
    }
  }

  private drawSorted(
    ctx: Office2dCanvas2D,
    frame: Office2dRenderFrame,
    visible: ReturnType<Office2dCamera["visibleRect"]>,
    labelBoxes: readonly Office2dLabelBox[],
    selfAvatarProfile: StudioVirtualAvatarProfile | null,
  ): void {
    const entries: SortEntry[] = [];
    for (const wall of this.scene.walls) {
      if (wall.side !== "north" || wall.x > visible.maxX || wall.x + wall.width < visible.minX || wall.y > visible.maxY || wall.y + wall.height < visible.minY) continue;
      entries.push({ y: wall.y + wall.height, draw: () => this.drawNorthWall(ctx, wall, frame, labelBoxes) });
    }
    const occupiedSeats = new Set(frame.actors.flatMap((actor) => (actor.seat ? [actor.seat.id] : [])));
    for (const object of this.scene.objects) {
      if (object.layer !== "y-sort" || !inside(object, visible, 240)) continue;
      entries.push({ y: object.y, draw: () => {
        const expectedHeight = this.spriteSize(object.sprite, object.imageUrl, object.width, object.height).height;
        const occlusion = computeOffice2dObjectOcclusion(object, expectedHeight, frame.actors);
        if (occlusion.occluded) ctx.globalAlpha = occlusion.alpha;
        const drawnHeight = this.drawObjectSprite(ctx, object.sprite, object.imageUrl, object.x, object.y, object.width, object.height, object.tone, object.flip, frame.time, frame.reducedMotion);
        paintOffice2dObjectLiveOverlay(ctx, object, drawnHeight, frame, occupiedSeats);
        ctx.globalAlpha = 1;
      } });
    }
    if (frame.extensions) {
      const ext = frame.extensions;
      const drawSprite = (sprite: Office2dSpriteKey, x: number, y: number, width: number, tone: string) =>
        this.drawObjectSprite(ctx, sprite, undefined, x, y, width, undefined, tone, false);
      if (frame.decorations?.placements) {
        const decorations = frame.decorations;
        for (const item of decorations.placements) {
          if (item.type === "rug") continue;
          if (item.x < visible.minX - 80 || item.x > visible.maxX + 80 || item.y < visible.minY - 80 || item.y > visible.maxY + 80) continue;
          entries.push({
            y: item.y,
            draw: () => ext.drawPlacedFixturesAndDecor(ctx, undefined, { ...decorations, placements: [item] }, visible, frame.language, drawSprite),
          });
        }
      }
      if (frame.placedFixtures) {
        for (const fixture of frame.placedFixtures) {
          const { x, y } = fixture.point;
          if (x < visible.minX - 80 || x > visible.maxX + 80 || y < visible.minY - 80 || y > visible.maxY + 80) continue;
          entries.push({
            y,
            draw: () => ext.drawPlacedFixturesAndDecor(ctx, [fixture], undefined, visible, frame.language, drawSprite),
          });
        }
      }
    }
    for (const seat of this.scene.seats) {
      if (!seat.chair || !inside(seat.anchor, visible)) continue;
      const chair = seat.chair;
      const baseY = chair === "chair-back" ? seat.anchor.y + 10 : seat.anchor.y + 1;
      entries.push({
        y: resolveOffice2dSeatSortY(seat),
        draw: () => {
          this.drawObjectSprite(ctx, chair, undefined, seat.anchor.x, baseY, 40, undefined, "#3b3f46", false);
        },
      });
    }
    for (const prop of frame.props) {
      if (!inside(prop, visible)) continue;
      entries.push({ y: prop.y + prop.radius * 0.5, draw: () => paintOffice2dPropVisual(ctx, prop, (url) => this.host.image(url)) });
    }
    for (const actor of frame.actors) {
      if (!inside(actor, visible, 120)) continue;
      const sortY = actor.seat ? actor.seat.anchor.y : actor.y;
      entries.push({ y: sortY, draw: () => this.drawActor(ctx, actor, frame, selfAvatarProfile) });
    }
    entries.sort((left, right) => left.y - right.y);
    for (const entry of entries) entry.draw();
  }

  private drawNorthWall(ctx: Office2dCanvas2D, wall: Office2dWall, frame: Office2dRenderFrame, labelBoxes: readonly Office2dLabelBox[]): void {
    const language = frame.language;
    const wallCaps = office2dThemeLowWallPalette(frame.spaceTheme);
    paintOffice2dNorthWall(ctx, { ...wall, tone: office2dThemeWallTone(frame.spaceTheme, wall.tone) }, wallCaps);
    paintOffice2dNorthWallArtMural(ctx, wall, (url) => this.host.image(url), frame.time, frame.reducedMotion, frame.spaceTheme, frame.daylight);
    const faceTop = wall.y + 12;
    const faceBottom = wall.y + wall.height - 8;
    for (const decor of wall.decor) {
      const image = this.host.image(office2dObjectUrl(decor.sprite));
      const aspect = image ? image.height / image.width : OFFICE2D_SPRITE_SPECS[decor.sprite].fallbackAspect;
      const height = Math.min(faceBottom - faceTop - 6, decor.width * aspect);
      const width = height / aspect;
      const cy = decor.sprite === "wall-clock" || decor.sprite === "neon-balloon" ? faceTop + 8 + height / 2 : (faceTop + faceBottom) / 2;
      if (image) ctx.drawImage(image, decor.x - width / 2, cy - height / 2, width, height);
      else paintOffice2dFallbackObject(ctx, decor.x, cy + height / 2, width, height, OFFICE2D_SPRITE_SPECS[decor.sprite].tone);
      paintOffice2dWallDecorLive(ctx, decor, decor.x, cy, width, height, frame);
    }
    if (wall.signKo && wall.signX !== undefined) {
      const step = this.roomStep.get(wall.roomId);
      const label = language === "en" ? wall.signEn ?? wall.signKo : wall.signKo;
      const text = step === null || step === undefined ? label : `${step + 1}. ${label}`;
      ctx.font = SIGN_FONT;
      const signWidth = Math.min(220, ctx.measureText(text).width + 26);
      const topLeft = frame.camera.worldToScreen({ x: wall.signX - signWidth / 2, y: faceTop + 6 });
      const signBox = { x: topLeft.x, y: topLeft.y, width: signWidth * frame.camera.zoom, height: 24 * frame.camera.zoom };
      ctx.globalAlpha = office2dSignAlpha(signBox, labelBoxes);
      paintOffice2dWallSign(ctx, wall.signX, faceTop + 6, text, frame.spaceTheme);
      ctx.globalAlpha = 1;
    }
  }

  private drawActor(
    ctx: Office2dCanvas2D,
    actor: Office2dActor,
    frame: Office2dRenderFrame,
    selfAvatarProfile: StudioVirtualAvatarProfile | null,
  ): void {
    const opacity = office2dActorOpacity(actor, frame.now) * (actor.id === frame.selfId && frame.ghost ? 0.5 : 1);
    if (opacity <= 0.01) return;
    const avatarProfile = actor.id === frame.selfId ? selfAvatarProfile : null;
    const smooth = this.actorSmoothing.resolveActor(actor, actor.id === frame.selfId);
    const seated = actor.seat !== null;
    const rest = office2dActorRestTransform(actor);
    const lying = rest.tiltRad !== 0;
    const emoteTransform = resolveOffice2dEmoteTransform(actor, frame.now, frame.reducedMotion);
    const baseFacing = resolveOffice2dActorBaseFacing(actor, smooth.facing);
    const effectiveFacing = !actor.moving && !seated && emoteTransform.facingOverride ? emoteTransform.facingOverride : baseFacing;
    const poseActor = effectiveFacing !== actor.facing || lying
      ? { ...actor, facing: effectiveFacing, gaitBlend: lying ? 0 : actor.gaitBlend, gesture: !lying && effectiveFacing === "down" ? actor.gesture : null }
      : actor;
    const pose = office2dPoseFrame(poseActor, frame.time, frame.now, frame.reducedMotion);
    const walkFrame = pose.sheet === "walk" ? pose : office2dActorFrame(poseActor);
    const workCandidate = pose.sheet === "work" ? this.host.image(office2dWorkSheetUrl(actor.character)) : null;
    const generatedWorkImage = workCandidate && office2dAtlasImageMatches(actor.character, "work", pose.row, pose.col, workCandidate) ? workCandidate : null;
    const workImage = generatedWorkImage ?? (pose.sheet === "work" ? this.host.image(office2dLegacyWorkSheetUrl(actor.character)) : null);
    const customSpriteSheet = avatarProfile?.spriteSheet ?? null;
    let customSpriteImage: Office2dDrawable | null = null;
    if (customSpriteSheet) {
      try {
        customSpriteImage = this.host.image(resolveCustomSpriteSheetImage(customSpriteSheet));
      } catch {
        customSpriteImage = null;
      }
    }
    const usingCustomSprite = Boolean(customSpriteSheet && customSpriteImage);
    const walkCandidate = usingCustomSprite || workImage ? null : this.host.image(office2dCharacterUrl(actor.character));
    const generatedWalkImage = walkCandidate && office2dAtlasImageMatches(actor.character, "walk", walkFrame.row, walkFrame.col, walkCandidate) ? walkCandidate : null;
    const walkImage = generatedWalkImage ?? (usingCustomSprite || workImage ? null : this.host.image(office2dLegacyCharacterUrl(actor.character)));
    const standBeside = seated && !usingCustomSprite && !workImage && isStudioCrewKey(actor.character);
    const bob = office2dActorBob(actor, frame.time, frame.reducedMotion || lying);
    const gait = office2dActorGaitKinematics(actor, frame.time, frame.reducedMotion || lying);
    const footX = smooth.x + (standBeside ? STAND_BESIDE_SEAT_X : 0) + emoteTransform.offsetX + rest.offsetX;
    const footY = (seated ? smooth.y + (standBeside ? STAND_BESIDE_SEAT_Y : 0) : smooth.y + 3) + rest.offsetY;
    const height = ACTOR_HEIGHT;
    const width = ACTOR_HEIGHT * (OFFICE2D_CHARACTER_CELL.width / OFFICE2D_CHARACTER_CELL.height);
    ctx.globalAlpha = opacity;
    paintOffice2dActorSpatialAura(ctx, actor, frame, frame.actors, this.scene);
    if (actor.id === frame.selfId && !seated) {
      const ringScale = bob.shadowScale * gait.shadowBreathScale;
      ctx.strokeStyle = avatarProfile?.accent ?? actor.accent;
      ctx.lineWidth = 2;
      ctx.globalAlpha = opacity * (frame.reducedMotion ? 0.7 : 0.55 + Math.sin(frame.time * 3) * 0.2);
      ctx.beginPath();
      ctx.ellipse(smooth.x, smooth.y + 1, 17 * ringScale, 6.5 * ringScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = opacity;
    }
    if (actor.highlighted) {
      ctx.strokeStyle = "rgba(20, 184, 166, 0.88)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(footX, footY - 2, 18, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const rawTilt = (!seated && !workImage ? bob.tiltRad + gait.walkLeanRad : 0) + emoteTransform.tiltRad + rest.tiltRad;
    const smoothedPose = this.actorSmoothing.smoothPose(actor.id, rawTilt, bob.offsetY + gait.bodyBounceY + gait.idleBreathOffsetY + emoteTransform.offsetY, lying || seated);
    const anchorY = footY + smoothedPose.bobOffsetY;
    const reaction = lying || usingCustomSprite ? null : resolveOffice2dStandingExpression(poseActor, pose, frame, (url) => this.host.image(url));
    const image = reaction?.image ?? workImage ?? walkImage;
    const drawHeight = seated && !workImage && !standBeside ? height * 0.9 : height;
    const tilt = smoothedPose.tiltRad;
    const activeFacing = actor.seat?.facing ?? effectiveFacing;

    if (!frame.reducedMotion && !seated && actor.afterimages && actor.afterimages.length > 0) {
      paintOffice2dActorAfterimages({
        ctx,
        actor,
        opacity,
        ghostTone: avatarProfile?.accent ?? actor.accent,
        height,
        width,
        drawHeight,
        customSpriteSheet,
        customSpriteImage,
        walkImage,
        generatedWalkImage: Boolean(generatedWalkImage),
      });
    }

    let accessoryOffset = { x: 0, y: 0 };
    const dynamicPose = !seated && !actor.moving && !lying ? resolveOffice2dCanvasDynamicPose(actor.emote?.kind) : null;
    if (dynamicPose) {
      paintOffice2dDynamicPoseActor(ctx, poseActor, dynamicPose, footX, anchorY, drawHeight, frame.time, frame.reducedMotion);
    } else if (customSpriteSheet && customSpriteImage) {
      paintOffice2dCustomSpriteActor({
        ctx,
        actor,
        customSpriteSheet,
        customSpriteImage,
        seated,
        lying,
        activeFacing,
        effectiveFacing,
        footX,
        anchorY,
        tilt,
        height,
        gait,
      });
    } else if (image) {
      const crop = workImage ? (seated && actor.seat?.facing === "up" ? 0.8 : 1) : seated && !standBeside ? 0.92 : 1;
      const selected = workImage ? pose : standBeside ? { row: OFFICE2D_CHARACTER_ROWS.left, col: 0 } : walkFrame;
      const drawFrame = reaction?.drawFrame ?? office2dAtlasDrawFrame(actor.character, workImage ? "work" : "walk", selected.row, selected.col, image, crop,
        Boolean(workImage ? generatedWorkImage : generatedWalkImage));
      const effectiveAccessory = avatarProfile?.accessory ?? actor.accessory;
      accessoryOffset = reaction && (effectiveAccessory === "glasses" || effectiveAccessory === "sunglasses")
        ? reaction.eyewearOffset : drawFrame.accessoryOffset;
      const source = drawFrame.source, target = drawFrame.destination;
      ctx.save();
      try {
        ctx.translate(footX, anchorY);
        ctx.rotate(tilt);
        if (!lying) ctx.scale(gait.turnPivotScaleX, gait.idleBreathScale);
        ctx.drawImage(image, source.x, source.y, source.width, source.height,
          -width / 2 + target.x / 128 * width, -drawHeight * FOOT_RATIO + target.y / 192 * drawHeight,
          target.width / 128 * width, target.height / 192 * drawHeight);
      } finally { ctx.restore(); }
    } else {
      ctx.save();
      ctx.translate(footX, anchorY);
      ctx.rotate(tilt);
      if (!lying) ctx.scale(gait.turnPivotScaleX, gait.idleBreathScale);
      paintOffice2dFallbackActor(ctx, 0, 0, height, actor.accent, effectiveFacing, actor.stride / 10, { moving: actor.moving || actor.gaitBlend > 0.08, mood: actor.mood, gait });
      ctx.restore();
    }

    if (!usingCustomSprite && !reaction) {
      paintOffice2dActorEyeBlink({
        ctx,
        blink: office2dActorBlink(actor, frame.time, frame.reducedMotion),
        activeFacing,
        footX,
        anchorY,
        tilt,
        drawHeight,
        accessoryOffsetY: accessoryOffset.y,
      });
    }

    if (avatarProfile) {
      paintOffice2dAvatarAccessory(ctx, avatarProfile, { facing: activeFacing, footX, footY: anchorY, width, height: drawHeight, tiltRad: tilt, offset: accessoryOffset });
    } else if (actor.kind === "peer" && actor.accessory && actor.accessory !== "none") {
      const peerProfile = { ...studioVirtualAvatarProfile(actor.id), accent: actor.accent, accessory: actor.accessory as Office2dAvatarAccessory };
      paintOffice2dAvatarAccessory(ctx, peerProfile, { facing: activeFacing, footX, footY: anchorY, width, height: drawHeight, tiltRad: tilt, offset: accessoryOffset });
    }
    paintOffice2dActorMoodBadge(ctx, actor, footX, anchorY, frame.time, frame.reducedMotion);
    ctx.globalAlpha = 1;
  }

  private drawGuides(ctx: Office2dCanvas2D, frame: Office2dRenderFrame, self: Office2dActor | null): void {
    const occupiedSeats = new Set(frame.actors.flatMap((actor) => (actor.seat ? [actor.seat.id] : [])));
    paintOffice2dDoorwayAndSeatPreview(ctx, this.scene, self, occupiedSeats, frame.reducedMotion ? 0 : frame.time, frame.language, frame.extensions?.claimedSeatId ?? null, frame.spaceTheme);
    const activeObject =
      (frame.nearbyInteractionId ? this.interactionObjects.get(frame.nearbyInteractionId) : null) ??
      (self ? findOffice2dActionableObjectAhead(this.scene.objects, self) : null);
    if (activeObject) {
      const footprint = activeObject.footprint ?? { x: activeObject.x - activeObject.width / 2, y: activeObject.y - 24, width: activeObject.width, height: 24 };
      const pulse = frame.reducedMotion ? 0.8 : 0.65 + Math.sin(frame.time * 5) * 0.25;
      ctx.strokeStyle = `rgba(255, 210, 120, ${pulse})`;
      ctx.lineWidth = 3;
      office2dRoundRect(ctx, footprint.x - 8, footprint.y - 6, footprint.width + 16, footprint.height + 14, 10);
      ctx.stroke();
    }
    if (frame.hoveredTarget) {
      paintOffice2dHoverHalo(ctx, frame.hoveredTarget, frame.time, frame.reducedMotion);
    }
    paintOffice2dNearbyPropRing(ctx, frame.props, frame.nearbyPropId, frame.hoveredTarget?.id, frame.time, frame.reducedMotion);
    if (frame.locateTarget && self) {
      ctx.save();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = "rgba(242, 184, 75, 0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(self.x, self.y);
      ctx.lineTo(frame.locateTarget.x, frame.locateTarget.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawOverlay(ctx: Office2dCanvas2D, frame: Office2dRenderFrame, overlay: Office2dOverlayPlan, selfAccent: string | null): void {
    if (frame.nearbyInteractionId) {
      const object = this.interactionObjects.get(frame.nearbyInteractionId);
      if (object) {
        const height = this.spriteSize(object.sprite, object.imageUrl, object.width, object.height).height;
        const point = frame.camera.worldToScreen({ x: object.x, y: object.y - height - 6 });
        drawOffice2dKeycap(ctx, point.x, point.y, "E");
      }
    }
    drawOffice2dOverlay(ctx, overlay, { ...frame, selfAccent });
    paintOffice2dNearbyPropKeycap(ctx, frame.camera, frame.props, frame.nearbyPropId, frame.nearbyInteractionId, frame.hoveredTarget?.id, frame.viewVeil, drawOffice2dKeycap);
    if (frame.hoveredTarget && (frame.viewVeil === undefined || frame.viewVeil < 0.25)) {
      paintOffice2dHoverHintPill(ctx, frame.camera, frame.language, frame.hoveredTarget);
    }
    paintOffice2dComicBursts(ctx, frame.camera, frame.comicBursts ?? frame.extensions?.comicBursts ?? [], frame.now, frame.reducedMotion);
  }
}

function inside(point: { readonly x: number; readonly y: number }, visible: ReturnType<Office2dCamera["visibleRect"]>, margin = 80): boolean {
  return point.x >= visible.minX - margin && point.x <= visible.maxX + margin && point.y >= visible.minY - margin && point.y <= visible.maxY + margin * 2;
}

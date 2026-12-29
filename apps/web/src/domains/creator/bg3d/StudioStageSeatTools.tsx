"use no memo";
// 편집기 호스트가 같은 참조에서 로드 상태와 인물의 위치를 갱신한다.
import { Armchair } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactElement } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { stageActorTransformCurrent, stageBodySeat, stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { planStageBackrestSeat, type StageBackrestChairId } from "./studio-stage-backrest-seat";
import { planStageCafeSeating, stageCafeSeatStatus } from "./studio-stage-cafe-seating";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { resolveStageCast, stageDialoguePlacementIssue, type StageDialogueActor, type StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { readStageSeatClearance } from "./studio-stage-seat-clearance";
import { stageFixtureRadius, type StageCafeFixture } from "./studio-stage-seat-fixtures";
import { findStageContactSkin, type StageSeatSupport } from "./studio-stage-seat-support";
import { isStageSupportModel, stageSupportRooms } from "./studio-stage-support-surface";
import { stagePropIllustration } from "./StudioScenePropIllustration";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StageDialoguePair } from "./useStageDialoguePair";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Piece = StageCafeFixture["kind"] | StageBackrestChairId;
type Selection = { h: StudioBg3dSceneAssistantHost; targets: readonly StageDialogueActor[] };
type Decision = ReturnType<typeof planStageCafeSeating> | { reason: "fit"; models?: never };
export type AddStageFurniture = (label: string, models: readonly StageSpawnSpec[], isCurrent: () => boolean) => void;

/** 화면에 남은 옛 방과 원고의 새 위치가 다르면 단차를 아직 판단할 수 없다. */
function supportRooms(h: Selection["h"], models: readonly StudioStageModel[]) {
  const floors = models.filter(model => model.visible !== false && h.effectivelyVisibleLayerIds?.has(model.id) !== false
    && isStageSupportModel(h, model));
  const rooms = stageSupportRooms({
    customModels: floors, primitiveObjectsRef: h.primitiveObjectsRef,
    attachmentByStorageModelIdRef: h.attachmentByStorageModelIdRef, effectivelyVisibleLayerIds: h.effectivelyVisibleLayerIds,
  });
  if (rooms.length !== floors.length || rooms.some(({ id, root }, index) => h.readyCloneIds?.has(id) === false
    || h.failedCloneIds?.has(id) || !stageModelTransformCurrent(floors[index], root))) return null;
  return rooms;
}

function overlapsFixture(fixture: StageCafeFixture, [x, floor, z]: StageSeatSupport["center"], height: number, radius: number) {
  const [fx, fy, fz] = fixture.position;
  return Math.min(floor + height, fy + fixture.heightMeters) - Math.max(floor, fy) > 0.01
    && Math.hypot(x - fx, z - fz) < radius + stageFixtureRadius(fixture);
}

/** 내려받는 동안 인물을 바꾸거나 가구를 움직였으면 이전 자리에 배치하지 않는다. */
function readSelection({ h, targets }: Selection, piece: Piece): { key: string; result: Decision } | null {
  if (!h.open || h.frozenCut || h.isTransforming || h.physicsInteractionLocked || h.isRestoringScene
    || h.isCapturing || h.captureInFlightRef?.current || h.isBatchRenderingShots || h.sharedStageUpdateBlockedReason
    || h.placementActive || h.immersiveSceneActive) return null;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
  const backrest = piece === "original-3d-chair" || piece === "refined-v8-chair";
  if (backrest) {
    const live = resolveStageCast(h, undefined, models).actors;
    if (targets.length !== 1 || live.length !== 1 || live[0].key !== targets[0].key || stageDialoguePlacementIssue(live[0])) return null;
    targets = live;
  }
  const seats: StageSeatSupport[] = [];
  const actors: unknown[] = [];
  for (const actor of targets) {
    const object = stageSubjectObject(h, actor);
    if (!object || actor.previewOnly || actor.status !== "ready" || !stageActorTransformCurrent(actor, object, h)) return null;
    if (actor.model) {
      const current = models.find(item => item.id === actor.model?.id);
      if (!current || current.modelId !== actor.model.modelId || !stageModelTransformCurrent(current, object)) return null;
    }
    actors.push([actor.key, object.uuid, actor.linked?.runtimeKey, actor.linked?.sourceHash, actor.linked?.placementHash]);
    const seat = stageBodySeat(object);
    if (seat) seats.push(seat);
  }
  const clearance = readStageSeatClearance(h, models);
  if (!clearance) return null;
  const { existing, blocksPlacement } = clearance;
  const key = JSON.stringify([h.sharedStageSessionScopeKey, h.operation, h.cutWorkId, h.cutDocumentKey, clearance.key, actors, seats, existing],
    (_, value: unknown) => typeof value === "number" ? Math.round(value * 1000) : value);
  if (backrest) {
    const actor = targets[0], body = stageSubjectObject(h, actor), seat = seats[0];
    if (!seat) return { key, result: { reason: "pose" } } as const;
    const rooms = supportRooms(h, models);
    if (!body || !rooms) return null;
    const spec = planStageBackrestSeat(body, seat, piece, rooms);
    if (!spec) {
      const uneven = rooms.length && planStageBackrestSeat(body, seat, piece);
      return { key, result: { reason: uneven ? "floor" : "fit" } } as const;
    }
    if (!spec.entry.besideCast || !canSelectStudioStageCatalogEntry(spec.entry)) return null;
    const { positionOffset: position, surfaceHeightMeters: heightMeters } = spec;
    const radius = spec.entry.besideCast.radiusMeters * heightMeters / spec.entry.besideCast.heightMeters;
    // 기존 스툴·찻상은 가구 경계 검사에 포함되지 않는다. 등받이까지 포함한 높이로 모두 확인한다.
    if (existing.some(item => stageCafeSeatStatus(seat, item) === "present")) return { key, result: { reason: "already" } } as const;
    if (existing.some(item => overlapsFixture(item, position, heightMeters, radius))
      || blocksPlacement({ position, heightMeters, radius })) return { key, result: { reason: "occupied" } } as const;
    // 골반을 그대로 두고 상체나 의상만 바꿔도 앞서 확인한 등받이 간격은 유효하지 않다.
    const root = stageContactFootprint(body)?.root ?? body;
    const skin = findStageContactSkin(root);
    if (!skin) return null;
    const stamp = JSON.stringify([key, actor.model?.modelId, actor.model?.pose, actor.locked, root.uuid,
      skin.body.skeleton.bones.map(bone => bone.matrixWorld.elements), skin.body.morphTargetInfluences,
      rooms.map(room => [room.id, room.asset.sha256, room.root.uuid, room.sourceToWorld.elements, room.box]),
      spec.entry.sha256, position, heightMeters, spec.rotationYRadians]);
    return { key: stamp, result: { models: [spec] } };
  }
  const selection = { seats, existing, profile: chooseStageAssetProfile(h), blocksPlacement };
  const result = piece === "caster-wheel-bench"
    ? planStageCafeSeating({ ...selection, table: false, stool: piece, rooms: stageSupportRooms(h) })
    : planStageCafeSeating({ ...selection, table: piece === "linden-tea" });
  return { result, key };
}

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly pair: StageDialoguePair;
  readonly busy: boolean;
  readonly onAdd: AddStageFurniture;
}

export function StudioStageSeatTools({ h, pair, busy, onAdd }: Props) {
  const bt = useBilingual("StudioStageSeatTools");
  const [notice, setNotice] = useState("");
  const { actors, pair: chosen, stale } = pair.cast;
  const targets = actors.length === 1 ? actors : chosen;
  const current = useRef<Selection | null>(null);
  useLayoutEffect(() => {
    current.current = stale ? null : { h, targets };
    return () => { current.current = null; };
  });
  if (!h.importMarketplaceModelFiles || !targets.length || stale) return null;
  const workshop = WORKSHOP_SEAT.entry;
  const showWorkshop = canSelectStudioStageCatalogEntry(workshop);
  const pieces: { piece: Piece; label: string; thumbnail: string | ReactElement; badge?: string }[] = [
    { piece: "linden-stool", label: bt("청자빛 의자 놓기", "Add sage stools"), thumbnail: WEBTOON_STAGE_FOLDER + "/linden-stool.webp" },
  ];
  if (showWorkshop) pieces.push({
    piece: "caster-wheel-bench", label: bt("작업 의자 놓기", "Add workshop stools"), thumbnail: WORKSHOP_SEAT.asset.thumbnailUrl,
  });
  if (targets.length === 1) {
    for (const piece of ["original-3d-chair", "refined-v8-chair"] as const) {
      const entry = findStageCatalogProp(piece);
      if (!entry || !canSelectStudioStageCatalogEntry(entry)) continue;
      const thumbnail = entry.thumbnailUrl ?? stagePropIllustration(piece);
      if (!thumbnail) continue;
      const label = piece === "original-3d-chair" ? bt("표준 의자 맞추기", "Fit standard chair") : bt("원목 의자 맞추기", "Fit wooden chair");
      pieces.push({ piece, label, thumbnail, badge: bt(entry.badgeKo, entry.badgeEn) });
    }
  }
  if (targets.length > 1) pieces.push({
    piece: "linden-tea", label: bt("의자와 찻상", "Seats and tea"), thumbnail: WEBTOON_STAGE_FOLDER + "/linden-tea.webp",
  });
  const disabled = busy || h.frozenCut || h.isTransforming || h.physicsInteractionLocked || h.isRestoringScene
    || targets.some(actor => actor.status !== "ready" || actor.previewOnly);
  const add = (piece: Piece, label: string) => {
    if (disabled) return;
    const selection = readSelection({ h, targets }, piece);
    if (!selection) {
      setNotice(bt("인물과 가구를 불러온 뒤 다시 시도해 주세요.", "Wait for the characters and furniture to load, then try again."));
      return;
    }
    const { result } = selection;
    if (result.models) {
      setNotice("");
      onAdd(label, result.models, () => {
        const next = current.current && readSelection(current.current, piece);
        return next?.key === selection.key && Boolean(next.result.models);
      });
      return;
    }
    const reasons = {
      pose: bt("기본 웹툰 인물에게 ‘착석’ 자세를 먼저 적용해 주세요.", "Apply the Seated pose to a built-in webtoon character first."),
      pair: bt("찻상을 놓으려면 두 사람 모두 의자에 앉는 자세를 취해야 해요.", "Seat both characters before adding the table."),
      height: bt("두 사람의 발높이와 몸 크기를 확인해 주세요.", "Check the floor and the scale of both characters."),
      floor: bt("의자 다리가 단차에 걸려요. 평평한 곳으로 인물을 옮겨 주세요.", "Move the character to level ground so all chair legs can rest on it."),
      fit: bt("현재 자세나 옷차림에 맞지 않아요. 다른 의자를 골라 주세요.", "This chair doesn’t fit the current pose or outfit. Try another chair."),
      overlap: bt("의자가 겹쳐요. 인물 간격을 조금 넓혀 주세요.", "The seats overlap. Move the characters further apart."),
      facing: bt("두 사람이 서로 마주 보게 돌려 주세요.", "Turn the two characters toward each other."),
      spacing: bt("찻상이 두 사람 사이에 맞도록 위치를 조절해 주세요.", "Adjust the gap so the table fits between them."),
      occupied: bt("이 자리에 놓인 가구의 높이나 위치가 맞지 않아요. 기존 가구를 조정해 주세요.", "Adjust the height or position of the furniture already here."),
      already: bt("이 자리에는 이미 가구가 있어요.", "The furniture is already in place."),
    };
    setNotice(reasons[result.reason]);
  };

  return <details className="group rounded-xl border border-line bg-card px-3 text-sm text-fg [word-break:keep-all]" data-stage-seating="">
    <summary className={cn("min-h-11 cursor-pointer rounded-lg py-3 font-semibold marker:text-accent", STUDIO_FOCUS_RING)}>
      <Armchair size={16} className="mx-1 inline align-text-bottom text-accent" aria-hidden />
      {bt("앉은 인물에 가구 맞추기", "Furnish a seated scene")}
    </summary>
    <p className="mb-2 text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
      <span className="block font-semibold">{targets.map(actor => actor.label).join(" · ")}</span>
      {disabled
        ? bt("인물이 준비되면 가구를 놓을 수 있어요.", "Wait for the characters to be ready.")
        : targets.length === 1 && pieces.some(item => item.badge)
          ? bt("‘착석’ 자세를 적용한 뒤 의자를 고르세요. 등받이가 옷에 걸리면 놓지 않아요.",
            "Apply the Seated pose, then pick a chair. The backrest needs room to clear the outfit.")
          : bt("‘마주 앉기’ 등 앉은 자세의 발과 골반에 맞춰 놓아요.", "Use a seated pose to fit furniture to the feet and hips.")}
    </p>
    <div className={cn("mb-2 grid gap-2", pieces.length > 1 && "grid-cols-2")}>
      {pieces.map(({ piece, label, thumbnail, badge }) => (
        <button type="button" key={piece} disabled={disabled} onClick={() => add(piece, label)} data-testid={"studio-stage-seat-" + piece}
          className={cn("grid min-h-11 min-w-0 place-items-center gap-1.5 rounded-xl border border-line bg-panel p-1.5 text-xs font-bold hover:border-accent disabled:opacity-60",
            pieces.length === 3 && piece === "linden-tea" && "col-span-full", STUDIO_FOCUS_RING)}>
          {typeof thumbnail === "string"
            ? <img alt="" src={thumbnail} className="h-16 w-full rounded-lg bg-panel object-contain" loading="lazy" />
            : <span className="grid h-16 w-full min-w-0 place-items-center overflow-hidden rounded-lg [&_svg]:h-full">{thumbnail}</span>}
          <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
          {badge && <span aria-hidden className="font-normal text-fg-2">{badge}</span>}
        </button>
      ))}
    </div>
    {targets.length > 1 && <p className="mb-2 text-xs leading-relaxed text-fg-2">
      {bt("‘의자와 찻상’은 빈자리에만 청자빛 의자를 놓아요. 두 의자가 있으면 찻상만 추가해요.",
        "Seats and tea adds sage stools only to empty places. If both seats are taken, it adds just the table.")}
    </p>}
    {showWorkshop && workshop.attribution && <details className="mb-2 min-w-0 text-xs leading-relaxed text-fg [overflow-wrap:anywhere]">
      <summary className={cn("min-h-11 cursor-pointer rounded-lg py-3 font-semibold", STUDIO_FOCUS_RING)}>
        {bt("작업 의자 출처와 이용 조건", "Workshop stool credits and license")}
      </summary>
      <p className="select-text">{workshop.attribution}</p>
      <div className="flex flex-wrap gap-x-4">
        {workshop.sourceUrl && <a className={cn("inline-flex min-h-11 min-w-11 items-center underline", STUDIO_FOCUS_RING)}
          href={workshop.sourceUrl} target="_blank" rel="noopener noreferrer">{bt("원본 보기", "View source")}</a>}
        {workshop.licenseUrl && <a className={cn("inline-flex min-h-11 min-w-11 items-center underline", STUDIO_FOCUS_RING)}
          href={workshop.licenseUrl} target="_blank" rel="noopener noreferrer">{workshop.rightsLicenseTier}</a>}
      </div>
    </details>}
    {notice && <p role="status" className="mb-3 text-xs leading-relaxed text-fg-2">{notice}</p>}
  </details>;
}

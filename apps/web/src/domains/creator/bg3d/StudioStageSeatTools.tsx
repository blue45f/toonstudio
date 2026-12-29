"use no memo";
// 편집기 호스트가 같은 참조에서 로드 상태와 인물의 위치를 갱신한다.
import { Armchair } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { stageActorTransformCurrent, stageBodySeat, stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { planStageCafeSeating } from "./studio-stage-cafe-seating";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import { readStageSeatClearance } from "./studio-stage-seat-clearance";
import type { StageCafeFixture } from "./studio-stage-seat-fixtures";
import type { StageSeatSupport } from "./studio-stage-seat-support";
import { stageSupportRooms } from "./studio-stage-support-surface";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StageDialoguePair } from "./useStageDialoguePair";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Piece = StageCafeFixture["kind"];
type Selection = { h: StudioBg3dSceneAssistantHost; targets: readonly StageDialogueActor[] };
export type AddStageFurniture = (label: string, models: readonly StageSpawnSpec[], isCurrent: () => boolean) => void;

/** 내려받는 동안 인물을 바꾸거나 가구를 움직였으면 이전 자리에 배치하지 않는다. */
function readSelection({ h, targets }: Selection, piece: Piece) {
  if (!h.open || h.frozenCut || h.isTransforming || h.physicsInteractionLocked || h.isRestoringScene
    || h.isCapturing || h.captureInFlightRef?.current || h.isBatchRenderingShots || h.sharedStageUpdateBlockedReason) return null;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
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
  const pieces: { piece: Piece; label: string; thumbnail: string }[] = [
    { piece: "linden-stool", label: bt("청자빛 의자 놓기", "Add sage stools"), thumbnail: WEBTOON_STAGE_FOLDER + "/linden-stool.webp" },
  ];
  if (showWorkshop) pieces.push({
    piece: "caster-wheel-bench", label: bt("작업 의자 놓기", "Add workshop stools"), thumbnail: WORKSHOP_SEAT.asset.thumbnailUrl,
  });
  if (targets.length > 1) pieces.push({
    piece: "linden-tea", label: bt("의자와 찻상", "Seats and tea"), thumbnail: WEBTOON_STAGE_FOLDER + "/linden-tea.webp",
  });
  const disabled = busy || h.isTransforming || h.physicsInteractionLocked || h.isRestoringScene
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
      pose: bt("기본 웹툰 인물에게 ‘의자 앉기’ 자세를 먼저 적용해 주세요.", "Give a built-in webtoon character a seated pose first."),
      pair: bt("찻상을 놓으려면 두 사람 모두 의자에 앉는 자세를 취해야 해요.", "Seat both characters before adding the table."),
      height: bt("두 사람의 발높이와 몸 크기를 확인해 주세요.", "Check the floor and the scale of both characters."),
      floor: bt("의자 다리가 단차에 걸려요. 평평한 곳으로 인물을 옮겨 주세요.", "Move the character to level ground so all three legs can rest on it."),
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
        : bt("‘마주 앉기’ 등 앉은 자세의 발과 골반에 맞춰 놓아요.", "Use a seated pose to fit furniture to the feet and hips.")}
    </p>
    <div className={cn("mb-2 grid gap-2", pieces.length > 1 && "grid-cols-2")}>
      {pieces.map(({ piece, label, thumbnail }) => (
        <button type="button" key={piece} disabled={disabled} onClick={() => add(piece, label)}
          className={cn("grid min-h-11 min-w-0 place-items-center gap-1.5 rounded-xl border border-line bg-panel p-1.5 text-xs font-bold hover:border-accent disabled:opacity-60",
            pieces.length === 3 && piece === "linden-tea" && "col-span-full", STUDIO_FOCUS_RING)}>
          <img alt="" src={thumbnail} className="h-16 w-full rounded-lg bg-panel object-contain" loading="lazy" />
          {label}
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

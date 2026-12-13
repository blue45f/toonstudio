"use no memo";
// 편집기 호스트가 같은 참조에서 로드 상태와 인물의 위치를 갱신한다.
import { Armchair } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { planStageCafeSeating, type StageCafeFixture } from "./studio-stage-cafe-seating";
import { createStageModelResolver } from "./studio-stage-model-identity";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import { measureStageSeatSupport, type StageSeatSupport } from "./studio-stage-seat-support";
import { WEBTOON_STAGE_FOLDER, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StageDialoguePair } from "./useStageDialoguePair";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const pieces = ["linden-stool", "linden-tea"] as const;

type Selection = { h: StudioBg3dSceneAssistantHost; targets: readonly StageDialogueActor[] };
export type AddStageFurniture = (label: string, models: readonly StageSpawnSpec[], isCurrent: () => boolean) => void;

/** 원고에 저장한 위치는 모델 원점이다. 좌판이 실제로 놓인 곳은 부모 변환이 반영된 경계로 확인한다. */
function existingFurniture(h: StudioBg3dSceneAssistantHost) {
  const known = new Map<string, StageCafeFixture["kind"]>();
  for (const piece of pieces) {
    for (const profile of ["desktop", "mobile"] as const) {
      known.set("sha256:" + webtoonStageModel(piece, profile).sha256, piece);
    }
  }
  const identify = createStageModelResolver(h);
  const items: StageCafeFixture[] = [];
  for (const model of h.customModels ?? []) {
    if (model.visible === false) continue;
    const kind = known.get(identify(model).contentHash ?? "");
    if (!kind) continue;
    const root = h.primitiveObjectsRef?.current.get(model.id);
    const bounds = root && readStudioBg3dObjectWorldBounds(root, { visibleOnly: true });
    if (!bounds) return null;
    const { min, max } = bounds;
    items.push({ kind, heightMeters: max[1] - min[1], position: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2] });
  }
  return items;
}

/** 내려받는 동안 인물을 바꾸거나 가구를 움직였으면 이전 자리에 배치하지 않는다. */
function readSelection({ h, targets }: Selection) {
  const seats: StageSeatSupport[] = [];
  for (const actor of targets) {
    const object = stageSubjectObject(h, actor);
    if (!object || actor.previewOnly) return null;
    const seat = measureStageSeatSupport(object);
    if (seat) seats.push(seat);
  }
  const existing = existingFurniture(h);
  if (!existing) return null;
  const key = JSON.stringify([targets.map(actor => actor.key), seats, existing],
    (_, value: unknown) => typeof value === "number" ? Math.round(value * 1000) : value);
  return { seats, existing, key };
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
  const disabled = busy || targets.some(actor => actor.status !== "ready" || actor.previewOnly);
  const add = (table: boolean, label: string) => {
    if (disabled) return;
    const selection = readSelection({ h, targets });
    if (!selection) {
      setNotice(bt("인물과 가구를 불러온 뒤 다시 시도해 주세요.", "Wait for the characters and furniture to load, then try again."));
      return;
    }
    const result = planStageCafeSeating({ ...selection, profile: chooseStageAssetProfile(h), table });
    if (result.models) {
      setNotice("");
      onAdd(label, result.models, () => current.current !== null && readSelection(current.current)?.key === selection.key);
      return;
    }
    const reasons = {
      pose: bt("기본 웹툰 인물에게 ‘의자 앉기’ 자세를 먼저 적용해 주세요.", "Give a built-in webtoon character a seated pose first."),
      pair: bt("찻상을 놓으려면 두 사람 모두 의자에 앉는 자세를 취해야 해요.", "Seat both characters before adding the table."),
      height: bt("두 사람의 발높이와 몸 크기를 확인해 주세요.", "Check the floor and the scale of both characters."),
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
    <div className={cn("mb-3 grid gap-2", targets.length > 1 && "grid-cols-2")}>
      {pieces.map((piece, index) => {
        const table = index === 1;
        if (table && targets.length < 2) return null;
        const label = table ? bt("의자와 찻상", "Seats and tea") : bt("의자만 놓기", "Seats only");
        return <button type="button" key={piece} disabled={disabled} onClick={() => add(table, label)}
          className={cn("grid min-h-11 min-w-0 place-items-center gap-1.5 rounded-xl border border-line bg-panel p-1.5 text-xs font-bold hover:border-accent disabled:opacity-60", STUDIO_FOCUS_RING)}>
          <img alt="" src={WEBTOON_STAGE_FOLDER + "/" + piece + ".webp"} className="h-16 w-full rounded-lg bg-panel object-contain" loading="lazy" />
          {label}
        </button>;
      })}
    </div>
    {notice && <p role="status" className="mb-3 text-xs leading-relaxed text-fg-2">{notice}</p>}
  </details>;
}

"use no memo";
// 호스트가 같은 객체에서 모델과 원고 인물의 준비 상태를 갱신한다.

import { Check, Replace } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { selectStudioBg3dQualityProfile } from "./studio-bg3d-device-quality";
import { collectDeviceSignals } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { StudioStageScenePreview, type StudioStagePreviewSurface } from "./StudioStageScenePreview";
import { startsWithLinkedCast } from "./studio-stage-linked-cast";
import { StudioStageAddCard } from "./StudioStageAddCard";
import { StudioWebtoonCastPicker } from "./StudioWebtoonCastPicker";
import { isStudioStageCastModel } from "./studio-stage-actor-catalog";
import { readStudioStageReplacementTarget, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import {
  inWebtoonScreenOrder, isWebtoonStageCast, planWebtoonStageScene, WEBTOON_STAGE_CAST, webtoonStageIllustration,
  WEBTOON_STAGE_PROPS, WEBTOON_STAGE_SCENES, webtoonStageModel, type WebtoonStageCast,
} from "./studio-stage-webtoon-scenes";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type AddWebtoonModels = (label: string, models: readonly StageSpawnSpec[]) => void;

interface Props {
  readonly h: StudioStageSpawnerHostLike;
  readonly busy: boolean;
  readonly goal: StudioBg3dAssistantGoal;
  readonly onAdd: AddWebtoonModels;
  readonly cast?: WebtoonStageCast | null;
  readonly preview?: StudioStagePreviewSurface | null;
  readonly onCastChange?: (cast: WebtoonStageCast | null) => void;
}

function chooseProfile(h: StudioStageSpawnerHostLike) {
  if ("deviceQuality" in h && h.deviceQuality && typeof h.deviceQuality === "object"
    && "profile" in h.deviceQuality && (h.deviceQuality.profile === "desktop" || h.deviceQuality.profile === "mobile")) {
    return h.deviceQuality.profile;
  }
  return selectStudioBg3dQualityProfile(collectDeviceSignals()).profile;
}

/** 목록은 가벼운 정지 화면만 그린다. 실제 3D 모델은 선택한 묶음에 한해 불러온다. */
export function StudioWebtoonStageLibrary(props: Props) {
  const [localCast, setLocalCast] = useState<WebtoonStageCast | null>(null);
  if (!props.h.importMarketplaceModelFiles) return null;
  const target = props.goal === "background" ? readStudioStageReplacementTarget(props.h) : null;
  const cast = props.cast === undefined ? localCast : props.cast;
  return <WebtoonStageChoices key={target?.id ?? ""} {...props} target={target} preview={props.preview ?? null}
    cast={isWebtoonStageCast(cast) ? cast : null}
    onCastChange={next => {
      if (props.cast === undefined) setLocalCast(next);
      props.onCastChange?.(next);
    }} />;
}

function WebtoonStageChoices({ h, busy, goal, onAdd, target, cast, onCastChange, preview }: Required<Props> & {
  readonly target: ReturnType<typeof readStudioStageReplacementTarget>;
}) {
  const bt = useBilingual("StudioWebtoonStageLibrary");
  const title = useId();
  const [includeCast, setIncludeCast] = useState<boolean | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [replaceSelected, setReplaceSelected] = useState(false);
  const profile = chooseProfile(h);
  const background = goal === "background";
  const character = goal === "character";
  const incoming = startsWithLinkedCast(h);
  const hasActors = Boolean(incoming || h.sharedCharacters?.length
    || h.customModels?.some(model => isStudioStageCastModel(model, h.genericModelClassifications)));
  const replaceTarget = replaceSelected ? target : null;
  const targetName = target?.name || bt("선택한 배경", "Selected set");
  const withCast = !replaceTarget && (includeCast ?? !hasActors);
  const linked = background && !withCast && !replaceTarget && incoming;
  const cards = background
    ? WEBTOON_STAGE_SCENES.map(scene => {
        const models = planWebtoonStageScene(scene, profile, withCast, cast).map((item, index) => {
          if (index !== 0) return item;
          if (replaceTarget) return { ...item, replaceInstanceId: replaceTarget.id };
          if (linked && item.initialCamera) return { ...item, initialCamera: { ...item.initialCamera, ...scene.withCast } };
          return item;
        });
        const people = inWebtoonScreenOrder(scene, models.filter(({ entry }) => entry.kind === "rigged-character"));
        const caption = (people.length ? people : models).map(({ entry }) => bt(entry.labelKo, entry.labelEn)).join(" · ");
        return {
          id: scene.id, label: bt(scene.labelKo, scene.labelEn), caption, models,
          ...webtoonStageIllustration(scene.id, withCast, cast, people.length),
        };
      })
    : (character ? WEBTOON_STAGE_CAST : WEBTOON_STAGE_PROPS).map(model => {
        const entry = webtoonStageModel(model, profile);
        return {
          id: model, label: bt(entry.labelKo, entry.labelEn), caption: bt(entry.badgeKo, entry.badgeEn),
          models: [{ entry }], thumbnail: entry.thumbnailUrl, layers: undefined,
        };
      });
  const active = background && preview && !replaceTarget ? cards[previewIndex] : null;
  const card = ({ id, thumbnail, layers, label, caption, models }: (typeof cards)[number]) => (
    <StudioStageAddCard key={id} testId={`webtoon-stage-add-${id}`}
      onPreview={active ? () => setPreviewIndex(cards.findIndex(item => item.id === id)) : undefined}
      previewing={active?.id === id}
      thumbnail={thumbnail} layers={layers} label={label} caption={caption} disabled={busy}
      {...(replaceTarget ? { replaceTarget: targetName } : {})}
      onAdd={() => onAdd(label, models)} />
  );
  return (
    <section aria-labelledby={title} className="grid min-w-0 gap-2.5 [word-break:keep-all]"
      data-testid="webtoon-stage-library" data-profile={profile}>
      {active?.thumbnail && preview && (
        <StudioStageScenePreview surface={preview} title={active.label} caption={active.caption}
          showSetOnly={!withCast} layers={active.layers} source={active.thumbnail} count={cards.length}
          index={previewIndex} onPick={setPreviewIndex} onAdd={() => onAdd(active.label, active.models)} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h4 id={title} className="text-sm font-bold text-fg">
          {background ? bt("한 컷 시작하기", "Start a scene")
            : character ? bt("포즈 인물", "Poseable cast") : bt("건물과 소품", "Buildings and props")}
        </h4>
        {background && (
          <div className="flex flex-wrap gap-0.5 rounded-xl border border-line bg-panel p-0.5" role="group"
            aria-label={bt("장면에 추가할 요소", "Include in the scene")}>
            {[true, false].map(value => (
              <button key={String(value)} type="button" disabled={busy} aria-pressed={!replaceTarget && withCast === value}
                onClick={() => { setIncludeCast(value); setReplaceSelected(false); }}
                className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold disabled:opacity-50",
                  STUDIO_FOCUS_RING, !replaceTarget && withCast === value ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")}>
                {!replaceTarget && withCast === value && <Check size={14} aria-hidden />}
                {value ? bt("인물과 함께", "With cast") : bt("배경만", "Set only")}
              </button>
            ))}
            {target && (
              <button type="button" disabled={busy} aria-pressed={Boolean(replaceTarget)}
                onClick={() => setReplaceSelected(true)}
                className={cn("inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold",
                  STUDIO_FOCUS_RING, replaceTarget ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")}>
                <Replace size={14} aria-hidden />{bt("선택 교체", "Replace selected")}
              </button>
            )}
          </div>
        )}
      </div>
      {background && withCast && (
        <StudioWebtoonCastPicker cast={cast} profile={profile} busy={busy} onChange={onCastChange} />
      )}
      {replaceTarget && (
        <p role="status" className="rounded-lg border border-line bg-accent-soft px-3 py-2 text-xs leading-relaxed text-fg [overflow-wrap:anywhere]">
          {bt(`‘${targetName}’ 하나만 새 배경으로 바꿔요. 인물과 다른 소품, 카메라는 그대로예요.`,
            `Replace only “${targetName}”. Keep the cast, other props and camera.`)}
        </p>
      )}
      {linked && <p className="rounded-lg border border-line bg-accent-soft px-3 py-2 text-xs font-semibold text-fg">
        {bt("작업실에서 만든 인물과 포즈를 그대로 두고 장소를 골라요.", "Choose a setting for your character and pose.")}
      </p>}
      <div className="grid grid-cols-2 gap-2 @[440px]:grid-cols-3">
        {cards.slice(0, 4).map(card)}
      </div>
      {cards.length > 4 && (
        <details key={goal} className="group/more min-w-0">
          <summary className={cn("min-h-11 cursor-pointer rounded-xl border border-line bg-panel px-3 py-3 text-center text-sm font-semibold text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}>
            <span className="group-open/more:hidden">{bt(`나머지 ${cards.length - 4}개 더 보기`, `Show ${cards.length - 4} more`)}</span>
            <span className="hidden group-open/more:inline">{bt("접기", "Collapse")}</span>
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-2 @[440px]:grid-cols-3">{cards.slice(4).map(card)}</div>
        </details>
      )}
      {background && !replaceTarget && (
        <p className="text-xs leading-relaxed text-fg-2">
          {withCast
            ? bt("배경과 인물을 함께 놓고 각각 움직일 수 있어요.", "Move the set and each character independently.")
            : bt("지금 인물은 그대로 두고 배경만 추가해요.", "Keep your cast and add only the set.")}
        </p>
      )}
      {character && (
        <p className="text-xs leading-relaxed text-fg-2">
          {bt("몸의 포즈를 바꿀 수 있어요. 얼굴과 헤어를 직접 꾸미려면 3D 캐릭터를 여세요.", "Pose the body here. Use 3D Character to edit faces and hair.")}
        </p>
      )}
    </section>
  );
}

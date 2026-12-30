"use no memo";
// 같은 호스트 객체에 원고 인물과 잠금·선택 상태가 갱신된다.
import { ArrowRight, Check, Hand, LockKeyhole, UserRound } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioManuscriptPortraitUrl } from "../catalog/studio-manuscript-portrait";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG, STUDIO_STAGE_VRM_WEBTOON_CAST, type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import type { AddStudioStageModels } from "./StudioStageCatalogPlacement";
import { CastPortrait } from "./StudioWebtoonCastPicker";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { stageCharacterIssue } from "./studio-stage-character-readiness";
import { readStageObjectChoices } from "./studio-stage-object-choices";

interface Props {
  readonly partner: StudioStageActorCatalogEntry;
  readonly busy: boolean;
  readonly onDialogue: () => void;
  readonly onActor: (entry: StudioStageActorCatalogEntry) => void;
  readonly onAdd: AddStudioStageModels;
}

const mascot = STUDIO_STAGE_VRM_WEBTOON_CAST.find(actor => actor.id.endsWith("chibi-mascot"));
const itemStyle = "flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-line bg-card p-2 text-left text-xs text-fg transition-colors hover:border-accent/55 hover:bg-raised disabled:opacity-55 [word-break:keep-all] " + STUDIO_FOCUS_RING;

/** 실제 모델 두 개는 배치를 누른 뒤에만 받고, 목록은 원고용 초상만 표시한다. */
export function StudioStageCastShelf({ partner, busy, onDialogue, onActor, onAdd }: Props) {
  const bt = useBilingual("StudioStageCastShelf");
  const name = bt(partner.labelKo, partner.labelEn);
  const duo = bt(`${name} · 모찌 함께 놓기`, `Place ${name} and Mochi`);
  return <>
    <button type="button" disabled={busy} onClick={onDialogue} className={itemStyle + " w-full justify-between font-semibold"}>
      {bt("2인 대화 투샷 바로 배치 (1.3m 마주 보기)", "Dialogue pair · Face to face, 1.3 m apart")}
      <ArrowRight size={15} aria-hidden />
    </button>
    {mascot && <button type="button" disabled={busy} data-stage-height-pair=""
      aria-label={duo} onClick={() => void onAdd(duo, [{ entry: partner }, { entry: mascot }])}
      className={itemStyle + " w-full border-accent/45 bg-accent-soft/40 py-2.5"}>
      <span aria-hidden className="flex items-end -space-x-1.5">
        <CastPortrait name={name} url={partner.thumbnailUrl} small eager />
        <CastPortrait name={mascot.labelKo} url={studioManuscriptPortraitUrl(mascot.id)} small eager />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <strong className="text-sm">{duo}</strong>
        <span className="text-fg-2">{bt("배치한 뒤 하이파이브로 손을 맞대 보세요.", "After placing the pair, choose High five.")}</span>
      </span>
      <Hand size={17} className="shrink-0" aria-hidden />
    </button>}
    <div className="grid grid-cols-2 gap-1.5">
      {STUDIO_STAGE_VRM_WEBTOON_CAST.map(entry => {
        const title = bt(entry.labelKo, entry.labelEn);
        return <button type="button" key={entry.id} className={itemStyle + " flex-wrap"} disabled={busy} onClick={() => onActor(entry)}>
          <CastPortrait name={title} url={studioManuscriptPortraitUrl(entry.id)} small />
          <span className="min-w-0 flex-1 basis-16">
            <span className="block font-semibold leading-snug">{title}</span>
            {entry.defaultHeightMeters && <span className="block pt-0.5 tabular-nums text-fg-2">{Math.round(entry.defaultHeightMeters * 100)} cm</span>}
          </span>
        </button>;
      })}
      {STUDIO_STAGE_POSE_MANNEQUIN_CATALOG.slice(0, 2).map(entry =>
        <button type="button" key={entry.id} disabled={busy} onClick={() => onActor(entry)} className={itemStyle}>
          <span><span className="block text-fg-2">{bt(entry.badgeKo, entry.badgeEn)}</span>
            <strong>{bt(entry.labelKo, entry.labelEn)}</strong></span>
        </button>)}
    </div>
  </>;
}

interface PageCastProps {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly busy: boolean;
  readonly onArrange: () => void;
}

type PageActor = NonNullable<StudioBg3dSceneAssistantHost["sharedCharacters"]>[number];

function pageCastScope(h: StudioBg3dSceneAssistantHost) {
  return JSON.stringify([h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, h.operation]);
}

function selectionBlocked(h: StudioBg3dSceneAssistantHost) {
  return !h.open || h.includeSharedCharactersInCapture !== true || !h.commitSharedCharacterTransform
    || h.frozenCut || h.isCapturing || h.captureInFlightRef?.current || h.isRestoringScene || h.isUploadingModel
    || h.placementActive || h.placementSession?.phase === "preview" || h.isTransforming || h.physicsInteractionLocked
    || h.immersiveSceneActive || h.sharedStageUpdateBlockedReason;
}

function actorIssue(h: StudioBg3dSceneAssistantHost, actor: PageActor, bt: ReturnType<typeof useBilingual>) {
  if (actor.locked || h.frozenCut) return bt("잠김", "Locked");
  if (stageCharacterIssue(actor, h.sharedCharacterStatuses, bt)) return bt("확인 필요", "Check character");
  if (h.sharedCharacterStatuses?.[actor.runtimeKey] !== "ready") return bt("준비 중", "Loading");
  if (!h.sharedCharacterCaptureElementIds?.includes(actor.elementId)) return bt("연결 확인", "Check link");
  return null;
}

/** 현재 장면의 원고 인물만 받는다. 보관함을 따로 읽거나 출력에서 뺀 인물을 자동으로 연결하지 않는다. */
export function StudioStagePageCast(props: PageCastProps) {
  const { h } = props;
  if (!h.open || h.includeSharedCharactersInCapture !== true || !h.sharedCharacters?.length
    || !h.commitSharedCharacterTransform || !h.setSelectedIds || !h.setSelectedSharedCharacterElementId) return null;
  const scope = pageCastScope(h);
  return <PageCastChoices key={scope} {...props} scope={scope} />;
}

const searchName = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

function PageCastChoices({ h, busy, onArrange, scope }: PageCastProps & { readonly scope: string }) {
  const bt = useBilingual("StudioStagePageCast");
  const pickerText = useBilingual("StudioStageObjectPicker");
  const [query, setQuery] = useState("");
  const { cast, linked } = readStageObjectChoices(h, pickerText);
  if (new Set(cast.map(actor => actor.elementId)).size !== cast.length) return null;

  function choose(actor: PageActor) {
    if (busy || selectionBlocked(h) || scope !== pageCastScope(h)) return;
    // 같은 레이어에 다른 원본이 들어와도 화면에 보였던 인물만 선택한다.
    const current = h.sharedCharacters?.filter(item => item.elementId === actor.elementId);
    const live = current?.[0];
    if (!live || current?.length !== 1 || live.runtimeKey !== actor.runtimeKey || actorIssue(h, live, bt)) return;
    const choice = readStageObjectChoices(h, pickerText).linked.find(item => item.linkedId === live.elementId);
    if (!choice) return;
    choice.choose();
    onArrange();
  }

  const title = bt("원고 인물 배치", "Place page characters");
  const search = bt("원고 인물 검색", "Search page characters");
  const term = searchName(query);
  const matches = linked.filter(item => searchName(item.name).includes(term));
  return (
    <section aria-label={title} className="@container grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-2 text-fg [word-break:keep-all] [overflow-wrap:anywhere]">
      <h4 className="text-sm font-bold">{title}</h4>
      <p className="text-xs leading-relaxed text-fg-2">{bt("인물을 고르면 이 장면에서 위치와 방향을 조절할 수 있어요.",
        "Choose a character to adjust their position and facing in this scene.")}</p>
      {(linked.length > 3 || query) && <input type="search" aria-label={search} placeholder={search}
        className={"min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 text-sm " + STUDIO_FOCUS_RING}
        maxLength={160} value={query} onChange={event => setQuery(event.currentTarget.value)} />}
      <div className="grid min-w-0 grid-cols-1 gap-1.5 @[304px]:grid-cols-2">
        {matches.map(item => {
          const actor = cast.find(candidate => candidate.elementId === item.linkedId);
          if (!actor) return null;
          const issue = actorIssue(h, actor, bt);
          const Icon = item.locked ? LockKeyhole : item.active ? Check : UserRound;
          return <button key={item.id} type="button" aria-pressed={item.active}
            className={itemStyle + " min-w-11 aria-pressed:border-accent aria-pressed:bg-accent-soft"}
            disabled={busy || Boolean(issue || selectionBlocked(h))} onClick={() => choose(actor)}>
            <Icon size={16} aria-hidden className="shrink-0" />
            <span className="min-w-0 flex-1 font-semibold">{item.name}
              {issue && <span className="block font-normal">{issue}</span>}
            </span>
            {!issue && <ArrowRight size={14} aria-hidden className="shrink-0" />}
          </button>;
        })}
      </div>
      {!matches.length && <div className="flex min-w-0 flex-wrap items-center justify-between gap-1 text-xs">
        <p role="status">{bt("일치하는 인물이 없어요.", "No matching characters.")}</p>
        <button type="button" className={itemStyle + " min-w-11"} onClick={() => setQuery("")}>{bt("검색 지우기", "Clear search")}</button>
      </div>}
    </section>
  );
}

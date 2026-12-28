import { ArrowRight, Hand } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioManuscriptPortraitUrl } from "../catalog/studio-manuscript-portrait";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG, STUDIO_STAGE_VRM_WEBTOON_CAST, type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import type { AddStudioStageModels } from "./StudioStageCatalogPlacement";
import { CastPortrait } from "./StudioWebtoonCastPicker";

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

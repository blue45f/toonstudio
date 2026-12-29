"use no memo";
// 호스트가 같은 참조로 최신 선택과 배치 위치를 전달할 수 있다.
import { useLayoutEffect, useRef, useState } from "react";

import { stagePropIllustration } from "./StudioScenePropIllustration";
import { StudioStageAddCard } from "./StudioStageAddCard";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import { tabletopChoices, type StageTabletop } from "./studio-stage-tabletop";
import { planStageTabletop, selectedTabletop, type StageTabletopHost } from "./studio-stage-tabletop-scene";
import { planTabletopSelection, selectedTabletopSupport } from "./studio-stage-tabletop-selection";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StageTabletopHost;
  readonly busy: boolean;
  readonly onAdd: AddStageFurniture;
}

export function StudioStageTabletopTools(props: Props) {
  const { h, busy } = props;
  const bt = useBilingual("StudioStageTabletopTools");
  const [notice, setNotice] = useState<{ ids: Set<string>; text: string } | null>(null);
  const selected = selectedTabletop(h);
  const anchor = selectedTabletopSupport(h);
  const active = h.selectedIdsRef?.current ?? h.selectedIds;
  const feedback = notice && active?.size === notice.ids.size && [...active].every(id => notice.ids.has(id))
    ? notice.text : "";
  const disabled = busy || h.isTransforming || h.physicsInteractionLocked || h.isRestoringScene
    || h.frozenCut || h.isCapturing || h.isBatchRenderingShots || h.placementActive;
  const choose = () => {
    if (!anchor || disabled || !h.setSelectedIds) return;
    const result = planTabletopSelection(h, anchor);
    if (typeof result === "string") {
      const messages = {
        empty: bt("이 가구 위에 함께 옮길 수 있는 소품이 없어요.", "No movable props were found on this furniture."),
        ambiguous: bt("받침이 겹쳐 있어요. 소품을 직접 선택해 주세요.", "The supports overlap. Select the props yourself."),
        unavailable: bt("가구와 소품의 위치를 확인한 뒤 다시 시도해 주세요.", "Check the furniture and props, then try again."),
      };
      setNotice({ ids: new Set([anchor.model.id]), text: messages[result] });
      return;
    }
    h.setSelectedSharedCharacterElementId?.(null);
    h.setSelectedIds(result);
    setNotice({ ids: result, text: bt(`가구와 소품 ${result.size - 1}개를 함께 선택했어요.`,
      `Selected the furniture and ${result.size - 1} ${result.size === 2 ? "prop" : "props"}.`) });
  };
  if (!selected && !anchor && !feedback) return null;
  return (
    <div className="grid min-w-0 gap-2 [word-break:keep-all]">
      {anchor && <button type="button" data-testid="studio-stage-select-tabletop" disabled={disabled} onClick={choose}
        className={`min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised disabled:text-fg-2 ${STUDIO_FOCUS_RING}`}>
        {bt("상판 소품 함께 선택", "Select tabletop props together")}
      </button>}
      <p aria-live="polite" aria-atomic="true" className={feedback ? "text-xs leading-relaxed text-fg" : "sr-only"}>{feedback}</p>
      {selected && <TabletopChoices key={selected.model.id} {...props} surface={selected.surface} />}
    </div>
  );
}

function TabletopChoices({ h, busy, onAdd, surface }: Props & { readonly surface: StageTabletop }) {
  const bt = useBilingual("StudioStageTabletopTools");
  const [notice, setNotice] = useState("");
  const current = useRef<StageTabletopHost | null>(null);
  useLayoutEffect(() => {
    current.current = h;
    return () => { current.current = null; };
  });
  const choices = tabletopChoices(surface);
  if (!choices.length) return null;
  const disabled = busy || h.isTransforming || h.physicsInteractionLocked || h.isRestoringScene;
  const place = (id: string, label: string) => {
    if (disabled) return;
    const plan = planStageTabletop(h, id);
    if (typeof plan === "string") {
      const reasons = {
        unavailable: bt("모델을 모두 불러온 뒤 가구를 다시 선택해 주세요.", "Wait for the scene to load, then select the furniture again."),
        tilted: bt("상판을 수평으로 맞춘 뒤 다시 시도해 주세요.", "Level the tabletop and try again."),
        full: bt("이 소품을 놓을 자리가 없어요. 다른 소품을 옮기거나 더 작은 것을 골라 주세요.", "There’s no room for this item. Move another item or choose a smaller one."),
      };
      setNotice(reasons[plan]);
      return;
    }
    setNotice("");
    onAdd(label, [plan.spec], () => {
      const next = current.current && planStageTabletop(current.current, id);
      return !!next && typeof next !== "string" && next.key === plan.key;
    });
  };
  const title = bt("상판에 소품 놓기", "Place on tabletop");
  return (
    <section data-testid="studio-stage-tabletop" aria-label={title} className="grid min-w-0 gap-2 [word-break:keep-all]">
      <div>
        <h4 className="text-sm font-bold text-fg">{title}</h4>
        <p className="text-xs leading-relaxed text-fg-2">{bt("가구 방향에 맞춰 빈자리에 놓아요.", "Items face the same way as the table and avoid occupied space.")}</p>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        {choices.map(({ entry, size, ko, en }) => {
          const label = bt(ko, en);
          const width = Math.round(size[0] * 100);
          const dimension = bt(`기본 너비 ${width}cm`, `Base width ${width} cm`);
          const caption = entry.attribution
            ? [dimension, bt(entry.badgeKo, entry.badgeEn), bt("출처 표시 필수", "Attribution required")].join(" · ")
            : dimension;
          const card = <StudioStageAddCard key={entry.id} testId={"studio-tabletop-" + entry.id} label={label}
            caption={caption} horizontal={Boolean(entry.attribution)}
            thumbnail={entry.thumbnailUrl ?? stagePropIllustration(entry.id) ?? WEBTOON_STAGE_FOLDER + "/catalog/" + entry.id + ".webp"}
            disabled={Boolean(disabled)} onAdd={() => place(entry.id, label)} />;
          if (!entry.attribution) return card;
          return <div key={entry.id} className="col-span-full grid min-w-0 gap-1">
            {card}
            <details className="min-w-0 text-xs leading-relaxed text-fg [overflow-wrap:anywhere]">
              <summary className={`min-h-11 cursor-pointer rounded-lg px-2 py-3 font-semibold hover:bg-raised ${STUDIO_FOCUS_RING}`}>
                {bt(`${label} 출처와 이용 조건`, `${label} credits and license`)}
              </summary>
              <p className="select-text px-2">{entry.attribution}</p>
              <div className="flex flex-wrap gap-x-4 px-2">
                {entry.sourceUrl && <a className={`inline-flex min-h-11 min-w-11 items-center underline ${STUDIO_FOCUS_RING}`}
                  href={entry.sourceUrl} target="_blank" rel="noopener noreferrer">{bt("원본 보기", "View source")}</a>}
                {entry.licenseUrl && <a className={`inline-flex min-h-11 min-w-11 items-center underline ${STUDIO_FOCUS_RING}`}
                  href={entry.licenseUrl} target="_blank" rel="noopener noreferrer">{entry.rightsLicenseTier}</a>}
              </div>
            </details>
          </div>;
        })}
      </div>
      {notice && <p role="status" className="text-xs leading-relaxed text-fg-2">{notice}</p>}
    </section>
  );
}

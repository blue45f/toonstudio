import { useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { MAX_STORY_PANELS } from "../story-panel-count";
import type { ReferenceEpisode } from "./episode-reference";
import { referenceButton } from "./reference-styles";

interface Props {
  readonly episode: ReferenceEpisode;
  readonly value: string;
  readonly order: number;
  readonly onCount: (value: string) => void;
}

export function StudioScriptComparison({ episode, value, order, onCount }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const [limit, setLimit] = useState(12);
  const [splitLimit, setSplitLimit] = useState(8);
  const report = episode.comparison;
  if (!report) return null;
  const { count, dialogue } = report;
  const numbered = report.unit === "panel";
  const measured = episode.count;
  const scriptChosen = value === String(count);
  const next = scriptChosen ? measured : count;
  const canSwitch = numbered && count !== measured && (scriptChosen || value === (measured ? String(measured) : ""))
    && next > 0 && next <= MAX_STORY_PANELS;
  const action = scriptChosen ? t(`이미지 ${measured}컷 참고하기`, `Use image count of ${measured}`)
    : t(`대본 ${count}컷 참고하기`, `Use script count of ${count}`);
  const hasRead = episode.pages?.some(page => typeof page.ocr === "object");
  const matches = dialogue?.matches ?? [];
  const splits = dialogue?.splits ?? [];
  const shifted = numbered ? matches.filter(pair => pair.image !== pair.script) : [];
  const ordered = numbered ? [...shifted, ...matches.filter(pair => pair.script === pair.image)] : matches;
  const lines = matches.reduce((sum, pair) => sum + pair.lines, 0);
  const moved = shifted.reduce((sum, pair) => sum + pair.lines, 0);
  return <div className="space-y-1 border-s-2 border-line-strong ps-3 text-sm leading-6">
    <h5 className="font-semibold">{numbered
      ? t(`대본 ${count}컷 · 이미지 ${measured}컷 감지`, `Script ${count} panels · Image ${measured} detected`)
      : t(`대본 대사 ${count}줄 · 이미지 ${measured}컷 감지`, `Script ${count} dialogue lines · Image ${measured} detected`)}</h5>
    {!numbered && <p>{t("대본에 컷 번호가 없어 대사가 나온 순서로 표시해요.", "This script has no panel numbers. Lines are numbered in dialogue order.")}</p>}
    {canSwitch && <button type="button" className={referenceButton}
      aria-label={t(`${order}번째 원고 ${action}`, `Source ${order} ${action}`)} onClick={() => onCount(String(next))}>
      {action}
    </button>}
    {dialogue && (!hasRead
      ? <p>{t("말풍선을 읽지 못해 대사 위치는 비교하지 않았어요.", "No readable pages. Dialogue placement could not be compared.")}</p>
      : <>
        <p>{numbered ? t(`대사 ${lines}줄 연결 · 컷 번호가 다른 대사 ${moved}줄`, `${lines} lines matched · ${moved} in different panels`)
          : t(`대사 ${lines}줄 연결`, `${lines} lines matched`)}</p>
        {ordered.length > 0 && <details open={moved > 0 || !numbered}>
          <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">{t("같은 대사가 나온 컷", "Panels with matching dialogue")}</summary>
          <ol className="divide-y divide-line tabular-nums" aria-label={t("대사 위치 대조", "Dialogue positions")}>
            {ordered.slice(0, limit).map(pair => <li key={`${pair.script}/${pair.image}`} className="py-1">
              {numbered ? t(`대본 ${pair.script}컷 → 이미지 ${pair.image}컷 · ${pair.lines}줄`, `Script ${pair.script} → Image ${pair.image} · ${pair.lines} lines`)
                : t(`대본 ${pair.script}번째 대사 → 이미지 ${pair.image}컷`, `Dialogue line ${pair.script} → Image panel ${pair.image}`)}
            </li>)}
          </ol>
          {limit < ordered.length && <button type="button" className={referenceButton} onClick={() => setLimit(limit + 12)}>
            {t("대사 위치 더 보기", "Show more positions")}
          </button>}
        </details>}
        {(dialogue.unmatched + dialogue.excluded + dialogue.repeated > 0) && <p>{t(
          `확인할 대사 ${dialogue.unmatched}줄 · 반복 ${dialogue.repeated}줄 · 짧은 말과 숫자 등 ${dialogue.excluded}줄`,
          `${dialogue.unmatched} unmatched · ${dialogue.repeated} repeated · ${dialogue.excluded} short or numeric lines`)}</p>}
        {splits.length > 0 && <details open>
          <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">
            {t(`확인할 대사 중 말풍선이 나뉜 후보 ${splits.length}줄`, `${splits.length} possible split lines to review`)}
          </summary>
          <p>{t("같은 컷의 말풍선 2~3개를 순서대로 이으면 대본 한 줄과 맞아요. 연결한 대사 수에서는 뺐어요. 인물과 순서를 원고에서 확인해 주세요.",
            "Reading 2–3 bubbles from the same panel in order gives one script line. Check the speakers and order. These suggestions are excluded from confirmed matches.")}</p>
          <ol className="divide-y divide-line tabular-nums" aria-label={t("나뉜 대사 후보", "Possible split dialogue")}>
            {splits.slice(0, splitLimit).map(pair => <li key={pair.image} className="py-1">
              {numbered
                ? t(`대본 ${pair.script}컷 → 이미지 ${pair.image}컷 · 말풍선 ${pair.bubbles}개`,
                  `Script panel ${pair.script} → Image panel ${pair.image} · ${pair.bubbles} bubbles`)
                : t(`대본 ${pair.script}번째 대사 → 이미지 ${pair.image}컷 · 말풍선 ${pair.bubbles}개`,
                  `Dialogue line ${pair.script} → Image panel ${pair.image} · ${pair.bubbles} bubbles`)}
            </li>)}
          </ol>
          {splitLimit < splits.length && <button type="button" className={referenceButton} onClick={() => setSplitLimit(n => n + 8)}>
            {t("나뉜 대사 더 보기", "Show more split lines")}
          </button>}
        </details>}
        <p>{t("띄어쓰기와 양끝 문장부호를 뺀 뒤 비교해요. 글자가 흐리거나 여러 컷에 걸친 대사는 직접 확인해 주세요.",
          "Spaces and surrounding punctuation are ignored. Check unclear text and dialogue across multiple panels in the manuscript.")}</p>
      </>)}
  </div>;
}

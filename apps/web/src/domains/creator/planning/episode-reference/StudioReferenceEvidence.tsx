import { useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CLIFFHANGER_LABELS, type CliffhangerKind } from "../../storyworld/reverse-analysis/reverse-analysis-types";
import { panelPeak, type ReferenceEpisode, type ReferencePage } from "./episode-reference";
import { referenceButton } from "./reference-styles";

const endings: Record<CliffhangerKind, string> = {
  question: "Question", revelation: "Revelation", danger: "Danger", decision: "Decision",
  ellipsis: "Pause", "calm-close": "Quiet close",
};

function PageEvidence({ page }: { readonly page: ReferencePage }) {
  const t = useBilingual("StudioEpisodeSequence");
  const { name, count, ocr, uncertain, unresolved } = page;
  return <li className="space-y-1 py-1">
    <p>{name} · {t(`${count}컷 감지`, `${count} panels detected`)}</p>
    {(!count || uncertain > 0 || unresolved > 0) && <p>{t(
      `경계 확인 ${uncertain}컷 · 나누지 못한 영역 ${unresolved}곳`,
      `Check ${uncertain} borders · ${unresolved} unresolved areas`)}</p>}
    {ocr === "failed" && <p>{t("글자를 읽지 못해 컷 정보만 표시해요.", "Text recognition failed. Showing panel measurements only.")}</p>}
    {ocr === "dimensions" && <p>{t("인식한 이미지 크기가 달라 글자를 컷에 연결하지 않았어요.", "Image dimensions differed. Text was left unassigned.")}</p>}
    {typeof ocr === "object" && <>
      <p>{t(`말풍선 ${ocr.bubbles}개 감지 · 컷 밖이나 경계에 걸친 글 ${ocr.unplaced}개 · 인식 불확실 ${ocr.weak}개`,
        `${ocr.bubbles} bubbles detected · ${ocr.unplaced} unplaced text blocks · ${ocr.weak} uncertain blocks`)}</p>
      <p>{t(`집계 제외 · 말풍선 밖 글 ${ocr.freeText}개 · 세로쓰기 ${ocr.skippedVertical}개 · 빈 영역 ${ocr.skippedEmpty}개`,
        `Excluded · ${ocr.freeText} outside bubbles · ${ocr.skippedVertical} vertical · ${ocr.skippedEmpty} empty`)}</p>
    </>}
  </li>;
}

export function StudioReferenceEvidence({ episode }: { readonly episode: ReferenceEpisode }) {
  const t = useBilingual("StudioEpisodeSequence");
  const [visible, setVisible] = useState(0);
  const { count, panels, script, pages } = episode;
  const peak = panelPeak(panels, "characters");
  const gap = panelPeak(panels, "gap");
  const tall = panelPeak(panels, "height");
  const read = panels.filter(panel => panel.dialogue !== undefined);
  const withText = read.filter(panel => panel.dialogue).length;
  return <div className="space-y-1 text-sm leading-6">
    {script && <>
      <p>{script.omitted
        ? t("대본이 길어 분량을 추정하지 못했어요. 나눠 읽거나 컷 수를 입력해 주세요.", "This script is too long to estimate. Split it or enter a count.")
        : script.marked ? t(`컷 표시 ${count}개`, `${count} panel markers`)
          : t(`컷 표시가 없어 대본에서 ${count}컷으로 추정했어요.`, `No markers. Estimated ${count} panels from the script.`)}</p>
      {script.numberingIssue && <p>{t("컷 번호가 이어지지 않거나 첫 표시 앞에 대사가 있어요. 표시 개수로 셌어요.",
        "Check skipped or repeated numbers and dialogue before the first panel. Counted markers only.")}</p>}
      <p>{t(`장면 표시 ${script.scenes}개 · 대사 ${script.dialogue}줄 · 이름이 나온 화자 ${script.speakers}명`,
        `${script.scenes} scene markers · ${script.dialogue} dialogue lines · ${script.speakers} named speakers`)}</p>
      {script.ending && <p>{t(`마지막 두 줄로 본 끝맺음 · ${CLIFFHANGER_LABELS[script.ending]}`,
        `Likely ending from the last two lines · ${endings[script.ending]}`)}</p>}
    </>}
    {pages && <ul className="divide-y divide-line">{pages.map((page, i) => <PageEvidence page={page} key={i} />)}</ul>}
    {gap && <p>{t(`가장 긴 세로 여백 · ${gap.number}컷 앞 ${gap.gap}px`, `Largest vertical gap · ${gap.gap}px before panel ${gap.number}`)}</p>}
    {tall && <p>{t(`가장 긴 컷 · ${tall.number}컷 ${tall.height}px`, `Tallest panel · ${tall.number} at ${tall.height}px`)}</p>}
    {read.length > 0 && <p>{script
      ? t(`대사가 있는 컷 ${withText}/${read.length}`, `Panels with dialogue: ${withText}/${read.length}`)
      : t(`말풍선 글자를 읽은 컷 ${withText}/${read.length} · 읽지 못한 글자가 있을 수 있어요.`,
        `Bubble text found in ${withText}/${read.length} panels. Some text may be missing.`)}</p>}
    {peak && <p>{t(`글자가 가장 많은 컷 · ${peak.number}컷 ${peak.characters}자 (공백 제외)`,
      `Most text · Panel ${peak.number} with ${peak.characters} characters excluding spaces`)}</p>}
    {panels.length > 0 && <details onToggle={event => setVisible(event.currentTarget.open ? 12 : 0)}>
      <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">{t("컷별로 확인", "Inspect each panel")}</summary>
      <ol className="divide-y divide-line" aria-label={t("컷별 분석", "Panel measurements")}>
        {panels.slice(0, visible).map((panel, i) => <li key={i} className="flex flex-wrap items-baseline gap-x-2 py-1 tabular-nums">
          <strong>{t(`${panel.number}컷`, `Panel ${panel.number}`)}</strong>
          {panel.uncertain && <span>{t("경계 확인", "Check border")}</span>}
          {panel.height !== undefined && <span>{t(`높이 ${panel.height}px`, `Height ${panel.height}px`)}</span>}
          {panel.gap !== undefined && <span>{t(`앞 여백 ${panel.gap}px`, `Gap ${panel.gap}px`)}</span>}
          {panel.dialogue !== undefined && <span>{script
            ? t(`대사 ${panel.dialogue}줄 · ${panel.characters}자`, `${panel.dialogue} lines · ${panel.characters} characters`)
            : t(`인식한 말풍선 글 ${panel.dialogue}개 · ${panel.characters}자`, `${panel.dialogue} bubble blocks · ${panel.characters} characters`)}</span>}
        </li>)}
      </ol>
      {visible < panels.length && <button type="button" className={referenceButton} onClick={() => setVisible(visible + 12)}>
        {t(`다음 ${Math.min(12, panels.length - visible)}컷 더 보기`, `Show ${Math.min(12, panels.length - visible)} more panels`)}
      </button>}
    </details>}
  </div>;
}

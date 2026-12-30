import { useId, useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { MAX_STORY_SCRIPT_CHARS } from "../story-adaptation";
import type { RecoveredScript } from "./recovered-script";
import { referenceButton, referenceField } from "./reference-styles";
import { nextEmptyPanel } from "./script-markers";

export function StudioRecoveredScript({ result, onOpen }: {
  readonly result: RecoveredScript;
  readonly onOpen?: (value: string) => void;
}) {
  const t = useBilingual("StudioEpisodeSequence");
  const preview = useRef<HTMLTextAreaElement>(null);
  if ("error" in result) return <p role="status" className="leading-6">{{
    empty: t("컷 안에서 확실히 읽은 대사가 없어 대본을 만들지 않았어요.", "No clearly readable dialogue was found inside the panels."),
    panels: t("컷 번호가 맞지 않거나 컷이 없는 화가 있어요. 원고와 감도를 확인해 주세요.", "Panel numbers are inconsistent or an episode has no panels. Check the images and sensitivity."),
    size: t("대본이 길어서 일부만 옮기지 않았어요. 원고를 나눠 다시 시도해 주세요.", "The script is too long to recover in full. Try smaller batches."),
  }[result.error]}</p>;
  return <section className="space-y-2" aria-label={t("대사 복원 결과", "Recovered dialogue")}>
    <p role="status" className="font-semibold">{t(`말풍선 ${result.bubbles}개 · 대사가 비어 있는 컷 ${result.blankPanels}개`,
      `${result.bubbles} bubbles · ${result.blankPanels} panels without transcribed dialogue`)}</p>
    <label className="block">{t("컷별로 정리한 대본", "Script by panel")}
      <textarea ref={preview} className={referenceField} rows={5} readOnly spellCheck={false} autoComplete="off" value={result.text} />
    </label>
    <p className="text-sm leading-6">{t("인물 이름은 붙이지 않았어요. 말풍선 순서와 빈 컷을 원고와 대조해 주세요.",
      "No speaker names were added. Check the bubble order and blank panels against the images.")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={referenceButton} onClick={() => {
        preview.current?.focus();
        preview.current?.select();
      }}>{t("대본 전체 선택", "Select full script")}</button>
      {onOpen && <button type="button" className={referenceButton} onClick={() => onOpen(result.text)}>
        {t("복원 대본으로 열기", "Open recovered script")}</button>}
    </div>
    {!onOpen && <p className="text-sm leading-6">{t("편집 중인 복원 대본이 있어요. 새로 열려면 기존 복원본을 먼저 복사해 두고 지워 주세요.",
      "A recovered script is already open. Copy and clear it before opening another one.")}</p>}
  </section>;
}

export function RecoveredEditor({ value, onChange, onDiscard }: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onDiscard: () => void;
}) {
  const t = useBilingual("StudioEpisodeSequence");
  const hint = useId();
  const body = useRef<HTMLTextAreaElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [position, setPosition] = useState("");
  useLayoutEffect(() => { body.current?.focus(); }, []);
  const findEmpty = () => {
    const input = body.current;
    if (!input) return;
    const marker = nextEmptyPanel(value, input.selectionEnd);
    setConfirming(false);
    if (!marker) {
      setPosition(t("번호만 남은 컷이 없어요.", "No panels with just a number remain."));
      return;
    }
    input.setSelectionRange(marker.caret, marker.caret);
    input.focus();
    setPosition(t(`${marker.episode}화 ${marker.panel}컷 · 빈 컷 ${marker.index}/${marker.total} · 줄을 바꿔 대사나 지문을 적어 주세요.`,
      `Ep. ${marker.episode}, panel ${marker.panel} · Blank panel ${marker.index}/${marker.total}. Start a new line to add dialogue or action.`));
  };
  return <div className="space-y-2">
    <label className="block font-semibold">{t("복원 대본 본문", "Recovered script text")}
      <textarea ref={body} className={referenceField} rows={9} value={value} spellCheck={false} autoComplete="off"
        aria-describedby={hint} onChange={event => { setConfirming(false); setPosition(""); onChange(event.target.value); }} />
    </label>
    <p id={hint} className="text-sm leading-6">{t("이 창에서만 편집해요. 분석을 닫거나 미리보기로 가기 전에 필요한 내용을 복사해 두세요. 대사를 고친 뒤 다시 분석할 수 있어요.",
      "This copy is temporary. Copy your edits before closing analysis or going to the preview. You can analyze the edited script here.")}</p>
    {position && <p role="status" className="leading-6">{position}</p>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={referenceButton} disabled={!value || value.length > MAX_STORY_SCRIPT_CHARS}
        onClick={findEmpty}>{t("다음 빈 컷 찾기", "Find next blank panel")}</button>
      <button type="button" className={referenceButton} onClick={() => {
        body.current?.focus();
        body.current?.select();
        setPosition("");
      }}>{t("복원본 전체 선택", "Select recovered text")}</button>
      {confirming ? <>
        <span role="status">{t("고친 내용도 함께 지울까요?", "Discard your edits too?")}</span>
        <button type="button" className={referenceButton} onClick={() => setConfirming(false)}>{t("계속 편집", "Keep editing")}</button>
        <button type="button" className={referenceButton} onClick={onDiscard}>{t("복원본 버리기", "Discard recovered script")}</button>
      </> : <button type="button" className={referenceButton} onClick={() => setConfirming(true)}>{t("복원본 지우기", "Clear recovered script")}</button>}
    </div>
  </div>;
}

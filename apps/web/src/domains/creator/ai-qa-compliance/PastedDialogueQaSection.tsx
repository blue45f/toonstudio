import { ClipboardCheck, Copy } from "lucide-react";
import { useDeferredValue, useId, useMemo, useState } from "react";

import {
  checkPastedDialogue,
  PASTED_DIALOGUE_MAX_CHARS,
  PASTED_DIALOGUE_MAX_LINES,
  type PastedDialogueHit,
} from "./pasted-dialogue-qa";
import type {
  AgeRatingTier,
  ComplianceCategory,
  ComplianceRegion,
} from "./webtoon-ai-qa-continuity-engine";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type BilingualResolver = ReturnType<typeof useBilingual>;

const REGIONS: readonly ComplianceRegion[] = ["KR", "JP", "SEA", "US"];
const RATINGS: readonly AgeRatingTier[] = ["ALL", "12+", "15+", "19+"];

function regionLabel(bt: BilingualResolver, region: ComplianceRegion): string {
  switch (region) {
    case "KR":
      return bt("한국", "South Korea");
    case "JP":
      return bt("일본", "Japan");
    case "SEA":
      return bt("동남아시아", "Southeast Asia");
    case "US":
      return bt("미국", "United States");
  }
}

function ratingLabel(bt: BilingualResolver, rating: AgeRatingTier): string {
  switch (rating) {
    case "ALL":
      return bt("전체이용가", "All ages");
    case "12+":
      return bt("12세 이용가", "Ages 12+");
    case "15+":
      return bt("15세 이용가", "Ages 15+");
    case "19+":
      return bt("19세 이용가", "Ages 19+");
  }
}

function categoryLabel(bt: BilingualResolver, category: ComplianceCategory): string {
  switch (category) {
    case "violence":
      return bt("폭력·유혈", "Violence");
    case "exposure":
      return bt("노출", "Nudity");
    case "smoking":
      return bt("흡연", "Smoking");
    case "alcohol":
      return bt("음주", "Alcohol");
    case "self-harm":
      return bt("자해·자살", "Self-harm");
    case "trademark-brand":
      return bt("상표 이름", "Brand name");
  }
}

function PastedDialogueHitItem({ hit }: { readonly hit: PastedDialogueHit }) {
  const bt = useBilingual("PastedDialogueQaSection");
  // 바꿔 쓸 이름과 맞춤법 설명은 한국어로만 있다. 다른 언어 화면에는 고칠 말만 보인다.
  const showsKoreanNotes = useI18n((state) => state.lang.startsWith("ko"));
  const badge =
    hit.kind === "spelling"
      ? { tone: "cool", label: bt("맞춤법", "Spelling") }
      : hit.attention === "check"
        ? { tone: "bad", label: bt("꼭 확인", "Check") }
        : { tone: "warn", label: bt("참고", "Note") };

  return (
    <li className="qa-item">
      <div className="qa-row">
        <span className="qa-badge" data-tone={badge.tone}>
          {badge.label}
        </span>
        <strong>
          {bt("{line}번째 줄", "Line {line}").replace("{line}", String(hit.lineNumber))}
          {hit.kind === "word" ? ` · ${categoryLabel(bt, hit.category)}` : null}
        </strong>
      </div>
      <p className="qa-hit-line">{hit.lineText}</p>
      <p className="qa-item-meta">
        {hit.kind === "word" ? (
          <>
            {bt("찾은 말", "Found")}: <strong>{hit.matchedText}</strong>
            {showsKoreanNotes && hit.replacementNames ? ` · 바꿔 쓸 이름 예: ${hit.replacementNames}` : null}
          </>
        ) : (
          <>
            <del>{hit.matchedText}</del> → <ins>{hit.replacement}</ins>
            {showsKoreanNotes ? ` · ${hit.reasonKo}` : null}
          </>
        )}
      </p>
    </li>
  );
}

/**
 * 내 대사 검사 — 작가가 붙여 넣은 글만 이 화면에서 확인한다. 저장하거나 보내지 않는다.
 * 정해 둔 낱말과 맞춤법 목록으로 찾으므로 걸린 곳이 없어도 통과라고 말하지 않는다.
 */
export function PastedDialogueQaSection() {
  const bt = useBilingual("PastedDialogueQaSection");
  const fieldId = useId();
  const [text, setText] = useState("");
  const [region, setRegion] = useState<ComplianceRegion>("KR");
  const [targetRating, setTargetRating] = useState<AgeRatingTier>("ALL");
  const [copyResult, setCopyResult] = useState<{ readonly text: string; readonly copied: boolean } | null>(null);

  // 긴 글을 고칠 때 입력이 밀리지 않게 검사는 한 박자 늦게 따라온다.
  const checkedText = useDeferredValue(text);
  const report = useMemo(
    () => checkPastedDialogue({ text: checkedText, region, targetRating }),
    [checkedText, region, targetRating],
  );
  const spellingCount = report.hits.filter((hit) => hit.kind === "spelling").length;
  const wordCount = report.hits.length - spellingCount;

  const handleCopyCorrected = async () => {
    const source = text;
    // 화면 결과가 아직 따라오지 않았어도 지금 보이는 글을 고쳐 복사한다.
    const { correctedText } = checkPastedDialogue({ text: source, region, targetRating });
    const copied = await copyText(correctedText);
    setCopyResult({ text: source, copied });
  };

  let summary: string;
  if (report.checkedLineCount === 0 && report.skippedLineCount === 0) {
    summary = bt("대사를 붙여 넣으면 바로 검사해요.", "Paste your dialogue to check it right away.");
  } else if (report.hits.length === 0) {
    summary = bt(
      "{lines}줄을 검사했어요. 목록에 걸린 곳이 없어요.",
      "Checked {lines} lines. Nothing on the list came up.",
    ).replace("{lines}", String(report.checkedLineCount));
  } else {
    summary = bt(
      "{lines}줄을 검사했어요. 확인할 낱말 {words}건, 맞춤법 {spelling}건이 있어요.",
      "Checked {lines} lines. Words to review: {words}. Spelling: {spelling}.",
    )
      .replace("{lines}", String(report.checkedLineCount))
      .replace("{words}", String(wordCount))
      .replace("{spelling}", String(spellingCount));
  }

  return (
    <section className="qa-pasted" data-testid="qa-pasted-section" aria-labelledby={`${fieldId}-title`}>
      <h2 id={`${fieldId}-title`} className="qa-title">
        {bt("내 대사 검사", "Check my dialogue")}
      </h2>
      <p className="qa-subtitle">
        {bt(
          "연령 등급에 걸리기 쉬운 낱말, 상표 이름, 맞춤법을 찾아 몇 번째 줄인지 알려 줘요.",
          "Finds age-rating words, brand names, and Korean spelling mistakes, and tells you which line they are on.",
        )}
      </p>

      <div className="qa-pasted-options">
        <label className="qa-field" htmlFor={`${fieldId}-region`}>
          <span>{bt("연재할 지역", "Region")}</span>
          <select
            id={`${fieldId}-region`}
            className="qa-select"
            data-testid="qa-pasted-region"
            value={region}
            onChange={(event) => {
              const next = REGIONS.find((item) => item === event.target.value);
              if (next) setRegion(next);
            }}
          >
            {REGIONS.map((item) => (
              <option key={item} value={item}>
                {regionLabel(bt, item)}
              </option>
            ))}
          </select>
        </label>
        <label className="qa-field" htmlFor={`${fieldId}-rating`}>
          <span>{bt("목표 등급", "Target rating")}</span>
          <select
            id={`${fieldId}-rating`}
            className="qa-select"
            data-testid="qa-pasted-rating"
            value={targetRating}
            onChange={(event) => {
              const next = RATINGS.find((item) => item === event.target.value);
              if (next) setTargetRating(next);
            }}
          >
            {RATINGS.map((item) => (
              <option key={item} value={item}>
                {ratingLabel(bt, item)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="qa-field" htmlFor={`${fieldId}-text`}>
        <span>{bt("검사할 대사", "Dialogue to check")}</span>
        <textarea
          id={`${fieldId}-text`}
          className="qa-textarea"
          data-testid="qa-pasted-input"
          rows={6}
          spellCheck={false}
          value={text}
          aria-describedby={`${fieldId}-notice`}
          placeholder={bt(
            "지훈: 몇일 만이야?\n수아: 스타벅스 앞에서 봐.",
            "Jihoon: It's been a while.\nSua: Meet me at Starbucks.",
          )}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <p id={`${fieldId}-notice`} className="qa-item-meta">
        {bt(
          "정해 둔 낱말과 맞춤법 목록으로만 찾아서 놓치는 말이 있을 수 있어요. 심의 결과나 법률 검토를 대신하지 않아요. 넣은 글은 저장하거나 보내지 않아요.",
          "It only looks for a fixed list of words and spellings, so it can miss things. It doesn't replace an official rating or legal review. Your text isn't saved or sent.",
        )}
      </p>

      <p role="status" className="qa-pasted-summary" data-testid="qa-pasted-summary">
        {summary}
      </p>
      {report.skippedLineCount > 0 ? (
        <p className="qa-item-meta" data-testid="qa-pasted-skipped">
          {bt(
            "한 번에 {maxLines}줄, {maxChars}자까지 검사해요. 검사하지 않은 {skipped}줄은 나눠서 넣어 주세요.",
            "Each check covers up to {maxLines} lines or {maxChars} characters. Paste the {skipped} unchecked lines separately.",
          )
            .replace("{maxLines}", String(PASTED_DIALOGUE_MAX_LINES))
            .replace("{maxChars}", PASTED_DIALOGUE_MAX_CHARS.toLocaleString("en-US"))
            .replace("{skipped}", String(report.skippedLineCount))}
        </p>
      ) : null}

      {report.hits.length > 0 ? (
        <ul className="qa-list qa-pasted-hits" data-testid="qa-pasted-hits">
          {report.hits.map((hit) => (
            <PastedDialogueHitItem key={hit.id} hit={hit} />
          ))}
        </ul>
      ) : null}

      {spellingCount > 0 ? (
        <div className="qa-row qa-pasted-copy">
          <button
            type="button"
            className="qa-btn"
            data-testid="qa-pasted-copy-btn"
            onClick={() => void handleCopyCorrected()}
          >
            {copyResult?.copied && copyResult.text === text ? (
              <ClipboardCheck size={15} aria-hidden />
            ) : (
              <Copy size={15} aria-hidden />
            )}
            {bt("맞춤법 고친 대사 복사", "Copy with spelling fixed")}
          </button>
          {copyResult && copyResult.text === text ? (
            <span role="status" className="qa-item-meta" data-testid="qa-pasted-copy-status">
              {copyResult.copied
                ? bt(
                    "맞춤법을 고친 대사를 복사했어요. 뜻이 달라진 곳이 없는지 읽어 보세요.",
                    "Copied with the spelling fixed. Read it through to make sure the meaning is still right.",
                  )
                : bt(
                    "복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.",
                    "Couldn't copy. Check your browser's clipboard permission.",
                  )}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

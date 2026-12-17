/**
 * 컷 대체텍스트 작업 공간 — 품질 도구 패널 안에서 실제로 쓰는 검사 흐름.
 *
 * 컷 목록을 한 줄에 하나씩 적으면 대체텍스트 완성도와 누락 컷을 바로
 * 보여 주고, 대사 목록을 적으면 대사 스크립트를 텍스트 파일로 내려받을
 * 수 있다. 입력은 이 화면에서만 검사하고 계정·게스트 기록으로 저장하지
 * 않는다. 파생 계산(파싱·완성도·스크립트)은 useDeferredValue로 늦춰
 * 입력이 먼저 반영되게 하고, 빈 컷 이름의 기본 라벨은 화면 언어를 따른다.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import {
  formatI18nTemplate,
  getCurrentUiLocale,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";

import {
  buildDialogueScript,
  summarizeAltTextCoverage,
  type AltTextStatus,
  type CutAltTextInput,
  type DialogueLine,
} from "./cut-alt-text-model";

const STATUS_LABELS: Record<AltTextStatus, { ko: string; en: string }> = {
  complete: { ko: "완료", en: "Complete" },
  missing: { ko: "누락", en: "Missing" },
  decorative: { ko: "장식 컷", en: "Decorative" },
  "needs-review": { ko: "확인 필요", en: "Needs review" },
};

const DECORATIVE_TOKENS = new Set(["(장식)", "(decorative)"]);

/** 한 번에 그리는 결과 수. 요약 개수는 전체로 계산하고 목록만 나눠 그린다. */
const RESULT_PAGE_SIZE = 50;
/** 누락·중복 이름 줄에 적는 이름 수. 나머지는 개수로만 알린다. */
const LABEL_LIST_LIMIT = 20;
/**
 * 붙여넣기 입력 상한(칸마다). 상한이 없으면 수 MB 붙여넣기가 전량 파싱과
 * 스크립트 미리보기 렌더로 이어져 화면이 멈춘다. 50만 자면 회차 수십 개
 * 분량이라 실제 대사 목록은 닿지 않고, 닿으면 잘렸음을 화면에 알린다.
 */
const INPUT_CHAR_LIMIT = 500_000;

/** 화자 종류 토큰. 한국어와 영어 별칭을 함께 받는다(영어는 대소문자 무관). */
const SPEAKER_KIND_TOKENS: ReadonlyMap<string, Exclude<DialogueLine["kind"], "dialogue">> =
  new Map([
    ["내레이션", "narration"],
    ["narration", "narration"],
    ["효과음", "sound-effect"],
    ["sound-effect", "sound-effect"],
    ["sound effect", "sound-effect"],
    ["지문", "stage-direction"],
    ["direction", "stage-direction"],
    ["stage-direction", "stage-direction"],
    ["stage direction", "stage-direction"],
  ]);

/** "컷 이름 | 대체텍스트" 한 줄씩. 대체텍스트가 비면 누락으로 검사한다. 이름이 비면 기본 라벨을 붙인다. */
function parseCutLines(text: string, defaultLabel: (index: number) => string): CutAltTextInput[] {
  const cuts: CutAltTextInput[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const separator = line.indexOf("|");
    const label = (separator >= 0 ? line.slice(0, separator) : line).trim();
    const altText = separator >= 0 ? line.slice(separator + 1).trim() : "";
    const decorative = DECORATIVE_TOKENS.has(altText.toLowerCase());
    cuts.push({
      cutId: `cut-${cuts.length + 1}`,
      label: label.length > 0 ? label : defaultLabel(cuts.length + 1),
      altText: decorative || altText.length === 0 ? undefined : altText,
      decorative,
      dialogueLines: [],
    });
  }
  return cuts;
}

interface ParsedDialogue {
  readonly byLabel: ReadonlyMap<string, DialogueLine[]>;
  readonly labelOrder: readonly string[];
  readonly skippedCount: number;
}

/** "컷 이름 | 화자 | 대사" 한 줄씩. 화자가 종류 토큰(내레이션·narration 등)이면 그 종류로 나눈다. */
function parseDialogueLines(text: string): ParsedDialogue {
  const byLabel = new Map<string, DialogueLine[]>();
  const labelOrder: string[] = [];
  let skippedCount = 0;

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const first = line.indexOf("|");
    if (first < 0) {
      skippedCount += 1;
      continue;
    }
    const label = line.slice(0, first).trim();
    const rest = line.slice(first + 1);
    const second = rest.indexOf("|");
    const speaker = second >= 0 ? rest.slice(0, second).trim() : "";
    const spoken = (second >= 0 ? rest.slice(second + 1) : rest).trim();
    if (label.length === 0 || spoken.length === 0) {
      skippedCount += 1;
      continue;
    }

    const speakerKind = SPEAKER_KIND_TOKENS.get(speaker.toLowerCase());
    let dialogueLine: DialogueLine;
    if (speakerKind) {
      dialogueLine = { kind: speakerKind, text: spoken };
    } else {
      dialogueLine = {
        kind: "dialogue",
        speaker: speaker.length > 0 ? speaker : undefined,
        text: spoken,
      };
    }

    const existing = byLabel.get(label);
    if (existing) {
      existing.push(dialogueLine);
    } else {
      byLabel.set(label, [dialogueLine]);
      labelOrder.push(label);
    }
  }
  return { byLabel, labelOrder, skippedCount };
}

/** 컷 목록에 대사를 붙인다. 대사만 있는 컷은 목록 뒤에 더해 누락 검사에도 넣는다. */
function mergeDialogue(cuts: CutAltTextInput[], dialogue: ParsedDialogue): CutAltTextInput[] {
  const attached = new Set<string>();
  const merged = cuts.map((cut) => {
    const lines = dialogue.byLabel.get(cut.label);
    if (!lines || attached.has(cut.label)) return cut;
    attached.add(cut.label);
    return { ...cut, dialogueLines: lines };
  });
  for (const label of dialogue.labelOrder) {
    if (attached.has(label)) continue;
    merged.push({
      cutId: `cut-${merged.length + 1}`,
      label,
      dialogueLines: dialogue.byLabel.get(label) ?? [],
    });
  }
  return merged;
}

export function CutAltTextWorkspace() {
  const bt = useBilingual("CutAltTextWorkspace");
  const [cutText, setCutText] = useState("");
  const [dialogueText, setDialogueText] = useState("");
  const [includeAltText, setIncludeAltText] = useState(false);
  const [visibleResultCount, setVisibleResultCount] = useState(RESULT_PAGE_SIZE);
  const [pendingResultFocusId, setPendingResultFocusId] = useState<string | null>(null);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const resultItemRefs = useRef(new Map<string, HTMLLIElement>());

  // 입력칸은 즉시 반영하고, 파싱·완성도·스크립트 같은 파생 계산은 한 박자 늦춘다.
  const deferredCutText = useDeferredValue(cutText);
  const deferredDialogueText = useDeferredValue(dialogueText);
  // 빈 컷 이름의 기본 라벨(예: 1컷 / Cut 1)은 화면 언어를 따른다.
  const defaultCutLabel = useCallback(
    (index: number) => formatI18nTemplate(bt("{index}컷", "Cut {index}"), { index }),
    [bt],
  );
  const dialogue = useMemo(() => parseDialogueLines(deferredDialogueText), [deferredDialogueText]);
  const cuts = useMemo(
    () => mergeDialogue(parseCutLines(deferredCutText, defaultCutLabel), dialogue),
    [deferredCutText, defaultCutLabel, dialogue],
  );
  const summary = useMemo(() => summarizeAltTextCoverage(cuts), [cuts]);
  const locale = getCurrentUiLocale();
  const script = useMemo(
    () => buildDialogueScript(cuts, { includeAltText, locale }),
    [cuts, includeAltText, locale],
  );
  const hasAltText = cuts.some((cut) => (cut.altText?.trim().length ?? 0) > 0);
  const hasScript = script.trim().length > 0;
  // 대사가 없어도 대체텍스트가 있으면 포함 여부를 고를 수 있게 컨트롤을 보인다.
  const showScriptControls = hasScript || hasAltText;

  const missingLabels = summary.results
    .filter((result) => result.status === "missing")
    .map((result) => result.label);
  const coveragePercent =
    summary.coverageRatio === null ? null : Math.round(summary.coverageRatio * 100);
  const visibleResults = summary.results.slice(0, visibleResultCount);
  const remainingResultCount = summary.results.length - visibleResults.length;

  // 같은 컷 이름이 겹치면 대사는 첫 번째 컷에만 붙으므로 그 사실을 알린다.
  const duplicateLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cut of cuts) counts.set(cut.label, (counts.get(cut.label) ?? 0) + 1);
    return [...counts.entries()].filter(([, count]) => count > 1).map(([label]) => label);
  }, [cuts]);

  // 더보기로 펼친 첫 결과로 포커스를 옮긴다(더보기 버튼이 사라질 수 있다).
  useEffect(() => {
    if (pendingResultFocusId === null) return;
    const target = resultItemRefs.current.get(pendingResultFocusId);
    if (!target) return;
    target.focus();
    setPendingResultFocusId(null);
  }, [pendingResultFocusId, visibleResultCount]);

  const showMoreResults = () => {
    const firstNew = summary.results[visibleResultCount];
    setVisibleResultCount((count) => count + RESULT_PAGE_SIZE);
    if (firstNew) setPendingResultFocusId(firstNew.cutId);
  };

  /** 이름 목록 문구. 사용자 입력인 컷 이름은 자리표시로 채우고 길이를 제한한다. */
  const labelListText = (labels: readonly string[]): string => {
    const shown = labels.slice(0, LABEL_LIST_LIMIT).join(", ");
    const hidden = labels.length - LABEL_LIST_LIMIT;
    if (hidden <= 0) return shown;
    return formatI18nTemplate(bt("{labels} 외 {count}컷", "{labels} and {count} more"), {
      labels: shown,
      count: hidden,
    });
  };

  const downloadScript = () => {
    // 미리보기는 deferred 계산이라 입력보다 늦을 수 있어, 내려받을 때는 지금 입력으로 다시 만든다.
    const currentCuts = mergeDialogue(
      parseCutLines(cutText, defaultCutLabel),
      parseDialogueLines(dialogueText),
    );
    const currentScript = buildDialogueScript(currentCuts, { includeAltText, locale });
    if (currentScript.trim().length === 0) return;
    // 공용 헬퍼가 앵커를 DOM에 붙여 클릭하고 URL 해제를 늦춘다. 시작 여부를
    // boolean으로 돌려주므로, 실패를 조용히 넘기지 않고 바로 알린다.
    setDownloadFailed(!downloadTextFile(
      bt("대사-스크립트.txt", "dialogue-script.txt"),
      currentScript,
      "text/plain;charset=utf-8",
    ));
  };

  const inputClassName =
    "mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm leading-6 text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

  return (
    <div className="mt-4 rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
          {bt("컷 대체텍스트와 대사 스크립트", "Alt text and dialogue script")}
        </h3>
        {/* 라이브 안내는 이 요약 한 줄만 한다. 아래 결과 목록까지 읽으면 입력할 때마다 끼어든다. */}
        <span aria-live="polite" aria-atomic="true" className="text-xs text-fg-2">
          {summary.totalCuts > 0 ? (
            <>
              {formatI18nTemplate(
                bt(
                  "전체 {total}컷 · 완료 {complete} · 누락 {missing} · 확인 필요 {review}",
                  "{total} cuts · {complete} complete · {missing} missing · {review} to review",
                ),
                {
                  total: summary.totalCuts,
                  complete: summary.completeCount,
                  missing: missingLabels.length,
                  review: summary.needsReviewCount,
                },
              )}
              {coveragePercent !== null
                ? formatI18nTemplate(bt(" · 완성도 {percent}%", " · coverage {percent}%"), {
                    percent: coveragePercent,
                  })
                : null}
            </>
          ) : null}
        </span>
      </div>
      <p className="mt-1 text-xs leading-6 text-fg-2 [word-break:keep-all]">
        {bt(
          "입력은 이 화면에서만 검사하고 저장하지 않아요. 계정이나 게스트 기록으로 남지 않아요.",
          "Input is checked on this screen only and is not saved. It is not kept as an account or guest record.",
        )}
      </p>

      <div className="mt-3 grid gap-3">
        <div>
          <label htmlFor="cut-alt-text-input" className="text-xs font-medium text-fg">
            {bt("컷 목록 (한 줄에 하나)", "Cut list (one per line)")}
          </label>
          <p
            id="cut-alt-text-format"
            className="mt-0.5 text-xs leading-6 text-fg-2 [word-break:keep-all]"
          >
            {bt(
              "형식은 “컷 이름 | 대체텍스트”예요. 대체텍스트를 비우면 누락으로 검사하고, 장식 컷은 대체텍스트 자리에 (장식)이나 (decorative)라고 적어요.",
              "Use “cut name | alt text”. Leave the alt text empty to flag it as missing, or write (decorative) or (장식) for a decorative cut.",
            )}
          </p>
          <textarea
            id="cut-alt-text-input"
            className={inputClassName}
            rows={5}
            maxLength={INPUT_CHAR_LIMIT}
            value={cutText}
            placeholder={bt(
              "1컷 | 비 오는 골목을 달리는 주인공\n2컷 |",
              "Cut 1 | The hero running through a rainy alley\nCut 2 |",
            )}
            aria-describedby="cut-alt-text-format"
            onChange={(event) => {
              setCutText(event.target.value);
              setVisibleResultCount(RESULT_PAGE_SIZE);
            }}
          />
        </div>

        <div>
          <label htmlFor="dialogue-script-input" className="text-xs font-medium text-fg">
            {bt("대사 목록 (한 줄에 하나)", "Dialogue list (one per line)")}
          </label>
          <p
            id="dialogue-script-format"
            className="mt-0.5 text-xs leading-6 text-fg-2 [word-break:keep-all]"
          >
            {bt(
              "형식은 “컷 이름 | 화자 | 대사”예요. 화자를 비우면 화자 미상으로 나가고, 화자 자리에 내레이션·효과음·지문이나 narration·sound-effect·direction을 적으면 그 종류로 나눠요. 대사만 있는 컷도 위 목록에 더해져요.",
              "Use “cut name | speaker | line”. An empty speaker exports as unknown, and narration·sound-effect·direction (or 내레이션·효과음·지문) mark the line kind. Cuts that only have dialogue join the list above.",
            )}
          </p>
          <textarea
            id="dialogue-script-input"
            className={inputClassName}
            rows={5}
            maxLength={INPUT_CHAR_LIMIT}
            value={dialogueText}
            placeholder={bt(
              "1컷 | 주인공 | 늦겠다!\n1컷 | 효과음 | 쏴아",
              "Cut 1 | Hero | I will be late!\nCut 1 | sound-effect | whoosh",
            )}
            aria-describedby="dialogue-script-format"
            onChange={(event) => {
              setDialogueText(event.target.value);
              setVisibleResultCount(RESULT_PAGE_SIZE);
            }}
          />
          {dialogue.skippedCount > 0 ? (
            <p role="status" className="mt-1 text-xs leading-6 text-fg-2 [word-break:keep-all]">
              {formatI18nTemplate(
                bt(
                  "형식이 맞지 않아 건너뛴 대사 {count}줄이 있어요. “컷 이름 | 화자 | 대사”로 적어 주세요.",
                  "{count} dialogue line(s) were skipped for format. Use “cut name | speaker | line”.",
                ),
                { count: dialogue.skippedCount },
              )}
            </p>
          ) : null}
        </div>
      </div>

      {cutText.length >= INPUT_CHAR_LIMIT || dialogueText.length >= INPUT_CHAR_LIMIT ? (
        <p role="status" className="mt-2 text-xs leading-6 text-fg [word-break:keep-all]">
          {bt(
            "입력이 500,000자 상한에 닿았어요. 그보다 긴 내용은 잘려서 검사·내려받기에 들어가지 않으니 나눠서 넣어 주세요.",
            "Input reached the 500,000-character limit. Anything longer is cut off and excluded from checks and downloads, so paste it in parts.",
          )}
        </p>
      ) : null}

      <div className="mt-3">
        {summary.totalCuts === 0 ? (
          <p className="text-xs leading-6 text-fg-2 [word-break:keep-all]">
            {bt(
              "컷을 적으면 완성도와 누락 목록이 여기 나와요.",
              "Add cuts and the coverage and missing list appear here.",
            )}
          </p>
        ) : (
          <>
            {duplicateLabels.length > 0 ? (
              <p role="status" className="text-xs leading-6 text-fg [word-break:keep-all]">
                {formatI18nTemplate(
                  bt(
                    "같은 컷 이름이 겹쳐요: {labels}. 대사는 첫 번째 컷에만 붙어요. 이름을 다르게 적어 주세요.",
                    "Duplicate cut names: {labels}. Dialogue attaches to the first cut only. Give each cut a different name.",
                  ),
                  { labels: labelListText(duplicateLabels) },
                )}
              </p>
            ) : null}
            {missingLabels.length > 0 ? (
              <p className="text-xs leading-6 text-fg [word-break:keep-all]">
                {formatI18nTemplate(
                  bt("대체텍스트 없는 컷: {labels}", "Cuts without alt text: {labels}"),
                  { labels: labelListText(missingLabels) },
                )}
              </p>
            ) : (
              <p className="text-xs leading-6 text-fg [word-break:keep-all]">
                {bt("대체텍스트가 없는 컷은 없어요.", "No cut is missing alt text.")}
              </p>
            )}
            <ul className="mt-2 grid gap-2">
              {visibleResults.map((result) => (
                <li
                  key={result.cutId}
                  ref={(node) => {
                    if (node) resultItemRefs.current.set(result.cutId, node);
                    else resultItemRefs.current.delete(result.cutId);
                  }}
                  tabIndex={-1}
                  className="rounded-lg border border-line bg-card p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm text-fg">
                    <span className="font-semibold [overflow-wrap:anywhere]">{result.label}</span>
                    <span className="text-xs text-fg-2">
                      {bt(STATUS_LABELS[result.status].ko, STATUS_LABELS[result.status].en)}
                    </span>
                  </div>
                  {result.findings.length > 0 ? (
                    <ul className="mt-1 grid gap-0.5">
                      {result.findings.map((finding) => (
                        <li
                          key={finding.code}
                          className="text-xs leading-6 text-fg-2 [word-break:keep-all]"
                        >
                          {formatI18nTemplate(
                            bt(finding.detail.ko, finding.detail.en),
                            finding.detailValues,
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
            {remainingResultCount > 0 ? (
              <button
                type="button"
                className="mt-2 min-h-11 w-full rounded-lg border border-line px-3 text-xs font-medium text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                onClick={showMoreResults}
              >
                {formatI18nTemplate(
                  bt(
                    "결과 더보기 ({shown}/{total}컷 표시 · {count}컷 남음)",
                    "Show more results ({shown}/{total} shown · {count} left)",
                  ),
                  {
                    shown: visibleResults.length,
                    total: summary.results.length,
                    count: remainingResultCount,
                  },
                )}
              </button>
            ) : null}
          </>
        )}
      </div>

      {showScriptControls ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-h-11 items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                className="h-5 w-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                checked={includeAltText}
                onChange={(event) => setIncludeAltText(event.target.checked)}
              />
              {bt("스크립트에 대체텍스트도 넣기", "Include alt text in the script")}
            </label>
            <button
              type="button"
              aria-label={bt("대사 스크립트 내려받기 (텍스트 파일)", "Download dialogue script as a text file")}
              disabled={!hasScript}
              className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
              onClick={downloadScript}
            >
              {bt("대사 스크립트 내려받기", "Download dialogue script")}
            </button>
            {downloadFailed ? <span role="alert" className="text-xs font-semibold text-bad">{bt("파일을 내려받지 못했어요. 아래 미리보기를 직접 선택해 복사해 주세요.", "The file could not be downloaded. Select the preview below and copy it manually.")}</span> : null}
          </div>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 스크롤 가능한 대사 스크립트 미리보기 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
          <pre tabIndex={0} role="region"
            aria-label={bt("대사 스크립트 미리보기", "Dialogue script preview")}
            className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-card p-3 text-xs leading-6 text-fg [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {hasScript
              ? script
              : bt(
                  "스크립트에 넣을 내용이 아직 없어요. 대체텍스트를 넣으려면 위 체크박스를 켜 주세요.",
                  "There is nothing for the script yet. Turn on the checkbox above to include the alt text.",
                )}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

import { useRef } from "react";

import {
  MOTIONBOOK_CAMERA_LABELS,
  MOTIONBOOK_PRESET_IDS,
  MOTIONBOOK_PRESET_SPECS,
  sanitizeDataImageUrl,
  type MotionBookPresetId,
} from "./cut-motionbook-picturebook-engine";

import type { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const SELECT = "min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

export function StudioCutMotionBookDrawer({
  storyFlow,
}: {
  readonly storyFlow: ReturnType<typeof useStudioCutNovelAndMotionBookActions>;
}) {
  const pageTitleRef = useRef<HTMLSpanElement>(null);
  const pkg = storyFlow.bookPackage;
  const page = storyFlow.activePage;
  const safeImg = sanitizeDataImageUrl(page?.previewDataUrl);

  const jumpAndFocus = (targetPageId: string) => {
    storyFlow.jumpToBookPage(targetPageId);
    queueMicrotask(() => pageTitleRef.current?.focus());
  };

  return (
    <details className="group rounded-xl border border-line bg-card/60 p-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="inline-block shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none">▾</span>
          <span className="min-w-0">5. 그림책 · 모션북 그래픽 노블 · 인터랙티브 분기북</span>
        </span>
        <span className="shrink-0 rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
          {MOTIONBOOK_PRESET_SPECS[storyFlow.bookPreset].labelKo} · {pkg ? `${pkg.totalPages}p` : "대기"}
        </span>
      </summary>

      <div className="mt-3 space-y-3 border-t border-line pt-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold text-fg-2 sm:col-span-2">
            <span>출력 포맷 프리셋</span>
            <select
              aria-label="모션북 프리셋 선택"
              value={storyFlow.bookPreset}
              onChange={(e) => {
                const next = MOTIONBOOK_PRESET_IDS.find((id: MotionBookPresetId) => id === e.target.value);
                if (next) storyFlow.setBookPreset(next);
              }}
              className={SELECT}
            >
              {MOTIONBOOK_PRESET_IDS.map((id) => (
                <option key={id} value={id}>
                  {MOTIONBOOK_PRESET_SPECS[id].labelKo} ({MOTIONBOOK_PRESET_SPECS[id].aspectRatio})
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button type="button" className={`${BTN_PRIMARY} w-full`} onClick={storyFlow.buildMotionBookPreview}>
              모션북·그림책 미리보기 생성 (₩0)
            </button>
          </div>
        </div>
        <p className="text-xs text-fg-2">{MOTIONBOOK_PRESET_SPECS[storyFlow.bookPreset].descriptionKo}</p>

        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN} onClick={storyFlow.downloadMotionBookHtml}>
            인터랙티브 HTML 내려받기
          </button>
          <button type="button" className={BTN} onClick={storyFlow.downloadMotionBookJson}>
            모션북 JSON 내려받기
          </button>
        </div>

        {pkg && page ? (
          <div role="region" className="space-y-3 rounded-xl border border-line bg-panel p-3" aria-label="모션북 미리보기 플레이어">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2 tabular-nums">
              <span ref={pageTitleRef} tabIndex={-1} className="font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent">
                {page.titleKo}
              </span>
              <span aria-live="polite">
                {storyFlow.activePageIndex + 1} / {pkg.totalPages} · {MOTIONBOOK_CAMERA_LABELS[page.cameraMotion]} · {page.transitionKo}
              </span>
            </div>

            <div className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-lg border border-line bg-card p-3 text-center">
              {safeImg ? (
                <>
                  <img
                    src={safeImg}
                    alt={page.titleKo}
                    className="mx-auto max-h-40 max-w-full rounded border border-line bg-[#FAF8F3] object-contain"
                  />
                  {page.narrationKo ? (
                    <p className="max-w-md text-sm text-fg [word-break:keep-all]">{page.narrationKo}</p>
                  ) : null}
                </>
              ) : (
                <div className="max-w-md space-y-1.5">
                  <span className="inline-block rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2">
                    {page.kind === "branch-hub" ? "독자 분기 선택" : page.kind === "branch-ending" ? "분기 결말" : "장면 콘티"}
                  </span>
                  <p className="text-sm text-fg [word-break:keep-all]">{page.narrationKo}</p>
                </div>
              )}
            </div>

            {page.dialogue ? (
              <p className="rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg [word-break:keep-all]">
                {page.speaker ? <strong>{page.speaker}: </strong> : null}
                “{page.dialogue}”
              </p>
            ) : null}

            {page.choices.length > 0 ? (
              <div role="group" className="grid grid-cols-1 gap-2 sm:grid-cols-3" aria-label="분기 선택지">
                {page.choices.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    className={BTN_PRIMARY}
                    onClick={() => jumpAndFocus(choice.targetPageId)}
                  >
                    [{choice.toneLabelKo}] {choice.labelKo}
                  </button>
                ))}
              </div>
            ) : null}

            {page.kind === "branch-ending" && storyFlow.hubPageId ? (
              <button type="button" className={`${BTN} w-full`} onClick={() => jumpAndFocus(storyFlow.hubPageId!)}>
                분기로 돌아가기
              </button>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className={BTN}
                disabled={storyFlow.activePageIndex <= 0}
                onClick={() => storyFlow.moveBookPage(-1)}
              >
                이전 페이지
              </button>
              <span className="text-xs text-fg-2 tabular-nums">분기 {pkg.branchCount}갈래 · 예상 {pkg.estimatedPlaySec}초</span>
              <button
                type="button"
                className={BTN}
                disabled={storyFlow.activePageIndex >= pkg.totalPages - 1 || page.kind !== "story"}
                onClick={() => storyFlow.moveBookPage(1)}
              >
                다음 페이지
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </details>
  );
}

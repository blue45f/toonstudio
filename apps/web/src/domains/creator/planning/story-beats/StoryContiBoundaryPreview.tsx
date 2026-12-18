import { useId, useState } from "react";

import { storyImageText as t } from "./story-image-copy";

import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";

export function StoryContiBoundaryPreview({
  page,
  selectedCutId,
  manuallyEdited,
  disabled,
  onRedetect,
}: {
  readonly page: HandDrawnContiPageDraft;
  readonly selectedCutId: string | null;
  readonly manuallyEdited: boolean;
  readonly disabled: boolean;
  readonly onRedetect: (sensitivity: number) => void;
}) {
  const [sensitivity, setSensitivity] = useState(page.sensitivity);
  const [confirmRedetect, setConfirmRedetect] = useState(false);
  const helpId = useId();
  const selectedIndex = page.cuts.findIndex((cut) => cut.id === selectedCutId);
  const redetect = () => {
    setConfirmRedetect(false);
    onRedetect(sensitivity);
  };
  return (
    <div className="space-y-2">
      <figure className="m-0 grid justify-items-center gap-2">
        <div className="relative w-full max-w-[32rem] overflow-hidden rounded border border-line bg-card">
          <img
            src={page.pageDataUrl}
            alt={t(`원본 콘티: ${page.fileName}`, `Original storyboard: ${page.fileName}`)}
            width={page.width}
            height={page.height}
            className="block h-auto w-full"
          />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {page.cuts.map(({ id, rect }, index) => (
              <div
                key={id}
                data-testid="conti-preview-boundary"
                data-selected={id === selectedCutId}
                className={`absolute border-2 outline outline-1 outline-bg ${id === selectedCutId ? "border-accent bg-accent/15" : "border-fg"}`}
                style={{
                  left: `${rect.x * 100}%`, top: `${rect.y * 100}%`,
                  width: `${rect.width * 100}%`, height: `${rect.height * 100}%`,
                }}
              >
                <span className={`absolute left-0 top-0 rounded-br px-1.5 text-xs font-bold ${id === selectedCutId ? "bg-accent text-on-accent" : "bg-card text-fg"}`}>
                  {index + 1}
                </span>
              </div>
            ))}
          </div>
        </div>
        <figcaption className="text-xs text-fg-2">
          {selectedIndex < 0
            ? t("아래 목록에서 컷을 선택하면 원본에 표시돼요.", "Select a panel below to highlight its boundary on the original.")
            : t(`원본에서 ${selectedIndex + 1}번 컷의 경계를 보고 있어요.`, `Viewing the boundary of panel ${selectedIndex + 1} on the original.`)}
        </figcaption>
      </figure>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-11 items-center gap-2 text-xs text-fg-2">
          <span>{t("선 감지 민감도", "Line detection sensitivity")}</span>
          <input type="range" min={0} max={100} step={5}
            value={sensitivity}
            aria-describedby={helpId}
            className="w-24 accent-accent"
            onChange={(event) => {
              setSensitivity(Number(event.target.value));
              setConfirmRedetect(false);
            }}
          />
          <span className="tabular-nums">{sensitivity}</span>
        </label>
        <button type="button" disabled={disabled || (sensitivity === page.sensitivity && !manuallyEdited)}
          aria-describedby={helpId}
          onClick={() => { if (manuallyEdited) setConfirmRedetect(true); else redetect(); }}
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg disabled:opacity-40">
          {t("이 페이지 다시 감지", "Detect panels on this page again")}
        </button>
      </div>
      <p id={helpId} className="text-xs text-fg-2">
        {t("민감도를 바꿔도 기존 컷은 유지돼요. 다시 감지할 때만 경계가 바뀌어요.", "Moving the slider keeps your current panels. Boundaries change only when you run detection again.")}
      </p>
      {confirmRedetect && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn bg-panel p-2">
          <p role="status" className="basis-full text-xs text-fg">
            {t("다시 감지하면 이 페이지의 분할·병합·제외 편집이 사라져요.", "Running detection again discards splits, merges and exclusions on this page.")}
          </p>
          <button type="button" disabled={disabled} onClick={redetect} className="min-h-11 rounded-lg border border-warn bg-card px-2 text-xs text-fg">
            {t("편집을 버리고 다시 감지", "Discard edits and detect again")}
          </button>
          <button type="button" onClick={() => setConfirmRedetect(false)} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg">
            {t("편집 유지", "Keep edits")}
          </button>
        </div>
      )}
    </div>
  );
}

"use no memo";
// 적용 단계의 가변 호스트를 사용하므로 저장 버튼을 누를 때 인물과 원고 상태를 다시 확인한다.
import { Download, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { STAGE_FRAMING_EXPORT_HEIGHT, type StageFramingExportPort } from "./studio-stage-framing-export";
import { stageShotCastReady, STAGE_SHOT_PSD_HEIGHT,
  type StageShotFileFormat, type StageShotFileOutcome, type StageShotFilePort } from "./studio-stage-shot-file";
import type { StudioStageCharacterCaptureHost } from "./StudioStageCharacterCapture";
import { StageOutputScopeNotice, type StageOutputHost } from "./StudioStageOutputScopeNotice";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { copyText } from "@/shared/lib/copy-text";

type ShotFileHost = StageShotFilePort & StageFramingExportPort & StudioStageCharacterCaptureHost & StageOutputHost & {
  readonly error?: string | null;
  readonly transparentInsert?: boolean;
};
type FileStatus = StageShotFileOutcome | "pending" | "cancelling" | "idle";
type Translate = (ko: string, en: string) => string;

function shotFileIssue(h: ShotFileHost, bt: Translate) {
  if (h.framingExportIssue === "six-pass") return bt("6패스 장면은 원고에 넣어 주세요.", "Use Insert for six-pass scenes.");
  if (h.framingExportIssue === "scope") return bt("원고 연결을 준비하고 있어요.", "Waiting for the page connection.");
  if (!stageShotCastReady(h)) return bt("원고 인물 연결을 확인해 주세요.", "Check the linked characters on the page.");
  return h.shotBatchBlockedReason ?? null;
}

function notice(status: FileStatus, bt: Translate) {
  if (typeof status === "object") return <>
    {bt("파일 다운로드를 요청했어요.", "File download requested.")}
    <span className="block tabular-nums">{status.width} × {status.height}px · {status.name}</span>
  </>;
  switch (status) {
    case "pending": return bt("현재 구도로 파일을 만들고 있어요.", "Preparing the file with the current framing.");
    case "cancelling": return bt("저장을 취소하고 있어요.", "Cancelling the export.");
    case "cancelled": return bt("파일 저장을 취소했어요.", "Export cancelled.");
    case "viewport-changed":
    case "camera-changed":
    case "projection-changed":
      return bt("3D 화면이 바뀌어 저장을 멈췄어요. 구도를 확인해 주세요.", "The view changed. Check the framing before saving again.");
    case "stopped": return bt("파일을 만들지 못했어요. 장면을 확인해 주세요.", "Could not create the file. Check the scene.");
    default: return null;
  }
}

function StageShotCredit({ credit, bt }: { readonly credit: string; readonly bt: Translate }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <details className="min-w-0 rounded-lg border border-line px-2 text-xs text-fg-2">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">{bt("3D 모델 출처 복사", "Copy 3D model credit")}</summary>
      <textarea readOnly rows={3} aria-label={bt("3D 모델 출처", "3D model credit")} value={credit}
        onFocus={event => event.currentTarget.select()}
        className={cn("w-full rounded-lg border border-line bg-panel p-2 text-xs text-fg", STUDIO_FOCUS_RING)} />
      <div className="flex flex-wrap items-center gap-2 pb-2">
        <button type="button" className={cn("min-h-11 rounded-lg border border-line px-3 font-semibold text-fg", STUDIO_FOCUS_RING)}
          onClick={() => void copyText(credit).then(setCopied)}>{bt("출처 복사", "Copy credit")}</button>
        {copied !== null && <span role="status">{copied ? bt("복사했어요.", "Copied.") : bt("텍스트를 선택해 복사해 주세요.", "Select the text to copy it.")}</span>}
      </div>
    </details>
  );
}

export function StudioStageShotFile({ h, disabled }: { readonly h: ShotFileHost; readonly disabled: boolean }) {
  const bt = useBilingual("StudioStageShotFile");
  const id = useId();
  const [format, setFormat] = useState<StageShotFileFormat>("beauty");
  const [status, setStatus] = useState<FileStatus>("idle");
  const controller = useRef<AbortController | null>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const pending = status === "pending" || status === "cancelling";
  const headerOwnsCancel = pending && h.isBatchRenderingShots;
  // 촬영 중 헤더에 있던 키보드 포커스를 닫힌 모달이나 다른 작업으로 옮기지 않는다.
  useLayoutEffect(() => {
    if (pending || disabled || !returnFocus.current) return;
    returnFocus.current = false;
    if (document.activeElement === document.body) submit.current?.focus({ preventScroll: true });
  }, [pending, disabled]);
  useLayoutEffect(() => () => {
    const active = controller.current;
    controller.current = null;
    active?.abort();
  }, []);
  if (!h.exportCurrentSceneFile) return null;
  const issue = pending ? null : shotFileIssue(h, bt);
  const blocked = disabled || Boolean(issue);
  const save = async () => {
    if (controller.current || disabled || !h.exportCurrentSceneFile || shotFileIssue(h, bt)) return;
    const run = new AbortController();
    controller.current = run;
    returnFocus.current = true;
    setStatus("pending");
    try {
      const result = await h.exportCurrentSceneFile(format, run.signal);
      if (controller.current === run) setStatus(result);
    } catch {
      if (controller.current === run) setStatus(run.signal.aborted ? "cancelled" : "stopped");
    } finally {
      if (controller.current === run) controller.current = null;
    }
  };
  const cancel = () => {
    if (!controller.current || controller.current.signal.aborted) return;
    setStatus("cancelling");
    controller.current.abort();
  };
  const height = format === "psd" ? STAGE_SHOT_PSD_HEIGHT : STAGE_FRAMING_EXPORT_HEIGHT;
  const description = format === "beauty" ? bt("선·톤 효과를 입히기 전의 장면이에요.", "The scene before line and tone effects.")
    : format === "lt-composite" ? bt("선택한 작화 스타일을 한 장에 담아요.", "Your chosen art style in a single image.")
    : bt("작화 스타일에 따라 색·선·톤을 나눠요. 인물과 배경은 같은 레이어에 담겨요.",
      "Layers follow the style’s colors, lines and tones. Characters and scenery share layers.");
  const linked = h.sharedCharacters?.length ?? 0;
  const describedBy = h.outputScope?.settings ? `${id}-scope ${id}-hint` : `${id}-hint`;
  const cast = linked && !h.outputScope?.settings ? h.includeSharedCharactersInCapture ? bt(`원고 인물 ${linked}명 포함`, `Linked characters included (${linked})`)
    : bt("원고 인물 제외", "Page characters excluded") : "";
  return (
    <section className="grid min-w-0 grid-cols-1 gap-1.5 [word-break:keep-all]" aria-labelledby={id}>
      <h4 id={id} className="text-sm font-semibold text-fg">{bt("현재 장면을 파일로 저장", "Save current scene to a file")}</h4>
      <StageOutputScopeNotice h={h} id={`${id}-scope`} disabled={pending || disabled} trigger={submit} />
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
        <select aria-label={bt("장면 파일 형식", "Scene file format")} data-testid="stage-shot-file-format"
          aria-describedby={describedBy} value={format} disabled={pending || blocked}
          className={cn("min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-xs font-medium text-fg", STUDIO_FOCUS_RING)}
          onChange={event => {
            const value = event.currentTarget.value;
            if (controller.current || (value !== "beauty" && value !== "lt-composite" && value !== "psd")) return;
            setFormat(value); setStatus("idle");
          }}>
          <option value="beauty">{bt("원본 PNG", "Original PNG")}</option>
          <option value="lt-composite">{bt("작화 합성 PNG", "Styled PNG")}</option>
          <option value="psd">{bt("레이어 PSD", "Layered PSD")}</option>
        </select>
        <button type="button" ref={submit} data-testid="stage-shot-file-save" data-file-status={typeof status === "object" ? "requested" : status}
          aria-describedby={describedBy} disabled={headerOwnsCancel || (!pending && blocked)}
          aria-disabled={status === "cancelling" || undefined} onClick={pending ? cancel : () => void save()}
          className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:cursor-not-allowed disabled:text-fg-2", STUDIO_FOCUS_RING)}>
          {pending && !headerOwnsCancel ? <X size={16} aria-hidden /> : <Download size={16} aria-hidden />}
          {headerOwnsCancel ? bt("저장 중", "Saving") : pending ? bt("저장 취소", "Cancel") : bt("파일 저장", "Save file")}
        </button>
      </div>
      <p id={`${id}-hint`} className="text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]" role="status">
        {issue ?? (status === "stopped" && h.error ? h.error : notice(status, bt)) ?? <>
          {description}
          <span className="block">{[bt(`세로 최대 ${height}px`, `Up to ${height}px high`),
            h.transparentInsert && bt("투명 배경", "Transparent background"), cast].filter(Boolean).join(" · ")}</span>
        </>}
      </p>
      {typeof status === "object" && status.credit && <StageShotCredit key={status.name} credit={status.credit} bt={bt} />}
    </section>
  );
}

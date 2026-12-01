/**
 * Character Shaper — 「프로젝트 파일」 버튼·검토 패널(독의 출력 시트 안)과 상태 알림(독에 항상 붙어 있음).
 *
 * 상태 알림은 시트가 닫혀도 남아 있어야 하므로 독 루트에 둔다. 진행·완료는 `role="status"`(polite),
 * 실패는 `role="alert"`로 항상 마운트된 영역에 넣어 스크린 리더가 놓치지 않게 한다. 시트 안의 같은 문구는
 * 중복 낭독을 피하려고 라이브 영역으로 두지 않는다.
 *
 * 열기 검토는 시트 안에서만 확정·취소할 수 있다. 그래서 시트가 닫히면(Escape·바깥 클릭) 검토를 취소하고,
 * 검토가 남아 있는 동안에는 말풍선에 버튼 없는 「이 프로젝트 열기」 안내를 띄우지 않는다.
 */
import { Check, FileArchive, FolderOpen, Loader2, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import "./character-project-file-i18n";

import type { CharacterProjectFileControl, CharacterProjectFileStatus, CharacterProjectFileText } from "./use-character-project-file";
import type { ChangeEvent } from "react";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";

const P = "studio.characterProjectFile";

const BUTTON = cn(
  "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-[0.74rem] font-semibold text-fg-2",
  "transition-colors duration-150 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);
const PRIMARY_BUTTON = cn(BUTTON, "border-accent/60 bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent");

function useProjectText(): (value: CharacterProjectFileText) => string {
  const t = useT();
  return (value) => "raw" in value ? value.raw : value.vars ? t(value.key, value.vars, value.fallback) : t(value.key, value.fallback);
}

function toneClass(tone: CharacterProjectFileStatus["tone"]): string {
  return tone === "bad" ? "text-bad" : tone === "good" ? "text-good" : tone === "info" ? "text-accent" : "text-fg-3";
}

function StatusBody({ status, control }: { readonly status: CharacterProjectFileStatus; readonly control: CharacterProjectFileControl }) {
  const t = useT();
  const resolve = useProjectText();
  return (
    <div className="flex min-w-0 items-start gap-2">
      {status.tone === "progress" ? <Loader2 size={14} aria-hidden className="mt-0.5 shrink-0 animate-spin text-fg-3 motion-reduce:animate-none" /> : null}
      <div className="min-w-0 flex-1">
        <p className={cn("text-[0.7rem] font-semibold leading-relaxed", toneClass(status.tone))}>{resolve(status.text)}</p>
        {status.details.length > 0 ? (
          <ul className="mt-0.5 space-y-0.5 text-[0.64rem] leading-relaxed text-fg-3">
            {status.details.map((detail, index) => <li key={index}>{resolve(detail)}</li>)}
          </ul>
        ) : null}
      </div>
      {control.cancellable ? (
        <button type="button" className={cn(BUTTON, "min-h-9 px-2")} onClick={control.cancelTask}>{t(`${P}.cancelTask`, "작업 취소")}</button>
      ) : !control.busy && (status.tone !== "info" || !control.review) ? (
        <button type="button" aria-label={t(`${P}.dismiss`, "알림 닫기")} className={cn("grid size-9 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)} onClick={control.dismiss}>
          <X size={14} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** 독 루트에 항상 붙어 있는 알림. 시트가 닫혀 있을 때만 말풍선을 보인다. */
export function CharacterShaperProjectFileStatus({ control, showBubble }: { readonly control: CharacterProjectFileControl; readonly showBubble: boolean }) {
  const resolve = useProjectText();
  const status = control.status;
  const message = status ? [resolve(status.text), ...status.details.map(resolve)].join(" ") : "";
  const failed = status?.tone === "bad";
  return (
    <>
      <p role="status" aria-live="polite" aria-atomic="true" data-character-project-file-live="status" className="sr-only">{failed ? "" : message}</p>
      <p role="alert" data-character-project-file-live="alert" className="sr-only">{failed ? message : ""}</p>
      {showBubble && status && !control.review ? (
        <div data-character-project-file-bubble="true" className="absolute inset-x-2 bottom-full z-30 mb-2 rounded-xl border border-line bg-panel/95 px-3 py-2 shadow-lg">
          <StatusBody status={status} control={control} />
        </div>
      ) : null}
    </>
  );
}

/** 출력 시트 안의 저장·열기 버튼과 열기 전 검토 패널. */
export function CharacterShaperProjectFileActions({ control }: { readonly control: CharacterProjectFileControl }) {
  const t = useT();
  const resolve = useProjectText();
  const inputRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const reviewWasOpen = useRef(false);
  const helpId = useId();
  const saveReason = control.saveDisabledReason;
  const openReason = control.openDisabledReason;
  const review = control.review;
  const reviewOpen = review !== null;
  const blocked = !control.busy && !review ? saveReason ?? openReason : null;
  const cancelReviewRef = useRef(control.cancelReview);
  useLayoutEffect(() => { cancelReviewRef.current = control.cancelReview; });

  // 이 패널은 출력 시트 안에만 있다. 시트가 닫혀 사라지면 확정할 곳이 없으므로 검토(와 아직 진행 중인 확인)를 취소한다.
  useEffect(() => () => cancelReviewRef.current(), []);

  // 파일을 고르는 동안 「열기」 버튼이 잠겨 초점이 문서 처음으로 사라진다. 검토가 뜨면 검토 영역으로 옮기고,
  // 닫히면 다시 쓸 수 있는 「열기」 버튼(복원 중이라 잠겼으면 이 영역)으로 돌려 키보드 위치를 지킨다.
  useEffect(() => {
    if (reviewOpen) reviewRef.current?.focus();
    else if (reviewWasOpen.current) (openRef.current?.disabled === false ? openRef.current : sectionRef.current)?.focus();
    reviewWasOpen.current = reviewOpen;
  }, [reviewOpen]);

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) control.openFile(file);
  };

  return (
    <section ref={sectionRef} tabIndex={-1} aria-label={t(`${P}.heading`, "프로젝트 파일")} aria-busy={control.busy || undefined}
      data-character-project-file="true" className={cn("mt-2 space-y-1.5 border-t border-line pt-2", STUDIO_FOCUS_RING)}>
      <p className="text-[0.72rem] font-semibold text-fg-2">{t(`${P}.heading`, "프로젝트 파일")}</p>
      <p id={helpId} className="text-[0.65rem] leading-relaxed text-fg-3">
        {t(`${P}.help`, "모델·체형·저작 문서·3D 펜선·표면 페인팅을 .toonchar.zip 한 파일로 저장해 다른 브라우저나 기기에서 그대로 열어요.")}
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" data-character-dock-action="save-project" disabled={saveReason !== null} aria-describedby={helpId}
          title={saveReason ? resolve(saveReason) : undefined} onClick={control.save} className={BUTTON}>
          <FileArchive size={16} aria-hidden />{t(`${P}.save`, "프로젝트 파일로 저장")}
        </button>
        <button ref={openRef} type="button" data-character-dock-action="open-project" disabled={openReason !== null || review !== null} aria-describedby={helpId}
          title={openReason ? resolve(openReason) : undefined} onClick={() => inputRef.current?.click()} className={BUTTON}>
          <FolderOpen size={16} aria-hidden />{t(`${P}.open`, "프로젝트 파일 열기")}
        </button>
      </div>
      <input ref={inputRef} type="file" tabIndex={-1} className="sr-only" accept=".zip,application/zip,application/x-zip-compressed"
        aria-label={t(`${P}.openInputLabel`, "열 캐릭터 프로젝트 파일 선택")} disabled={openReason !== null} onChange={onFile} />
      {blocked ? <p className="text-[0.64rem] leading-relaxed text-fg-3">{resolve(blocked)}</p> : null}
      {review ? (
        <div ref={reviewRef} tabIndex={-1} role="group" aria-label={t(`${P}.reviewTitle`, "열 프로젝트")} data-character-project-review="true"
          className={cn("space-y-1.5 rounded-xl border border-line bg-raised p-2", STUDIO_FOCUS_RING)}>
          <div className="flex min-w-0 items-center gap-2">
            {review.thumbnailUrl ? (
              <img src={review.thumbnailUrl} alt={t(`${P}.thumbnailAlt`, { name: review.displayName }, "{name} 썸네일")}
                className="size-14 shrink-0 rounded-lg border border-line bg-card object-contain" />
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-[0.75rem] font-semibold text-fg">{review.displayName}</p>
              <p className="truncate text-[0.62rem] text-fg-3">{review.fileName} · {new Date(review.savedAt).toLocaleString()}</p>
            </div>
          </div>
          {review.fromBlender ? <p className="text-[0.64rem] text-fg-3">{t(`${P}.blenderOrigin`, "Blender 캐릭터 패키지예요. 모델만 가져와요.")}</p> : null}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[0.64rem]">
            <dt className="font-semibold text-fg-2">{t(`${P}.reviewModel`, "모델")}</dt>
            <dd className="min-w-0 break-words text-fg-3">
              {[review.modelName, review.modelSize, review.modelEmbedded ? t(`${P}.modelEmbedded`, "파일에 포함") : t(`${P}.modelReference`, "참조만 있음 · 이 기기의 같은 모델을 써요")].filter(Boolean).join(" · ")}
            </dd>
            <dt className="font-semibold text-fg-2">{t(`${P}.reviewLicense`, "이용 조건")}</dt>
            <dd className="min-w-0 break-words text-fg-3">{review.licenseLine}</dd>
          </dl>
          {review.licensePersonal ? <p className="text-[0.64rem] leading-relaxed text-warn">{t(`${P}.licensePersonal`, "재배포 허락이 확인되지 않은 모델이에요. 본인 기기 사이에서만 옮겨 주세요.")}</p> : null}
          <p className="text-[0.66rem] font-semibold text-fg-2">{t(`${P}.reviewEntries`, "복원할 항목")}</p>
          <ul className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[0.64rem]">
            {review.entries.map((entry) => (
              <li key={entry.role} className={cn("flex min-w-0 items-center gap-1", entry.ok ? "text-fg-2" : "text-bad")}>
                {entry.ok ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}
                <span className="truncate">{t(`${P}.role.${entry.role}`, entry.role)}</span>
                <span className="sr-only">{entry.ok ? t(`${P}.entryOk`, "복원") : t(`${P}.entrySkipped`, "건너뜀")}</span>
              </li>
            ))}
          </ul>
          {review.issues.length > 0 ? (
            <>
              <p className="text-[0.66rem] font-semibold text-warn">{t(`${P}.reviewIssues`, "확인이 필요한 항목")}</p>
              <ul className="space-y-0.5 text-[0.62rem] leading-relaxed text-fg-3">
                {review.issues.map((issue, index) => <li key={index}>{resolve(issue)}</li>)}
              </ul>
            </>
          ) : null}
          {review.notes.length > 0 ? (
            <>
              <p className="text-[0.66rem] font-semibold text-fg-2">{t(`${P}.reviewNotes`, "참고")}</p>
              <ul className="space-y-0.5 text-[0.62rem] leading-relaxed text-fg-3">
                {review.notes.map((note, index) => <li key={index}>{resolve(note)}</li>)}
              </ul>
            </>
          ) : null}
          <p className="text-[0.62rem] leading-relaxed text-fg-3">{t(`${P}.undoNote`, "열면 지금 캐릭터가 이 프로젝트로 바뀌어요. 저작 문서 복원은 실행 취소 한 번으로 되돌릴 수 있지만 모델 교체·체형·표면 페인팅·프리셋 가져오기는 되돌릴 수 없어요.")}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" data-character-dock-action="confirm-open-project" disabled={control.busy || openReason !== null} onClick={control.confirmOpen} className={PRIMARY_BUTTON}>
              {t(`${P}.confirm`, "이 프로젝트 열기")}
            </button>
            <button type="button" disabled={control.busy} onClick={control.cancelReview} className={BUTTON}>{t(`${P}.cancelReview`, "열지 않기")}</button>
          </div>
        </div>
      ) : null}
      {control.status && !review ? <StatusBody status={control.status} control={control} /> : null}
    </section>
  );
}

/**
 * 그림 레이어 AI 지우기·채우기·넓히기 대화 상자(중앙 모달, REA 8회차). 실행 버튼이 lazyRetry로 불러온다.
 *
 * 작업 고르기 → 마스크(붓·클릭 물체 칠하기, 캔버스 선택 미리 칠하기) 또는 넓히기 컨트롤 → 기기에서 지우기(기본, 전송
 * 없음) 또는 AI 버튼(전송 고지·제공자 학습 정책·권리 확인을 거쳐 무료 이미지 AI로 한 번 보냄). 결과는 같은 레이어에 원본
 * 백업과 함께 커밋 한 번으로 반영되고 되돌리기 한 번으로 돌아온다. 상태와 동작은 useStudioFreeImageLayerEdit가 가진다.
 */
import "./studio-ai-relighting-i18n";
import { useId, useRef } from "react";
import { createPortal } from "react-dom";

import { STUDIO_Z_CLASS } from "../workspace/z-index";
import { useStudioModalSheet } from "../workspace/useStudioModalSheet";

import { freeImageDataTermsSuffix } from "./studio-ai-status-i18n";
import { useStudioPersonalImageRoute } from "./studio-ai-personal-image-route";
import { MaskRegionGuideCard } from "./StudioAiVisualCards";
import { StudioDirectorMaskEditor } from "./StudioDirectorMaskEditor";
import type { StudioFreeLayerEditMode } from "./studio-free-image-layer-edit-request";
import { STUDIO_FREE_LAYER_EDIT_TARGET_COPY } from "./studio-free-image-layer-edit-target";
import { StudioFreeImageLayerExpandControls } from "./StudioFreeImageLayerExpandControls";
import { StudioFreeImageRelightControls } from "./StudioFreeImageRelightControls";
import {
  useStudioFreeImageLayerEdit,
  type StudioFreeLayerEditAiLock,
  type StudioFreeLayerEditNotice,
} from "./useStudioFreeImageLayerEdit";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { useI18n, useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-free-image-layer-edit-i18n";

export interface StudioFreeImageLayerEditDialogProps {
  readonly model: StudioInspectorAsideModel;
  readonly initialMode: StudioFreeLayerEditMode;
  readonly onClose: () => void;
}

type Translate = ReturnType<typeof useT>;

const BUTTON = "min-h-11 rounded-lg border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const PRIMARY = cn(BUTTON, "border-accent bg-accent text-on-accent hover:opacity-90");
const SECONDARY = cn(BUTTON, "border-line bg-card text-fg hover:bg-raised");
const NOTE = "text-xs leading-relaxed text-fg-3";

function formatValues(values: Readonly<Record<string, number>> | undefined): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(values ?? {}).map(([name, value]) => [name, value.toLocaleString()]));
}

/** 알림 문구와 경고 여부(경고는 role="alert", 나머지는 role="status"). */
function noticeCopy(t: Translate, notice: StudioFreeLayerEditNotice): { readonly text: string; readonly alert: boolean } {
  switch (notice.kind) {
    case "applied":
      return { text: t("studio.freeImageLayerEdit.status.applied", "적용했어요. 되돌리기 한 번으로 원래대로 돌아가요."), alert: false };
    case "cancelled":
      return { text: t("studio.freeImageLayerEdit.status.cancelled", "취소했어요."), alert: false };
    case "refused":
      return { text: t("studio.freeImageLayerEdit.pending.refused", "지금은 문서를 고칠 수 없어요(저장 중이거나 잠겨 있어요). 잠시 뒤 다시 적용해 주세요."), alert: true };
    case "stale":
      return { text: t("studio.freeImageLayerEdit.pending.stale", "결과를 만든 뒤 그림이 바뀌어 덮어쓰지 않았어요."), alert: true };
    case "deviceFailed":
      return { text: t("studio.freeImageLayerEdit.status.deviceFailed", "기기에서 메우지 못했어요. 다시 시도해 주세요."), alert: true };
    case "emptyMask":
      return { text: t("studio.freeImageLayerEdit.mask.empty", "고칠 영역을 먼저 칠하거나 골라 주세요."), alert: true };
    case "promptRequired":
      return { text: t("studio.freeImageLayerEdit.fill.promptRequired", "그릴 내용을 적어 주세요."), alert: true };
    case "rightsRequired":
      return { text: t("studio.freeImageLayerEdit.rights.required", "AI로 보내기 전에 권리를 확인해 주세요."), alert: true };
    case "target": {
      const [key, ko] = STUDIO_FREE_LAYER_EDIT_TARGET_COPY[notice.code];
      return { text: notice.values ? t(key, formatValues(notice.values), ko) : t(key, ko), alert: true };
    }
    case "server":
      return { text: notice.text, alert: true };
  }
}

export function StudioFreeImageLayerEditDialog({ model, initialMode, onClose }: StudioFreeImageLayerEditDialogProps) {
  const t = useT();
  const locale = useI18n((state) => (state.lang.startsWith("ko") ? "ko" : "en"));
  const titleId = useId();
  const promptId = useId();
  const rootRef = useRef<HTMLElement>(document.body);
  const dialogRef = useRef<HTMLElement>(null);
  const edit = useStudioFreeImageLayerEdit(model, initialMode);
  const personalImageRoute = useStudioPersonalImageRoute();
  useStudioModalSheet({ activeKey: titleId, dialogRef, rootRef, onDismiss: onClose });

  const { snapshot, entry, mode } = edit;
  const busy = edit.deviceBusy || edit.aiRunning;
  const ready = snapshot.status === "ready" && edit.blocked === null;
  const canDevice = ready && !busy;
  const canAi = canDevice && edit.rightsConfirmed && edit.aiLock === null && (mode !== "expand" || edit.expandPlan?.ok === true);
  // 상태 응답에 하루 장수가 없으면 "0장"으로 보이지 않게 장수 문장을 뺀다.
  const dailyLimit = edit.serverStatus?.userDailyLimit;
  const countSentence = typeof dailyLimit === "number" && dailyLimit > 0
    ? ` ${t("studio.freeImageLayerEdit.notice.count", { count: dailyLimit }, "한 번에 하루 무료 장수({count}장) 중 1장을 써요.")}`
    : "";
  const stale = entry?.status === "ready" && (entry.stale === true || edit.selected?.src !== entry.request.expectedSrc);
  const notice = edit.notice ? noticeCopy(t, edit.notice) : null;
  const blockedCopy = edit.blocked ? STUDIO_FREE_LAYER_EDIT_TARGET_COPY[edit.blocked] : null;
  const failedSnapshot = snapshot.status === "failed" ? STUDIO_FREE_LAYER_EDIT_TARGET_COPY[snapshot.code] : null;
  const modes = [
    { id: "remove", label: t("studio.freeImageLayerEdit.mode.remove", "지우기") },
    { id: "fill", label: t("studio.freeImageLayerEdit.mode.fill", "채우기") },
    { id: "expand", label: t("studio.freeImageLayerEdit.mode.expand", "넓히기") },
    { id: "relight", label: t("studio.aiRelighting.mode", "조명 보정") },
  ] as const;
  const modeHint = mode === "relight"
    ? t("studio.aiRelighting.hint", "AI가 그림 전체의 빛과 명암을 다시 그려요. 선과 세부 묘사가 달라질 수 있어요. 결과를 비교한 뒤 새 레이어로 넣고 원본은 숨겨 보관해요.")
    : mode === "remove"
    ? t("studio.freeImageLayerEdit.mode.removeHint", "칠한 물체를 지우고 주변으로 메워요.")
    : mode === "fill"
      ? t("studio.freeImageLayerEdit.mode.fillHint", "칠한 곳에 적은 내용을 그려 넣어요.")
      : t("studio.freeImageLayerEdit.mode.expandHint", "그림 바깥을 이어 그려 레이어를 키워요.");
  const aiNotice = mode === "relight"
    ? t("studio.aiRelighting.notice", "그림 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 로그인이 필요해요. 결과는 확인 후에만 원고에 넣어요.")
    : mode === "fill"
    ? t("studio.freeImageLayerEdit.notice.fill", "개인 편집 키 없이 무료 이미지 AI로 칠한 영역만 다시 그려요. 로그인이 필요하고, 칠한 영역 주변 그림이 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 한국어 지시는 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 칠하지 않은 부분은 그대로 둬요.")
    : mode === "expand"
      ? t("studio.freeImageLayerEdit.notice.expand", "그림 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 로그인이 필요하고, 원래 그림은 그대로 둔 채 바깥만 이어 그려요.")
      : t("studio.freeImageLayerEdit.notice.remove", "칠한 영역 주변 그림이 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 로그인이 필요하고, 칠하지 않은 부분은 그대로 둬요.");
  const lockLines: Readonly<Record<StudioFreeLayerEditAiLock, string>> = {
    unavailable: t("studio.freeImageLayerEdit.ai.unavailable", "무료 이미지 AI를 지금 쓸 수 없어요. 기기에서 지우기는 쓸 수 있어요."),
    signedOut: t("studio.freeImageLayerEdit.ai.signedOut", "무료 이미지 AI는 로그인하면 쓸 수 있어요. 기기에서 지우기는 로그인 없이 돼요."),
    pendingResult: t("studio.freeImageLayerEdit.ai.pendingResult", "준비된 AI 결과를 먼저 적용하거나 버려 주세요."),
    exhausted: t("studio.freeImageLayerEdit.quota.exhausted", "오늘 무료 장수를 모두 썼어요. 기기에서 지우기는 계속 쓸 수 있어요."),
    coolingDown: t("studio.freeImageLayerEdit.quota.coolingDown", "무료 이미지 AI 요청이 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요. 기기에서 지우기는 계속 쓸 수 있어요."),
    busyElsewhere: t("studio.freeImageLayerEdit.ai.busyElsewhere", "다른 레이어의 AI 작업이 끝나면 쓸 수 있어요."),
  };
  const quotaLine = edit.aiLock
    ? lockLines[edit.aiLock]
    : edit.quota?.userRemaining !== undefined
      ? t("studio.freeImageLayerEdit.quota.remaining", { count: edit.quota.userRemaining }, "오늘 남은 무료 장수 {count}장")
      : null;
  const aiLabel = mode === "relight"
    ? t("studio.aiRelighting.run", "AI 조명 결과 만들기")
    : mode === "fill"
    ? t("studio.freeImageLayerEdit.fill.run", "AI로 채우기")
    : mode === "expand"
      ? t("studio.freeImageLayerEdit.expand.run", "AI로 넓히기")
      : t("studio.freeImageLayerEdit.remove.ai", "AI로 지우기");

  return createPortal(
    <div className={cn("fixed inset-0 flex items-center justify-center bg-scrim/55 p-3", STUDIO_Z_CLASS.modal)}>
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-studio-shortcut-boundary="true"
        data-studio-free-layer-edit-dialog="true"
        className="max-h-[92dvh] w-full max-w-xl space-y-3 overflow-y-auto rounded-2xl border border-line bg-panel p-4 text-fg [word-break:keep-all]"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-base font-bold">{t("studio.freeImageLayerEdit.title", "AI 그림 편집")}</h2>
          <button type="button" onClick={onClose} className={SECONDARY}>{t("studio.freeImageLayerEdit.close", "닫기")}</button>
        </div>

        <div role="group" aria-label={t("studio.freeImageLayerEdit.mode.label", "작업")} className="flex flex-wrap gap-1.5">
          {modes.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={mode === option.id}
              disabled={busy}
              onClick={() => edit.changeMode(option.id)}
              className={cn(BUTTON, mode === option.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className={NOTE}>{modeHint}</p>

        {snapshot.status === "ready" && mode !== "relight" ? (
          <MaskRegionGuideCard
            mode={mode}
            hasPrefilledMask={Boolean(snapshot.prefilledMask)}
            locale={locale}
          />
        ) : null}

        {blockedCopy ? <p role="alert" className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">{t(blockedCopy[0], blockedCopy[1])}</p> : null}
        {snapshot.status === "loading" && !blockedCopy ? (
          <p role="status" aria-live="polite" className={NOTE}>{t("studio.freeImageLayerEdit.launcher.preparing", "그림을 준비하는 중…")}</p>
        ) : null}
        {failedSnapshot && snapshot.status === "failed" ? (
          <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">
            {snapshot.values ? t(failedSnapshot[0], formatValues(snapshot.values), failedSnapshot[1]) : t(failedSnapshot[0], failedSnapshot[1])}
          </p>
        ) : null}

        {snapshot.status === "ready" && mode !== "relight" ? (
          <div className="space-y-1.5" hidden={mode === "expand"}>
            <StudioDirectorMaskEditor
              key={edit.selected?.id ?? "none"}
              source={snapshot.dataUrl}
              onChange={edit.setMask}
              imageAlt={t("studio.freeImageLayerEdit.mask.imageAlt", "고칠 영역을 칠할 그림 레이어")}
              maskLabel={t("studio.freeImageLayerEdit.mask.label", "고칠 영역을 칠하는 마스크")}
              {...(snapshot.prefilledMask ? { initialMaskDataUrl: snapshot.prefilledMask } : {})}
            />
            {snapshot.prefilledMask ? <p className={NOTE} data-testid="free-layer-mask-prefilled">{t("studio.freeImageLayerEdit.mask.prefilled", "캔버스에서 고른 영역을 미리 칠해 두었어요. 붓이나 클릭으로 더하거나 뺄 수 있어요.")}</p> : null}
            {model.selectedImageHasActiveFilters ? <p className={NOTE}>{t("studio.freeImageLayerEdit.mask.filterNote", "미리보기는 필터를 적용하기 전 원본이에요.")}</p> : null}
            <p className={NOTE}>{t("studio.freeImageLayerEdit.mask.resolutionNote", "칠한 영역이 넓을수록 AI 결과가 흐려질 수 있어요(1024×1024로 그린 뒤 늘려요).")}</p>
          </div>
        ) : null}

        {mode === "relight" ? <StudioFreeImageRelightControls settings={edit.relightSettings} onChange={edit.setRelightSettings} disabled={busy} /> : null}

        {mode === "fill" ? (
          <div className="space-y-1">
            <label htmlFor={promptId} className="block text-xs font-semibold text-fg-2">{t("studio.freeImageLayerEdit.fill.prompt", "칠한 곳에 그릴 것")}</label>
            <textarea
              id={promptId}
              rows={2}
              value={edit.prompt}
              disabled={busy}
              onChange={(event) => edit.setPrompt(event.target.value)}
              placeholder={t("studio.freeImageLayerEdit.fill.placeholder", "예: 창밖 노을 하늘과 구름")}
              className="w-full rounded-lg border border-line bg-card p-2 text-sm text-fg outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
            />
          </div>
        ) : null}
        {mode === "expand" && snapshot.status === "ready" ? (
          <StudioFreeImageLayerExpandControls request={edit.expandRequest} onChange={edit.setExpandRequest} plan={edit.expandPlan} presets={edit.presets} disabled={busy} />
        ) : null}

        {mode === "remove" ? (
          <div className="space-y-1">
            <button type="button" data-testid="free-layer-erase-device" disabled={!canDevice} onClick={() => void edit.eraseOnDevice()} className={cn(PRIMARY, "w-full")}>
              {t("studio.freeImageLayerEdit.remove.device", "기기에서 지우기")}
            </button>
            <p className={NOTE}>{t("studio.freeImageLayerEdit.remove.deviceHint", "주변 무늬로 메워요. 무료·무제한이고 그림이 기기를 떠나지 않아요.")}</p>
          </div>
        ) : null}

        <div className="space-y-1.5 rounded-xl border border-line bg-card/60 p-2.5" data-testid="free-layer-ai-section">
          <p className={NOTE} data-testid="free-layer-ai-notice">{aiNotice}{countSentence}{freeImageDataTermsSuffix(edit.serverStatus)}</p>
          {personalImageRoute ? <p className={NOTE}>{t("studio.freeImageLayerEdit.notice.personalKey", "개인 이미지 키가 있어도 이 도구는 ToonStudio 무료 이미지 AI를 써요.")}</p> : null}
          {quotaLine ? <p className={cn(NOTE, edit.aiLock ? "text-warn" : "")} data-testid="free-layer-quota">{quotaLine}</p> : null}
          <label className="flex min-h-11 items-start gap-2 text-xs text-fg-2">
            <input type="checkbox" checked={edit.rightsConfirmed} onChange={(event) => edit.setRightsConfirmed(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent" />
            <span>{t("studio.freeImageLayerEdit.rights.label", "이 그림을 AI로 고칠 권리가 있어요(내 작품이거나 권리자에게 허락받았어요).")}</span>
          </label>
          {!edit.rightsConfirmed ? <p className={NOTE}>{t("studio.freeImageLayerEdit.rights.required", "AI로 보내기 전에 권리를 확인해 주세요.")}</p> : null}
          <button type="button" data-testid="free-layer-run-ai" disabled={!canAi} onClick={() => void edit.runAi(mode)} className={cn(mode === "remove" ? SECONDARY : PRIMARY, "w-full")}>
            {aiLabel}
          </button>
        </div>

        {mode === "relight" ? <p className={NOTE}>{t("studio.aiRelighting.keepOriginal", "적용하면 원본과 기존 조명 출력은 숨겨 보관하고, 새 레이어를 넣어요. 되돌리기 한 번으로 모두 돌아가요.")}</p> : edit.backupForced ? (
          <p className={NOTE}>{t("studio.freeImageLayerEdit.backup.required", "출처 표시가 필요한 소재라 원본을 함께 남겨요.")}</p>
        ) : (
          <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2">
            <input type="checkbox" checked={edit.keepBackup} onChange={(event) => edit.setKeepBackup(event.target.checked)} className="size-4 accent-accent" />
            <span>{t("studio.freeImageLayerEdit.backup.label", "원본을 숨긴 레이어로 남기기")}</span>
          </label>
        )}

        {edit.deviceBusy || edit.aiRunning ? (
          <div role="status" aria-live="polite" className="space-y-1 rounded-lg border border-accent/30 bg-accent-soft/40 px-3 py-2 text-xs">
            <p>{edit.deviceBusy ? t("studio.freeImageLayerEdit.status.device", "기기에서 메우는 중…") : t("studio.freeImageLayerEdit.status.ai", "무료 AI가 그리는 중… (최대 1분)")}</p>
            <button type="button" onClick={edit.cancel} className={SECONDARY}>{t("studio.freeImageLayerEdit.cancel", "취소")}</button>
            {edit.aiRunning ? <p className={NOTE}>{t("studio.freeImageLayerEdit.cancel.hint", "AI가 이미 그리기 시작했다면 취소해도 오늘 장수가 줄 수 있어요.")}</p> : null}
          </div>
        ) : null}

        {entry?.status === "ready" ? (
          <div role="status" className="space-y-1.5 rounded-lg border border-good/30 bg-good/10 px-3 py-2 text-xs" data-testid="free-layer-pending">
            <p>{t("studio.freeImageLayerEdit.pending.ready", "AI 결과가 준비됐어요.")}</p>
            {stale ? <p>{t("studio.freeImageLayerEdit.pending.stale", "결과를 만든 뒤 그림이 바뀌어 덮어쓰지 않았어요.")}</p> : null}
            {entry.request.mode === "relight" && entry.result ? <div className="grid grid-cols-2 gap-2">
              {snapshot.status === "ready" ? <img src={snapshot.dataUrl} alt={t("studio.aiRelighting.original", "조명 보정 전 원본")} className="max-h-48 w-full rounded-lg border border-line bg-card object-contain" /> : null}
              <img src={entry.result.src} alt={t("studio.aiRelighting.preview", "AI 조명 보정 결과")} className="max-h-48 w-full rounded-lg border border-line bg-card object-contain" />
            </div> : null}
            <div className="flex flex-wrap gap-1.5">
              {!stale && entry.request.mode !== "relight" ? <button type="button" onClick={() => edit.applyEntry(entry)} className={PRIMARY}>{t("studio.freeImageLayerEdit.pending.apply", "이 레이어에 적용")}</button> : null}
              {entry.request.mode === "relight"
                ? <button type="button" disabled={Boolean(stale)} onClick={() => edit.applyAsNewLayer(entry)} className={PRIMARY}>{t("studio.aiRelighting.apply", "조명 결과를 새 레이어로 넣기")}</button>
                : entry.request.mode !== "expand" ? <button type="button" onClick={() => edit.applyAsNewLayer(entry)} className={SECONDARY}>{t("studio.freeImageLayerEdit.pending.newLayer", "새 레이어로 넣기")}</button> : null}
              <button type="button" onClick={() => edit.discard(entry)} className={SECONDARY}>{t("studio.freeImageLayerEdit.pending.discard", "버리기")}</button>
            </div>
          </div>
        ) : null}

        {notice ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role={notice.alert ? "alert" : "status"} className={cn("text-xs", notice.alert ? "text-bad" : "text-good")}>{notice.text}</p>
            {edit.notice?.kind === "applied" && edit.canUndo ? (
              <button type="button" onClick={edit.undo} className={SECONDARY}>{t("studio.freeImageLayerEdit.undo", "되돌리기")}</button>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>,
    document.body,
  );
}

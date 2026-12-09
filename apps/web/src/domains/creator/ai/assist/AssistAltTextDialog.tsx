/**
 * AI 대체 텍스트 도우미 — 컷·페이지 이미지를 올리면 이미지를 볼 수 없는 독자를 위한 한 줄 대체 텍스트·상세 설명·컷별 설명을
 * 만들어 주는 대화상자.
 *
 * 이 화면이 지키는 것
 * - 사용자 결제 키로 이미지를 Anthropic에 직접 보내므로, 실행 전에 처리 경로·전송 내용·**비용 상한**·실패 정책을 보여 준다
 *   (스튜디오 AI 어시스트 허브의 "실행 전 확인"과 같은 어휘). 세션 예산을 넘을 수 있으면 사용자가 확인하기 전에는 보내지 않는다.
 * - 보내는 이미지는 이 브라우저에서 줄여 만든 바이트 그대로 미리보기에 쓴다. 결과의 한 줄 대체 텍스트는 곧바로 미리보기 이미지의
 *   `alt`가 되어, 화면 읽기 도구 사용자가 듣게 될 말을 만드는 사람이 같은 화면에서 확인한다.
 * - 자동 재시도·모델 대체가 없다. 중단은 즉시 요청을 취소하고, 닫으면 진행 중인 요청도 취소한다.
 * - 결과는 자동 저장하지 않는다. 사용자가 복사하거나 장소 초안을 검토해 저장한다.
 */
import "@/shared/ai/assist/ai-assist-i18n";

import { Accessibility, LoaderCircle, RefreshCw, Compass, Square } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState, type ClipboardEvent } from "react";

import { ASSIST_PRESET_IDS, resolveAssistPreset, type AssistPresetId } from "@/shared/ai/assist/assist-effort-presets";
import { resolveAssistRoute } from "@/shared/ai/assist/assist-route";
import { ASSIST_BUTTON, ASSIST_PRIMARY_BUTTON } from "@/shared/ai/assist/assist-ui";
import { AssistPreflight } from "@/shared/ai/assist/AssistPreflight";
import { useAssistBudgetGuard } from "@/shared/ai/assist/use-assist-budget-guard";
import { useAssistRoute } from "@/shared/ai/assist/use-assist-route";
import { AssistCostChip } from "@/shared/ai/assist/AssistCostChip";
import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { StudioComicWorldDraftButton } from "../world/StudioComicWorldDraftButton";

import { estimateAltTextCostCapUsd, type AltTextContext } from "./assist-alt-text";
import { initialAltTextForm, type AltTextForm } from "./assist-alt-text-form";
import { runAltText, type AltTextRunResult } from "./assist-alt-text-run";
import { firstImageFile, pickDroppedFile } from "./assist-image-files";
import { AssistAltTextResult } from "./AssistAltTextResult";
import { AssistAltTextSetup } from "./AssistAltTextSetup";
import { AssistDialogFrame, AssistShortcutHint } from "./AssistDialogFrame";
import { AssistImageInputPane } from "./AssistImageInputPane";
import { AssistTaskStatus } from "./AssistTaskStatus";
import { useArtDirectorImage } from "./use-art-director-image";
import { useAssistTask } from "./use-assist-task";
import { useRevealOnChange } from "./use-reveal-on-change";
import { useRunFocus } from "./use-run-focus";

/** 구간마다 따로 만든 결과와, 사용자가 그 위에 고쳐 쓴 글. */
interface AltTextDraft {
  readonly id: string;
  readonly auth: ReturnType<typeof captureStudioComicAuthScope>;
  readonly referenceImage: string;
  readonly run: AltTextRunResult;
  readonly short: string;
  readonly long: string;
}

const OUTPUT_KEY = {
  brief: "aiAssist.altText.preflightOutputBrief",
  standard: "aiAssist.altText.preflightOutputStandard",
  detailed: "aiAssist.altText.preflightOutputDetailed",
} as const;

export interface AssistAltTextDialogProps {
  readonly onClose: () => void;
}

export function AssistAltTextDialog({ onClose }: AssistAltTextDialogProps) {
  const ownerId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const identity = useMemo(() => ({ ownerId, authGeneration, sessionToken, key: createSecureRandomUuid() }), [ownerId, authGeneration, sessionToken]);
  return <AltTextDialogContent key={identity.key} onClose={onClose} />;
}

function AltTextDialogContent({ onClose }: AssistAltTextDialogProps) {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const route = useAssistRoute();
  const session = useSession();
  // 키 없이 쓰는 ToonStudio AI는 로그인한 사용자에게 열린다. 세션을 확인한 뒤에만 안내를 띄운다.
  const managedLoginRequired = route.managed === true && session.ready && session.status === "unauthenticated";
  const task = useAssistTask();

  const [form, setForm] = useState<AltTextForm>(() => initialAltTextForm(lang));
  const [drafts, setDrafts] = useState<ReadonlyMap<number, AltTextDraft>>(new Map());
  // 실행이 끝날 때마다 하나씩 올라가는 표식. 결과가 나오면 좁은 화면에서도 결과가 보이도록 스크롤한다.
  const [finishedRuns, setFinishedRuns] = useState(0);
  const [lastRunManaged, setLastRunManaged] = useState(false);
  const resultRef = useRevealOnChange<HTMLDivElement>(finishedRuns);
  const hintId = `${useId()}-need-hint`;

  const { reset: resetTask } = task;
  const resetOutcome = useCallback(() => {
    resetTask();
    setDrafts(new Map());
  }, [resetTask]);

  const image = useArtDirectorImage({ onSourceChange: resetOutcome });
  const { rendered, source, segmentIndex } = image;
  const running = task.running;
  const { runRef, stopRef } = useRunFocus(running);
  const connectionModel = route.model;

  const resolved = useMemo(
    () => resolveAssistPreset(form.presetId, connectionModel, { customModel: form.customModel, customDepth: form.customDepth }),
    [connectionModel, form.customDepth, form.customModel, form.presetId],
  );
  // 비용 상한은 실제 요청과 같은 글(언어·장르·메모)로 잰다.
  const costContext = useMemo(
    () => ({ language: form.language, genre: form.genre, notes: form.notes }),
    [form.genre, form.language, form.notes],
  );
  const caps = useMemo(() => {
    const entries = ASSIST_PRESET_IDS.map((id: AssistPresetId) => {
      if (!rendered) return [id, undefined] as const;
      const preset = resolveAssistPreset(id, connectionModel, { customModel: form.customModel, customDepth: form.customDepth });
      return [id, estimateAltTextCostCapUsd(preset.model, rendered.input, form.scope, costContext)] as const;
    });
    return Object.fromEntries(entries) as Record<AssistPresetId, number | null | undefined>;
  }, [connectionModel, costContext, form.customDepth, form.customModel, form.scope, rendered]);
  // 이미지가 아직 없으면 계산할 수 없다(undefined). "단가를 모른다"(null)와 구분해야 입력 전에 가짜 경고가 뜨지 않는다.
  const capUsd = rendered ? caps[form.presetId] ?? null : undefined;
  const guard = useAssistBudgetGuard(capUsd);

  const patchForm = useCallback((patch: Partial<AltTextForm>) => {
    setForm((previous) => ({ ...previous, ...patch }));
  }, []);

  const { load } = image;
  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const file = firstImageFile(event.clipboardData?.files);
    if (!file || running) return;
    event.preventDefault();
    void load(file);
  };

  const outcomeUnknown = task.state.status === "error" && task.state.code === "outcome-unknown";
  const canRun = Boolean(rendered && !image.preparing && !running && !outcomeUnknown && guard.allowed);

  // 이미지를 올리면 올리기 구역이 사라지며 포커스가 body로 떨어진다. 바로 실행할 수 있게 실행 버튼으로 옮긴다.
  const hasImage = Boolean(rendered);
  useEffect(() => {
    if (hasImage && document.activeElement === document.body) runRef.current?.focus({ preventScroll: true });
  }, [hasImage, runRef]);

  const run = async () => {
    if (!canRun || !rendered) return;
    const auth = captureStudioComicAuthScope();
    const assistRoute = resolveAssistRoute();
    setLastRunManaged(assistRoute.managed === true);
    const index = rendered.segment.index;
    const input = rendered.input;
    const context: AltTextContext = { scope: form.scope, language: form.language, depth: resolved.depth, genre: form.genre, notes: form.notes };
    // 동의는 이 요청에 한 번만 쓴다. 보내기 전에 값을 읽어 전송 계층의 예산 판정에 넘기고 동의를 거둔다.
    const budgetOverride = guard.overridden;
    guard.consumeOverride();
    const outcome = await task.start(async (signal) => {
      return runAltText(assistRoute, input, context, { model: resolved.model, signal, budgetOverride });
    });
    if (!outcome || !studioComicAuthScopeIsCurrent(auth)) return;
    setDrafts((previous) => new Map(previous).set(index, { id: createSecureRandomUuid(), auth, referenceImage: `data:${input.mediaType};base64,${input.data}`,
      run: outcome, short: outcome.view.short, long: outcome.view.long }));
    setFinishedRuns((count) => count + 1);
  };

  const close = useCallback(() => {
    resetTask();
    onClose();
  }, [onClose, resetTask]);

  const draft = drafts.get(segmentIndex) ?? null;
  const editDraft = (patch: Partial<Pick<AltTextDraft, "short" | "long">>) => {
    setDrafts((previous) => {
      const current = previous.get(segmentIndex);
      return current ? new Map(previous).set(segmentIndex, { ...current, ...patch }) : previous;
    });
  };

  const sizeKb = rendered ? Math.max(1, Math.round(rendered.bytes / 1024)) : 0;
  const needHint = !rendered
    ? t("aiAssist.altText.needImage")
    : !guard.allowed
      ? t("aiAssist.art.needBudget")
      : null;

  const footer = (
    <div className="flex flex-wrap items-center gap-3">
      {outcomeUnknown ? (
        <p id={hintId} role="alert" className="w-full text-sm text-fg">{t("aiAssist.managed.altTextOutcomeUnknown")}</p>
      ) : null}
      <button ref={runRef} type="button" className={ASSIST_PRIMARY_BUTTON} disabled={!canRun} aria-describedby={needHint || outcomeUnknown ? hintId : undefined} onClick={() => void run()}>
        {running ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : draft ? <RefreshCw size={16} aria-hidden /> : <Compass size={16} aria-hidden />}
        {route.managed
          ? (draft && !running ? t("aiAssist.managed.altTextRerun") : t("aiAssist.managed.altTextRun"))
          : (draft && !running ? t("aiAssist.altText.rerun") : t("aiAssist.altText.run"))}
      </button>
      {running ? (
        <button ref={stopRef} type="button" className={ASSIST_BUTTON} onClick={task.stop}>
          <Square size={14} aria-hidden />
          {t("aiAssist.common.stop")}
        </button>
      ) : null}
      <AssistCostChip capUsd={capUsd} />
      {!outcomeUnknown ? (
        <span className="ml-auto flex items-center gap-3">
          {needHint ? <span id={hintId} data-claude-need-hint="true" className="text-xs text-fg-3">{needHint}</span> : null}
          <AssistShortcutHint action={t("aiAssist.common.shortcutRun")} />
        </span>
      ) : null}
    </div>
  );

  return (
    <AssistDialogFrame
      activeKey="claude-alt-text"
      rootAttribute="data-claude-alt-text-root"
      icon={Accessibility}
      title={t("aiAssist.altText.title")}
      description={t("aiAssist.altText.description")}
      onClose={close}
      onPaste={onPaste}
      onDropFiles={(files) => { const file = pickDroppedFile(files); if (file && !running) void load(file); }}
      onPrimaryShortcut={() => void run()}
      footer={footer}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="min-w-0 lg:sticky lg:top-0 lg:self-start">
          <AssistImageInputPane
            image={image}
            running={running}
            renderPreview={(current) => (
              <div className="flex justify-center rounded-xl border border-line bg-raised p-2">
                <img
                  src={current.previewUrl}
                  alt={draft?.short.trim() || t("aiAssist.art.previewAlt")}
                  draggable={false}
                  className="block h-auto max-h-[70dvh] w-auto max-w-full rounded-md bg-card"
                />
              </div>
            )}
            belowPreview={draft ? <p className="text-xs text-fg-3">{t("aiAssist.altText.previewNote")}</p> : null}
          />
        </div>

        <div className="min-w-0 space-y-4">
          {managedLoginRequired ? (
            <AiRecoveryNotice code="login_required" message={t("aiAssist.managed.loginHint")} compact />
          ) : null}

          <AssistAltTextSetup form={form} onChange={patchForm} disabled={running} connectionModel={connectionModel} caps={caps} />

          <AssistPreflight
            model={resolved.model}
            capUsd={capUsd}
            guard={guard}
            summary={rendered
              ? t("aiAssist.altText.preflightTransfer", { width: rendered.input.width, height: rendered.input.height, size: sizeKb })
              : t("aiAssist.altText.preflightTransferNone")}
            rows={[
              {
                label: t("aiAssist.preflight.transfer"),
                value: rendered
                  ? t("aiAssist.altText.preflightTransfer", { width: rendered.input.width, height: rendered.input.height, size: sizeKb })
                  : t("aiAssist.altText.preflightTransferNone"),
              },
              { label: t("aiAssist.preflight.time"), value: t("aiAssist.altText.preflightTime") },
              { label: t("aiAssist.preflight.output"), value: t(OUTPUT_KEY[form.scope]) },
              { label: t("aiAssist.preflight.protection"), value: t("aiAssist.altText.preflightProtection") },
            ]}
          />

          <AssistTaskStatus
            running={running}
            elapsedSeconds={task.elapsedSeconds}
            runningText={t("aiAssist.altText.running")}
            message={image.preparing
              ? t("aiAssist.art.preparing")
              : task.state.status === "stopped"
                ? t(lastRunManaged ? "aiAssist.managed.altTextStopped" : "aiAssist.altText.stopped")
                : task.state.status === "idle" && draft
                  ? t("aiAssist.altText.done")
                  : null}
          />
          {task.state.status === "error" && !outcomeUnknown ? (
            <p role="alert" className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">
              {t("aiAssist.altText.error", { message: task.state.message })}
            </p>
          ) : null}

          {draft ? (
            <div ref={resultRef}>
              <AssistAltTextResult
                run={draft.run}
                short={draft.short}
                long={draft.long}
                onShort={(short) => editDraft({ short })}
                onLong={(long) => editDraft({ long })}
              />
              <StudioComicWorldDraftButton disabled={running} authScope={draft.auth}
                source={{ id: draft.id, description: draft.long || draft.short, originalText: [draft.short, draft.long].filter(Boolean).join("\n\n"), referenceImage: draft.referenceImage }} />
            </div>
          ) : rendered && task.state.status === "idle" ? (
            <p className="text-sm text-fg-3">
              {t(source && source.segments.length > 1 ? "aiAssist.altText.notGeneratedSegment" : "aiAssist.altText.notGenerated")}
            </p>
          ) : null}
        </div>
      </div>
    </AssistDialogFrame>
  );
}

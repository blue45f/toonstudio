/**
 * 콘티 카드의 "대본 초안" 칸 — 줄거리를 실제 AI(무료 우선 서버 텍스트 경로)로 대본 줄 초안으로 만든다.
 *
 * - 결과는 미리보기만 한다. 사용자가 "대본 끝에 붙이기"를 누를 때만 onApplyScript로 기존 대본 끝에 붙인다(교체하지 않음).
 * - "붙였어요"는 호스트가 실제로 바꾼 대본(scriptInput)을 다음 렌더링에서 확인한 뒤에만 말한다. 상태 문구는 effect 없이
 *   렌더링 중에 파생한다.
 * - 붙인 직후에는 "붙인 초안 빼기"로 붙이기 전 대본을 그대로 돌려놓는다. 그 사이 대본이 바뀌었으면 빼지 않는다.
 * - 네트워크 클라이언트는 버튼을 누를 때 동적으로 불러온다(콘티 청크에 서버 AI 클라이언트를 싣지 않는다).
 *   장면 코덱도 serial-script-draft가 같은 때에 불러오므로, AI 호출은 코덱이 도착한 뒤에 나간다.
 */
import { Compass, FileText, ListPlus, Square, Undo2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { appendScriptDraft, requestSerialScriptDraft, type SerialScriptDraftCompleter } from "./serial-script-draft";

import type { AiRecoveryCode } from "@/shared/ai/ai-recovery-code";
import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-serial-suite-i18n";

export interface StudioSerialScriptDraftSectionProps {
  readonly scriptInput: string;
  readonly onApplyScript?: (nextScript: string) => void;
  /** 시험 주입용. 없으면 버튼을 누를 때 serial-script-draft-client를 불러와 쓴다. */
  readonly complete?: SerialScriptDraftCompleter;
}

type DraftState =
  | { readonly phase: "idle" | "running" | "stopped" }
  | { readonly phase: "ready"; readonly lines: readonly string[]; readonly provider: string; readonly model: string }
  | { readonly phase: "failed"; readonly code: AiRecoveryCode; readonly error?: string };

interface AppendRecord {
  readonly previous: string;
  readonly expected: string;
  readonly count: number;
  readonly removed: boolean;
}

type AppendStatus = "appended" | "notAppended" | "removed" | "notRemoved" | "changed";

const completeWithClient: SerialScriptDraftCompleter = async (request, signal) =>
  (await import("./serial-script-draft-client")).completeSerialScriptDraft(request, signal);

/** 호스트가 돌려준 지금 대본으로 붙이기·빼기가 실제로 반영됐는지 판정한다. */
function resolveAppendStatus(record: AppendRecord, scriptInput: string): AppendStatus {
  if (record.removed) {
    if (scriptInput === record.previous) return "removed";
    return scriptInput === record.expected ? "notRemoved" : "changed";
  }
  if (scriptInput === record.expected) return "appended";
  return scriptInput === record.previous ? "notAppended" : "changed";
}

const BUTTON = cn("inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50", STUDIO_FOCUS_RING);

export function StudioSerialScriptDraftSection({
  scriptInput,
  onApplyScript,
  complete,
}: StudioSerialScriptDraftSectionProps): ReactElement {
  const t = useT();
  const titleId = useId();
  const plotId = useId();
  const statusId = useId();
  const [plot, setPlot] = useState("");
  const [draft, setDraft] = useState<DraftState>({ phase: "idle" });
  const [appendRecord, setAppendRecord] = useState<AppendRecord | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const plotReady = plot.trim().length > 0;
  const appendStatus = appendRecord ? resolveAppendStatus(appendRecord, scriptInput) : null;
  const draftInScript = appendStatus === "appended" || appendStatus === "notRemoved";
  // 제공자는 서버가 돌려준 원래 id를 그대로 보인다. "user"(내 키 경로)만 사람이 읽는 이름으로 바꾼다.
  const ownKeyLabel = t("studio.serialSuite.draft.ownKey", "내 API 키");
  const providerName = draft.phase === "ready" && draft.provider !== "user" ? draft.provider : ownKeyLabel;

  async function generate() {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setDraft({ phase: "running" });
    setAppendRecord(null);
    const outcome = await requestSerialScriptDraft(plot, { complete: complete ?? completeWithClient, signal: controller.signal });
    // 멈췄거나 새 요청이 시작됐거나 칸이 닫혔으면 늦게 온 결과는 버린다.
    if (controller.signal.aborted || controllerRef.current !== controller) return;
    controllerRef.current = null;
    if (outcome.ok) setDraft({ phase: "ready", lines: outcome.lines, provider: outcome.provider, model: outcome.model });
    else if (outcome.code === "cancelled") setDraft({ phase: "stopped" });
    else setDraft({ phase: "failed", code: outcome.code, ...(outcome.error ? { error: outcome.error } : {}) });
  }

  function stop() {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setDraft({ phase: "stopped" });
  }

  function append() {
    if (draft.phase !== "ready" || !onApplyScript) return;
    const next = appendScriptDraft(scriptInput, draft.lines);
    setAppendRecord({ previous: scriptInput, expected: next, count: draft.lines.length, removed: false });
    onApplyScript(next);
  }

  function removeAppended() {
    if (!appendRecord || !onApplyScript || scriptInput !== appendRecord.expected) return;
    setAppendRecord({ ...appendRecord, removed: true });
    onApplyScript(appendRecord.previous);
  }

  function readyStatus(count: number): string {
    switch (appendStatus) {
      case "appended": return t("studio.serialSuite.draft.appended", { count: appendRecord?.count ?? count }, "대본 끝에 {count}줄을 붙였어요.");
      case "notAppended": return t("studio.serialSuite.draft.notAppended", "대본에 붙이지 못했어요. 대본은 그대로예요. 붙이기 버튼을 다시 눌러 주세요.");
      case "removed": return t("studio.serialSuite.draft.removed", "붙였던 초안을 뺐어요. 대본이 붙이기 전으로 돌아왔어요.");
      case "notRemoved": return t("studio.serialSuite.draft.notRemoved", "초안을 빼지 못했어요. 대본에 초안이 그대로 있어요. 빼기 버튼을 다시 눌러 주세요.");
      case "changed": return t("studio.serialSuite.draft.changed", "붙인 뒤 대본이 바뀌어서 초안 빼기는 쓸 수 없어요. 대본에서 직접 고쳐 주세요.");
      default: return t("studio.serialSuite.draft.ready", { count }, "초안 {count}줄을 만들었어요. 아직 대본에는 넣지 않았어요.");
    }
  }

  function statusText(): string {
    switch (draft.phase) {
      case "running": return t("studio.serialSuite.draft.running", "대본 초안을 만드는 중이에요…");
      case "stopped": return t("studio.serialSuite.draft.stopped", "만들기를 멈췄어요. 대본은 그대로예요.");
      case "failed": return t("studio.serialSuite.draft.failed", "대본 초안을 만들지 못했어요. 대본은 그대로예요. 아래 안내를 확인해 주세요.");
      case "ready": return readyStatus(draft.lines.length);
      default: return plotReady ? "" : t("studio.serialSuite.draft.emptyPlot", "줄거리를 한 줄 이상 적어 주세요.");
    }
  }

  function failureMessage(code: AiRecoveryCode, error: string | undefined): string {
    if (error) return error;
    if (code === "parse_error") return t("studio.serialSuite.draft.parseError", "AI 답을 대본 줄로 읽지 못했어요. 대본은 그대로예요. 다시 시도해 주세요.");
    if (code === "invalid_input") return t("studio.serialSuite.draft.emptyPlot", "줄거리를 한 줄 이상 적어 주세요.");
    return t("studio.serialSuite.draft.networkError", "AI에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
  }

  return (
    <section
      aria-labelledby={titleId}
      data-testid="serial-script-draft-section"
      className="space-y-2 rounded-xl border border-line bg-card px-[12px] py-3 [word-break:keep-all]"
    >
      <h4 id={titleId} className="inline-flex items-center gap-1 text-xs font-bold text-fg">
        <FileText size={12} className="shrink-0 text-accent" aria-hidden="true" />
        {t("studio.serialSuite.draft.title", "줄거리로 대본 초안 만들기 (무료 우선 AI)")}
      </h4>
      <p className="text-xs leading-relaxed text-fg-3">
        {t("studio.serialSuite.draft.privacy", "누르면 줄거리를 AI 서비스로 보내요. 전화번호·이메일·계좌번호처럼 보이는 내용은 가린 뒤 보내요.")}{" "}
        {t("studio.serialSuite.draft.koreanOutput", "초안은 한국어로 만들어요.")}
      </p>
      <label htmlFor={plotId} className="block text-xs font-semibold text-fg-2">
        {t("studio.serialSuite.draft.plotLabel", "줄거리")}
      </label>
      <textarea
        id={plotId}
        data-testid="serial-script-draft-plot"
        rows={3}
        value={plot}
        onChange={(event) => setPlot(event.target.value)}
        placeholder={t("studio.serialSuite.draft.plotPlaceholder", "예: 회귀한 황녀가 북부 대공과 계약 결혼을 하고 제국의 음모를 밝혀요.")}
        className="w-full resize-y rounded border border-line bg-raised px-2.5 py-1.5 text-xs text-fg"
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="serial-script-draft-generate"
          onClick={() => void generate()}
          disabled={draft.phase === "running" || !plotReady}
          aria-describedby={statusId}
          className={cn(BUTTON, "border-accent bg-accent text-on-accent hover:opacity-90")}
        >
          <Compass size={13} aria-hidden="true" />
          {t("studio.serialSuite.draft.generate", "AI로 대본 초안 만들기")}
        </button>
        {draft.phase === "running" ? (
          <button type="button" data-testid="serial-script-draft-stop" onClick={stop} className={cn(BUTTON, "border-line bg-card text-fg-2 hover:bg-raised")}>
            <Square size={12} aria-hidden="true" />
            {t("studio.serialSuite.draft.stop", "만들기 멈추기")}
          </button>
        ) : null}
      </div>
      <p id={statusId} role="status" aria-live="polite" data-testid="serial-script-draft-status" className="min-h-4 text-xs font-semibold text-fg-2">
        {statusText()}
      </p>
      {draft.phase === "failed" ? (
        <AiRecoveryNotice compact code={draft.code} message={failureMessage(draft.code, draft.error)} onRetry={plotReady ? () => void generate() : undefined} />
      ) : null}
      {draft.phase === "ready" ? (
        <div className="space-y-1.5">
          <ol
            aria-label={t("studio.serialSuite.draft.previewLabel", "대본 초안 미리보기")}
            data-testid="serial-script-draft-preview"
            className="max-h-40 space-y-0.5 overflow-y-auto rounded border border-line bg-raised p-2 text-xs text-fg-2"
          >
            {draft.lines.map((line, index) => (
              <li key={`${index}:${line}`} className="[overflow-wrap:anywhere]">{line}</li>
            ))}
          </ol>
          <p data-testid="serial-script-draft-source" className="text-xs text-fg-3">
            {t("studio.serialSuite.draft.source", { provider: providerName, model: draft.model }, "만든 곳: {provider} · {model}")}
          </p>
          {!onApplyScript ? (
            <p className="text-xs text-fg-3">{t("studio.serialSuite.draft.noHost", "이 화면에서는 대본에 붙일 수 없어요. 초안을 직접 복사해서 쓰세요.")}</p>
          ) : draftInScript ? (
            <button type="button" data-testid="serial-script-draft-remove" onClick={removeAppended} className={cn(BUTTON, "border-line bg-card text-fg-2 hover:bg-raised")}>
              <Undo2 size={13} aria-hidden="true" />
              {t("studio.serialSuite.draft.remove", "붙인 초안 빼기")}
            </button>
          ) : (
            <button type="button" data-testid="serial-script-draft-append" onClick={append} className={cn(BUTTON, "border-accent bg-accent-soft text-accent hover:bg-accent/15")}>
              <ListPlus size={13} aria-hidden="true" />
              {t("studio.serialSuite.draft.append", "대본 끝에 붙이기")}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}

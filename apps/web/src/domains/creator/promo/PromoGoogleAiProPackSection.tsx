import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Coins, Copy, Download, ExternalLink, Layers, Music, Terminal } from "lucide-react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  buildGoogleFlowMusicPack, buildGoogleWhiskThreeSlotPack, GOOGLE_FLOW_BUDGET_PRESETS,
  GOOGLE_FLOW_MCP_STDIO_SNIPPET, planGoogleAiProMonthlyFlowBudget, type GoogleFlowBudgetPool,
  type GoogleFlowBudgetPresetId,
} from "./google-flow-ecosystem-packs";
import { downloadPromoBlob } from "./promo-media";
import type { PromoProject } from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

export interface PromoGoogleAiProPackSectionProps {
  readonly project: PromoProject;
  readonly hookArchetype: PromoHookArchetypeId;
  readonly applyAtelierArtDirectionLock: boolean;
  readonly disabled?: boolean;
  readonly onNotice?: (message: string) => void;
}

const ACTION_BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PromoGoogleAiProPackSection({
  project, hookArchetype, applyAtelierArtDirectionLock, disabled = false, onNotice,
}: PromoGoogleAiProPackSectionProps) {
  const bt = useBilingual("PromoGoogleAiProPackSection");
  const [pool, setPool] = useState<GoogleFlowBudgetPool>("free-daily");
  const [presetId, setPresetId] = useState<GoogleFlowBudgetPresetId>("balanced-zero-waste");
  const [copiedPayload, setCopiedPayload] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!copiedPayload && !localNotice) return;
    const timer = globalThis.setTimeout(() => {
      if (!mountedRef.current) return;
      setCopiedPayload(null);
      setLocalNotice("");
    }, 2200);
    return () => globalThis.clearTimeout(timer);
  }, [copiedPayload, localNotice]);

  const budgetPlan = useMemo(
    () => planGoogleAiProMonthlyFlowBudget({ pool, presetId, projectTitle: project.title, aspectRatio: project.ratio }),
    [pool, presetId, project.title, project.ratio],
  );
  const whiskPack = useMemo(
    () => buildGoogleWhiskThreeSlotPack(project, { applyAtelierArtDirectionLock }),
    [project, applyAtelierArtDirectionLock],
  );
  const musicPack = useMemo(
    () => buildGoogleFlowMusicPack(project, { hookArchetype }),
    [project, hookArchetype],
  );

  const emitNotice = (message: string) => {
    if (onNotice) onNotice(message);
    else setLocalNotice(message);
  };

  const handleCopy = async (payload: string, okKo: string, okEn: string) => {
    const ok = await copyText(payload);
    if (!mountedRef.current) return;
    setCopiedPayload(ok ? payload : null);
    emitNotice(ok
      ? bt(okKo, okEn)
      : bt("클립보드에 복사하지 못했어요. 본문을 직접 선택해 복사해 주세요.", "Could not copy to clipboard. Copy the text manually."));
  };

  const handleDownloadWhiskJson = () => {
    downloadPromoBlob(new Blob([whiskPack.exportJson], { type: "application/json;charset=utf-8" }), whiskPack.exportFilename);
    emitNotice(bt(
      `Google Whisk 3슬롯 팩(${whiskPack.exportFilename})을 저장했어요. Subject·Scene·Style 슬롯에 바로 붙여 넣으세요.`,
      `Saved Google Whisk 3-slot pack (${whiskPack.exportFilename}).`,
    ));
  };

  const copiedBatch = copiedPayload !== null && copiedPayload === budgetPlan.gflowBatchScript;
  const copiedWhisk = copiedPayload !== null && copiedPayload === whiskPack.clipboardText;
  const copiedMusic = copiedPayload !== null && copiedPayload === musicPack.clipboardText;
  const copiedMcp = copiedPayload !== null && copiedPayload === GOOGLE_FLOW_MCP_STDIO_SNIPPET;

  return (
    <details className="promo-shot-direction" data-testid="flow-ai-pro-ecosystem-disclosure">
      <summary className="flex min-h-11 items-center gap-2 py-2.5 leading-6 font-semibold [word-break:keep-all]">
        <Layers size={15} className="shrink-0 text-accent" aria-hidden="true" />
        <span>
          {bt(
            "예고편 예산 짜기 · 장면, 표지, 배경 음악",
            "Plan trailer costs for scenes, covers and music",
          )}
        </span>
      </summary>

      <div className="atelier-surface-card ink-frame mt-3 grid gap-4 rounded-xl p-3.5 text-xs">
        <div className="grid gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-accent [word-break:keep-all]">
              <Coins size={14} className="shrink-0" aria-hidden="true" />
              <span>{bt("예상 크레딧 나누기", "Plan your credits")}</span>
            </h3>
            <span className="promo-chip gap-1 tabular-nums" data-testid="flow-budget-summary">
              <span>
                {bt(
                  `예산 ${budgetPlan.totalCredits} · 배분 ${budgetPlan.allocatedCredits} · 미배분 ${budgetPlan.remainingCredits}`,
                  `Budget ${budgetPlan.totalCredits} · Allocated ${budgetPlan.allocatedCredits} · Unallocated ${budgetPlan.remainingCredits}`,
                )}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label={bt("크레딧 풀 선택", "Select credit pool")}>
            {(["free-daily", "pro-monthly", "ultra-monthly"] as const).map((optionPool) => (
              <button
                key={optionPool}
                type="button"
                aria-pressed={pool === optionPool}
                disabled={disabled}
                onClick={() => setPool(optionPool)}
                className={`${ACTION_BTN_CLASS} tabular-nums ${pool === optionPool ? "promo-primary" : ""}`}
              >
                {optionPool === "ultra-monthly"
                  ? bt("Google AI Ultra 월 25,000cr", "AI Ultra 25,000 cr/mo")
                  : optionPool === "pro-monthly"
                    ? bt("Google AI Pro 월 1,000cr", "AI Pro 1,000 cr/mo")
                    : bt("일일 무료 50cr", "Free 50 cr/day")}
              </button>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label={bt("크레딧 배분 프리셋 선택", "Select credit allocation preset")}>
            {GOOGLE_FLOW_BUDGET_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={presetId === preset.id}
                disabled={disabled}
                onClick={() => setPresetId(preset.id)}
                className={`${ACTION_BTN_CLASS} justify-start px-3 text-left [word-break:keep-all] ${presetId === preset.id ? "promo-primary" : ""}`}
              >
                <span>{bt(preset.labelKo, preset.labelEn)}</span>
              </button>
            ))}
          </div>

          <p className="m-0 leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt(budgetPlan.presetSummaryKo, budgetPlan.presetSummaryEn)}{" "}
            {bt(budgetPlan.expiryPolicyNoteKo, budgetPlan.expiryPolicyNoteEn)}
          </p>

          <div
            className="flex h-3 w-full overflow-hidden rounded-full border border-line bg-raised"
            aria-hidden="true"
            data-testid="flow-budget-stack-meter"
          >
            {budgetPlan.items.map((item) =>
              item.sharePct > 0 ? (
                <div
                  key={item.id}
                  style={{ width: `${item.sharePct}%`, backgroundColor: item.colorToken }}
                  className="h-full"
                />
              ) : null,
            )}
          </div>

          <ul className="m-0 grid list-none gap-1.5 p-0 sm:grid-cols-2" data-testid="flow-budget-items">
            {budgetPlan.items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2 tabular-nums"
              >
                <span className="flex min-w-0 items-center gap-1.5 [word-break:keep-all]">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.colorToken }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-fg">{bt(item.labelKo, item.labelEn)}</span>
                </span>
                <span className="shrink-0 text-fg-2">
                  {item.units}
                  {bt(item.unitLabelKo, ` ${item.unitLabelEn}`)} · {item.allocatedCredits}cr ({item.sharePct}%)
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              className={ACTION_BTN_CLASS}
              onClick={() =>
                void handleCopy(
                  budgetPlan.gflowBatchScript,
                  "계획과 명령 예시를 복사했어요. 잔액 조회 외에는 모두 주석으로 넣었어요.",
                  "Copied the plan. Only the balance check is uncommented.",
                )
              }
            >
              {copiedBatch ? <Check size={14} aria-hidden="true" /> : <Terminal size={14} aria-hidden="true" />}
              <span>{copiedBatch ? bt("예산과 명령 예시 복사됨", "Budget examples copied") : bt("예산과 명령 예시 복사", "Copy budget examples")}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-2.5 border-t border-line pt-3.5" data-testid="flow-whisk-pack-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-xs font-bold text-accent [word-break:keep-all]">
              {bt("Google Whisk 3슬롯 팩 (주인공 · 배경 · 화풍)", "Google Whisk 3-slot pack (Subject · Scene · Style)")}
            </h3>
            <span className="text-fg-2 tabular-nums">
              {whiskPack.aspectRatio} · {whiskPack.atelierArtDirectionLocked ? bt("아틀리에 톤 잠금", "Atelier locked") : bt("기본 톤", "Base tone")}
            </span>
          </div>

          <ol className="m-0 grid list-none gap-2 p-0">
            {whiskPack.slots.map((slot) => (
              <li key={slot.kind} className="rounded-lg border border-line bg-card p-2.5 leading-relaxed">
                <strong className="block font-semibold text-fg [word-break:keep-all]">
                  {bt(slot.labelKo, slot.labelEn)}
                </strong>
                <p className="mt-0.5 mb-1 text-fg-2 [word-break:keep-all]">{bt(slot.usageHintKo, slot.usageHintEn)}</p>
                <p className="m-0 font-mono text-[11px] text-fg [overflow-wrap:anywhere]">{slot.prompt}</p>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={bt("Google Whisk 내보내기 동작", "Google Whisk actions")}>
            <button
              type="button"
              disabled={disabled}
              className={ACTION_BTN_CLASS}
              onClick={() =>
                void handleCopy(
                  whiskPack.clipboardText,
                  "Google Whisk 3슬롯 프롬프트를 복사했어요. Subject·Scene·Style에 맞춰 붙여 넣으세요.",
                  "Copied Google Whisk 3-slot prompts.",
                )
              }
            >
              {copiedWhisk ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copiedWhisk ? bt("Whisk 3슬롯 복사됨", "Whisk pack copied") : bt("Whisk 3슬롯 복사", "Copy Whisk 3-slot")}</span>
            </button>

            <button type="button" disabled={disabled} className={ACTION_BTN_CLASS} onClick={handleDownloadWhiskJson}>
              <Download size={14} aria-hidden="true" />
              <span>{bt("Whisk 팩 JSON 저장", "Save Whisk pack JSON")}</span>
            </button>

            <a
              href={whiskPack.whiskUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={disabled || undefined}
              tabIndex={disabled ? -1 : undefined}
              onClick={(event) => {
                if (disabled) event.preventDefault();
              }}
              className={`promo-link-button ${ACTION_BTN_CLASS} ${disabled ? "pointer-events-none opacity-45" : ""}`}
            >
              <span>{bt("Google Whisk 열기", "Open Google Whisk")}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="grid gap-2.5 border-t border-line pt-3.5" data-testid="flow-music-pack-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-accent [word-break:keep-all]">
              <Music size={14} className="shrink-0" aria-hidden="true" />
              <span>{bt("Google Flow Music BGM 팩", "Google Flow Music BGM pack")}</span>
            </h3>
            <span className="promo-chip tabular-nums">
              {musicPack.bpmRange.label} · {musicPack.durationSeconds}s · {musicPack.estimatedCredits}cr/{bt("트랙", "track")}
            </span>
          </div>

          <p className="m-0 text-fg-2 [word-break:keep-all]">
            {bt("권장 편성:", "Instruments:")} {bt(musicPack.instrumentsKo.join(" · "), musicPack.instrumentsEn.join(" · "))}
            {musicPack.hasVoiceoverHeadroom
              ? bt(" · 한국어 내레이션 중역대 여유 공간 반영됨", " · Narration mid-range headroom included")
              : ""}
          </p>

          <div className="grid gap-2 sm:grid-cols-3" data-testid="flow-music-arc-grid">
            {musicPack.arcSegments.map((seg) => (
              <div key={seg.stage} className="rounded-lg border border-line bg-card p-2.5 tabular-nums">
                <div className="flex items-center justify-between gap-1 font-semibold text-fg">
                  <span>{bt(seg.labelKo, seg.labelEn)}</span>
                  <span className="text-[11px] text-fg-2">
                    {seg.startSec.toFixed(1)}–{seg.endSec.toFixed(1)}s
                  </span>
                </div>
                <div className="my-1.5 h-1.5 w-full overflow-hidden rounded-full bg-raised" aria-hidden="true">
                  <div style={{ width: `${seg.energyPct}%`, backgroundColor: "var(--color-accent)" }} className="h-full rounded-full" />
                </div>
                <p className="m-0 text-[11px] leading-snug text-fg-2 [word-break:keep-all]">{bt(seg.cueKo, seg.cueEn)}</p>
              </div>
            ))}
          </div>

          <pre className="m-0 overflow-x-auto rounded-lg border border-line bg-canvas p-2.5 font-mono text-[11px] leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
            <code>{musicPack.musicPrompt}</code>
          </pre>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              className={ACTION_BTN_CLASS}
              onClick={() =>
                void handleCopy(
                  musicPack.clipboardText,
                  "Google Flow Music BGM 프롬프트를 복사했어요. Flow 오디오 생성란에 붙여 넣으세요.",
                  "Copied Google Flow Music BGM prompt.",
                )
              }
            >
              {copiedMusic ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copiedMusic ? bt("BGM 프롬프트 복사됨", "BGM prompt copied") : bt("BGM 프롬프트 복사", "Copy BGM prompt")}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-2.5 border-t border-line pt-3.5" data-testid="flow-mcp-setup-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-accent [word-break:keep-all]">
              <Terminal size={14} className="shrink-0" aria-hidden="true" />
              <span>{bt("gflow 전역 MCP 연결 (stdio)", "Global gflow MCP setup (stdio)")}</span>
            </h3>
            <span className="promo-chip tabular-nums">gflow mcp run</span>
          </div>

          <p className="m-0 leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt(
              'Claude Desktop, Cursor, VS Code, Codex 등 작업 도구의 전역 MCP 설정에 아래 JSON을 넣으면 에이전트가 gflow mcp run으로 잔액 조회와 생성 작업을 연결해요. 조회와 내려받기만 허용하려면 args에 "--no-spend"를 넣고, 자동 등록은 gflow mcp setup을 실행하세요.',
              'Add this JSON to your client global MCP config to run gflow mcp run over stdio. Append "--no-spend" to args to disable credit-spending tools, or run gflow mcp setup.',
            )}
          </p>

          <pre
            className="m-0 overflow-x-auto rounded-lg border border-line bg-canvas p-2.5 font-mono text-[11px] leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]"
            data-testid="flow-mcp-setup-snippet"
          >
            <code>{GOOGLE_FLOW_MCP_STDIO_SNIPPET}</code>
          </pre>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              className={ACTION_BTN_CLASS}
              onClick={() =>
                void handleCopy(
                  GOOGLE_FLOW_MCP_STDIO_SNIPPET,
                  "gflow MCP stdio 설정(JSON)을 복사했어요. 사용 중인 도구의 전역 MCP 설정에 붙여 넣으세요.",
                  "Copied gflow MCP stdio config JSON.",
                )
              }
            >
              {copiedMcp ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copiedMcp ? bt("MCP stdio 설정 복사됨", "MCP stdio config copied") : bt("MCP stdio 설정 복사", "Copy MCP stdio config")}</span>
            </button>
          </div>
        </div>

        {!onNotice && localNotice ? (
          <p className="promo-notice mb-0 [word-break:keep-all]" data-tone="good" role="status">
            {localNotice}
          </p>
        ) : null}
      </div>
    </details>
  );
}

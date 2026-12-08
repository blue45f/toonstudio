/**
 * 쉬운 웹툰 제작실 컷 가독성 사전 점검 접이식 서랍.
 *
 * 기본 제어 예산을 해치지 않도록 `<details>`로 접어 두고, ₩0 로컬 기하 점검 결과·
 * 원클릭 말풍선 위치 자동 다듬기·본인 Gemini 무료 키 연동 심화 비전 점검을 제공한다.
 */

import { ArrowRight, CheckCircle2, ChevronDown, ShieldCheck, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import { useUserAi } from "@/shared/ai/user-ai-store";
import Link from "@/shared/navigation/router-link";

import type { EasyComicCharacter, EasyComicFormatId, EasyComicPanel } from "./easy-comic-catalog";
import {
  auditComicPanelReadability,
  resolveGeminiFreeVisionAvailability,
  runGeminiFreeVisionReadabilityAudit,
  type GeminiVisionReadabilityResult,
} from "./easy-comic-readability-qa";

export interface EasyComicReadabilityDrawerProps {
  readonly panel: EasyComicPanel;
  readonly panelIndex: number;
  readonly characters: readonly EasyComicCharacter[];
  readonly formatId: EasyComicFormatId;
  readonly onUpdateBubble: (patch: Partial<EasyComicPanel["bubble"]>) => void;
  readonly onAutoFixApplied?: (reasonKo: string) => void;
}

interface KeyedVisionState {
  readonly panelKey: string;
  readonly result: GeminiVisionReadabilityResult;
}

export function EasyComicReadabilityDrawer({
  panel,
  panelIndex,
  characters,
  formatId,
  onUpdateBubble,
  onAutoFixApplied,
}: EasyComicReadabilityDrawerProps) {
  const userAi = useUserAi();
  const inRouter = useInRouterContext();
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionState, setVisionState] = useState<KeyedVisionState | null>(null);

  const audit = useMemo(
    () => auditComicPanelReadability(panel, formatId, panelIndex + 1),
    [panel, formatId, panelIndex],
  );
  const geminiAvailability = useMemo(
    () => resolveGeminiFreeVisionAvailability(userAi.configuration),
    [userAi.configuration],
  );

  const panelKey = [
    panel.id,
    formatId,
    panel.shotAngle,
    panel.sfxText,
    panel.bubble.text,
    panel.bubble.style,
    panel.bubble.speakerSlot,
    panel.bubble.offsetX,
    panel.bubble.offsetY,
    panel.cast.map((slot) => `${slot.characterId}:${slot.slot}:${slot.pose}`).join(","),
  ].join("|");

  const activeVisionResult = visionState?.panelKey === panelKey ? visionState.result : null;

  const handleApplyAutoFix = () => {
    onUpdateBubble({
      offsetX: audit.autoFixPatch.offsetX,
      offsetY: audit.autoFixPatch.offsetY,
    });
    onAutoFixApplied?.(audit.autoFixPatch.reasonKo);
  };

  const handleRunGeminiVision = async () => {
    setVisionLoading(true);
    try {
      const result = await runGeminiFreeVisionReadabilityAudit({
        panel,
        characters,
        formatId,
        panelNumber: panelIndex + 1,
        configuration: userAi.configuration,
      });
      setVisionState({ panelKey, result });
    } finally {
      setVisionLoading(false);
    }
  };

  const aiSettingsLinkClass =
    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-accent transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]";

  return (
    <details
      data-testid="easy-comic-readability-drawer"
      className="group/readability rounded-xl border border-line bg-card"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2 [word-break:keep-all]">
          <ShieldCheck size={15} aria-hidden="true" className="shrink-0 text-accent" />
          컷 가독성 사전 점검
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5">
          <span
            data-testid="easy-comic-readability-badge"
            className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums [word-break:keep-all] ${
              audit.passed
                ? "border border-line bg-raised text-fg"
                : "bg-accent text-on-accent"
            }`}
          >
            {audit.passed ? "이슈 0건 · 통과" : `이슈 ${audit.issueCount}건`}
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className="text-fg-2 transition-transform duration-150 group-open/readability:rotate-180 motion-reduce:transition-none"
          />
        </span>
      </summary>

      <div className="space-y-3 border-t border-line p-3">
        {/* 로컬 기하 요약 수치 */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-canvas p-2">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">얼굴 겹침</p>
            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
              {audit.hasFaceCollision
                ? `${audit.totalFaceOverlapAreaPx.toLocaleString("en-US")}px²`
                : "없음"}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">모바일 크기</p>
            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
              {audit.effectiveMobileFontPx.toFixed(1)}px · {audit.lineCount}줄
            </p>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">효과음 충돌</p>
            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
              {audit.hasSfxCollision
                ? `${audit.sfxOverlapAreaPx.toLocaleString("en-US")}px²`
                : "안전"}
            </p>
          </div>
        </div>

        {/* 점검 결과 상세 */}
        {audit.issues.length > 0 ? (
          <ul data-testid="easy-comic-readability-issues" className="space-y-1.5">
            {audit.issues.map((issue) => (
              <li
                key={issue.code}
                className="rounded-lg border border-line bg-canvas px-2.5 py-2 text-xs"
              >
                <strong className="block font-semibold text-fg [word-break:keep-all]">
                  {issue.titleKo}
                </strong>
                <span className="mt-0.5 block leading-5 text-fg-2 [word-break:keep-all]">
                  {issue.detailKo}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p
            data-testid="easy-comic-readability-passed"
            className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs leading-5 text-fg-2 [word-break:keep-all]"
          >
            <CheckCircle2 size={15} aria-hidden="true" className="shrink-0 text-accent" />
            얼굴·효과음 겹침과 모바일 세로 스크롤 가독성 기준을 모두 통과했어요.
          </p>
        )}

        {/* 원클릭 안전 좌표 자동 다듬기 */}
        <div className="space-y-1.5">
          <button
            type="button"
            data-testid="easy-comic-readability-autofix-btn"
            onClick={handleApplyAutoFix}
            disabled={!audit.autoFixPatch.changed}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-accent bg-accent px-3 py-2 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 disabled:cursor-not-allowed disabled:border-line disabled:bg-raised disabled:text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <Wand2 size={15} aria-hidden="true" />
            원클릭 말풍선 위치 자동 다듬기
          </button>
          <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {audit.autoFixPatch.reasonKo}
          </p>
        </div>

        {/* Gemini Free Tier 심화 비전 점검 */}
        <div className="space-y-2 rounded-lg border border-line bg-panel p-2.5">
          <p
            data-testid="easy-comic-readability-ai-notice"
            className="text-xs leading-5 text-fg-2 [word-break:keep-all]"
          >
            {geminiAvailability.noticeKo}
          </p>

          {geminiAvailability.available ? (
            <button
              type="button"
              data-testid="easy-comic-readability-vision-btn"
              disabled={visionLoading}
              onClick={() => void handleRunGeminiVision()}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised disabled:cursor-wait disabled:bg-raised disabled:text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
            >
              {visionLoading
                ? "Gemini 무료 비전 점검 중…"
                : "Gemini 무료 비전 심화 점검 (gemini-2.5-flash)"}
            </button>
          ) : inRouter ? (
            <Link href="/studio/ai-lab" className={aiSettingsLinkClass}>
              AI 설정(/studio/ai-lab) 열기
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : (
            <a href="/studio/ai-lab" className={aiSettingsLinkClass}>
              AI 설정(/studio/ai-lab) 열기
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          )}

          {activeVisionResult ? (
            <div
              data-testid="easy-comic-readability-vision-result"
              className="space-y-1.5 rounded-lg border border-line bg-canvas p-2.5 text-xs"
            >
              <p className="font-semibold text-fg [word-break:keep-all]">
                {activeVisionResult.summaryKo}
              </p>
              {activeVisionResult.suggestionsKo.length > 0 ? (
                <ul className="list-disc space-y-1 pl-4 text-fg-2">
                  {activeVisionResult.suggestionsKo.map((item, idx) => (
                    <li key={`${idx}-${item}`} className="[word-break:keep-all]">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </details>
  );
}

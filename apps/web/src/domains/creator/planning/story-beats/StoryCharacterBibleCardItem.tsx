/**
 * 개별 인물 일관성 바이블 카드 (OKLCH 3색 팔레트 · 4종 표정 락 · 시그니처 소품/실루엣 ·
 * 4대 조명 색채 항등성 감사 및 채색 지정표 `.svg` · 온디바이스 3각도 턴어라운드 & 4표정 모델 시트 PNG 생성·참조 잠금).
 */
import { Contrast, Download, Pipette, SlidersHorizontal, SunMoon } from "lucide-react";
import { useMemo, useState } from "react";
import {
  PLOTR_CHARACTER_PALETTE_PRESETS,
  PLOTR_EXPRESSION_LOCK_META,
  PLOTR_EXPRESSION_LOCK_ORDER,
  type PlotrCharacterBibleProfile,
} from "./story-beat-character-sheet-model";
import {
  auditCharacterCraniofacialProportions,
  buildLockedCraniofacialSilhouetteRule,
  exportCharacterCraniofacialHeadGridSvg,
} from "./story-character-craniofacial-headgrid-svg";
import {
  auditCharacterEyeCatchlight,
  exportCharacterEyeCatchlightSheetSvg,
  optimizeCharacterEyeCatchlightPalette,
} from "./story-character-gaze-pupil-catchlight-auditor";
import {
  auditCharacterLightingConstancy,
  exportCharacterLightingConstancySheetSvg,
  stabilizePaletteForNightAndSunsetConstancy,
} from "./story-character-lighting-constancy-matrix";
import {
  auditCharacterSilhouetteAndProportion,
  exportCharacterOrthographicSheetSvg,
  optimizeCharacterThumbnailContrastPalette,
} from "./story-character-silhouette-turnaround-svg";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import type { RenderedCharacterTurnaroundSheet } from "./story-character-turnaround-sheet";
import type { PlotrCharacterPalette, PlotrExpressionLockId } from "./story-beat-types";

export interface StoryCharacterBibleCardItemProps {
  readonly profile: PlotrCharacterBibleProfile;
  readonly index: number;
  readonly lockedReferenceUrl?: string;
  readonly onSelectPalette: (assetId: string, palette: PlotrCharacterPalette) => void;
  readonly onSelectExpression: (assetId: string, expressionLock: PlotrExpressionLockId) => void;
  readonly onChangeProp: (assetId: string, signatureProp: string) => void;
  readonly onChangeSilhouette: (assetId: string, silhouetteRule: string) => void;
  readonly onLockTurnaroundSheet: (assetId: string) => RenderedCharacterTurnaroundSheet | null;
  readonly onExtractPaletteFromImage?: (assetId: string) => void;
}

function MiniPortraitSvg({ profile }: { readonly profile: PlotrCharacterBibleProfile }) {
  const expr = PLOTR_EXPRESSION_LOCK_META[profile.expressionLock];
  const skin = "oklch(0.91 0.03 68)";
  const ink = "oklch(0.2 0.03 255)";
  const mouthY = 47;
  const mouthCtrlY = mouthY + expr.mouthCurve * 0.7;

  return (
    <svg
      role="img"
      aria-label={`${profile.name} 캐릭터 바이블 아바타: ${expr.labelKo} 표정`}
      viewBox="0 0 72 72"
      className="size-16 shrink-0 rounded-xl border border-line bg-panel"
    >
      <rect x={0} y={0} width={72} height={72} fill="var(--plotr-svg-avatar-tint, var(--color-panel))" />
      <path d="M 10 72 C 14 55, 24 50, 36 50 C 48 50, 58 55, 62 72 Z" fill={profile.palette.outfitOklch} />
      <circle cx={36} cy={31} r={20} fill={profile.palette.hairOklch} />
      <ellipse cx={36} cy={34} rx={14} ry={16} fill={skin} stroke={ink} strokeWidth={1} />
      <path d="M 20 31 C 22 14, 50 14, 52 31 C 45 25, 39 28, 36 25 C 31 28, 26 25, 20 31 Z" fill={profile.palette.hairOklch} />
      <line x1={27} y1={30 - expr.browTilt * 0.2} x2={33} y2={30 + expr.browTilt * 0.25} stroke={ink} strokeWidth={1.5} strokeLinecap="round" />
      <line x1={39} y1={30 + expr.browTilt * 0.25} x2={45} y2={30 - expr.browTilt * 0.2} stroke={ink} strokeWidth={1.5} strokeLinecap="round" />
      <ellipse cx={30} cy={35} rx={2.5} ry={2.7 * expr.eyeScaleY} fill={profile.palette.eyeOklch} />
      <ellipse cx={42} cy={35} rx={2.5} ry={2.7 * expr.eyeScaleY} fill={profile.palette.eyeOklch} />
      <path d={`M 32 ${mouthY} Q 36 ${mouthCtrlY} 40 ${mouthY}`} fill="none" stroke={ink} strokeWidth={1.4} strokeLinecap="round" />
    </svg>
  );
}

export function StoryCharacterBibleCardItem({
  profile,
  index,
  lockedReferenceUrl,
  onSelectPalette,
  onSelectExpression,
  onChangeProp,
  onChangeSilhouette,
  onLockTurnaroundSheet,
  onExtractPaletteFromImage,
}: StoryCharacterBibleCardItemProps) {
  const [turnaroundSheet, setTurnaroundSheet] = useState<RenderedCharacterTurnaroundSheet | null>(null);
  const silhouetteSpec = useMemo(
    () => auditCharacterSilhouetteAndProportion(profile),
    [profile],
  );
  const lightingConstancy = useMemo(
    () => auditCharacterLightingConstancy(profile.palette),
    [profile.palette],
  );
  const craniofacialAudit = useMemo(
    () => auditCharacterCraniofacialProportions(profile),
    [profile],
  );
  const eyeCatchlight = useMemo(
    () => auditCharacterEyeCatchlight(profile.palette),
    [profile.palette],
  );
  const isClean = profile.consistencyScore === 100;
  const activePreviewUrl = turnaroundSheet?.dataUrl ?? null;

  return (
    <article
      data-testid={`plotr-character-bible-card-${profile.assetId}`}
      style={{
        ["--plotr-index" as string]: index,
        ["--char-hair" as string]: profile.palette.hairOklch,
        ["--char-outfit" as string]: profile.palette.outfitOklch,
      }}
      className="plotr-bible-card plotr-stagger-card space-y-2.5 rounded-xl p-3 [word-break:keep-all]"
    >
      <div className="flex items-start gap-3">
        <MiniPortraitSvg profile={profile} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h4 className="text-sm font-bold text-fg">{profile.name}</h4>
            <span
              className={`rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                isClean ? "border-good/45 bg-good/10 text-good" : "border-warn/45 bg-warn/10 text-warn"
              }`}
            >
              {isClean ? "일관성 통과" : `누락 ${profile.missingReferenceCutIds.length}컷`}
            </span>
          </div>
          <p className="text-xs text-fg-2 tabular-nums">
            등장 컷: {profile.appearanceCutLabels.length > 0 ? profile.appearanceCutLabels.join(" · ") : "미배정"}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
            {(
              [
                ["머리색", profile.palette.hairOklch],
                ["눈색", profile.palette.eyeOklch],
                ["의상색", profile.palette.outfitOklch],
              ] as const
            ).map(([label, color]) => (
              <span key={label} className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="size-3 rounded-full border border-line" style={{ backgroundColor: color }} />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div role="group" aria-label={`${profile.name} 대표 3색 팔레트 선택`} className="flex flex-wrap gap-1">
        {PLOTR_CHARACTER_PALETTE_PRESETS.slice(0, 4).map((preset, pIdx) => {
          const active =
            profile.palette.hairOklch === preset.hairOklch &&
            profile.palette.outfitOklch === preset.outfitOklch;
          return (
            <button
              key={preset.presetLabelKo}
              type="button"
              aria-pressed={active}
              data-testid={`plotr-char-palette-${profile.assetId}-${pIdx}`}
              onClick={() => onSelectPalette(profile.assetId, preset)}
              className={`plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                active ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
              }`}
            >
              <span className="inline-flex items-center -space-x-1" aria-hidden="true">
                <span className="size-2.5 rounded-full border border-card" style={{ backgroundColor: preset.hairOklch }} />
                <span className="size-2.5 rounded-full border border-card" style={{ backgroundColor: preset.eyeOklch }} />
                <span className="size-2.5 rounded-full border border-card" style={{ backgroundColor: preset.outfitOklch }} />
              </span>
              <span>{preset.presetLabelKo.split(" · ")[0]}</span>
            </button>
          );
        })}
      </div>

      <div role="group" aria-label={`${profile.name} 표정 락 선택`} className="grid grid-cols-4 gap-1">
        {PLOTR_EXPRESSION_LOCK_ORDER.map((exprId) => {
          const meta = PLOTR_EXPRESSION_LOCK_META[exprId];
          const active = profile.expressionLock === exprId;
          return (
            <button
              key={exprId}
              type="button"
              aria-pressed={active}
              data-testid={`plotr-char-expr-${profile.assetId}-${exprId}`}
              onClick={() => onSelectExpression(profile.assetId, exprId)}
              className={`plotr-btn-tactile inline-flex min-h-11 items-center justify-center rounded-lg border px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                active ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
              }`}
            >
              {meta.labelKo}
            </button>
          );
        })}
      </div>

      <div className="grid gap-1.5 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-fg-3">
          시그니처 소품
          <input
            type="text"
            value={profile.signatureProp}
            data-testid={`plotr-char-prop-${profile.assetId}`}
            onChange={(e) => onChangeProp(profile.assetId, e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-normal text-fg"
          />
        </label>
        <label className="block text-xs font-semibold text-fg-3">
          실루엣 고정 규칙
          <input
            type="text"
            value={profile.silhouetteRule}
            data-testid={`plotr-char-silhouette-${profile.assetId}`}
            onChange={(e) => onChangeSilhouette(profile.assetId, e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-normal text-fg"
          />
        </label>
      </div>

      <p
        data-testid={`plotr-char-silhouette-audit-${profile.assetId}`}
        className={`text-xs tabular-nums ${silhouetteSpec.thumbnailSilhouetteReadable && lightingConstancy.constancyPassed ? "text-fg-2" : "font-semibold text-warn"}`}
      >
        {silhouetteSpec.summaryKo} ·{" "}
        <span data-testid={`plotr-char-lighting-constancy-${profile.assetId}`}>
          {lightingConstancy.summaryKo}
        </span>{" "}
        ·{" "}
        <span data-testid={`plotr-char-craniofacial-badge-${profile.assetId}`}>
          {craniofacialAudit.summaryKo}
        </span>{" "}
        ·{" "}
        <span data-testid={`plotr-char-catchlight-badge-${profile.assetId}`}>
          {eyeCatchlight.summaryKo}
        </span>
      </p>

      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-line pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid={`plotr-char-turnaround-btn-${profile.assetId}`}
            onClick={() => {
              const sheet = onLockTurnaroundSheet(profile.assetId);
              if (sheet) setTurnaroundSheet(sheet);
            }}
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft px-3 text-xs font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>3각도 턴어라운드·4표정 시트 생성 &amp; 참조 잠금</span>
          </button>
          {!silhouetteSpec.thumbnailSilhouetteReadable ? (
            <button
              type="button"
              data-testid={`plotr-char-contrast-fix-btn-${profile.assetId}`}
              onClick={() =>
                onSelectPalette(
                  profile.assetId,
                  optimizeCharacterThumbnailContrastPalette(profile.palette),
                )
              }
              className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-warn/50 bg-warn/10 px-2.5 text-xs font-semibold text-warn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Contrast className="size-3.5" aria-hidden="true" />
              <span>원거리 명도비 보정</span>
            </button>
          ) : null}
          {!lightingConstancy.constancyPassed ? (
            <button
              type="button"
              data-testid={`plotr-char-constancy-fix-btn-${profile.assetId}`}
              onClick={() =>
                onSelectPalette(
                  profile.assetId,
                  stabilizePaletteForNightAndSunsetConstancy(profile.palette),
                )
              }
              className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-warn/50 bg-warn/10 px-2.5 text-xs font-semibold text-warn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <SunMoon className="size-3.5" aria-hidden="true" />
              <span>야간 암부 분리 보정</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid={`plotr-char-lighting-sheet-svg-btn-${profile.assetId}`}
            onClick={() => {
              const safeName = (profile.name.trim() || profile.assetId).replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
              triggerStoryTextDownload(
                `${safeName}-lighting-constancy.svg`,
                exportCharacterLightingConstancySheetSvg(profile),
                "image/svg+xml;charset=utf-8",
              );
            }}
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <SunMoon className="size-3.5 text-accent" aria-hidden="true" />
            <span>4조명 채색표(.svg)</span>
          </button>
          {!craniofacialAudit.hasExplicitHeadRule ? (
            <button
              type="button"
              data-testid={`plotr-char-lock-craniofacial-btn-${profile.assetId}`}
              onClick={() =>
                onChangeSilhouette(
                  profile.assetId,
                  buildLockedCraniofacialSilhouetteRule(profile),
                )
              }
              className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft px-2.5 text-xs font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span>안면 비례 잠금</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid={`plotr-char-head-grid-svg-btn-${profile.assetId}`}
            onClick={() => {
              const safeName = (profile.name.trim() || profile.assetId).replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
              triggerStoryTextDownload(
                `${safeName}-craniofacial-head-grid.svg`,
                exportCharacterCraniofacialHeadGridSvg(profile),
                "image/svg+xml;charset=utf-8",
              );
            }}
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>두상 십자선(.svg)</span>
          </button>
          {!eyeCatchlight.isCatchlightVivid ? (
            <button
              type="button"
              data-testid={`plotr-char-catchlight-fix-btn-${profile.assetId}`}
              onClick={() =>
                onSelectPalette(
                  profile.assetId,
                  optimizeCharacterEyeCatchlightPalette(profile.palette),
                )
              }
              className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-warn/50 bg-warn/10 px-2.5 text-xs font-semibold text-warn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Contrast className="size-3.5" aria-hidden="true" />
              <span>홍채·안광 분리 보정</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid={`plotr-char-catchlight-svg-btn-${profile.assetId}`}
            onClick={() => {
              const safeName = (profile.name.trim() || profile.assetId).replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
              triggerStoryTextDownload(
                `${safeName}-eye-catchlight.catchlight.svg`,
                exportCharacterEyeCatchlightSheetSvg(profile),
                "image/svg+xml;charset=utf-8",
              );
            }}
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>안광 캐치라이트(.svg)</span>
          </button>
          <button
            type="button"
            data-testid={`plotr-char-orthographic-svg-btn-${profile.assetId}`}
            onClick={() => {
              const safeName = (profile.name.trim() || profile.assetId).replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
              triggerStoryTextDownload(
                `${safeName}-orthographic-sheet.svg`,
                exportCharacterOrthographicSheetSvg(profile),
                "image/svg+xml;charset=utf-8",
              );
            }}
            className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>벡터 설정화(.svg)</span>
          </button>
          {onExtractPaletteFromImage ? (
            <button
              type="button"
              data-testid={`plotr-char-extract-png-palette-${profile.assetId}`}
              disabled={!lockedReferenceUrl}
              title={!lockedReferenceUrl ? "먼저 참조 이미지나 턴어라운드 시트를 연결해 주세요" : undefined}
              onClick={() => onExtractPaletteFromImage(profile.assetId)}
              className="plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
            >
              <Pipette className="size-3.5 text-accent" aria-hidden="true" />
              <span>참조 PNG 3색 추출</span>
            </button>
          ) : null}
        </div>
        {lockedReferenceUrl ? (
          <span className="text-xs font-semibold text-good">참조 시트 연결됨</span>
        ) : null}
      </div>

      {activePreviewUrl ? (
        <figure
          data-testid={`plotr-char-turnaround-preview-${profile.assetId}`}
          className="space-y-1.5 rounded-lg border border-line bg-panel p-2"
        >
          <img
            src={activePreviewUrl}
            alt={`${profile.name} 3각도 턴어라운드 및 4표정 매트릭스 시트`}
            className="w-full rounded border border-line object-contain"
          />
          <figcaption className="flex items-center justify-between text-xs text-fg-2 tabular-nums">
            <span>정면 · 3/4 반측면 · 후면 + 4표정 매트릭스 (360×216px)</span>
            <a
              href={activePreviewUrl}
              download={`${profile.name}-turnaround-sheet.png`}
              className="inline-flex min-h-11 items-center gap-1 px-2 font-semibold text-accent hover:underline"
            >
              <Download className="size-3" aria-hidden="true" />
              <span>시트 PNG 저장</span>
            </a>
          </figcaption>
        </figure>
      ) : null}
    </article>
  );
}

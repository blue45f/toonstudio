import {
  CUT_CLOTH_FOLD_LABELS,
  CUT_CLOTH_FOLD_STYLES,
  CUT_WIND_PRESET_IDS,
  CUT_WIND_PRESET_LABELS,
  type CutClothFoldStyle,
  type CutWindPresetId,
} from "./cut-cloth-hair-wind-engine";
import {
  CUT_EXPRESSION_IDS,
  CUT_EXPRESSION_PRESETS,
  type CutExpressionId,
} from "./cut-facial-expression-engine";
import {
  CUT_HAND_PROP_POSE_IDS,
  CUT_HAND_PROP_POSE_LABELS,
  type CutHandPropPoseId,
} from "./cut-hand-prop-gaze-engine";
import {
  CUT_WARDROBE_TEMPLATE_IDS,
  CUT_WARDROBE_TEMPLATE_LABELS,
  type CutWardrobeTemplateId,
} from "./cut-turnaround-wardrobe-engine";

import type { useStudioCutCharacterActions } from "./useStudioCutCharacterActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const SELECT = "min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

export function StudioCutProductionCharacterTab({
  pipe,
  character,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly character: ReturnType<typeof useStudioCutCharacterActions>;
}) {
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">1. 눈·코·입 표정 자동 제안 · 6컷 표정 시트</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {character.expressionProposals.map((item) => (
            <button
              key={item.expressionId}
              type="button"
              disabled={pipe.locked}
              onClick={() => character.applyExpressionOverlay(item.expressionId)}
              className="flex min-h-11 flex-col items-start gap-0.5 rounded-xl border border-line bg-panel p-2.5 text-left transition-[border-color,background-color] duration-150 hover:bg-raised motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            >
              <span className="text-xs font-bold text-fg tabular-nums">{item.labelKo} ({Math.round(item.confidence * 100)}%)</span>
              <span className="text-xs text-fg-2 [word-break:keep-all]">{item.reasonKo}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <select
            aria-label="표정 프리셋 선택"
            value={character.selectedExpression}
            onChange={(e) => {
              const next = CUT_EXPRESSION_IDS.find((id: CutExpressionId) => id === e.target.value);
              if (next) character.setSelectedExpression(next);
            }}
            className={SELECT}
          >
            {CUT_EXPRESSION_IDS.map((id) => (
              <option key={id} value={id}>{CUT_EXPRESSION_PRESETS[id].labelKo}</option>
            ))}
          </select>
          <button type="button" disabled={pipe.locked} className={BTN_PRIMARY} onClick={() => character.applyExpressionOverlay()}>
            표정 레이어 삽입
          </button>
          <button type="button" className={BTN} onClick={character.downloadExpressionSheetAndVrm}>
            6컷 표정 시트·VRM 파일
          </button>
        </div>
        {character.sheetPreviewUrl ? (
          <img src={character.sheetPreviewUrl} alt="6컷 표정 시트 미리보기" className="mx-auto max-h-40 max-w-full rounded-lg border border-line bg-[#FAF8F3] object-contain p-1" />
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">2. 손·소품 포즈 파츠 · 시선 · 바람·옷 주름</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>손·소품 포즈</span>
              <select
                value={character.handPose}
                onChange={(e) => {
                  const next = CUT_HAND_PROP_POSE_IDS.find((id: CutHandPropPoseId) => id === e.target.value);
                  if (next) character.setHandPose(next);
                }}
                className={SELECT}
              >
                {CUT_HAND_PROP_POSE_IDS.map((id) => (
                  <option key={id} value={id}>{CUT_HAND_PROP_POSE_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={character.handMode === "rough-sketch"} className={`${BTN} text-xs ${character.handMode === "rough-sketch" ? "border-accent bg-accent/10" : ""}`} onClick={() => character.setHandMode("rough-sketch")}>청색 밑그림</button>
              <button type="button" aria-pressed={character.handMode === "lineart"} className={`${BTN} text-xs ${character.handMode === "lineart" ? "border-accent bg-accent/10" : ""}`} onClick={() => character.setHandMode("lineart")}>선화 파츠</button>
              <button type="button" disabled={pipe.locked} className={BTN} onClick={character.insertHandPropPart}>손 파츠 삽입</button>
            </div>
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>바람 방향</span>
                <select
                  value={character.windPreset}
                  onChange={(e) => {
                    const next = CUT_WIND_PRESET_IDS.find((id: CutWindPresetId) => id === e.target.value);
                    if (next) character.setWindPreset(next);
                  }}
                  className={SELECT}
                >
                  {CUT_WIND_PRESET_IDS.map((id) => (
                    <option key={id} value={id}>{CUT_WIND_PRESET_LABELS[id]}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>옷 주름</span>
                <select
                  value={character.foldStyle}
                  onChange={(e) => {
                    const next = CUT_CLOTH_FOLD_STYLES.find((id: CutClothFoldStyle) => id === e.target.value);
                    if (next) character.setFoldStyle(next);
                  }}
                  className={SELECT}
                >
                  {CUT_CLOTH_FOLD_STYLES.map((id) => (
                    <option key={id} value={id}>{CUT_CLOTH_FOLD_LABELS[id]}</option>
                  ))}
                </select>
              </label>
            </div>
            <button type="button" disabled={pipe.locked} className={BTN} onClick={character.insertClothHairWind}>바람·주름 레이어 삽입</button>
          </div>
        </div>
        <details className="rounded-lg border border-line bg-panel p-2.5 text-xs">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent">
            <span className="min-w-0">시선 각도 · 바람 강도 · 좌우 반전</span>
            <span className="shrink-0 tabular-nums text-fg-2">{character.eyeContactPlan.angleDeg.toFixed(0)}°</span>
          </summary>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-fg-2 tabular-nums">
              <span>화자 위치 {Math.round(character.speakerXRatio * 100)}%</span>
              <input type="range" min={0.1} max={0.9} step={0.02} value={character.speakerXRatio} className="min-h-11 w-full accent-accent" onChange={(e) => character.setSpeakerXRatio(Number(e.target.value))} />
            </label>
            <label className="space-y-1 text-fg-2 tabular-nums">
              <span>시선 대상 {Math.round(character.targetXRatio * 100)}%</span>
              <input type="range" min={0.1} max={0.9} step={0.02} value={character.targetXRatio} className="min-h-11 w-full accent-accent" onChange={(e) => character.setTargetXRatio(Number(e.target.value))} />
            </label>
            <label className="space-y-1 text-fg-2 tabular-nums">
              <span>바람 강도 {Math.round(character.windStrength * 100)}%</span>
              <input type="range" min={0.2} max={1.4} step={0.05} value={character.windStrength} className="min-h-11 w-full accent-accent" onChange={(e) => character.setWindStrength(Number(e.target.value))} />
            </label>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-fg-2">{character.eyeContactPlan.summaryKo}</span>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-fg">
              <input type="checkbox" checked={character.mirrorHand} onChange={(e) => character.setMirrorHand(e.target.checked)} className="size-4 accent-accent" />
              손 좌우 반전
            </label>
          </div>
        </details>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">3. 4면 턴어라운드 · 복장 점검</h3>
          <span className="rounded-md border border-line bg-panel px-2 py-1 text-xs font-semibold tabular-nums">
            {character.wardrobeAudit ? `복장 일치 ${character.wardrobeAudit.score}점` : "DNA 잠금 대기"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="복장 템플릿 선택"
            value={character.wardrobeTemplate}
            onChange={(e) => {
              const next = CUT_WARDROBE_TEMPLATE_IDS.find((id: CutWardrobeTemplateId) => id === e.target.value);
              if (next) character.setWardrobeTemplate(next);
            }}
            className={`${SELECT} sm:w-56`}
          >
            {CUT_WARDROBE_TEMPLATE_IDS.map((id) => (
              <option key={id} value={id}>{CUT_WARDROBE_TEMPLATE_LABELS[id]}</option>
            ))}
          </select>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={character.insertTurnaroundSheet}>4면 턴어라운드 시트 삽입</button>
        </div>
        <p className="text-xs text-fg-2">
          {character.wardrobeAudit ? character.wardrobeAudit.summaryKo : "역자산화 탭에서 화풍 DNA를 잠그면 복장 색상·선 굵기 일관성을 점검해요."}
        </p>
        {character.wardrobeAudit && character.wardrobeAudit.missingItemsKo.length > 0 ? (
          <p className="text-xs text-fg-2">누락·불일치: {character.wardrobeAudit.missingItemsKo.join(", ")}</p>
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">4. 음성·립싱크 타임라인 · 회차 연속성 검수</h3>
          <span className="rounded-md border border-line bg-panel px-2 py-1 text-xs font-semibold tabular-nums">
            연속성 {character.continuityReport.continuityScore}점 · {character.lipsyncTimeline.totalDurationSec.toFixed(1)}초
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {character.speechSynthSupported ? (
            <button type="button" className={BTN} aria-pressed={character.speaking} onClick={character.playCutVoicePreview}>
              {character.speaking ? "미리듣기 중지" : "컷 대사 미리듣기"}
            </button>
          ) : null}
          <button type="button" className={BTN} onClick={character.downloadLipsyncTimeline}>립싱크 타임라인 내려받기</button>
        </div>
        {character.continuityReport.issues.length === 0 ? (
          <p className="rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg">발견된 연속성 충돌이 없어요.</p>
        ) : (
          <ul className="space-y-2">
            {character.continuityReport.issues.map((issue) => (
              <li key={issue.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2.5 text-xs">
                <span className="min-w-0 flex-1 text-fg">
                  <strong className={issue.severity === "critical" ? "text-bad" : "text-fg"}>{issue.severity === "critical" ? "[필수] " : "[권장] "}</strong>
                  {issue.messageKo}
                </span>
                <button type="button" disabled={pipe.locked} className={BTN} onClick={() => character.fixContinuityIssue(issue)}>{issue.fixActionLabelKo}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

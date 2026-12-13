import { ChevronDown, Redo2, Undo2 } from "lucide-react";
import { useId, useState, type ReactElement } from "react";
import type { StudioMannequinBodyPresetId } from "./studio-mannequin-model";
import type { StudioMannequinFigureId } from "./studio-mannequin-scene";
import {
  GIZMO_MODE_OPTIONS,
  HAND_GRIP_QUICK_PRESETS,
  QUICK_BODY_PRESETS,
  QUICK_BODY_REGION_OPTIONS,
  QUICK_CAMERA_LENS_PRESETS,
  QUICK_EXPRESSION_PRESETS,
  requestFreeGeminiSceneStaging,
  type AiSceneStagingRecommendation,
  type AnatomicalPinState,
  type GizmoManipulationMode,
  type HandGripQuickPresetId,
  type QuickBodyRegionId,
  type QuickCameraLensPresetId,
  type QuickExpressionPresetId,
} from "./studio-3d-tactile-pose-controls";

export interface Studio3dPoseQuickGizmoBarProps {
  readonly isKo: boolean;
  readonly gizmoMode: GizmoManipulationMode;
  readonly onChangeGizmoMode: (mode: GizmoManipulationMode) => void;
  readonly pins: AnatomicalPinState;
  readonly onTogglePin: (key: keyof AnatomicalPinState) => void;
  readonly onToggleFeetPin: () => void;
  readonly activeRegion: QuickBodyRegionId | null;
  readonly activeFigure?: StudioMannequinFigureId;
  readonly onSelectBodyRegion: (region: QuickBodyRegionId) => void;
  readonly onMirrorPose: () => void;
  readonly onCopySideMirrored: (direction: "left-to-right" | "right-to-left") => void;
  readonly activeHandGrip: HandGripQuickPresetId | null;
  readonly multiHandSync: boolean;
  readonly onToggleMultiHandSync: () => void;
  readonly onApplyHandGrip: (gripId: HandGripQuickPresetId) => void;
  readonly activeCameraLens: QuickCameraLensPresetId;
  readonly onApplyCameraLens: (lensId: QuickCameraLensPresetId) => void;
  readonly activeExpression: QuickExpressionPresetId;
  readonly onApplyExpression: (expressionId: QuickExpressionPresetId) => void;
  readonly activeBodyPreset: StudioMannequinBodyPresetId;
  readonly onApplyBodyPreset: (presetId: StudioMannequinBodyPresetId) => void;
  readonly onApplyAiRecommendation: (rec: AiSceneStagingRecommendation) => void;
  readonly history?: {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly step: (direction: "undo" | "redo") => void;
  };
  readonly compact?: boolean;
}

const PIN_ITEMS: ReadonlyArray<{ readonly key: keyof AnatomicalPinState; readonly ko: string; readonly en: string }> = [
  { key: "leftFoot", ko: "왼발 핀", en: "L Foot Pin" },
  { key: "rightFoot", ko: "오른발 핀", en: "R Foot Pin" },
  { key: "pelvis", ko: "골반 핀", en: "Pelvis Pin" },
  { key: "leftHand", ko: "왼손 핀", en: "L Hand Pin" },
  { key: "rightHand", ko: "오른손 핀", en: "R Hand Pin" },
];

export function Studio3dPoseQuickGizmoBar(props: Studio3dPoseQuickGizmoBarProps): ReactElement {
  const { isKo } = props;
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const [sceneLine, setSceneLine] = useState("");
  const [pendingAi, setPendingAi] = useState(false);
  const [recommendation, setRecommendation] = useState<AiSceneStagingRecommendation | null>(null);
  const controlsId = useId();
  const [expanded, setExpanded] = useState(false);
  const collapsed = props.compact && !expanded;
  const [pinsDrawerOpen, setPinsDrawerOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const partnerSelected = props.activeFigure === "partner";
  const feetPinned = props.pins.leftFoot && props.pins.rightFoot;
  const chipClass = (active: boolean) => active
    ? "min-h-11 min-w-11 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors [word-break:keep-all]"
    : "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg [word-break:keep-all]";

  const handleRecommend = async () => {
    setPendingAi(true);
    try {
      const rec = await requestFreeGeminiSceneStaging(sceneLine);
      setRecommendation(rec);
    } finally {
      setPendingAi(false);
    }
  };

  return (
    <section
      data-testid="studio-3d-pose-quick-gizmo-bar"
      aria-label={pick("직관 3D 포즈 조작 바", "Tactile 3D pose controls")}
      className={props.compact
        ? "flex flex-col gap-2 rounded-xl border border-line bg-panel/95 p-2.5 shadow-[var(--atelier-elevation-dock)]"
        : "flex flex-col gap-2 rounded-[var(--atelier-radius-outer,14px)] border border-line-strong bg-panel/95 p-2.5 shadow-[var(--atelier-elevation-dock)]"}
    >
      <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={pick("핵심 포즈 조작", "Core pose controls")}>
        {GIZMO_MODE_OPTIONS.map((mode) => (
          <button
            key={mode.id}
            type="button"
            data-testid={`quick-gizmo-mode-${mode.id}`}
            aria-pressed={props.gizmoMode === mode.id}
            onClick={() => props.onChangeGizmoMode(mode.id)}
            className={chipClass(props.gizmoMode === mode.id)}
          >
            {pick(mode.labelKo, mode.labelEn)}
          </button>
        ))}

        {props.compact ? (
          <button
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent lg:hidden"
            aria-label={pick("추가 포즈 도구", "More pose tools")}
            aria-expanded={expanded}
            aria-controls={`${controlsId}-actions ${controlsId}-presets`}
            onClick={() => setExpanded((open) => !open)}
          >
            {pick("도구", "Tools")}
            <ChevronDown size={14} aria-hidden className={expanded ? "rotate-180" : undefined} />
          </button>
        ) : null}
        <div id={`${controlsId}-actions`} className={collapsed ? "hidden lg:contents" : "contents"}>
          <button
            type="button"
            data-testid="quick-pin-feet-btn"
            disabled={partnerSelected}
            aria-pressed={feetPinned}
            onClick={props.onToggleFeetPin}
            className={chipClass(feetPinned) + " disabled:opacity-50"}
          >
            {pick("양발 바닥 핀", "Pin Feet")}
          </button>

          <button
            type="button"
            data-testid="quick-mirror-lr-btn"
            onClick={props.onMirrorPose}
            className={chipClass(false)}
          >
            {pick("좌우 대칭", "Mirror L↔R")}
          </button>

          <button
            type="button"
            data-testid="quick-mirror-copy-lr-btn"
            onClick={() => props.onCopySideMirrored("left-to-right")}
            className={chipClass(false)}
          >
            {pick("반전 복사 (L→R)", "Copy L→R")}
          </button>

          <select
            data-testid="quick-body-region-select"
            aria-label={pick("부위 빠른 선택", "Quick body region")}
            value={props.activeRegion ?? ""}
            onChange={(e) => props.onSelectBodyRegion(e.target.value as QuickBodyRegionId)}
            className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <option value="" disabled>{pick("부위 선택", "Select region")}</option>
            {QUICK_BODY_REGION_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>{pick(r.labelKo, r.labelEn)}</option>
            ))}
          </select>

          <select
            data-testid="quick-camera-lens-select"
            aria-label={pick("카메라 렌즈 프리셋", "Camera lens preset")}
            value={props.activeCameraLens}
            onChange={(e) => props.onApplyCameraLens(e.target.value as QuickCameraLensPresetId)}
            className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium tabular-nums text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {QUICK_CAMERA_LENS_PRESETS.map((l) => (
              <option key={l.id} value={l.id}>{pick(l.labelKo, l.labelEn)}</option>
            ))}
          </select>
        </div>
      </div>

      <div id={`${controlsId}-presets`} className={collapsed ? "hidden gap-2 md:grid-cols-2 lg:grid" : "grid gap-2 md:grid-cols-2"}>
        <details open={pinsDrawerOpen} className="min-w-0 self-start rounded-lg border border-line bg-card/70 px-2.5 py-1.5 md:open:col-span-2">
          <summary
            onClick={(e) => {
              e.preventDefault();
              setPinsDrawerOpen((v) => !v);
            }}
            className="min-h-11 flex cursor-pointer items-center text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]"
          >
            {pick("핀 고정 · 부위 · 손 파지 · 체형/표정 프리셋", "Pins · Regions · Hand Grips · Body & Expression")}
          </summary>
          {pinsDrawerOpen ? (
            <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2">
              <div className="flex flex-wrap gap-1">
                {PIN_ITEMS.map((item) => (
                  <button key={item.key} type="button" disabled={partnerSelected} data-testid={`quick-pin-${item.key}`} aria-pressed={props.pins[item.key]} onClick={() => props.onTogglePin(item.key)} className={chipClass(props.pins[item.key]) + " disabled:opacity-50"}>
                    {pick(item.ko, item.en)}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="quick-mirror-copy-rl-btn"
                  title={pick("오른쪽 팔·다리 자세를 왼쪽으로 좌우 대칭 복사해요", "Mirror right arm/leg pose to the left")}
                  onClick={() => props.onCopySideMirrored("right-to-left")}
                  className={chipClass(false)}
                >
                  {pick("반전 복사 (R→L)", "Copy R→L")}
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {QUICK_BODY_REGION_OPTIONS.map((r) => (
                  <button key={r.id} type="button" data-testid={`quick-region-btn-${r.id}`} aria-pressed={props.activeRegion === r.id} onClick={() => props.onSelectBodyRegion(r.id)} className={chipClass(props.activeRegion === r.id)}>
                    {pick(r.labelKo, r.labelEn)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label={pick("양손 모양", "Hand grips")}>
                {props.activeFigure ? (
                  <div className="flex w-full flex-wrap items-center justify-between gap-1">
                    <span className="text-xs font-medium text-fg">
                      {props.multiHandSync ? pick("두 인형의 양손", "Both figures’ hands")
                        : partnerSelected ? pick("상대의 양손", "Partner’s hands") : pick("주인공의 양손", "Lead’s hands")}
                    </span>
                    <button
                      type="button"
                      data-testid="quick-multi-hand-sync-btn"
                      aria-pressed={props.multiHandSync}
                      onClick={props.onToggleMultiHandSync}
                      className={chipClass(props.multiHandSync)}
                    >
                      {pick("두 인형에 함께 적용", "Apply to both figures")}
                    </button>
                  </div>
                ) : null}
                {props.history && (
                  <div className="flex shrink-0 gap-1" role="group" aria-label={pick("선택한 인형의 포즈 기록", "Selected figure history")}>
                    {(["undo", "redo"] as const).map(direction => {
                      const undo = direction === "undo";
                      const Icon = undo ? Undo2 : Redo2;
                      const label = undo ? pick("포즈 되돌리기", "Undo pose") : pick("포즈 다시 실행", "Redo pose");
                      return (
                        <button key={direction} type="button" aria-label={label} title={label}
                          data-testid={`quick-pose-${direction}`}
                          disabled={!(undo ? props.history?.canUndo : props.history?.canRedo)}
                          onClick={() => props.history?.step(direction)}
                          className={chipClass(false) + " inline-flex items-center justify-center disabled:opacity-50"}>
                          <Icon size={16} aria-hidden />
                        </button>
                      );
                    })}
                  </div>
                )}
                {HAND_GRIP_QUICK_PRESETS.map((g) => (
                  <button key={g.id} type="button" data-testid={`quick-hand-grip-${g.id}`} aria-pressed={props.activeHandGrip === g.id} onClick={() => props.onApplyHandGrip(g.id)} className={chipClass(props.activeHandGrip === g.id)}>
                    {pick(g.labelKo, g.labelEn)}
                  </button>
                ))}
              </div>
              {partnerSelected ? (
                <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                  {pick("핀 고정과 체형·표정은 주인공을 선택해 조절하세요.", "Select the lead to adjust pins, body and expression.")}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {QUICK_EXPRESSION_PRESETS.map((ex) => (
                    <button key={ex.id} type="button" data-testid={`quick-expr-${ex.id}`} aria-pressed={props.activeExpression === ex.id} onClick={() => props.onApplyExpression(ex.id)} className={chipClass(props.activeExpression === ex.id)}>
                      {pick(ex.labelKo, ex.labelEn)}
                    </button>
                  ))}
                  {QUICK_BODY_PRESETS.map((body) => (
                    <button key={body.id} type="button" data-testid={`quick-body-${body.id}`} aria-pressed={props.activeBodyPreset === body.id} onClick={() => props.onApplyBodyPreset(body.id)} className={chipClass(props.activeBodyPreset === body.id)}>
                      {pick(body.labelKo, body.labelEn)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </details>

        <details open={aiDrawerOpen} className="min-w-0 self-start rounded-lg border border-line bg-card/70 px-2.5 py-1.5 md:open:col-span-2">
          <summary
            onClick={(e) => {
              e.preventDefault();
              setAiDrawerOpen((v) => !v);
            }}
            className="min-h-11 flex cursor-pointer items-center text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]"
          >
            {pick("렌즈 프리셋 · AI 대사/장면 연출 도우미", "Camera Lenses · AI Scene Staging Helper")}
          </summary>
          {aiDrawerOpen ? (
            <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2">
              <div className="flex flex-wrap gap-1">
                {QUICK_CAMERA_LENS_PRESETS.map((lens) => (
                  <button key={lens.id} type="button" data-testid={`quick-lens-btn-${lens.id}`} aria-pressed={props.activeCameraLens === lens.id} onClick={() => props.onApplyCameraLens(lens.id)} className={chipClass(props.activeCameraLens === lens.id)}>
                    {pick(lens.labelKo, lens.labelEn)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  data-testid="quick-ai-scene-input"
                  value={sceneLine}
                  onChange={(e) => setSceneLine(e.target.value)}
                  placeholder={pick("대사 또는 장면 한 줄 입력(예: 빗속에서 검을 뽑다)", "Describe a line or scene (e.g. drawing sword in rain)")}
                  className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                />
                <button type="button" data-testid="quick-ai-recommend-btn" disabled={pendingAi} onClick={() => void handleRecommend()} className={chipClass(false)}>
                  {pendingAi ? pick("분석 중...", "Analyzing...") : pick("AI 연출 추천", "Suggest Staging")}
                </button>
              </div>
              {recommendation ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2 text-xs text-fg-2">
                  <span className="[word-break:keep-all]">{pick(recommendation.summaryKo, recommendation.summaryEn)}</span>
                  <button type="button" data-testid="quick-ai-apply-btn" onClick={() => props.onApplyAiRecommendation(recommendation)} className={chipClass(true)}>
                    {pick("포즈·표정·카메라·조명 일괄 적용", "Apply Staging")}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </details>
      </div>
    </section>
  );
}

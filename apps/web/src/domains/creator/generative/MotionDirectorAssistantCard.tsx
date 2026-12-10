import { Camera, ShieldCheck, Wand2 } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  CINEMATIC_CAMERA_MOVES,
  compileMotionDirectorPlan,
  SELECTIVE_MOTION_REGIONS,
  type CinematicCameraMoveId,
  type SelectiveMotionRegionId,
} from "./motion-director-planner";
import type { MotionOperation } from "./motion-production-contract";

export interface MotionDirectorAssistantCardProps {
  readonly operation: MotionOperation;
  readonly hasStartAndEndKeyframes: boolean;
  readonly busy: boolean;
  readonly onApplyCompiledPrompt: (compiledPrompt: string) => void;
}

const FIELD_CLS =
  "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BTN_CLS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

/**
 * 20종 명시적 카메라 무빙 · 부분 모션 브러시 고정 · 4계층 모션 지시문 빌더.
 * - 자동 제출하지 않으며 사용자가 클릭할 때만 `MotionProductionPanel` 입력란에 반영한다.
 */
export function MotionDirectorAssistantCard({
  operation,
  hasStartAndEndKeyframes,
  busy,
  onApplyCompiledPrompt,
}: MotionDirectorAssistantCardProps) {
  const bt = useBilingual("MotionDirectorAssistantCard");
  const uid = useId();
  const [subjectIdentityKo, setSubjectIdentityKo] = useState("흑발 단발에 네이비 코트를 입은 주인공");
  const [singleCoreActionKo, setSingleCoreActionKo] = useState("바람 속에서 천천히 고개를 들어 정면을 바라본다");
  const [sceneAtmosphereKo, setSceneAtmosphereKo] = useState("비 내리는 자정 옥상, 푸른 달빛 림라이트");
  const [cameraMoveId, setCameraMoveId] = useState<CinematicCameraMoveId>("slow-push-in");
  const [motionIntensity, setMotionIntensity] = useState<number>(45);
  const [activeRegions, setActiveRegions] = useState<readonly SelectiveMotionRegionId[]>([
    "hair-and-cape-wind",
    "eyes-and-lip-dialogue",
  ]);
  const [lockFaceAndCostume, setLockFaceAndCostume] = useState(true);
  const [lockBackgroundPerspective, setLockBackgroundPerspective] = useState(true);

  const plan = useMemo(
    () =>
      compileMotionDirectorPlan({
        operation,
        subjectIdentityKo,
        singleCoreActionKo,
        sceneAtmosphereKo,
        cameraMoveId,
        motionIntensity,
        activeMotionRegions: activeRegions,
        lockFaceAndCostume,
        lockBackgroundPerspective,
        hasStartAndEndKeyframes,
      }),
    [
      activeRegions,
      cameraMoveId,
      hasStartAndEndKeyframes,
      lockBackgroundPerspective,
      lockFaceAndCostume,
      motionIntensity,
      operation,
      sceneAtmosphereKo,
      singleCoreActionKo,
      subjectIdentityKo,
    ],
  );

  const toggleRegion = (regionId: SelectiveMotionRegionId) => {
    setActiveRegions((prev) =>
      prev.includes(regionId)
        ? prev.filter((item) => item !== regionId)
        : [...prev, regionId],
    );
  };

  return (
    <details
      className="rounded-2xl border border-line bg-card p-3 [word-break:keep-all]"
      data-testid="motion-director-assistant-card"
    >
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 py-1.5 text-sm font-semibold text-fg">
        <span className="inline-flex items-center gap-2">
          <Camera size={16} aria-hidden="true" />
          {bt(
            "4계층 모션 디렉터 · 20종 카메라 무빙 · 부분 모션 홀드",
            "4-Layer Motion Director · 20 Camera Controls · Selective Motion Hold",
          )}
        </span>
        <span className="text-xs font-normal text-fg-2 tabular-nums" data-testid="motion-stability-score">
          {bt(`일관성 안정도 ${plan.stabilityScore}점`, `Stability ${plan.stabilityScore}`)}
        </span>
      </summary>

      <div className="mt-3 space-y-3 border-t border-line pt-3 text-xs">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="block space-y-1" htmlFor={`${uid}-camera`}>
            <span className="font-semibold text-fg">{bt("명시적 카메라 무빙 (20종)", "Explicit camera motion (20)")}</span>
            <select
              id={`${uid}-camera`}
              disabled={busy}
              className={FIELD_CLS}
              value={cameraMoveId}
              onChange={(event) => setCameraMoveId(event.target.value as CinematicCameraMoveId)}
            >
              {CINEMATIC_CAMERA_MOVES.map((cam) => (
                <option key={cam.id} value={cam.id}>
                  {cam.labelKo}
                </option>
              ))}
            </select>
          </label>

          <div className="block space-y-1">
            <label htmlFor={`${uid}-intensity`} className="flex justify-between font-semibold text-fg">
              <span>모션 강도 · {bt("강도 조절", "Motion intensity")}</span>
              <span className="tabular-nums">{motionIntensity}%</span>
            </label>
            <input
              id={`${uid}-intensity`}
              type="range"
              min={10}
              max={100}
              step={5}
              value={motionIntensity}
              disabled={busy}
              aria-label={bt("모션 강도", "Motion intensity")}
              className="min-h-11 w-full accent-accent"
              onChange={(event) => setMotionIntensity(Number(event.target.value))}
            />
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="block space-y-1">
            <label htmlFor={`${uid}-subject`} className="block font-semibold text-fg">
              1층 · {bt("피사체 외형", "Subject")}
            </label>
            <input
              id={`${uid}-subject`}
              type="text"
              aria-label={bt("모션 피사체 외형", "Motion subject")}
              disabled={busy}
              value={subjectIdentityKo}
              maxLength={160}
              className={FIELD_CLS}
              onChange={(event) => setSubjectIdentityKo(event.target.value)}
            />
          </div>
          <div className="block space-y-1">
            <label htmlFor={`${uid}-action`} className="block font-semibold text-fg">
              2층 · {bt("단일 핵심 동작", "Core action")}
            </label>
            <input
              id={`${uid}-action`}
              type="text"
              aria-label={bt("단일 핵심 동작", "Single core action")}
              disabled={busy}
              value={singleCoreActionKo}
              maxLength={200}
              className={FIELD_CLS}
              onChange={(event) => setSingleCoreActionKo(event.target.value)}
            />
          </div>
          <div className="block space-y-1">
            <label htmlFor={`${uid}-scene`} className="block font-semibold text-fg">
              3층 · {bt("공간·조명", "Scene & light")}
            </label>
            <input
              id={`${uid}-scene`}
              type="text"
              aria-label={bt("모션 공간과 조명", "Motion scene and lighting")}
              disabled={busy}
              value={sceneAtmosphereKo}
              maxLength={160}
              className={FIELD_CLS}
              onChange={(event) => setSceneAtmosphereKo(event.target.value)}
            />
          </div>
        </div>

        <fieldset className="space-y-1.5 rounded-xl border border-line bg-panel p-2.5">
          <legend className="px-1 font-semibold text-fg">
            {bt("부분 모션 브러시 영역 (선택 영역만 움직이고 나머지 고정)", "Selective motion brush regions")}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {SELECTIVE_MOTION_REGIONS.map((region) => {
              const active = activeRegions.includes(region.id);
              return (
                <button
                  key={region.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  onClick={() => toggleRegion(region.id)}
                  className={`${BTN_CLS} ${active ? "border-accent bg-accent/10" : ""}`}
                >
                  {region.labelKo}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3">
            <input
              type="checkbox"
              checked={lockFaceAndCostume}
              disabled={busy}
              onChange={(event) => setLockFaceAndCostume(event.target.checked)}
            />
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{bt("인물 얼굴·비례·복장 드리프트 잠금", "Lock character face & proportions")}</span>
          </label>
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3">
            <input
              type="checkbox"
              checked={lockBackgroundPerspective}
              disabled={busy}
              onChange={(event) => setLockBackgroundPerspective(event.target.checked)}
            />
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{bt("배경 투시·선화 뭉개짐 방지 잠금", "Hold background linework stable")}</span>
          </label>
        </div>

        {plan.warningsKo.length > 0 ? (
          <ul className="space-y-1 rounded-xl border border-line bg-panel p-2.5 text-fg-2">
            {plan.warningsKo.map((warn) => (
              <li key={warn}>{warn}</li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-fg-2">{plan.summaryKo}</span>
          <button
            type="button"
            data-testid="apply-motion-director-prompt-btn"
            disabled={busy}
            className={BTN_CLS}
            onClick={() => onApplyCompiledPrompt(plan.compiledPrompt)}
          >
            <Wand2 size={14} aria-hidden="true" />
            {bt("장면·움직임 입력란에 채우기 (자동 실행 안 함)", "Fill scene prompt (does not auto-submit)")}
          </button>
        </div>
      </div>
    </details>
  );
}

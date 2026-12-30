import { Box, House, Minus, Plus, RotateCcw, RotateCw, Undo2, UserRound } from "lucide-react";
import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { Studio3dDeviceProfile } from "../import-safety/studio-3d-upload-limit-policy";
import { StudioModelOrientationPreview, type StudioModelPreviewSource } from "./StudioModelOrientationPreview";
import type { StudioModelSizeHint } from "./studio-model-size-hint";
import {
  MAX_MODEL_HEIGHT_CM, type ModelTurnDegrees, modelHeightFloorCm, rotateModelQuarterTurn,
} from "./studio-model-placement-values";

const HEIGHT_CM = { prop: 80, character: 170, set: 300 } as const;
export type GeneratedModelRole = keyof typeof HEIGHT_CM;
export interface GeneratedModelPlacement {
  readonly classification: GeneratedModelRole;
  readonly heightMeters: number;
  readonly keepRigPose?: true;
  readonly yawOffsetDegrees?: ModelTurnDegrees;
}

/** 모델의 위아래 경계를 실제 높이에 맞추고 무대 바닥에 놓을 기준을 선택한다. */
export function StudioAi3dModelPlacement({ disabled, onPlace, label, initialRole = "prop", localSource }: {
  readonly localSource?: {
    readonly file: StudioModelPreviewSource;
    readonly profile: Studio3dDeviceProfile;
    readonly hint?: StudioModelSizeHint | undefined;
  };
  readonly initialRole?: GeneratedModelRole;
  readonly disabled: boolean;
  readonly onPlace: (placement: GeneratedModelPlacement) => void;
  readonly label: string;
}) {
  const t = useBilingual("StudioAi3dModelPlacement");
  const [role, setRole] = useState<GeneratedModelRole>(initialRole);
  const [keepRigPose, setKeepRigPose] = useState(false);
  const [turn, setTurn] = useState<ModelTurnDegrees>(0);
  const sizeHint = localSource?.hint;
  const fileHeight = sizeHint ? Math.round(sizeHint.heightMeters * 1000) / 10 : 0;
  const minCm = modelHeightFloorCm(role);
  const canUseFileHeight = !sizeHint?.heightApproximate && fileHeight >= minCm && fileHeight <= MAX_MODEL_HEIGHT_CM;
  const [heights, setHeights] = useState<Partial<Record<GeneratedModelRole, string>>>({});
  const height = heights[role] ?? String(role === "prop" && canUseFileHeight ? fileHeight : HEIGHT_CM[role]);
  const setHeight = (value: string) => setHeights(prev => ({ ...prev, [role]: value }));
  const cm = Number(height);
  const valid = Math.round(cm * 10) / 10 === cm && cm >= minCm && cm <= MAX_MODEL_HEIGHT_CM;
  const sideways = Math.abs(turn) === 90;
  const widthMeters = sideways ? sizeHint?.depthMeters : sizeHint?.widthMeters;
  const depthMeters = sideways ? sizeHint?.widthMeters : sizeHint?.depthMeters;
  const projected = (meters: number | undefined) =>
    sizeHint && sizeHint.heightMeters > 0 && meters !== undefined ? Math.round(meters / sizeHint.heightMeters * cm * 10) / 10 : 0;
  const heightInput = useId();
  const errorId = useId();
  const choices: readonly [GeneratedModelRole, string, typeof Box][] = [
    ["character", t("인물", "Character"), UserRound], ["prop", t("소품", "Prop"), Box], ["set", t("배경", "Set"), House],
  ];

  const nudge = (step: number) => setHeight(String(Math.round((cm + step) * 10) / 10));
  const rotate = "inline-flex min-h-11 min-w-11 flex-wrap items-center justify-center gap-1 rounded-lg border border-line bg-card px-1 text-xs font-semibold text-fg hover:border-accent disabled:bg-panel";
  const stepper = "grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg hover:border-accent disabled:opacity-50";
  return <fieldset disabled={disabled} className="grid min-w-0 gap-2 [word-break:keep-all]">
    <legend className="mb-1 text-sm font-semibold text-fg">{t("무대에 놓을 크기", "Size on stage")}</legend>
    <div className="grid grid-cols-3 gap-1">
      {choices.map(([key, name, Icon]) => <button key={key} type="button" aria-pressed={role === key}
        className="inline-flex min-h-11 min-w-11 flex-wrap items-center justify-center gap-1 rounded-lg border border-line bg-card px-1 text-xs font-semibold text-fg aria-pressed:border-accent aria-pressed:bg-accent/10 aria-pressed:text-accent aria-pressed:ring-1 aria-pressed:ring-accent"
        onClick={() => setRole(key)}><Icon size={15} aria-hidden />{name}</button>)}
    </div>
    {localSource && <StudioModelOrientationPreview file={localSource.file} profile={localSource.profile} yawOffsetDegrees={turn} disabled={disabled} />}
    <div role="group" aria-label={t("배치 방향", "Orientation on stage")}
      className="grid min-w-0 grid-cols-[1fr_1.3fr_1fr] items-stretch gap-1">
      <button type="button" className={rotate} aria-label={t("왼쪽으로 90° 돌리기", "Turn left 90°")}
        onClick={() => setTurn(value => rotateModelQuarterTurn(value, -1))}>
        <RotateCcw size={16} aria-hidden />90°
      </button>
      <button type="button" className={rotate} disabled={!turn} aria-label={t("원래 방향으로 되돌리기", "Reset orientation")}
        onClick={() => setTurn(0)}>
        {turn === 0
          ? t("원래 방향", "Original")
          : <><Undo2 size={14} aria-hidden /><span lang="en">{turn}°</span></>}
      </button>
      <button type="button" className={rotate} aria-label={t("오른쪽으로 90° 돌리기", "Turn right 90°")}
        onClick={() => setTurn(value => rotateModelQuarterTurn(value, 1))}>
        90°<RotateCw size={16} aria-hidden />
      </button>
      <span className="sr-only" role="status">{t("배치 방향", "Orientation on stage")} {turn}°</span>
    </div>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-1 text-xs font-medium text-fg">
      <label htmlFor={heightInput}>{t("전체 높이 (cm)", "Total height (cm)")}</label>
      <div className="flex items-center gap-1">
        <button type="button" className={stepper} aria-label={t("높이 1cm 줄이기", "Decrease height by 1 cm")}
          disabled={!valid || cm - 1 < minCm} onClick={() => nudge(-1)}><Minus size={15} aria-hidden /></button>
        <input id={heightInput} className="min-h-11 w-16 min-w-0 appearance-none rounded-lg border border-line bg-card px-1 text-center text-base tabular-nums text-fg [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          value={height} type="number" min={minCm} max={MAX_MODEL_HEIGHT_CM} step={0.1} inputMode="decimal"
          aria-invalid={!valid} aria-describedby={valid ? undefined : errorId} onChange={(event) => setHeight(event.currentTarget.value)} />
        <button type="button" className={stepper} aria-label={t("높이 1cm 늘리기", "Increase height by 1 cm")}
          disabled={!valid || cm + 1 > MAX_MODEL_HEIGHT_CM} onClick={() => nudge(1)}><Plus size={15} aria-hidden /></button>
      </div>
    </div>
    {!valid && <p id={errorId} role="alert" className="text-xs text-bad">
      {t(`${minCm}~1,200cm 사이로 소수점 첫째 자리까지 입력해 주세요.`,
        `Enter ${minCm}–1,200 cm with up to one decimal place.`)}
    </p>}
    {sizeHint?.heightApproximate && <p className="text-xs leading-relaxed text-fg-2">
      {t("기울어진 모델이라 높이를 정확히 읽기 어려워요. 놓을 높이를 직접 정해 주세요.",
        "This model is tilted. Enter its intended height on stage.")}
    </p>}
    {sizeHint && !sizeHint.heightApproximate && <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-1 rounded-lg bg-panel px-2 py-1 text-xs text-fg">
      {valid && <span className="min-w-0 leading-relaxed tabular-nums" data-model-footprint>
        {t("예상 폭", "Est. width")} {projected(widthMeters)} · {t("깊이", "Depth")} {projected(depthMeters)} cm
      </span>}
      {canUseFileHeight && <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 font-semibold text-fg hover:border-accent"
        onClick={() => setHeight(String(fileHeight))}>
        {t("파일 높이", "File height")} {fileHeight} cm
      </button>}
    </div>}
    {role === "character" && <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg">
      <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={!keepRigPose}
        onChange={event => setKeepRigPose(!event.currentTarget.checked)} />
      {t("T자 자세라면 팔과 손을 자연스럽게 내리기", "Relax arms and hands in a T-pose")}
    </label>}
    <p className="text-xs leading-relaxed text-fg-2">
      {role === "set" ? t("인물이 있으면 그 뒤에 배경을 놓아요.", "Places the set behind the cast.")
        : role === "prop" ? t("인물 옆 빈자리에 소품을 놓아요.", "Places the prop beside the cast.")
        : t("장면의 빈자리에 인물을 세워요.", "Places the character in an open spot.")}{" "}
      {t("상업 이용 권리는 별도 확인이 필요해요.", "Check commercial rights separately.")}
    </p>
    <button type="button" disabled={disabled || !valid}
      onClick={() => onPlace({ classification: role, heightMeters: Math.round(cm * 10) / 1_000,
        ...(turn !== 0 && { yawOffsetDegrees: turn }),
        ...(role === "character" && keepRigPose && { keepRigPose: true as const }) })}
      className="min-h-11 rounded-lg bg-accent px-3 text-sm font-bold text-on-accent disabled:opacity-50">
      {label}
    </button>
  </fieldset>;
}

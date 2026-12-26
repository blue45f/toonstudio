import { Box, House, Minus, Plus, UserRound } from "lucide-react";
import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const HEIGHT_CM = { prop: 80, character: 170, set: 300 } as const;
export type GeneratedModelRole = keyof typeof HEIGHT_CM;
export interface GeneratedModelPlacement {
  readonly classification: GeneratedModelRole;
  readonly heightMeters: number;
  readonly keepRigPose?: true;
}

/** 모델의 위아래 경계를 실제 높이에 맞추고 무대 바닥에 놓을 기준을 선택한다. */
export function StudioAi3dModelPlacement({ disabled, onPlace, label, initialRole = "prop" }: {
  readonly initialRole?: GeneratedModelRole;
  readonly disabled: boolean;
  readonly onPlace: (placement: GeneratedModelPlacement) => void;
  readonly label: string;
}) {
  const t = useBilingual("StudioAi3dModelPlacement");
  const [role, setRole] = useState<GeneratedModelRole>(initialRole);
  const [keepRigPose, setKeepRigPose] = useState(false);
  const [height, setHeight] = useState(String(HEIGHT_CM[initialRole]));
  const cm = Number(height);
  const valid = Number.isInteger(cm) && cm >= 5 && cm <= 1200;
  const heightInput = useId();
  const errorId = useId();
  const choices: readonly [GeneratedModelRole, string, typeof Box][] = [
    ["character", t("인물", "Character"), UserRound], ["prop", t("소품", "Prop"), Box], ["set", t("배경", "Set"), House],
  ];

  const nudge = (step: number) => setHeight(String(cm + step));
  const stepper = "grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg hover:border-accent disabled:opacity-50";
  return <fieldset disabled={disabled} className="grid min-w-0 gap-2 [word-break:keep-all]">
    <legend className="mb-1 text-sm font-semibold text-fg">{t("무대에 놓을 크기", "Size on stage")}</legend>
    <div className="grid grid-cols-3 gap-1">
      {choices.map(([key, name, Icon]) => <button key={key} type="button" aria-pressed={role === key}
        className="inline-flex min-h-11 min-w-11 flex-wrap items-center justify-center gap-1 rounded-lg border border-line bg-card px-1 text-xs font-semibold text-fg aria-pressed:border-accent aria-pressed:bg-accent/10 aria-pressed:text-accent aria-pressed:ring-1 aria-pressed:ring-accent"
        onClick={() => {
          if (key === role) return;
          setRole(key);
          setHeight(String(HEIGHT_CM[key]));
        }}><Icon size={15} aria-hidden />{name}</button>)}
    </div>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-1 text-xs font-medium text-fg">
      <label htmlFor={heightInput}>{t("전체 높이 (cm)", "Total height (cm)")}</label>
      <div className="flex items-center gap-1">
        <button type="button" className={stepper} aria-label={t("높이 1cm 줄이기", "Decrease height by 1 cm")}
          disabled={!valid || cm <= 5} onClick={() => nudge(-1)}><Minus size={15} aria-hidden /></button>
        <input id={heightInput} className="min-h-11 w-16 min-w-0 appearance-none rounded-lg border border-line bg-card px-1 text-center text-base tabular-nums text-fg [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          value={height} type="number" min={5} max={1200} step={1} inputMode="numeric"
          aria-invalid={!valid} aria-describedby={valid ? undefined : errorId} onChange={(event) => setHeight(event.currentTarget.value)} />
        <button type="button" className={stepper} aria-label={t("높이 1cm 늘리기", "Increase height by 1 cm")}
          disabled={!valid || cm >= 1200} onClick={() => nudge(1)}><Plus size={15} aria-hidden /></button>
      </div>
    </div>
    {!valid && <p id={errorId} role="alert" className="text-xs text-bad">{t("5~1,200cm 사이의 정수를 입력해 주세요.", "Enter a whole number between 5 and 1,200 cm.")}</p>}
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
      onClick={() => onPlace({ classification: role, heightMeters: cm / 100,
        ...(role === "character" && keepRigPose && { keepRigPose: true as const }) })}
      className="min-h-11 rounded-lg bg-accent px-3 text-sm font-bold text-on-accent disabled:opacity-50">
      {label}
    </button>
  </fieldset>;
}

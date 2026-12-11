import { useId } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { ILLUSTRATION_NUMERIC_CONTROLS, ILLUSTRATION_OPTION_LABELS } from "./illustration-option-controls";
import {
  ILLUSTRATION_PROMPT_MAX_LENGTH,
  ILLUSTRATION_SEED_MAX,
  ILLUSTRATION_STYLES,
  type IllustrationToolDefinition,
  type IllustrationToolOptions,
} from "./illustration-tool-catalog";

export interface IllustrationToolControlsProps {
  readonly tool: IllustrationToolDefinition;
  readonly options: IllustrationToolOptions;
  readonly disabled: boolean;
  readonly onChange: (options: IllustrationToolOptions) => void;
}

const FIELD_CLASS = `min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg disabled:cursor-not-allowed disabled:opacity-60 ${STUDIO_FOCUS_RING}`;
const BOOLEAN_KEYS = ["preserveColors", "transparentOutput", "separateBackground"] as const;

export function IllustrationToolControls({ tool, options, disabled, onChange }: IllustrationToolControlsProps) {
  const bt = useBilingual("domains.creator.illustration.IllustrationToolControls");
  const prefix = useId();
  const visible = new Set(tool.controls);
  const seedInvalid = options.seed !== null && (!Number.isSafeInteger(options.seed) || options.seed < 0 || options.seed > ILLUSTRATION_SEED_MAX);

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4 [word-break:keep-all]">
      <legend className="sr-only">{bt("작화 도구 설정", "Drawing tool settings")}</legend>
      {visible.has("prompt") ? (
        <div className="min-w-0 space-y-1.5">
          <label htmlFor={`${prefix}-prompt`} className="block text-sm font-medium text-fg">
            {bt("그림 설명", "Drawing instructions")}
            {tool.promptRequired ? <span className="ml-1">{bt("(필수)", "(required)")}</span> : null}
          </label>
          <textarea
            id={`${prefix}-prompt`}
            value={options.prompt}
            maxLength={ILLUSTRATION_PROMPT_MAX_LENGTH}
            required={tool.promptRequired}
            rows={4}
            disabled={disabled}
            aria-describedby={`${prefix}-prompt-hint`}
            onChange={(event) => onChange({ ...options, prompt: event.currentTarget.value })}
            placeholder={bt("원하는 모습과 바꿀 부분을 적어 주세요.", "Describe the desired result and what should change.")}
            className={`${FIELD_CLASS} resize-y leading-relaxed`}
          />
          <p id={`${prefix}-prompt-hint`} className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs leading-relaxed text-fg-2">
            <span>{bt("도구 설정을 포함한 요청은 2,000자 이하여야 해요.", "The full request, including tool settings, must fit within 2,000 characters.")}</span>
            <span className="tabular-nums">{options.prompt.length}/{ILLUSTRATION_PROMPT_MAX_LENGTH}</span>
          </p>
        </div>
      ) : null}

      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        {visible.has("style") ? (
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={`${prefix}-style`} className="block text-sm font-medium text-fg">{bt("그림 스타일", "Art style")}</label>
            <select
              id={`${prefix}-style`}
              value={options.style}
              disabled={disabled}
              onChange={(event) => {
                const style = ILLUSTRATION_STYLES.find(({ id }) => id === event.currentTarget.value);
                if (style) onChange({ ...options, style: style.id });
              }}
              className={FIELD_CLASS}
            >
              {ILLUSTRATION_STYLES.map((style) => <option key={style.id} value={style.id}>{bt(style.label.ko, style.label.en)}</option>)}
            </select>
          </div>
        ) : null}

        {ILLUSTRATION_NUMERIC_CONTROLS.filter((control) => visible.has(control.key) && control.key !== "upscaleFactor").map((control) => (
          <div key={control.key} className="min-w-0 space-y-1.5">
            <label htmlFor={`${prefix}-${control.key}`} className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-fg">
              <span>{bt(control.label.ko, control.label.en)}</span>
              <span className="tabular-nums">{options[control.key]}</span>
            </label>
            <input
              id={`${prefix}-${control.key}`}
              type="range"
              min={control.min}
              max={control.max}
              step={control.step}
              value={options[control.key]}
              disabled={disabled}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                if (Number.isFinite(value)) onChange({ ...options, [control.key]: value });
              }}
              className={`h-11 min-h-11 w-full min-w-0 accent-accent disabled:cursor-not-allowed ${STUDIO_FOCUS_RING}`}
            />
          </div>
        ))}

        {visible.has("seed") ? (
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={`${prefix}-seed`} className="block text-sm font-medium text-fg">{bt("생성 시드", "Generation seed")}</label>
            <input
              id={`${prefix}-seed`}
              type="number"
              inputMode="numeric"
              min={0}
              max={ILLUSTRATION_SEED_MAX}
              step={1}
              value={options.seed ?? ""}
              disabled={disabled}
              aria-invalid={seedInvalid}
              aria-describedby={`${prefix}-seed-hint`}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "") onChange({ ...options, seed: null });
                else if (Number.isFinite(event.currentTarget.valueAsNumber)) onChange({ ...options, seed: event.currentTarget.valueAsNumber });
              }}
              placeholder={bt("자동", "Automatic")}
              className={FIELD_CLASS}
            />
            <p id={`${prefix}-seed-hint`} className="text-xs leading-relaxed text-fg-2">
              {bt("빈 값은 자동 선택이며, 0도 사용할 수 있어요. 0~2147483647의 정수를 입력하세요.", "Leave empty for automatic selection. Zero is valid; enter an integer from 0 to 2147483647.")}
            </p>
          </div>
        ) : null}

        {visible.has("shadowStyle") ? (
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={`${prefix}-shadowStyle`} className="block text-sm font-medium text-fg">{bt("명암 방식", "Shadow style")}</label>
            <select id={`${prefix}-shadowStyle`} value={options.shadowStyle} disabled={disabled} className={FIELD_CLASS}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "soft" || value === "cel") onChange({ ...options, shadowStyle: value });
              }}
            >
              <option value="soft">{bt("부드러운 명암", "Soft shading")}</option>
              <option value="cel">{bt("셀 명암", "Cel shading")}</option>
            </select>
          </div>
        ) : null}

        {visible.has("upscaleFactor") ? (
          <div className="min-w-0 space-y-1.5">
            <label htmlFor={`${prefix}-upscaleFactor`} className="block text-sm font-medium text-fg">{bt("확대 배율", "Upscale factor")}</label>
            <select id={`${prefix}-upscaleFactor`} value={options.upscaleFactor} disabled={disabled} className={FIELD_CLASS}
              onChange={(event) => {
                const value = Number(event.currentTarget.value);
                if (value === 2 || value === 4) onChange({ ...options, upscaleFactor: value });
              }}
            >
              <option value={2}>{bt("2배", "2×")}</option>
              <option value={4}>{bt("4배", "4×")}</option>
            </select>
          </div>
        ) : null}
      </div>

      {BOOLEAN_KEYS.filter((key) => visible.has(key)).map((key) => (
        <label key={key} className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg ${disabled ? "cursor-not-allowed opacity-60" : ""}`}>
          <input type="checkbox" checked={options[key]} disabled={disabled}
            onChange={(event) => onChange({ ...options, [key]: event.currentTarget.checked })}
            className={`size-5 shrink-0 accent-accent ${STUDIO_FOCUS_RING}`}
          />
          <span>{bt(ILLUSTRATION_OPTION_LABELS[key].ko, ILLUSTRATION_OPTION_LABELS[key].en)}</span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * 정체성 앵커 패널 — 고정 특징을 한눈에 보고, 가변 속성만 바꿔
 * 생성 지시문을 조립하고, 컷 설명이 고정 특징과 부딪히는지 본다.
 *
 * 앵커 자체는 읽기 전용으로 받는다. 이 패널에서 바꾸는 것은 이번 컷의
 * 가변 속성뿐이라, 실수로 고정 특징이 흔들리는 일이 없다.
 */
import { useMemo, useState } from "react";

import {
  ANGLE_OPTIONS,
  EMPTY_VARIABLE_ATTRIBUTES,
  EXPRESSION_OPTIONS,
  FIXED_TRAIT_CATEGORY_LABELS,
  LIGHTING_OPTIONS,
  POSE_OPTIONS,
  assembleIdentityPrompt,
  fixedTraitTokens,
  identityAnchorCompleteness,
  type CharacterIdentityAnchor,
  type IdentityVariableAttributes,
  type VariableOption,
} from "./character-identity-anchor";
import { checkCutConsistency } from "./character-identity-anchor-check";

export interface StudioCharacterIdentityAnchorPanelProps {
  readonly anchor: CharacterIdentityAnchor;
  readonly initialVariable?: IdentityVariableAttributes;
  readonly onVariableChange?: (variable: IdentityVariableAttributes) => void;
}

const CHIP_BUTTON_CLASS =
  "inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function VariableOptionGroup(props: {
  readonly label: string;
  readonly options: readonly VariableOption[];
  readonly value: string;
  readonly onSelect: (fragment: string) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-semibold text-fg-2">{props.label}</legend>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={props.value === ""}
          onClick={() => props.onSelect("")}
          className={`${CHIP_BUTTON_CLASS} ${
            props.value === ""
              ? "border-accent/55 bg-accent-soft text-fg"
              : "border-line bg-card text-fg-2 hover:border-line-strong"
          }`}
        >
          지정 안 함
        </button>
        {props.options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={props.value === option.fragment}
            onClick={() => props.onSelect(option.fragment)}
            className={`${CHIP_BUTTON_CLASS} ${
              props.value === option.fragment
                ? "border-accent/55 bg-accent-soft text-fg"
                : "border-line bg-card text-fg-2 hover:border-line-strong"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function StudioCharacterIdentityAnchorPanel(
  props: StudioCharacterIdentityAnchorPanelProps,
) {
  const { anchor } = props;
  const [variable, setVariable] = useState<IdentityVariableAttributes>(
    props.initialVariable ?? EMPTY_VARIABLE_ATTRIBUTES,
  );
  const [cutText, setCutText] = useState("");
  const [copied, setCopied] = useState(false);

  const tokens = useMemo(() => fixedTraitTokens(anchor), [anchor]);
  const completeness = useMemo(() => identityAnchorCompleteness(anchor), [anchor]);
  const prompt = useMemo(() => assembleIdentityPrompt(anchor, variable), [anchor, variable]);
  const check = useMemo(
    () => checkCutConsistency(anchor, { description: cutText }),
    [anchor, cutText],
  );

  const updateVariable = (patch: Partial<IdentityVariableAttributes>) => {
    const next = { ...variable, ...patch };
    setVariable(next);
    props.onVariableChange?.(next);
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      aria-label={`${anchor.name} 정체성 앵커`}
      data-testid="character-identity-anchor-panel"
      className="space-y-4 rounded-xl border border-line bg-panel p-4 text-fg sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-fg">
            정체성 앵커 · {anchor.name}{" "}
            <span className="font-medium text-fg-3">{anchor.handle}</span>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            고정 특징은 모든 컷에 그대로 들어가요. 각도·표정 같은 가변 속성만 바꿔요.
          </p>
        </div>
        <span className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold tabular-nums text-fg-2">
          고정 특징 {completeness.filled}/{completeness.total}
        </span>
      </header>

      {completeness.missingLabels.length > 0 ? (
        <p className="text-xs text-fg-3 [word-break:keep-all]">
          아직 비어 있는 칸: {completeness.missingLabels.join(", ")}
        </p>
      ) : null}

      <div>
        <h4 className="text-xs font-semibold text-fg-2">고정 특징</h4>
        {tokens.length === 0 ? (
          <p className="mt-1.5 rounded-lg border border-dashed border-line bg-card/50 px-3 py-4 text-center text-xs text-fg-3">
            입력된 고정 특징이 없어요. 머리·눈·식별 요소부터 적어 보세요.
          </p>
        ) : (
          <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="고정 특징 목록">
            {tokens.map((token) => (
              <li
                key={token.id}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              >
                {token.category === "palette" ? (
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 rounded border border-line"
                    style={{ backgroundColor: token.value }}
                  />
                ) : null}
                <span className="font-semibold text-fg-2">
                  {FIXED_TRAIT_CATEGORY_LABELS[token.category]}
                </span>
                <span>
                  {token.label}: {token.value}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <VariableOptionGroup
          label="각도"
          options={ANGLE_OPTIONS}
          value={variable.angle}
          onSelect={(angle) => updateVariable({ angle })}
        />
        <VariableOptionGroup
          label="표정"
          options={EXPRESSION_OPTIONS}
          value={variable.expression}
          onSelect={(expression) => updateVariable({ expression })}
        />
        <VariableOptionGroup
          label="조명"
          options={LIGHTING_OPTIONS}
          value={variable.lighting}
          onSelect={(lighting) => updateVariable({ lighting })}
        />
        <VariableOptionGroup
          label="포즈"
          options={POSE_OPTIONS}
          value={variable.pose}
          onSelect={(pose) => updateVariable({ pose })}
        />
      </div>

      {anchor.outfitVersions.length > 0 ? (
        <VariableOptionGroup
          label="의상 버전"
          options={anchor.outfitVersions.map((version) => ({
            id: version,
            label: version,
            fragment: version,
          }))}
          value={variable.outfitVersion}
          onSelect={(outfitVersion) => updateVariable({ outfitVersion })}
        />
      ) : null}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-fg-2">조립된 지시문</h4>
          <button
            type="button"
            onClick={copyPrompt}
            className={`${CHIP_BUTTON_CLASS} border-line bg-card text-fg hover:border-line-strong`}
          >
            {copied ? "복사했어요" : "지시문 복사"}
          </button>
        </div>
        <pre
          data-testid="identity-anchor-prompt"
          className="whitespace-pre-wrap rounded-lg border border-line bg-card px-3 py-2.5 text-xs leading-relaxed text-fg [word-break:keep-all]"
        >
          {prompt}
        </pre>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="identity-anchor-cut-text" className="text-xs font-semibold text-fg-2">
          컷 설명 점검
        </label>
        <textarea
          id="identity-anchor-cut-text"
          value={cutText}
          onChange={(event) => setCutText(event.target.value)}
          rows={2}
          placeholder="예: 정면에서 웃는 얼굴 클로즈업, 왼쪽 눈썹 흉터 보임"
          className="min-h-11 w-full resize-y rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg outline-none placeholder:text-fg-3 focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        {cutText.trim() ? (
          check.issues.length === 0 ? (
            <p role="status" className="text-xs font-semibold text-good">
              고정 특징과 부딪히는 말이 없어요. (점검 점수 {check.score})
            </p>
          ) : (
            <ul className="space-y-1.5" aria-label="일관성 점검 결과">
              {check.issues.map((issue) => (
                <li
                  key={issue.id}
                  className={`rounded-lg border px-3 py-2 text-xs leading-relaxed [word-break:keep-all] ${
                    issue.severity === "conflict"
                      ? "border-bad/45 bg-bad/10 text-bad"
                      : "border-warn/45 bg-warn/10 text-warn"
                  }`}
                >
                  {issue.severity === "conflict" ? "충돌" : "주의"} · {issue.message}
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
    </section>
  );
}

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StoryToolField } from "./story-tool-catalog";
import type { StoryToolValidationIssue } from "./story-tool-prompts";

export function StoryToolFields({
  fields,
  values,
  issues,
  idPrefix,
  onChange,
}: {
  readonly fields: readonly StoryToolField[];
  readonly values: Readonly<Record<string, string>>;
  readonly issues: readonly StoryToolValidationIssue[];
  readonly idPrefix: string;
  readonly onChange: (id: string, value: string) => void;
}) {
  const bt = useBilingual("studio.storyTools.fields");
  return (
    <div className="grid gap-4">
      {fields.map((field) => {
        const id = `${idPrefix}-${field.id}`;
        const value = values[field.id] ?? "";
        const issue = issues.find((item) => item.field === field.id);
        const error = issue?.code === "required"
          ? bt("내용을 입력해 주세요.", "Please fill in this field.")
          : issue?.code === "too_long"
            ? bt("입력 가능한 글자 수를 넘었어요.", "This exceeds the character limit.")
            : issue ? bt("올바른 값을 선택하거나 입력해 주세요.", "Choose or enter a valid value.") : null;
        return (
          <div key={field.id}>
            <label htmlFor={id} className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
              <span>{bt(...field.label)}{field.required ? <span aria-hidden="true" className="ml-1 text-accent">*</span> : null}</span>
              {!field.required ? <span className="text-xs font-normal text-fg-3">{bt("선택 사항", "Optional")}</span> : null}
            </label>
            {field.options ? (
              <select
                id={id}
                name={field.id}
                value={value}
                onChange={(event) => onChange(field.id, event.target.value)}
                aria-invalid={Boolean(error)}
                aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
                className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {field.options.map((option) => <option key={option.value} value={option.value}>{bt(...option.label)}</option>)}
              </select>
            ) : (
              <textarea
                id={id}
                name={field.id}
                value={value}
                required={field.required}
                maxLength={field.maxLength}
                rows={field.maxLength > 1_000 ? 4 : 2}
                onChange={(event) => onChange(field.id, event.target.value)}
                aria-invalid={Boolean(error)}
                aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
                className="min-h-11 w-full resize-y rounded-xl border border-line bg-canvas p-3 text-sm leading-relaxed text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            )}
            <div className="mt-1 flex items-start justify-between gap-3 text-xs text-fg-3">
              <p id={`${id}-hint`} className="min-w-0 [word-break:keep-all]">{bt(...field.hint)}</p>
              {!field.options ? <span className="shrink-0 tabular-nums">{value.length.toLocaleString()} / {field.maxLength.toLocaleString()}</span> : null}
            </div>
            {error ? <p id={`${id}-error`} className="mt-1 text-sm text-danger">{error}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

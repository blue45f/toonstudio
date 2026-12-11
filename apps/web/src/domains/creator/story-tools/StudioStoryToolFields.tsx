import { useId } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryToolDefinition } from "./story-tool-catalog";
import type { StoryToolInputIssue } from "./story-tool-prompts";

export const STORY_TOOL_CONTROL_CLASS = "min-h-11 w-full min-w-0 rounded-xl border border-line-strong bg-card px-3 py-2 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function StudioStoryToolFields({ definition, values, onChange, issues, disabled }: {
  readonly definition: StoryToolDefinition;
  readonly values: Readonly<Record<string, string>>;
  readonly onChange: (id: string, value: string) => void;
  readonly issues: readonly StoryToolInputIssue[];
  readonly disabled: boolean;
}) {
  const bt = useBilingual("StudioStoryToolFields");
  const prefix = useId();
  return <div className="space-y-4">
    {definition.fields.map((field) => {
      const id = `story-tool-field-${prefix}-${field.id}`;
      const value = values[field.id] ?? field.defaultValue ?? "";
      const errors = issues.filter((issue) => issue.fieldId === field.id);
      const tooLong = value.length > field.maxLength;
      const shared = {
        id, value, disabled, className: STORY_TOOL_CONTROL_CLASS,
        "aria-invalid": errors.length > 0 || tooLong,
        "aria-describedby": `${id}-hint`,
      } as const;
      return <div key={field.id} className="min-w-0 space-y-1.5">
        <label htmlFor={id} className="block text-sm font-semibold text-fg">
          {bt(field.labelKo, field.labelEn)}
          <span className="ml-2 font-normal text-fg-2">{field.required ? bt("필수", "Required") : bt("선택", "Optional")}</span>
        </label>
        {field.kind === "select" ? <select {...shared} onChange={(event) => onChange(field.id, event.target.value)}>
          {field.options?.map((option) => <option key={option.value} value={option.value}>{bt(option.labelKo, option.labelEn)}</option>)}
        </select> : field.kind === "textarea" ? <textarea {...shared} rows={field.id === "premise" || field.id === "scene" ? 7 : 4}
          className={`${STORY_TOOL_CONTROL_CLASS} resize-y leading-relaxed`} onChange={(event) => onChange(field.id, event.target.value)} />
          : <input {...shared} type="text" onChange={(event) => onChange(field.id, event.target.value)} />}
        <div id={`${id}-hint`} className="text-xs leading-relaxed text-fg-2">
          {field.kind !== "select" && <p>{value.length.toLocaleString()} / {field.maxLength.toLocaleString()} {bt("자", "characters")}</p>}
          {tooLong && <p>{bt("글을 자동으로 자르지 않아요. 제한 안으로 직접 줄여 주세요.", "Text will not be cut automatically. Please shorten it to the limit.")}</p>}
          {errors.map((issue) => <p key={issue.code}>{bt(issue.messageKo, issue.messageEn)}</p>)}
        </div>
      </div>;
    })}
  </div>;
}

import { Check, Save, SunMedium } from "lucide-react";
import { useId, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES,
  type StudioBg3dAssistantOutputStyle,
} from "./studio-bg3d-scene-assistant";

interface StudioBg3dAssistantFinishStepProps {
  readonly outputStyle: StudioBg3dAssistantOutputStyle;
  readonly busy: boolean;
  readonly hasScene: boolean;
  readonly onOutputStyle: (style: StudioBg3dAssistantOutputStyle) => void;
  readonly aspectControls: ReactNode;
  readonly fileControls?: ReactNode;
  readonly onViewCrop: (() => void) | undefined;
  readonly transparentInsert?: boolean;
  readonly onTransparentInsertChange?: ((transparent: boolean) => void) | undefined;
  readonly hasLinkedCharacters: boolean;
  readonly saveDisabled: boolean;
  readonly onSaveToLibrary: () => void;
}

export function StudioBg3dAssistantFinishStep({
  outputStyle,
  busy,
  hasScene,
  onOutputStyle,
  aspectControls,
  fileControls,
  onViewCrop,
  transparentInsert = false,
  onTransparentInsertChange,
  hasLinkedCharacters,
  saveDisabled,
  onSaveToLibrary,
}: StudioBg3dAssistantFinishStepProps) {
  const bt = useBilingual("StudioBg3dAssistantFinishStep");
  const transparentId = useId();

  return (
    <div className="scene-assistant__step-body" data-step="finish">
      <section className="scene-assistant__finish-hero">
        <div className="scene-assistant__finish-art" aria-hidden>
          <span className="color" /><span className="line" /><span className="tone" />
        </div>
        <div>
          <p><SunMedium size={13} aria-hidden /> 웹툰 적용 준비</p>
          <h3>어떤 모습으로 넣을까요?</h3>
          <span>적용 후에도 연결된 장면을 다시 열어 구도와 스타일을 바꿀 수 있어요.</span>
        </div>
      </section>

      <section aria-labelledby="scene-assistant-output-title">
        <div className="scene-assistant__section-title compact">
          <h4 id="scene-assistant-output-title">작화 스타일</h4>
          <span aria-live="polite">{bt("선택한 스타일", "Selected")} · {STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES.find(style => style.id === outputStyle)?.label}</span>
        </div>
        <div className="scene-assistant__output-grid">
          {STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES.map((style) => (
            <button
              key={style.id}
              type="button"
              aria-pressed={outputStyle === style.id}
              disabled={busy}
              onClick={() => onOutputStyle(style.id)}
            >
              <span className={`scene-assistant__output-preview is-${style.id}`} aria-hidden>
                <span /><span /><span />
              </span>
              <span><strong>{style.label}</strong><small>{style.description}</small></span>
              {outputStyle === style.id ? <Check size={15} aria-hidden /> : null}
            </button>
          ))}
        </div>
      </section>

      <section className="scene-assistant__apply-benefits">
        {aspectControls}
        <button type="button" className="scene-assistant__crop-preview-action"
          disabled={busy || !hasScene || !onViewCrop} onClick={onViewCrop}>
          {bt("컷 범위 보기", "View crop")}
        </button>
        {onTransparentInsertChange ? (
          <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs text-fg [word-break:keep-all]">
            <label
              htmlFor={transparentId}
              className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col justify-center"
            >
              <strong className="font-semibold text-fg">
                {bt("투명 배경으로 삽입", "Insert with transparent background")}
              </strong>
              <span id={`${transparentId}-hint`} className="mt-0.5 text-xs leading-relaxed text-fg-3">
                {bt("오브젝트 바깥을 투명하게 비워 컷 위에 자연스럽게 올려요.", "Leaves empty space transparent so the scene layers cleanly over your panel.")}
              </span>
            </label>
            <input
              id={transparentId}
              aria-describedby={`${transparentId}-hint`}
              type="checkbox"
              className="size-4 shrink-0 cursor-pointer accent-accent"
              checked={transparentInsert}
              disabled={busy}
              onChange={(event) => onTransparentInsertChange(event.target.checked)}
            />
          </div>
        ) : null}
        {hasLinkedCharacters && (
          <div><Check size={14} aria-hidden /><span className="[word-break:keep-all]">{bt(
            "원고에서 연결한 인물은 소재 이미지에만 담겨요.",
            "Characters linked from the manuscript appear only in the saved image.",
          )}</span></div>
        )}
      </section>

      {fileControls}
      <button type="button" className="scene-assistant__save" disabled={busy || !hasScene || saveDisabled} onClick={onSaveToLibrary}>
        <Save size={16} aria-hidden /><span className="[word-break:keep-all]">
          <strong>{bt("장면을 소재로도 저장", "Save scene as an asset")}</strong>
          <small>{bt("개인 원고에서는 저장한 장면의 3D 배치를 다시 편집할 수 있어요.",
            "In a personal draft, you can edit the saved 3D layout again.")}</small>
        </span>
      </button>
    </div>
  );
}

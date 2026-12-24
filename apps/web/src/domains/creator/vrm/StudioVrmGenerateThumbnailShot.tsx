import { Camera } from "lucide-react";

import { vrmGenerateStatusText } from "../status-i18n/studio-vrm-generate-status-i18n";
import { useAvatarGenerateText } from "./studio-vrm-avatar-generate-i18n";

export type StudioVrmThumbnailExpressionOption = {
  /** `neutral`(무표정), VRM 프리셋 이름, 또는 커스텀 표정 이름. */
  readonly id: string;
  readonly label: string;
};

function chipClass(selected: boolean): string {
  return `min-h-9 rounded-lg border px-2.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${
    selected ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
  }`;
}

export interface StudioVrmGenerateThumbnailShotProps {
  /** 이 기기에서 3D 로 찍을 수 있는지(WebGL2). 없으면 조형 미리보기 그림을 쓴다고만 알린다. */
  readonly canShoot: boolean;
  readonly expression: string;
  readonly expressions: readonly StudioVrmThumbnailExpressionOption[];
  /** 미리 찍은 사진(data URL). 지금 조형·표정과 같을 때만 넘어온다. */
  readonly previewUrl: string | null;
  readonly busy: boolean;
  /** 미리 찍기에 실패했는지. 생성할 때는 그림 썸네일로 되돌아간다. */
  readonly failed: boolean;
  readonly disabled?: boolean;
  readonly onExpressionChange: (expression: string) => void;
  readonly onPreview: () => void;
}

/**
 * 자동 썸네일 촬영. VRoid Studio 의 촬영 화면처럼 표정을 골라 찍고, 생성하기 전에 미리 찍어 볼 수 있다.
 * 미리 찍은 사진은 조형이나 표정을 바꾸지 않으면 생성할 때 그대로 쓴다.
 */
export function StudioVrmGenerateThumbnailShot({
  canShoot,
  expression,
  expressions,
  previewUrl,
  busy,
  failed,
  disabled = false,
  onExpressionChange,
  onPreview,
}: StudioVrmGenerateThumbnailShotProps) {
  "use no memo"; // 상태 문구가 언어를 스스로 읽어, 기억해 두면 언어를 바꿔도 예전 글이 남는다.
  const text = useAvatarGenerateText();
  if (!canShoot) {
    return (
      <p role="note" className="text-xs leading-relaxed text-fg-3" data-studio-vrm-thumbnail-shot="unavailable">
        {vrmGenerateStatusText(
          "studio.vrmGenerateStatus.thumbnailShotUnavailable",
          "이 기기에서는 3D 로 찍을 수 없어 조형 미리보기 그림을 썸네일로 써요.",
        )}
      </p>
    );
  }
  return (
    <div className="space-y-2" data-studio-vrm-thumbnail-shot="">
      <p className="text-xs leading-relaxed text-fg-3">
        {text("shotNote")}
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={text("shotExpression")}>
        {expressions.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={disabled || busy}
            aria-pressed={expression === option.id}
            data-studio-vrm-thumbnail-expression={option.id}
            className={chipClass(expression === option.id)}
            onClick={() => onExpressionChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled || busy}
          className={`${chipClass(false)} inline-flex items-center gap-1`}
          onClick={onPreview}
        >
          <Camera size={12} aria-hidden />
          {text(busy ? "shooting" : "shotPreview")}
        </button>
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={text("shotImage")}
            className="size-16 rounded-lg border border-line object-cover"
            data-studio-vrm-thumbnail-preview=""
          />
        ) : null}
      </div>
      {failed ? (
        <p role="status" className="text-xs font-bold text-danger" data-studio-vrm-thumbnail-shot="failed">
          {vrmGenerateStatusText(
            "studio.vrmGenerateStatus.thumbnailShotFailed",
            "3D 로 찍지 못했어요. VRM 을 만들 때는 조형 미리보기 그림을 썸네일로 써요.",
          )}
        </p>
      ) : null}
    </div>
  );
}

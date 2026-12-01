import { Camera } from "lucide-react";

import { vrmGenerateStatusText } from "../status-i18n/studio-vrm-generate-status-i18n";

export type StudioVrmThumbnailExpressionOption = {
  /** `neutral`(무표정), VRM 프리셋 이름, 또는 커스텀 표정 이름. */
  readonly id: string;
  readonly label: string;
};

function chipClass(selected: boolean): string {
  return `min-h-9 rounded-lg border px-2.5 text-[0.62rem] font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${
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
  if (!canShoot) {
    return (
      <p role="note" className="text-[0.58rem] leading-relaxed text-fg-3" data-studio-vrm-thumbnail-shot="unavailable">
        {vrmGenerateStatusText(
          "studio.vrmGenerateStatus.thumbnailShotUnavailable",
          "이 기기에서는 3D 로 찍을 수 없어 조형 미리보기 그림을 썸네일로 써요.",
        )}
      </p>
    );
  }
  return (
    <div className="space-y-2" data-studio-vrm-thumbnail-shot="">
      <p className="text-[0.58rem] leading-relaxed text-fg-3">
        만들 캐릭터를 정면에서 찍어 머리와 어깨를 담아요. 표정을 고르고 미리 찍어 볼 수 있어요.
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="썸네일 표정">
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
          {busy ? "찍는 중…" : "미리 찍어 보기"}
        </button>
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="3D 썸네일 미리보기"
            className="size-16 rounded-lg border border-line object-cover"
            data-studio-vrm-thumbnail-preview=""
          />
        ) : null}
      </div>
      {failed ? (
        <p role="status" className="text-[0.58rem] font-bold text-danger" data-studio-vrm-thumbnail-shot="failed">
          {vrmGenerateStatusText(
            "studio.vrmGenerateStatus.thumbnailShotFailed",
            "3D 로 찍지 못했어요. VRM 을 만들 때는 조형 미리보기 그림을 썸네일로 써요.",
          )}
        </p>
      ) : null}
    </div>
  );
}

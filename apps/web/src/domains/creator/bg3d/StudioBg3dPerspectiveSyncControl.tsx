/**
 * BG3D 3D 카메라의 현재 화각·피치·요·렌즈 시프트를 2D 원고 투시 자로 한 번에 보내는 조작 버튼.
 */
import { Compass } from "lucide-react";
import { useState } from "react";

import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_BG3D_CONTROL_BUTTON, studioBg3dClassNames as cx } from "./studio-bg3d-editor-ui";
import {
  buildStudioBg3dCameraPerspectiveSync,
  dispatchStudioBg3dPerspectiveSync,
  formatStudioBg3dPerspectiveSyncStatus,
  type StudioBg3dCameraPerspectiveInput,
  type StudioBg3dCameraPerspectiveSyncPayload,
} from "./studio-bg3d-perspective-sync";

const COPY_SCOPE = "domains.creator.bg3d.StudioBg3dPerspectiveSyncControl";

function copy(source: string): string {
  return translateCurrentStaticSourceText(COPY_SCOPE, "ko", source);
}

export interface StudioBg3dPerspectiveSyncControlProps {
  readonly camera?: StudioBg3dCameraPerspectiveInput | null;
  readonly exportAspectRatio?: number | null;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly onSyncCameraTo2dPerspective?: (payload: StudioBg3dCameraPerspectiveSyncPayload) => void;
}

export function StudioBg3dPerspectiveSyncControl({
  camera,
  exportAspectRatio,
  disabled = false,
  compact = false,
  onSyncCameraTo2dPerspective,
}: StudioBg3dPerspectiveSyncControlProps) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const isOrtho = camera?.projection === "orthographic";
  const blocked = disabled || !camera || isOrtho;

  const handleSync = () => {
    const result = buildStudioBg3dCameraPerspectiveSync({ camera, exportAspectRatio });
    if (!result.ok) {
      setStatusMessage(result.reason);
      return;
    }
    dispatchStudioBg3dPerspectiveSync(result.payload, onSyncCameraTo2dPerspective);
    setStatusMessage(formatStudioBg3dPerspectiveSyncStatus(result.payload, "ko"));
  };

  return (
    <div className={cx(compact ? "mt-2" : "mt-2.5", "space-y-1.5 [word-break:keep-all]")}>
      <button
        type="button"
        data-testid="bg3d-sync-2d-perspective-btn"
        disabled={blocked}
        onClick={handleSync}
        title={copy("현재 3D 카메라 화각·피치·요를 2D 원고 투시 자(1점/2점/3점)로 보냅니다.")}
        className={cx(
          STUDIO_BG3D_CONTROL_BUTTON,
          "min-h-11 w-full justify-center border-accent/45 bg-accent-soft/60 px-3 text-xs font-semibold text-accent hover:bg-accent-soft",
        )}
      >
        <Compass size={14} className="shrink-0" aria-hidden />
        <span>{copy("2D 투시 자로 구도 보내기")}</span>
      </button>
      {isOrtho ? (
        <p className="text-[11px] leading-relaxed text-fg-3">
          {copy("정사영 모드에서는 원근 소실점을 보낼 수 없어요. 원근 투영으로 바꾸면 활성화돼요.")}
        </p>
      ) : null}
      {statusMessage ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="bg3d-sync-2d-perspective-status"
          className="rounded-lg border border-accent/30 bg-card/80 px-2.5 py-1.5 text-[11px] leading-relaxed tabular-nums text-fg-2"
        >
          {statusMessage}
        </p>
      ) : null}
    </div>
  );
}

import { useState, useSyncExternalStore } from "react";

import { StudioBg3dCc0SurfaceMaterialPicker } from "./StudioBg3dCc0SurfaceMaterialPicker";
import {
  createStudioBg3dSurfaceLookId,
  readStudioBg3dSurfaceLooks,
  replaceStudioBg3dSurfaceLooks,
  saveStudioBg3dSurfaceLook,
  subscribeStudioBg3dSurfaceLooks,
  type StudioBg3dSurfaceLook,
} from "./studio-bg3d-surface-look";

import type { StudioBg3dMaterialOverride } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dSurfaceMaterialEntry } from "./studio-bg3d-surface-material-catalog";

export function StudioBg3dSurfaceLookBar({
  disabled = false,
  applyDisabled = false,
  color,
  materialId,
  onSelectMaterial,
  onApplyLook,
}: {
  disabled?: boolean;
  applyDisabled?: boolean;
  color: string;
  materialId: string | null;
  onSelectMaterial: (entry: StudioBg3dSurfaceMaterialEntry, override: StudioBg3dMaterialOverride) => void;
  onApplyLook: (look: StudioBg3dSurfaceLook) => void;
}) {
  const looks = useSyncExternalStore(subscribeStudioBg3dSurfaceLooks, readStudioBg3dSurfaceLooks, readStudioBg3dSurfaceLooks);
  const [label, setLabel] = useState("");

  function save() {
    const next = saveStudioBg3dSurfaceLook(
      readStudioBg3dSurfaceLooks(),
      { label, color, materialId },
      createStudioBg3dSurfaceLookId,
    );
    if (next === readStudioBg3dSurfaceLooks()) return;
    replaceStudioBg3dSurfaceLooks(next);
    setLabel("");
  }

  return (
    <div className="space-y-2" data-testid="bg3d-surface-look-bar">
      <div className="rounded-xl border border-line bg-card/60 p-2 [word-break:keep-all]">
        <p className="px-1 text-xs font-semibold text-fg">표면 색과 재질 조합</p>
        <div className="mt-1 flex gap-1">
          <input
            aria-label="표면 조합 이름"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-xs text-fg"
            value={label}
            disabled={disabled}
            maxLength={24}
            onChange={(event) => setLabel(event.target.value)}
          />
          <button
            type="button"
            className="min-h-11 shrink-0 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
            disabled={disabled || label.trim().length === 0}
            onClick={save}
          >
            조합 저장
          </button>
        </div>
        {looks.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label="저장한 표면 조합">
            {looks.map((look) => (
              <button
                key={look.id}
                type="button"
                className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
                disabled={disabled}
                onClick={() => onApplyLook(look)}
              >
                <span className="mr-1 inline-block h-3 w-3 rounded-sm border border-line align-middle" style={{ backgroundColor: look.color }} />
                {look.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {applyDisabled ? (
        <p role="status" className="rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-2 text-xs text-fg-2 [word-break:keep-all]">
          적용할 3D 물체를 클릭해 선택해 주세요. 재질 카탈로그는 미리 둘러볼 수 있어요.
        </p>
      ) : null}
      <StudioBg3dCc0SurfaceMaterialPicker
        disabled={disabled}
        applyDisabled={applyDisabled}
        selectedMaterialId={materialId}
        onSelectMaterial={onSelectMaterial}
      />
    </div>
  );
}

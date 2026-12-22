import { ChevronDown } from "lucide-react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_EXPORT_TARGET_PROFILES,
  STUDIO_EXPORT_TARGETS,
  type StudioExportTargetId,
} from "../export/export-preflight";
import { EXPORT_TARGET_SCENES } from "./studio-export-panel-helpers";

/** 고른 목적지 하나만 보이고, 누르면 나머지 목적지가 그림으로 펼쳐진다. 고르면 다시 접힌다. */
export function StudioExportTargetPicker({
  id,
  target,
  open,
  onOpenChange,
  onSelect,
}: {
  readonly id: string;
  readonly target: StudioExportTargetId;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelect: (target: StudioExportTargetId) => void;
}) {
  const bt = useBilingual("StudioExportPanel");
  const profile = STUDIO_EXPORT_TARGET_PROFILES[target];
  return (
    <details
      className="group/target mt-3 rounded-2xl border border-line bg-panel/45"
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
      data-studio-export-target-picker
    >
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-2xl p-2 pe-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <ScenePanel scene={EXPORT_TARGET_SCENES[target]} ratio="wide" playback="still" decorative className="w-24 shrink-0 overflow-hidden rounded-xl" />
        <strong className="min-w-0 flex-1 truncate text-base text-fg">{bt(profile.labelKo, profile.labelEn)}</strong>
        <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform group-open/target:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div id={id} tabIndex={-1} className="p-2">
        <PictureGrid min="8.5rem" label={bt("내보내기 목적", "Export destinations")}>
          {STUDIO_EXPORT_TARGETS.map((candidate) => {
            const candidateProfile = STUDIO_EXPORT_TARGET_PROFILES[candidate];
            return (
              <PictureTile
                key={candidate}
                label={bt(candidateProfile.labelKo, candidateProfile.labelEn)}
                scene={EXPORT_TARGET_SCENES[candidate]}
                ratio="wide"
                selected={candidate === target}
                onSelect={() => {
                  onSelect(candidate);
                  onOpenChange(false);
                }}
              />
            );
          })}
        </PictureGrid>
      </div>
    </details>
  );
}

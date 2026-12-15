import "./story-production-i18n";
import type { StoryCutImageOptions } from "./story-image-generation";
import type { StoryProductionControlProps } from "./use-story-production-candidate";
import { useT } from "@/shared/lib/i18n";
import { StoryProductionLocaleBoundary } from "./StoryProductionLocaleBoundary";
import { StoryPanelLayoutControl } from "./StoryPanelLayoutControl";
import { StoryActionRewriteControl } from "./StoryActionRewriteControl";
import { StoryCharacterGroupControl } from "./StoryCharacterGroupControl";
import { StoryContinuationControl } from "./StoryContinuationControl";
import { StoryImageCropControl } from "./StoryImageCropControl";
import { StoryLongImageImportControl } from "./StoryLongImageImportControl";

export interface StoryProductionControlsProps extends StoryProductionControlProps {
  readonly selectedCutIds: readonly string[];
  readonly primaryCutId: string | null;
  readonly generationBusy: boolean;
  readonly onGenerateCut: (id: string, options: StoryCutImageOptions) => Promise<void>;
  readonly onCancelGeneration: () => void;
}
function StoryProductionControlsContent(props: StoryProductionControlsProps) {
  const t = useT();
  const edits = { ...props, readOnly: props.readOnly || props.generationBusy };
  return <details data-testid="story-production-controls" className="min-w-0 space-y-3 rounded-lg border border-line p-3 [word-break:keep-all]">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-fg">{t("storyProduction.panelProductionTools")}</summary>
    <StoryPanelLayoutControl {...edits} />
    <StoryActionRewriteControl {...edits} />
    <StoryCharacterGroupControl {...edits} />
    {props.primaryCutId && <><StoryContinuationControl {...props} cutId={props.primaryCutId} /><StoryImageCropControl {...edits} cutId={props.primaryCutId} /></>}
    <StoryLongImageImportControl {...edits} />
  </details>;
}
/** 실제 작업실 호출자는 문서 읽기·보호된 커밋·기존 이미지 큐를 전달한다. */
export function StoryProductionControls(props: StoryProductionControlsProps) {
  return <StoryProductionLocaleBoundary><StoryProductionControlsContent {...props} /></StoryProductionLocaleBoundary>;
}

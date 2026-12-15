import type { El } from "../studio-element-model";
import type { DocumentMaster } from "../workspace/master-page";
import type { PageState } from "../project/page-state";

export interface StudioCanvasEyedropperScope {
  readonly page: PageState | undefined;
  readonly master: DocumentMaster<El>;
  readonly selectedId: string | null;
  readonly hiddenIds: ReadonlySet<string>;
  readonly generation: number;
  readonly scopeKey: string;
  readonly sourceWorkId?: string | null;
  readonly masterEditMode: boolean;
  readonly frameTheme: "classic" | "soft" | "vivid";
  readonly blocked: boolean;
  readonly tool: string;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly inspectorTarget: ((hex: string) => void) | null;
}

export function isStudioCanvasEyedropperScopeCurrent(
  source: StudioCanvasEyedropperScope,
  current: StudioCanvasEyedropperScope,
): boolean {
  return source.page !== undefined && source.page === current.page
    && source.master === current.master && source.selectedId === current.selectedId
    && source.hiddenIds === current.hiddenIds && source.generation === current.generation
    && source.scopeKey === current.scopeKey && source.sourceWorkId === current.sourceWorkId && source.masterEditMode === current.masterEditMode
    && source.frameTheme === current.frameTheme && source.blocked === current.blocked
    && source.tool === current.tool && source.primaryColor === current.primaryColor
    && source.secondaryColor === current.secondaryColor && source.inspectorTarget === current.inspectorTarget;
}

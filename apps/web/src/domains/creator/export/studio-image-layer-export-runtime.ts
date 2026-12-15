import type { StudioImageExportViewScope } from "./studio-image-export-view-scope";
import type { PageState } from "../project/page-state";
import {
  StudioImageLayerExportError, throwIfStudioImageExportAborted,
  type StudioImageLayerExportOptions, type StudioImageLayerExportResult,
} from "./studio-image-layer-export-contract";

export interface StudioImageLayerExportRuntimeInput {
  readonly title: string;
  readonly sourceWorkId?: string | null;
  readonly selectedId?: string | null;
  readonly masterEditMode: boolean;
  readonly viewScope: StudioImageExportViewScope;
  readonly ensureSharedDocumentAvailableForExport: () => boolean;
  /** 기존 준비 장벽이 잉크·자산·렌더를 확정한 동일 페이지를 돌려준다. */
  readonly preparePage: () => Promise<{ page: PageState; assertCurrent: () => void }>;
  readonly preserveStudioViewBeforeCapture: () => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setMasterEditMode: (active: boolean) => void;
  readonly setIsExporting: (active: boolean) => void;
}

export async function runStudioImageLayerExport(
  host: StudioImageLayerExportRuntimeInput,
  options: StudioImageLayerExportOptions,
  loadExporter = () => import("./studio-image-layer-export"),
): Promise<StudioImageLayerExportResult> {
  throwIfStudioImageExportAborted(options.signal);
  if (!host.ensureSharedDocumentAvailableForExport()) {
    throw new StudioImageLayerExportError("공동 문서를 불러온 뒤 이미지 레이어를 출력할 수 있어요.");
  }
  if (host.masterEditMode) throw new StudioImageLayerExportError("페이지 편집으로 돌아온 뒤 이미지 레이어를 출력해 주세요.");
  host.viewScope.assertCurrent();
  const selectedId = options.selectedId ?? host.selectedId;
  // This bundle reads source PNGs from the prepared document rather than capturing
  // selection chrome. Clearing the selection would discard the active color session.
  const resetSelection = options.kind !== "autocolor";
  if (resetSelection) {
    host.setSelectedId(null);
    host.setMasterEditMode(false);
  }
  host.preserveStudioViewBeforeCapture();
  host.setIsExporting(true);
  try {
    const prepared = await host.preparePage();
    throwIfStudioImageExportAborted(options.signal);
    const assertCurrent = () => { host.viewScope.assertCurrent(); prepared.assertCurrent(); };
    assertCurrent();
    const { exportStudioImageLayerAssets } = await loadExporter();
    throwIfStudioImageExportAborted(options.signal);
    assertCurrent();
    const result = await exportStudioImageLayerAssets({
      ...options, selectedId, page: prepared.page, title: host.title,
      sourceWorkId: host.sourceWorkId, assertCurrent,
    });
    throwIfStudioImageExportAborted(options.signal);
    assertCurrent();
    return result;
  } finally {
    if (resetSelection && host.viewScope.canRestoreView()) {
      host.setMasterEditMode(host.masterEditMode);
      host.setSelectedId(host.selectedId ?? null);
    }
    if (host.viewScope.canReleaseBusy()) host.setIsExporting(false);
  }
}

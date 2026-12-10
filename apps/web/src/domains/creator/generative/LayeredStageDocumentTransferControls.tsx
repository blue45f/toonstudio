import type { ComponentProps } from "react";

import { LayeredStageIncomingPsdBanner } from "./LayeredStageIncomingPsdBanner";
import { LayeredStageLegacyImportControls } from "./LayeredStageLegacyImportControls";
import { LayeredStageStorageRecoveryControls } from "./LayeredStageStorageRecoveryControls";
import type { useLayeredStageDocument } from "./use-layered-stage-document";

interface Props {
  readonly actorId: string | null;
  readonly documentState: ReturnType<typeof useLayeredStageDocument>;
  readonly locked: boolean;
  readonly buttonClass: string;
  readonly layerRecipes: ComponentProps<typeof LayeredStageLegacyImportControls>["embeddedRecipes"];
  readonly onRestoreRecipes: ComponentProps<typeof LayeredStageLegacyImportControls>["onRestoreRecipes"];
  readonly incomingPsd?: ComponentProps<typeof LayeredStageIncomingPsdBanner>["incoming"];
  readonly onDismissPsd?: ComponentProps<typeof LayeredStageIncomingPsdBanner>["onDismiss"];
  readonly onDownloadBlob: ComponentProps<typeof LayeredStageStorageRecoveryControls>["onDownloadBlob"];
}

/** 가져오기와 복구가 같은 원고 식별자·리비전 및 저장 경계를 사용하게 한다. */
export function LayeredStageDocumentTransferControls(props: Props) {
  const { documentState, actorId, locked, buttonClass } = props;
  const { document, documentIdentity, revision } = documentState;
  const importDisabled = locked || documentState.loadFailed || !documentState.canRetryLoad;
  return <>
    <LayeredStageLegacyImportControls actorId={actorId} documentId={document.documentId}
      documentIdentity={documentIdentity} revision={revision} disabled={importDisabled} buttonClass={buttonClass}
      embeddedRecipes={props.layerRecipes} onImportDocument={documentState.importDocument}
      onRestoreRecipes={props.onRestoreRecipes} />
    <LayeredStageIncomingPsdBanner incoming={props.incomingPsd} document={document} documentIdentity={documentIdentity}
      revision={revision} retainedBytes={documentState.retainedBytes} disabled={importDisabled}
      onImportDocument={documentState.importDocument} onDismiss={props.onDismissPsd} />
    <LayeredStageStorageRecoveryControls actorId={actorId} documentId={document.documentId}
      documentIdentity={documentIdentity} revision={revision} disabled={locked} buttonClass={buttonClass}
      onRestore={documentState.restoreRecovery} onDownloadBlob={props.onDownloadBlob} />
  </>;
}

import type { DialoguePageLike } from "../lettering/studio-dialogue-batch";
import { askStudioDialoguePages } from "./studio-draft-text-export";
import { planStudioExportDialogueTxt } from "./studio-export-package-preflight";

interface CreateDialogueTxtResolverInput {
  readonly enabled: boolean;
  readonly documentPages?: readonly DialoguePageLike[] | null;
  readonly exportTitle: string;
  readonly pageIndices: readonly number[];
}

/**
 * Builds the optional dialogue text sidecar resolver for multi-page package exports.
 */
export function createStudioPackageDialogueTxtResolver({
  enabled,
  documentPages,
  exportTitle,
  pageIndices,
}: CreateDialogueTxtResolverInput): () => Promise<{ readonly fileName: string; readonly text: string } | null> {
  return async () => {
    if (!enabled) return null;
    const chosenPages = await askStudioDialoguePages(documentPages ?? [], pageIndices);
    if (!chosenPages) return null;
    const file = planStudioExportDialogueTxt({
      pages: chosenPages,
      title: exportTitle,
      pageIndices,
    });
    return file ? { fileName: file.fileName, text: file.text } : null;
  };
}

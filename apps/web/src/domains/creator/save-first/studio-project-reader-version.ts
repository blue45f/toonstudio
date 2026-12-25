import { STUDIO_PRINT_GUIDE_CAPABILITY, studioAuthoringDocumentReaders } from "@toonstudio/contracts/studio-authoring-reader";
import { minimumStudioLegacyProjectFileVersion, type StudioProjectFileVersion } from "../studio-project-version";

export function minimumStudioProjectFileVersion(
  pages: readonly unknown[], master: unknown,
): StudioProjectFileVersion {
  const readers = studioAuthoringDocumentReaders({ pages, master });
  if (readers.includes(STUDIO_PRINT_GUIDE_CAPABILITY)) return 8;
  if (readers.length > 0) return 7;
  return minimumStudioLegacyProjectFileVersion(pages, master);
}

/** 높은 reader 버전을 가진 기존 문서는 설정 제거만으로 조용히 낮추지 않는다. */
export function resolveStudioProjectFileVersion(
  pages: readonly unknown[], master: unknown, storedVersion?: unknown,
): StudioProjectFileVersion {
  const minimum = minimumStudioProjectFileVersion(pages, master);
  if (storedVersion === 8 || minimum === 8) return 8;
  if (storedVersion === 7 || minimum === 7) return 7;
  if (storedVersion === 6 || minimum === 6) return 6;
  if (storedVersion === 5 || minimum === 5) return 5;
  if (storedVersion === 4 || minimum === 4) return 4;
  return storedVersion === 3 ? 3 : minimum;
}

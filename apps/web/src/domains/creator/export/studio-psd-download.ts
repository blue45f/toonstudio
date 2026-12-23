import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { blobWithProvenance } from "./studio-export";
import type { PsdExportResult } from "./studio-psd-export";

const bi = (ko: string, en: string): string => translateBilingualValueForActiveLocale("StudioExportMenuPanel", ko, en);

type PsdDownloadStatus = { tone: "warn" | "good"; text: string };

/** Confirm before a layered file with unapplied erasures can be saved or shared. */
export async function downloadStudioLayeredPsd(
  result: PsdExportResult, fileName: string, message: string, isCurrent: () => boolean,
): Promise<PsdDownloadStatus | null> {
  if (!isCurrent()) return null;
  if ((result.unappliedEraserLayerCount ?? 0) > 0 && !window.confirm(bi(
    "이 PSD에는 지우기 전 그림이 남아요. 지우개 효과는 적용되지 않고 빈 레이어로만 저장되므로, 다른 사람이 지운 그림을 볼 수 있어요. 완성된 화면을 공유하려면 PNG로 내보내 확인해 주세요. 그래도 레이어별 PSD를 저장할까요?",
    "This PSD retains artwork from before erasing. Eraser effects become empty layers, so recipients may see the erased artwork. To share the finished appearance, export and inspect a PNG instead. Download the layered PSD anyway?",
  ))) {
    return { tone: "warn", text: bi("PSD 다운로드를 취소했어요. 완성 화면을 공유하려면 PNG로 내보내 확인해 주세요.", "PSD download cancelled. Export and inspect a PNG for the finished appearance.") };
  }
  if (!isCurrent()) return null;
  const blob = await blobWithProvenance(result.blob, "psd");
  if (!isCurrent()) return null;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  try {
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
  return { tone: result.skipped.length > 0 ? "warn" : "good", text: message };
}

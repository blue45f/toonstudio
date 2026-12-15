import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { appendStoryLongImageImport, storyLongImageDocumentFingerprint } from "./story-long-image-import";
import { planStoryLongImageWindows, type StoryImageRect } from "./story-long-image-plan";
import { cropStoryLongImageInWorker } from "./story-long-image-worker-client";
import { createEmptyPlotrDocument, loadPlotrDocument, savePlotrDocument, storyDocumentIsUnsaved } from "./story-beat-device-store";
import { decodeStoryOriginalRaster } from "./story-source-archive";
import { storyDocumentContentKey } from "./story-document-validation";

/** 실브라우저 전용 검증 진입점이다. 실제 AI 공급자 응답이나 분할 품질을 검증하지 않는다. */
export interface StoryLongImageBrowserReceipt {
  readonly projectId: string;
  readonly sourceSha256: string;
  readonly analysisWindows: readonly StoryImageRect[];
  readonly cuts: readonly { readonly id: string; readonly rect: StoryImageRect; readonly pngSha256: string }[];
}

function requireProofProject(projectId: string): void {
  if (!/^story-production-proof-[a-f0-9-]{36}$/u.test(projectId)) throw new Error("격리된 브라우저 검증 프로젝트만 사용할 수 있어요.");
}
function pixelAt(x: number, y: number): readonly number[] { return [x * 13, y % 251, (x + y) % 256, 255]; }
async function fixtureFile(signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  const width = 16, height = 12_001, canvas = new OffscreenCanvas(width, height);
  try {
    const context = canvas.getContext("2d"); if (!context) throw new Error("검증 이미지 캔버스 없음");
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set(pixelAt(x, y), (y * width + x) * 4);
    context.putImageData(new ImageData(pixels, width, height), 0, 0);
    const png = await canvas.convertToBlob({ type: "image/png" }); signal.throwIfAborted();
    return new File([png], "generated-manuscript-proof.png", { type: "image/png" });
  } finally { canvas.width = 0; canvas.height = 0; }
}
async function exactCropPixels(bytes: ArrayBuffer, rect: StoryImageRect, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted(); const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(rect.width, rect.height);
  try {
    signal.throwIfAborted();
    if (bitmap.width !== rect.width || bitmap.height !== rect.height) throw new Error("실제 PNG 치수 불일치");
    const context = canvas.getContext("2d"); if (!context) throw new Error("PNG 검증 캔버스 없음");
    context.drawImage(bitmap, 0, 0);
    const actual = context.getImageData(0, 0, rect.width, rect.height).data;
    for (let y = 0; y < rect.height; y++) for (let x = 0; x < rect.width; x++) {
      const expected = pixelAt(rect.left + x, rect.top + y);
      for (let channel = 0; channel < 4; channel++) if (actual[(y * rect.width + x) * 4 + channel] !== expected[channel]) throw new Error(`실제 PNG 픽셀 불일치: ${x},${y},${channel}`);
    }
  } finally { bitmap.close(); canvas.width = 0; canvas.height = 0; }
}
function pngDataUrl(bytes: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(binary)}`;
}

/** 새 검증 프로젝트에만 저장한다. 호출자는 새 페이지/프로필에서 실행하고 재접속 후 아래 검증기를 실행한다. */
export async function prepareStoryLongImageBrowserProof(signal: AbortSignal): Promise<StoryLongImageBrowserReceipt> {
  const projectId = `story-production-proof-${crypto.randomUUID()}`; requireProofProject(projectId);
  const before = createEmptyPlotrDocument(projectId), initialKey = storyDocumentContentKey(before);
  const initial = await savePlotrDocument(before); if (!initial.savedToDevice) throw new Error("초기 원고의 실제 기기 저장 실패");
  const file = await fixtureFile(signal), bytes = await file.arrayBuffer(), sourceSha256 = sha256HexPortable(new Uint8Array(bytes));
  const windows = planStoryLongImageWindows(16, 12_001);
  const analysis = await cropStoryLongImageInWorker({ version: 1, requestId: crypto.randomUUID(), mode: "analysis", file, width: 16, height: 12_001, rects: windows.map(({ left, top, width, height }) => ({ left, top, width, height })) }, signal);
  if (analysis.length !== 3 || analysis.some((image) => image.mime !== "image/jpeg" || image.height > 1536)) throw new Error("실제 분석 창 치수 불일치");
  const rects: StoryImageRect[] = [{ left: 2, top: 5_600, width: 7, height: 800 }, { left: 0, top: 0, width: 4, height: 3 }, { left: 13, top: 11_998, width: 3, height: 3 }];
  const crops = await cropStoryLongImageInWorker({ version: 1, requestId: crypto.randomUUID(), mode: "crop", file, width: 16, height: 12_001, rects }, signal);
  for (const image of crops) await exactCropPixels(image.bytes, image.rect, signal);
  const untouched = await loadPlotrDocument(projectId);
  if (storyDocumentContentKey(untouched) !== initialKey || storyDocumentIsUnsaved(projectId)) throw new Error("검토 전에 저장 원고가 바뀌었어요.");
  const selection = { actorId: getAuthUserId(), authRevision: getAuthSessionRevision(), revision: getUserAiSnapshot().revision, routeId: "browser-proof-local-no-provider", consentConfirmed: true };
  const candidate = { inputFingerprint: storyLongImageDocumentFingerprint(untouched), source: { width: 16, height: 12_001, fileName: file.name, sha256: sourceSha256 }, selection,
    panels: crops.map((image, index) => ({ id: `proof-${index}`, windowIndex: index, rect: image.rect, description: `실제 크롭 ${index}`, overlaps: [], dataUrl: pngDataUrl(image.bytes) })) };
  // 가운데 후보를 명시적으로 선택 해제해 전체 자동 append를 검출한다.
  let id = 0; const selected = appendStoryLongImageImport(untouched, candidate, ["proof-0", "proof-2"], false, () => `proof-saved-${++id}`);
  if (selected.cuts.length !== 2) throw new Error("선택하지 않은 후보가 추가됐어요.");
  signal.throwIfAborted(); const saved = await savePlotrDocument(selected); if (!saved.savedToDevice) throw new Error("실제 크롭의 기기 저장 실패");
  return { projectId, sourceSha256, analysisWindows: windows, cuts: saved.document.cuts.map((cut) => {
    if (!cut.generatedImage || !cut.importSource) throw new Error("실제 이미지 또는 원본 좌표 없음");
    return { id: cut.id, rect: cut.importSource.rect, pngSha256: sha256HexPortable(decodeStoryOriginalRaster(cut.generatedImage.dataUrl).bytes) };
  }) };
}

/** prepare 호출 뒤 페이지를 실제로 새로 연 다음 실행한다. 메모리·session cache가 저장을 대신하면 실패한다. */
export async function verifyStoryLongImageBrowserProof(receipt: StoryLongImageBrowserReceipt, signal: AbortSignal): Promise<{ readonly cutCount: number; readonly exactPngBytes: true; readonly exactPixels: true; readonly sourceCoordinates: true; readonly savedToDevice: true }> {
  requireProofProject(receipt.projectId); signal.throwIfAborted();
  const document = await loadPlotrDocument(receipt.projectId); signal.throwIfAborted();
  if (storyDocumentIsUnsaved(receipt.projectId) || document.cuts.length !== receipt.cuts.length) throw new Error("재접속한 기기 원고가 저장 목록과 달라요.");
  for (const expected of receipt.cuts) {
    const cut = document.cuts.find((entry) => entry.id === expected.id);
    if (!cut?.generatedImage || cut.generatedImage.origin !== "imported" || cut.dialogues.length || cut.importSource?.sha256 !== receipt.sourceSha256 || JSON.stringify(cut.importSource.rect) !== JSON.stringify(expected.rect)) throw new Error("재접속한 크롭의 원본 좌표 또는 내용 불일치");
    const bytes = decodeStoryOriginalRaster(cut.generatedImage.dataUrl).bytes;
    if (sha256HexPortable(bytes) !== expected.pngSha256) throw new Error("기기에 저장한 PNG 바이트 불일치");
    await exactCropPixels(Uint8Array.from(bytes).buffer, expected.rect, signal);
  }
  return { cutCount: document.cuts.length, exactPngBytes: true, exactPixels: true, sourceCoordinates: true, savedToDevice: true };
}

import { parseStudioUploadImageDimensions } from "../../studio-upload-image-safety";
import { STORY_LONG_IMAGE_LIMITS, storyAnalysisSize } from "./story-long-image-plan";
import { validateStoryLongImageWorkerImages, validateStoryLongImageWorkerRequest, type StoryLongImageWorkerImage } from "./story-long-image-worker-protocol";

const workerScope = globalThis as typeof globalThis & { postMessage(message: unknown, transfer: Transferable[]): void; onmessage: ((event: MessageEvent<unknown>) => void) | null };
workerScope.onmessage = async (event) => {
  let requestId = "invalid";
  let bitmap: ImageBitmap | undefined;
  try {
    const request = validateStoryLongImageWorkerRequest(event.data); requestId = request.requestId;
    const header = parseStudioUploadImageDimensions(await request.file.arrayBuffer());
    if (header.width !== request.width || header.height !== request.height) throw new Error("Original header dimensions changed");
    bitmap = await createImageBitmap(request.file);
    if (bitmap.width !== request.width || bitmap.height !== request.height) throw new Error("Decoded image dimensions differ from its header");
    const images: StoryLongImageWorkerImage[] = [];
    let total = 0;
    for (const rect of request.rects) {
      const size = request.mode === "analysis" ? storyAnalysisSize(rect) : rect;
      const canvas = new OffscreenCanvas(size.width, size.height);
      try {
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Crop surface unavailable");
        if (request.mode === "analysis") { context.fillStyle = "#ffffff"; context.fillRect(0, 0, size.width, size.height); }
        context.drawImage(bitmap, rect.left, rect.top, rect.width, rect.height, 0, 0, size.width, size.height);
        const mime = request.mode === "analysis" ? "image/jpeg" : "image/png";
        const blob = await canvas.convertToBlob({ type: mime, quality: 0.8 });
        const maximum = request.mode === "analysis" ? STORY_LONG_IMAGE_LIMITS.maxAnalysisBytes : STORY_LONG_IMAGE_LIMITS.maxCropBytes;
        if (blob.type !== mime || blob.size < 1 || blob.size > maximum || total + blob.size > STORY_LONG_IMAGE_LIMITS.maxTotalCropBytes) throw new Error("Crop encoding exceeds the byte limit");
        const bytes = await blob.arrayBuffer(); total += bytes.byteLength;
        images.push({ rect, width: size.width, height: size.height, mime, bytes });
      } finally { canvas.width = 0; canvas.height = 0; }
    }
    validateStoryLongImageWorkerImages(images, request);
    workerScope.postMessage({ kind: "result", version: 1, requestId, images }, images.map((image) => image.bytes));
  } catch (cause) {
    workerScope.postMessage({ kind: "error", version: 1, requestId, message: (cause instanceof Error ? cause.message : "Image crop failed").slice(0, 500) }, []);
  } finally { bitmap?.close(); }
};

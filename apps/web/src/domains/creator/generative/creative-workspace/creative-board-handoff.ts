import {
  addCreativeAsset, createCreativeBoardItem, creativeBytesDataUrl, creativeImageBytes, CREATIVE_GENERATION_METADATA_LIMITS,
  CREATIVE_LIMITS, workspaceText, type CreativeWorkspace, type IncomingCreativeAsset,
} from "./creative-workspace-model";

export interface IncomingBoardImage {
  readonly id: string;
  readonly blob: Blob;
  readonly name: string;
  readonly prompt?: string | undefined;
  readonly provider?: string | undefined;
  readonly model?: string | undefined;
}

/** 보드 파일과 제작 도구에서 온 원본 모두 같은 디코드·치수 검사를 통과해야 한다. */
export async function verifyCreativeBoardImage(
  image: ReturnType<typeof creativeImageBytes>,
  expected: { readonly width: number; readonly height: number },
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  if (typeof createImageBitmap !== "function") throw new Error(workspaceText("이 브라우저에서는 보드 이미지를 검증할 수 없어요. 최신 브라우저에서 다시 열어 주세요.", "This browser cannot verify board images. Open the file in a current browser."));
  try {
    const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.mime }), { imageOrientation: "none" });
    try {
      signal.throwIfAborted();
      if (bitmap.width !== expected.width || bitmap.height !== expected.height) throw new Error("Image dimensions do not match the board.");
    } finally { bitmap.close(); }
  } catch (cause) {
    signal.throwIfAborted();
    throw new Error(workspaceText("가져온 이미지를 열 수 없어요. 보드 파일의 원본을 확인해 주세요.", "An imported image could not be decoded. Check the originals in the board file."), { cause });
  }
}

export async function prepareIncomingBoardImage(input: IncomingBoardImage, signal: AbortSignal): Promise<IncomingCreativeAsset> {
  signal.throwIfAborted();
  const { blob, name, prompt, provider, model } = input;
  if (!input.id.trim() || !name.trim() || !["image/png", "image/jpeg", "image/webp"].includes(blob.type)) {
    throw new Error(workspaceText("이름이 있는 PNG·JPEG·WebP 원본을 보내 주세요.", "Send a named PNG, JPEG or WebP original."));
  }
  if (!Number.isSafeInteger(blob.size) || blob.size < 1 || blob.size > CREATIVE_LIMITS.imageBytes) {
    throw new Error(workspaceText("보드에는 비어 있지 않은 12MiB 이하의 원본을 추가할 수 있어요.", "Board images must be nonempty and no larger than 12 MiB."));
  }
  if ((prompt?.length ?? 0) > CREATIVE_LIMITS.promptCharacters ||
    (provider?.length ?? 0) > CREATIVE_GENERATION_METADATA_LIMITS.provider ||
    (model?.length ?? 0) > CREATIVE_GENERATION_METADATA_LIMITS.model) {
    throw new Error(workspaceText("생성 정보가 보드 저장 한도를 넘어요. 원본은 변경하지 않았어요.", "The generation details exceed the board limit. The original is unchanged."));
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  if (bytes.byteLength !== blob.size) throw new Error(workspaceText("전달된 원본 크기가 일치하지 않아요.", "The original image size does not match."));
  const dataUrl = creativeBytesDataUrl(bytes, blob.type);
  const image = creativeImageBytes(dataUrl);
  await verifyCreativeBoardImage(image, image, signal);
  signal.throwIfAborted();
  return { dataUrl, width: image.width, height: image.height, name, prompt, provider, model };
}

/** 저장소에는 보관함 원본과 해당 원본을 가리키는 보드 배치를 한 스냅샷으로 전달한다. */
export function withIncomingBoardImage(current: CreativeWorkspace, image: IncomingCreativeAsset): CreativeWorkspace {
  if (current.items.length >= CREATIVE_LIMITS.items || current.assets.length >= CREATIVE_LIMITS.assets) {
    throw new Error(workspaceText("보드 배치 또는 보관함이 가득 찼어요. 빈 자리를 만든 뒤 다시 시도해 주세요.", "The board or library is full. Free up space before retrying."));
  }
  const next = addCreativeAsset(current, image);
  const asset = next.assets.at(-1);
  if (!asset) throw new Error(workspaceText("원본을 보관함에 연결할 수 없어요.", "The original could not be linked to the library."));
  const item = createCreativeBoardItem("image", asset);
  // 기존 배치에 새 원본이 정확히 포개지지 않도록 보드 안에서 여유 있는 자리를 우선한다.
  for (let y = 32; y + item.height <= CREATIVE_LIMITS.boardHeight; y += 32) {
    for (let x = 32; x + item.width <= CREATIVE_LIMITS.boardWidth; x += 32) {
      const occupied = current.items.some((other) => x < other.x + other.width && other.x < x + item.width
        && y < other.y + other.height && other.y < y + item.height);
      if (!occupied) return { ...next, items: [...next.items, { ...item, x, y }] };
    }
  }
  const offset = 24 * (1 + current.items.length % 12);
  return { ...next, items: [...next.items, { ...item, x: item.x + offset, y: item.y + offset }] };
}

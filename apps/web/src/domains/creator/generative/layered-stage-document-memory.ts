import type { RegisteredCharacterSheetEntry, WorkbenchDocumentState } from "./layered-stage-canvas-engine";

export const MAX_CHARACTER_IMAGE_CHARS = 32 * 1024 * 1024;
export const MAX_RETAINED_DOCUMENT_BYTES = 192 * 1024 * 1024;

/** 되돌리기 이력이 공유하는 버퍼와 캐릭터 이미지는 한 번만 센다. */
export function retainedDocumentBytes(documents: readonly WorkbenchDocumentState[]): number {
  const buffers = new Set<ArrayBufferLike>();
  const images = new Set<RegisteredCharacterSheetEntry["assets"][number]>();
  let bytes = 0;
  for (const document of documents) {
    for (const layer of document.layers) {
      if (layer.kind === "raster" && !buffers.has(layer.rgba.buffer)) {
        buffers.add(layer.rgba.buffer);
        bytes += layer.rgba.buffer.byteLength;
      }
    }
    for (const character of document.characters) for (const asset of character.assets) {
      if (!images.has(asset)) { images.add(asset); bytes += asset.base64.length * 2; }
    }
  }
  return bytes;
}

export function validateCharacterImages(characters: readonly RegisteredCharacterSheetEntry[]): void {
  const ids = new Set<string>();
  let charactersSize = 0;
  if (characters.length > 64) throw new Error("캐릭터는 원고마다 64명까지 저장할 수 있어요.");
  for (const character of characters) {
    if (ids.has(character.characterId) || character.assets.length > 6) {
      throw new Error("캐릭터 식별자 또는 시트 장수가 올바르지 않아요.");
    }
    ids.add(character.characterId);
    for (const asset of character.assets) {
      charactersSize += asset.base64.length;
      if (charactersSize > MAX_CHARACTER_IMAGE_CHARS) {
        throw new Error("캐릭터 이미지 저장 한도를 넘었어요. 기존 원고를 파일로 보관한 뒤 시트를 정리해 주세요.");
      }
    }
  }
}

/** 변경되지 않은 래스터 버퍼는 한 번만 계산해 큰 원고의 되돌리기 메모리를 제한한다. */
export function boundedDocumentHistory(
  current: WorkbenchDocumentState,
  candidates: readonly WorkbenchDocumentState[],
  budget = MAX_RETAINED_DOCUMENT_BYTES,
): readonly WorkbenchDocumentState[] {
  const buffers = new Set<ArrayBufferLike>();
  const images = new Set<RegisteredCharacterSheetEntry["assets"][number]>();
  let total = 0;
  const retain = (document: WorkbenchDocumentState) => {
    for (const layer of document.layers) {
      if (layer.kind === "raster" && !buffers.has(layer.rgba.buffer)) {
        buffers.add(layer.rgba.buffer);
        total += layer.rgba.buffer.byteLength;
      }
    }
    for (const character of document.characters) {
      for (const asset of character.assets) {
        if (!images.has(asset)) {
          images.add(asset);
          total += asset.base64.length * 2;
        }
      }
    }
  };
  retain(current);
  const history: WorkbenchDocumentState[] = [];
  for (const previous of candidates.slice(-15).reverse()) {
    retain(previous);
    if (total > budget) break;
    history.unshift(previous);
  }
  return history;
}

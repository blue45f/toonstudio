import {
  isStudioStoryContiImageRef,
  type StudioStoryContiDocument,
  type StudioStoryContiImageRef,
  type StudioStoryContiImageValue,
} from "@toonstudio/contracts/studio-story-conti-persistence";

/**
 * 기획 콘티 이미지의 동기화 경계 변환.
 *
 * 기기 문서와 인메모리 타입은 dataUrl을 유지한다. 서버로 보낼 때만
 * 이미지 자리 8곳을 내용 주소 참조 객체로 바꾸고, 서버 문서를 받을
 * 때 참조를 다시 dataUrl로 수화한다. 수화가 하나라도 실패하면
 * 부분 문서를 만들지 않고 오류를 던져 기기 문서가 그대로 남게 한다.
 */

export interface StudioStoryContiImageCandidate {
  readonly ref: StudioStoryContiImageRef;
  readonly bytes: Uint8Array;
  readonly dataUrl: string;
}

interface ImageSlot {
  readonly get: () => StudioStoryContiImageValue | undefined;
  readonly set: (value: StudioStoryContiImageValue) => void;
  readonly width?: number;
  readonly height?: number;
}

function imageSlots(document: StudioStoryContiDocument): ImageSlot[] {
  const slots: ImageSlot[] = [];
  for (const cut of document.cuts) {
    if (cut.generatedImage) {
      const image = cut.generatedImage;
      slots.push({
        get: () => image.dataUrl,
        set: (value) => { image.dataUrl = value; },
        width: image.width,
        height: image.height,
      });
    }
    for (const source of cut.sourceImages ?? []) {
      slots.push({
        get: () => source.dataUrl,
        set: (value) => { source.dataUrl = value; },
        width: source.width,
        height: source.height,
      });
    }
    if (cut.contiSketchDataUrl !== undefined) {
      slots.push({
        get: () => cut.contiSketchDataUrl,
        set: (value) => { cut.contiSketchDataUrl = value; },
      });
    }
  }
  for (const asset of document.assets) {
    if (asset.referenceImageDataUrl !== undefined) {
      slots.push({
        get: () => asset.referenceImageDataUrl,
        set: (value) => { asset.referenceImageDataUrl = value; },
      });
    }
    if (asset.generatedImage) {
      const image = asset.generatedImage;
      slots.push({
        get: () => image.dataUrl,
        set: (value) => { image.dataUrl = value; },
        width: image.width,
        height: image.height,
      });
    }
    if (asset.originalVisualSnapshot?.referenceImageDataUrl !== undefined) {
      const snapshot = asset.originalVisualSnapshot;
      slots.push({
        get: () => snapshot.referenceImageDataUrl,
        set: (value) => { snapshot.referenceImageDataUrl = value; },
      });
    }
  }
  const styleSlots = (referenceImages: StudioStoryContiImageValue[] | undefined) => {
    referenceImages?.forEach((_, index) => {
      slots.push({
        get: () => referenceImages[index],
        set: (value) => { referenceImages[index] = value; },
      });
    });
  };
  styleSlots(document.artStyle.referenceImages);
  for (const preset of document.customStylePresets) {
    styleSlots(preset.referenceImages);
  }
  for (const node of document.spatialBoard.nodes) {
    if (node.imageDataUrl !== undefined) {
      slots.push({
        get: () => node.imageDataUrl,
        set: (value) => { node.imageDataUrl = value; },
      });
    }
  }
  return slots;
}

function cloneDocument(
  document: StudioStoryContiDocument,
): StudioStoryContiDocument {
  return JSON.parse(JSON.stringify(document)) as StudioStoryContiDocument;
}

export function decodeStudioStoryContiImageDataUrl(dataUrl: string): {
  readonly contentType: StudioStoryContiImageRef["contentType"];
  readonly bytes: Uint8Array;
} {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/u
    .exec(dataUrl);
  if (!match) throw new Error("콘티 이미지 dataUrl 형식을 확인해 주세요.");
  const binary = atob(match[2] as string);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return {
    contentType: `image/${match[1]}` as StudioStoryContiImageRef["contentType"],
    bytes,
  };
}

export function encodeStudioStoryContiImageDataUrl(
  contentType: string,
  bytes: Uint8Array,
): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return `data:${contentType};base64,${btoa(binary)}`;
}

export async function studioStoryContiImageDigest(
  bytes: Uint8Array,
): Promise<string> {
  const hash = await globalThis.crypto.subtle.digest(
    "SHA-256",
    bytes as BufferSource,
  );
  const hex = [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}

/**
 * 기기 문서를 서버 참조 문서로 바꾼다. 같은 이미지가 여러 자리에
 * 있어도 후보는 digest당 하나만 만들어 업로드가 한 번만 일어난다.
 * 이미 참조 객체인 자리는 그대로 둔다.
 */
export async function externalizeStudioStoryContiDocument(
  source: StudioStoryContiDocument,
): Promise<{
  readonly document: StudioStoryContiDocument;
  readonly images: ReadonlyMap<string, StudioStoryContiImageCandidate>;
}> {
  const document = cloneDocument(source);
  const images = new Map<string, StudioStoryContiImageCandidate>();
  const byDataUrl = new Map<string, StudioStoryContiImageCandidate>();
  for (const slot of imageSlots(document)) {
    const value = slot.get();
    if (value === undefined || isStudioStoryContiImageRef(value)) continue;
    let candidate = byDataUrl.get(value);
    if (!candidate) {
      const { contentType, bytes } =
        decodeStudioStoryContiImageDataUrl(value);
      const digest = await studioStoryContiImageDigest(bytes);
      candidate = images.get(digest) ?? {
        ref: {
          kind: "toonstudio.conti-image-ref",
          digest,
          contentType,
          byteLength: bytes.byteLength,
        },
        bytes,
        dataUrl: value,
      };
      images.set(digest, candidate);
      byDataUrl.set(value, candidate);
    }
    slot.set({
      ...candidate.ref,
      ...(slot.width !== undefined ? { width: slot.width } : {}),
      ...(slot.height !== undefined ? { height: slot.height } : {}),
    });
  }
  return { document, images };
}

/**
 * 서버 참조 문서를 기기 문서 모양으로 수화한다. 레거시 dataUrl은
 * 그대로 두고, 참조는 digest당 한 번만 가져온다. 하나라도 실패하면
 * 전체가 실패해 호출 쪽이 기기 문서를 바꾸지 않게 한다.
 */
export async function hydrateStudioStoryContiDocument(
  source: StudioStoryContiDocument,
  fetchDataUrl: (ref: StudioStoryContiImageRef) => Promise<string>,
): Promise<StudioStoryContiDocument> {
  const document = cloneDocument(source);
  const pending = new Map<string, Promise<string>>();
  const slots = imageSlots(document);
  const replacements: { slot: ImageSlot; dataUrl: string }[] = [];
  for (const slot of slots) {
    const value = slot.get();
    if (value === undefined || !isStudioStoryContiImageRef(value)) continue;
    let request = pending.get(value.digest);
    if (!request) {
      request = fetchDataUrl(value);
      pending.set(value.digest, request);
    }
    replacements.push({ slot, dataUrl: await request });
  }
  for (const { slot, dataUrl } of replacements) slot.set(dataUrl);
  return document;
}

/** 레거시 dataUrl 이미지가 남아 있는지 확인한다. */
export function hasInlineStudioStoryContiImage(
  document: StudioStoryContiDocument,
): boolean {
  return imageSlots(document).some(
    (slot) => typeof slot.get() === "string",
  );
}

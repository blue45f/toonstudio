declare const studioVectorReferenceSourceBudgetReceiptBrand: unique symbol;

/**
 * Opaque proof that an exact element array was already JSON-serialized and UTF-8 measured under
 * an exact source budget. Runtime metadata lives in the private WeakMap, so callers cannot forge
 * a receipt by constructing a structurally similar object.
 */
export interface StudioVectorReferenceSourceBudgetReceipt {
  readonly [studioVectorReferenceSourceBudgetReceiptBrand]: true;
}

interface StudioVectorReferenceSourceBudgetReceiptMetadata {
  readonly elements: readonly unknown[];
  readonly elementSnapshot: readonly unknown[];
  readonly maxSourceBytes: number;
  readonly sourceByteLength: number;
}

const SOURCE_BUDGET_RECEIPTS = new WeakMap<
  StudioVectorReferenceSourceBudgetReceipt,
  StudioVectorReferenceSourceBudgetReceiptMetadata
>();
const UTF8_ENCODER = new TextEncoder();

/** 원본을 JSON 으로 적은 글의 UTF-8 바이트 수. */
function measureSerializedSource(elements: readonly unknown[]): number {
  const serializedSource = JSON.stringify(elements);
  if (serializedSource === undefined) throw new TypeError("empty vector source budget receipt");
  return UTF8_ENCODER.encode(serializedSource).byteLength;
}

/**
 * `measure` 는 같은 글의 바이트 수를 글을 통째로 만들지 않고 재는 방법이다. 이 모듈은 편집기 첫 묶음의 의존 없는 잎이라
 * 재는 방법을 직접 가져오지 않고 넘겨받는다.
 */
export function createStudioVectorReferenceSourceBudgetReceipt(
  elements: readonly unknown[],
  maxSourceBytes: number,
  measure: (elements: readonly unknown[]) => number = measureSerializedSource,
): {
  readonly receipt: StudioVectorReferenceSourceBudgetReceipt;
  readonly sourceByteLength: number;
} {
  const sourceByteLength = measure(elements);
  if (
    !Number.isSafeInteger(maxSourceBytes)
    || maxSourceBytes <= 0
  ) {
    throw new RangeError("invalid vector source budget receipt");
  }
  const receipt = Object.freeze({}) as StudioVectorReferenceSourceBudgetReceipt;
  SOURCE_BUDGET_RECEIPTS.set(receipt, {
    elements,
    elementSnapshot: [...elements],
    maxSourceBytes,
    sourceByteLength,
  });
  queueMicrotask(() => SOURCE_BUDGET_RECEIPTS.delete(receipt));
  return { receipt, sourceByteLength };
}

/**
 * One-shot same-turn consumption. Product preparation reads before its first await; any delayed
 * wrapper or later mutation crosses the microtask expiry and falls back to canonical measurement.
 */
export function readStudioVectorReferenceSourceBudgetReceipt(
  receipt: StudioVectorReferenceSourceBudgetReceipt | undefined,
  elements: readonly unknown[],
  maxSourceBytes: number,
): number | null {
  if (!receipt) return null;
  const metadata = SOURCE_BUDGET_RECEIPTS.get(receipt);
  SOURCE_BUDGET_RECEIPTS.delete(receipt);
  if (
    !metadata
    || metadata.elements !== elements
    || metadata.maxSourceBytes !== maxSourceBytes
    || metadata.elementSnapshot.length !== elements.length
    || metadata.elementSnapshot.some((element, index) => element !== elements[index])
  ) return null;
  return metadata.sourceByteLength;
}

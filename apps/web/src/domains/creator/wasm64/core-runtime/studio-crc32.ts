/**
 * Shared ZIP/PNG-compatible CRC-32 core.
 *
 * 열여섯 바이트를 한 번에 접는다(slicing-by-16). 표의 k 번째 묶음은 바이트 하나를 넣고 0 을 k 개 더 넣은 레지스터 값이라서,
 * 열여섯 자리의 값을 따로 찾아 더하면 한 바이트씩 열여섯 번 접은 것과 같다. 그림이 많은 원고는 저장할 때마다 메인 스레드에서
 * 수백 MB 를 접는다.
 */
const STUDIO_CRC32_TABLE = (() => {
  const table = new Int32Array(16 * 256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb8_8320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  for (let index = 256; index < table.length; index += 1) {
    const before = table[index - 256]!;
    table[index] = (before >>> 8) ^ table[before & 0xff]!;
  }
  return table;
})();

/** Register value before any byte has been folded in. */
export const STUDIO_CRC32_INITIAL_STATE = 0xffff_ffff;

/**
 * Folds `bytes[start, end)` into a running CRC-32 register and returns the new register.
 *
 * The register is the raw (un-finalized) state, so callers can split one logical buffer into
 * arbitrary slices — for example to yield to the event loop between slices — and obtain exactly
 * the same digest `calculateStudioCrc32` produces for the whole buffer. Pass the result through
 * `finalizeStudioCrc32` once every slice has been folded in.
 */
export function updateStudioCrc32(
  state: number,
  bytes: Uint8Array,
  start = 0,
  end = bytes.byteLength,
): number {
  const table = STUDIO_CRC32_TABLE;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let crc = state | 0;
  const stop = Math.min(end, bytes.byteLength);
  let index = Math.max(0, start);
  for (; index + 16 <= stop; index += 16) {
    const a = crc ^ view.getInt32(index, true);
    const b = view.getInt32(index + 4, true);
    const c = view.getInt32(index + 8, true);
    const d = view.getInt32(index + 12, true);
    crc = table[0xf00 | (a & 0xff)] ^ table[0xe00 | ((a >>> 8) & 0xff)]
      ^ table[0xd00 | ((a >>> 16) & 0xff)] ^ table[0xc00 | (a >>> 24)]
      ^ table[0xb00 | (b & 0xff)] ^ table[0xa00 | ((b >>> 8) & 0xff)]
      ^ table[0x900 | ((b >>> 16) & 0xff)] ^ table[0x800 | (b >>> 24)]
      ^ table[0x700 | (c & 0xff)] ^ table[0x600 | ((c >>> 8) & 0xff)]
      ^ table[0x500 | ((c >>> 16) & 0xff)] ^ table[0x400 | (c >>> 24)]
      ^ table[0x300 | (d & 0xff)] ^ table[0x200 | ((d >>> 8) & 0xff)]
      ^ table[0x100 | ((d >>> 16) & 0xff)] ^ table[d >>> 24];
  }
  for (; index < stop; index += 1) {
    crc = (crc >>> 8) ^ table[(crc ^ bytes[index]!) & 0xff]!;
  }
  return crc >>> 0;
}

/** Turns a running register into the standard ZIP/PNG CRC-32 value. */
export function finalizeStudioCrc32(state: number): number {
  return (state ^ 0xffff_ffff) >>> 0;
}

/** Calculates the standard reflected CRC-32 used by ZIP and PNG. */
export function calculateStudioCrc32(bytes: Uint8Array): number {
  return finalizeStudioCrc32(updateStudioCrc32(STUDIO_CRC32_INITIAL_STATE, bytes));
}

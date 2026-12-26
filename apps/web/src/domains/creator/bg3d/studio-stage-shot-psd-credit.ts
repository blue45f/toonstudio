import { STUDIO_BG3D_SHOT_PSD_MAX_OUTPUT_BYTES, STUDIO_BG3D_SHOT_PSD_MIME } from "./studio-bg3d-shot-psd-contract";

const XMP_RESOURCE_ID = 1060;
const MAX_RESOURCE_BYTES = 1_048_576;
const resourceError = () => new Error("레이어 PSD에 모델 출처를 기록할 수 없어요.");

const xmlText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** PSD v1의 XMP 이미지 리소스에 모델 출처만 넣는다. 원고 전체의 라이선스는 선언하지 않는다. */
export async function appendStageShotPsdCredit(blob: Blob, credit: string): Promise<Blob> {
  if (blob.type !== STUDIO_BG3D_SHOT_PSD_MIME || blob.size < 34) throw resourceError();
  const header = new DataView(await blob.slice(0, 30).arrayBuffer());
  if (header.getUint32(0) !== 0x38425053 || header.getUint16(4) !== 1) throw resourceError();
  const sizeOffset = 30 + header.getUint32(26);
  if (sizeOffset + 4 > blob.size) throw resourceError();
  const size = new DataView(await blob.slice(sizeOffset, sizeOffset + 4).arrayBuffer()).getUint32(0);
  const start = sizeOffset + 4, end = start + size;
  if (size > MAX_RESOURCE_BYTES || end + 4 > blob.size) throw resourceError();
  // 현재 내보내기 인코더가 기록한 리소스만 읽고, 기존 XMP가 있다면 덮어쓰지 않는다.
  const resources = new DataView(await blob.slice(start, end).arrayBuffer());
  for (let offset = 0; offset < size;) {
    if (offset + 7 > size || resources.getUint32(offset) !== 0x3842494d) throw resourceError();
    if (resources.getUint16(offset + 4) === XMP_RESOURCE_ID) throw resourceError();
    const nameBytes = 1 + resources.getUint8(offset + 6);
    const lengthOffset = offset + 6 + nameBytes + (nameBytes % 2);
    if (lengthOffset + 4 > size) throw resourceError();
    const dataBytes = resources.getUint32(lengthOffset);
    offset = lengthOffset + 4 + dataBytes + (dataBytes % 2);
    if (offset > size) throw resourceError();
  }

  const xmp = new TextEncoder().encode(
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt>' +
    '<rdf:li xml:lang="x-default">' + xmlText(credit) + '</rdf:li>' +
    '</rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta>',
  );
  // 8BIM + resource ID + 빈 Pascal 이름(2 bytes) + 데이터 길이 + 짝수 패딩.
  const bytes = new Uint8Array(12 + xmp.length + (xmp.length % 2));
  if (blob.size + bytes.length > STUDIO_BG3D_SHOT_PSD_MAX_OUTPUT_BYTES) throw new RangeError("3D 컷 PSD 출력 예산을 초과했어요.");
  const resource = new DataView(bytes.buffer);
  resource.setUint32(0, 0x3842494d);
  resource.setUint16(4, XMP_RESOURCE_ID);
  resource.setUint32(8, xmp.length);
  bytes.set(xmp, 12);
  const sectionSize = new ArrayBuffer(4);
  new DataView(sectionSize).setUint32(0, size + bytes.length);
  // 레이어, 합성 픽셀 및 기존 리소스를 재인코딩하거나 전체 파일을 메모리에 복사하지 않는다.
  return new Blob([blob.slice(0, sizeOffset), sectionSize, blob.slice(start, end), bytes, blob.slice(end)],
    { type: STUDIO_BG3D_SHOT_PSD_MIME });
}

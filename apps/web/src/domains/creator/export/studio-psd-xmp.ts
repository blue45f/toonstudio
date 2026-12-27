import { ProvenanceEmbedUnsupportedError } from "./studio-export-provenance-error";

export const PSD_EXPORT_MAX_FILE_BYTES = 128 * 1024 * 1024;

const rdfNamespace = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const invalid = () => new ProvenanceEmbedUnsupportedError("psd", "기존 PSD 출처 정보를 안전하게 합칠 수 없어요.");

/** 기존 루비의 문자 참조와 보정 그래프를 다시 직렬화하지 않고, 출처 설명 한 개만 같은 RDF 안에 추가한다. */
export function mergePsdProvenanceXmp(existing: Uint8Array, stamp: Uint8Array): Uint8Array {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let original: string;
  try {
    original = decoder.decode(existing);
  } catch {
    throw invalid();
  }
  const opening = /<rdf:RDF(?:\s[^<>]*)?>/u.exec(original);
  if (!opening || opening[0].endsWith("/>") || original.includes("<!")
    || original.indexOf("<rdf:RDF") !== original.lastIndexOf("<rdf:RDF")
    || original.indexOf("</rdf:RDF>") < opening.index + opening[0].length
    || original.indexOf("</rdf:RDF>") !== original.lastIndexOf("</rdf:RDF>")) throw invalid();
  if (typeof DOMParser === "function") {
    const xml = new DOMParser().parseFromString(original, "application/xml");
    if (xml.getElementsByTagName("parsererror").length || xml.getElementsByTagNameNS(rdfNamespace, "RDF").length !== 1) {
      throw invalid();
    }
  } else if (!opening[0].includes('xmlns:rdf="' + rdfNamespace + '"')) throw invalid();

  // 내보내기가 만든 패킷은 RDF에 선언한 이름 공간을 설명 안으로 옮겨 기존 문서와 분리한다.
  const packet = decoder.decode(stamp);
  const match = /<rdf:RDF(\s[^<>]+)><rdf:Description(\s[^<>]+>[\s\S]*<\/rdf:Description>)<\/rdf:RDF>/u.exec(packet);
  if (!match) throw invalid();
  const offset = opening.index + opening[0].length;
  return new TextEncoder().encode(original.slice(0, offset) + "<rdf:Description" + match[1] + match[2] + original.slice(offset));
}

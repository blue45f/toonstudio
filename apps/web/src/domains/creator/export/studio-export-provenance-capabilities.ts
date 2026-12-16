/** 형식별 파일 안 출처 표시 가능 여부. 가벼운 표라 프리플라이트가 바로 읽는다. */

export interface ProvenanceEmbedCapability {
  readonly supported: boolean;
  readonly methodKo: string;
  /** 지원하지 않을 때의 이유. */
  readonly reasonKo?: string;
}

/** 형식별 파일 안 출처 표시 가능 여부. 프리플라이트 표시의 근거다. */
export const PROVENANCE_EMBED_CAPABILITIES: Readonly<
  Record<string, ProvenanceEmbedCapability>
> = Object.freeze({
  png: { supported: true, methodKo: "PNG iTXt 청크" },
  jpg: { supported: true, methodKo: "JPG APP1 XMP" },
  jpeg: { supported: true, methodKo: "JPG APP1 XMP" },
  webp: { supported: true, methodKo: "WebP XMP 청크" },
  gif: { supported: true, methodKo: "GIF 주석 확장" },
  pdf: { supported: true, methodKo: "PDF XMP 메타데이터 스트림" },
  psd: { supported: true, methodKo: "PSD 이미지 리소스 XMP" },
  epub: { supported: true, methodKo: "EPUB OPF 설명 + XMP 파일" },
  zip: { supported: true, methodKo: "압축 파일 안 XMP 파일" },
  ora: { supported: true, methodKo: "압축 파일 안 XMP 파일" },
  svg: { supported: true, methodKo: "SVG metadata" },
  mp4: { supported: true, methodKo: "MP4 XMP UUID 박스" },
  tif: { supported: true, methodKo: "TIFF XMP 태그" },
  tiff: { supported: true, methodKo: "TIFF XMP 태그" },
  json: { supported: true, methodKo: "JSON 출처 필드" },
  webm: {
    supported: false,
    methodKo: "별도 기록 파일",
    reasonKo: "WebM은 태그 요소를 다시 쓰는 경로가 아직 없어요.",
  },
  pptx: {
    supported: false,
    methodKo: "별도 기록 파일",
    reasonKo: "PPTX는 문서 속성 파일을 다시 압축하는 경로가 아직 없어요.",
  },
  toonstudio: {
    supported: false,
    methodKo: "별도 기록 파일",
    reasonKo: "작업 파일 형식은 출처 표시를 심는 규격이 정해지지 않았어요.",
  },
});


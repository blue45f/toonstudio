/** 출처 표시를 심을 수 없을 때의 이유를 담는다. */
export class ProvenanceEmbedUnsupportedError extends Error {
  readonly format: string;
  readonly reasonKo: string;

  constructor(format: string, reasonKo: string) {
    super(reasonKo);
    this.name = "ProvenanceEmbedUnsupportedError";
    this.format = format;
    this.reasonKo = reasonKo;
  }
}

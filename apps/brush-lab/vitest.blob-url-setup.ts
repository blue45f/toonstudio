import { Blob as NodeBlob } from "node:buffer";
import { createRequire } from "node:module";
import { URL as NodeURL } from "node:url";

/**
 * vitest 4.1.x + jsdom 31 조합에서 URL.createObjectURL(new Blob(...))가
 * webidl2js 내부 _buffer 필드 변경으로 예외를 던지는 경우 Node Blob 폴백을 제공한다.
 * apps/brush-lab/src 경계 테스트를 지키기 위해 src 바깥의 Vitest 셋업 파일에 둔다.
 */
if (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom")) {
  let needsBlobUrlShim = false;
  try {
    const probeUrl = URL.createObjectURL(new Blob(["x"]));
    URL.revokeObjectURL(probeUrl);
  } catch {
    needsBlobUrlShim = true;
  }
  if (needsBlobUrlShim) {
    try {
      const requireFromSetup = createRequire(import.meta.url);
      const { implForWrapper } = requireFromSetup("jsdom/lib/generated/idl/webidl2js-internals.js") as {
        implForWrapper: (wrapper: unknown) => { _bytes?: Uint8Array; _buffer?: Uint8Array } | null;
      };
      const toNodeBlob = (blob: Blob): InstanceType<typeof NodeBlob> => {
        const impl = implForWrapper(blob);
        const bytes = impl?._bytes ?? impl?._buffer;
        return new NodeBlob(bytes ? [new Uint8Array(bytes)] : [], { type: blob.type });
      };
      URL.createObjectURL = (obj: Blob | MediaSource): string => (
        obj instanceof Blob
          ? NodeURL.createObjectURL(toNodeBlob(obj))
          : NodeURL.createObjectURL(obj as unknown as InstanceType<typeof NodeBlob>)
      );
    } catch {
      // jsdom internals unavailable; leave default environment intact.
    }
  }
}

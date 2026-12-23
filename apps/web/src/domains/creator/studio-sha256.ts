import { sha256HexPortable } from "../../shared/lib/sha256-portable";

/**
 * Frontend compatibility entrypoint. The dependency-free implementation lives in `lib` so
 * browser and API/shared contracts can use identical SHA-256 vectors without a lib -> UI import.
 */
export {
  createSha256Portable,
  sha256HexPortable,
  type StudioPortableSha256,
} from "../../shared/lib/sha256-portable";

/**
 * 브라우저의 암호 모듈로 낸 SHA-256. 계산은 메인 스레드 밖에서 하므로 수 MB 짜리 원고를 저장하는 동안에도 화면이 멈추지 않는다.
 * 암호 모듈이 없는 곳(보안 연결이 아닌 주소)에서는 같은 값을 자바스크립트로 낸다.
 */
export async function sha256HexInBackground(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return sha256HexPortable(bytes);
  const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

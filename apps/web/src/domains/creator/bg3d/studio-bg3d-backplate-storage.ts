import { parseStudioBg3dBackplateAsset, type StudioBg3dBackplateAsset } from "../contracts/studio-bg3d-scenery-settings";
import { getStudioBg3dLibrariesAuthority, type StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { captureStudioBg3dLibraryAccount } from "./studio-bg3d-library-account";
import { inspectStudioBg3dBackplateImage, normalizeStudioBg3dBackplateUpload } from "./studio-bg3d-backplate-image";

const MAX_IMAGES = 128;
const MAX_LIBRARY_BYTES = 256 * 1024 * 1024;

function parseManifest(raw: string | null): StudioBg3dBackplateAsset[] {
  if (raw === null) return [];
  if (raw.length > 64 * 1024) throw new TypeError("배경 이미지 저장 원장이 너무 커요.");
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1
    || !("assets" in value) || !Array.isArray(value.assets) || value.assets.length > MAX_IMAGES
    || Object.keys(value).length !== 2) throw new TypeError("배경 이미지 저장 원장이 손상됐어요.");
  const assets = value.assets.map((asset: unknown) => parseStudioBg3dBackplateAsset(asset));
  if (new Set(assets.map((asset) => asset.hash)).size !== assets.length || assets.reduce((sum, asset) => sum + asset.byteSize, 0) > MAX_LIBRARY_BYTES) throw new TypeError("배경 이미지 저장 원장의 예산 또는 해시가 올바르지 않아요.");
  return assets;
}

export async function hashStudioBg3dBackplateBytes(bytes: Uint8Array): Promise<`sha256:${string}`> {
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
  return `sha256:${Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("")}`;
}

export async function verifyStudioBg3dBackplateBytes(bytes: Uint8Array, expected: StudioBg3dBackplateAsset): Promise<void> {
  const asset = parseStudioBg3dBackplateAsset(expected);
  if (bytes.byteLength !== asset.byteSize) throw new TypeError("배경 이미지의 실제 크기가 장면 참조와 달라요.");
  const header = inspectStudioBg3dBackplateImage(bytes);
  if (header.mime !== asset.mime || header.width !== asset.width || header.height !== asset.height
    || await hashStudioBg3dBackplateBytes(bytes) !== asset.hash) throw new TypeError("배경 이미지 본문과 장면 참조가 달라요.");
}

/** 취소된 작업도 이미 확정된 불변 CAS를 지우지 않는다. 다른 컷·undo가 참조할 수 있다. */
export async function storeStudioBg3dBackplateBytes(input: Uint8Array, options: {
  readonly expected?: StudioBg3dBackplateAsset; readonly signal?: AbortSignal; readonly authority?: StudioBg3dLibrariesAuthority;
} = {}): Promise<StudioBg3dBackplateAsset> {
  options.signal?.throwIfAborted();
  const authority = options.authority ?? getStudioBg3dLibrariesAuthority();
  const bytes = Uint8Array.from(input);
  const header = inspectStudioBg3dBackplateImage(bytes);
  const asset = parseStudioBg3dBackplateAsset({ ...header, hash: await hashStudioBg3dBackplateBytes(bytes), byteSize: bytes.byteLength });
  if (options.expected && JSON.stringify(asset) !== JSON.stringify(parseStudioBg3dBackplateAsset(options.expected))) throw new TypeError("복원할 배경 이미지의 해시·크기·형식이 달라요.");
  options.signal?.throwIfAborted();
  return authority.mutate("backplates", (raw) => parseManifest(raw).map((entry) => entry.hash), async (context) => {
    const assets = parseManifest(context.currentRaw);
    const existing = assets.find((entry) => entry.hash === asset.hash);
    if (existing && JSON.stringify(existing) !== JSON.stringify(asset)) throw new TypeError("같은 배경 이미지 해시에 다른 메타데이터가 있어요.");
    const next = existing ? assets : [...assets, asset];
    if (next.length > MAX_IMAGES || next.reduce((sum, entry) => sum + entry.byteSize, 0) > MAX_LIBRARY_BYTES) throw new TypeError("로컬 배경 이미지 보관 한도(128개·256MiB)에 도달했어요.");
    const receipt = await context.putBlob(bytes, asset.mime);
    if (receipt.hash !== asset.hash || receipt.bytes !== asset.byteSize || receipt.mime !== asset.mime) throw new TypeError("배경 이미지 저장 영수증이 다르게 반환됐어요.");
    return { nextRaw: JSON.stringify({ version: 1, assets: next }), nextRefs: next.map((entry) => entry.hash), result: asset,
      assertCurrent: () => options.signal?.throwIfAborted() };
  }, options.signal);
}

export async function importStudioBg3dBackplate(file: Blob, signal?: AbortSignal): Promise<StudioBg3dBackplateAsset> {
  const authority = getStudioBg3dLibrariesAuthority();
  const bytes = await normalizeStudioBg3dBackplateUpload(file, signal);
  return storeStudioBg3dBackplateBytes(bytes, { signal, authority });
}

export async function readStudioBg3dBackplateBytes(input: StudioBg3dBackplateAsset,
  options: { readonly authority?: StudioBg3dLibrariesAuthority; readonly signal?: AbortSignal } = {}): Promise<Uint8Array<ArrayBuffer>> {
  const asset = parseStudioBg3dBackplateAsset(input);
  const account = captureStudioBg3dLibraryAccount();
  options.signal?.throwIfAborted();
  const bytes = await (options.authority ?? getStudioBg3dLibrariesAuthority()).readBlob({ hash: asset.hash, bytes: asset.byteSize, mime: asset.mime });
  options.signal?.throwIfAborted();
  await verifyStudioBg3dBackplateBytes(bytes, asset);
  account.check();
  options.signal?.throwIfAborted();
  return Uint8Array.from(bytes);
}

import type { StudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import { creativeReferenceBytes, creativeRequestFingerprint } from "./creative-provider-request";
import type { CreativeArtifact, CreativeReference } from "./creative-provider-schema";
import {
  assertCreativeJobCurrent as active, corruptCreativeJobs, creativeJobDigest, creativeJobRefSchema, creativeJobSchema,
  storedCreativeArtifactSchema, storedCreativeJobRecordSchema, verifyCreativeJobArtifact,
  type CreativeJob, type CreativeJobGuard, type CreativeJobRef, type StoredCreativeJobRecord,
} from "./creative-job-storage-model";

function base64(bytes: Uint8Array): string {
  const parts: string[] = [];
  // 3바이트의 배수로 나눠 중간 조각에 base64 패딩이 생기지 않게 한다.
  for (let offset = 0; offset < bytes.length; offset += 24_576) parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24_576))));
  return parts.join("");
}
async function put(bytes: Uint8Array, mime: string, cas: StudioOpfsAssetStore, guard: CreativeJobGuard, digest?: string): Promise<CreativeJobRef> {
  active(guard); const hash = digest ?? await creativeJobDigest(bytes); active(guard);
  const written = await cas.put(bytes, { mime }); active(guard);
  // CAS 중복 저장은 최초 MIME을 반환한다. 작업에는 자체 검증한 MIME을 쓰고 공용 색인은 바꾸지 않는다.
  const ref = creativeJobRefSchema.parse({ hash: written.ref.hash, bytes: written.ref.bytes, mime });
  if (ref.hash !== "sha256:" + hash || ref.bytes !== bytes.length) throw corruptCreativeJobs();
  const actual = await cas.get(ref.hash, { verify: true }); active(guard);
  if (!actual || actual.length !== bytes.length || actual.some((value, index) => value !== bytes[index])) throw corruptCreativeJobs();
  return ref;
}
async function reference(reference: CreativeReference, cas: StudioOpfsAssetStore, guard: CreativeJobGuard) {
  const expected = creativeReferenceBytes(reference); active(guard);
  const comma = reference.dataUrl.indexOf(","); const prefix = reference.dataUrl.slice(0, comma + 1);
  const encoded = reference.dataUrl.slice(comma + 1); const decoded = atob(encoded);
  if (decoded.length !== expected) throw corruptCreativeJobs();
  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  const mime = prefix.slice(5, -8);
  const ref = await put(bytes, mime, cas, guard);
  const { dataUrl: _dataUrl, ...metadata } = reference;
  return { ...metadata, prefix, tail: encoded.slice(-4), ref };
}
export async function externalizeCreativeJob(input: CreativeJob, cas: StudioOpfsAssetStore, guard: CreativeJobGuard): Promise<StoredCreativeJobRecord> {
  const job = creativeJobSchema.parse(input); const fingerprint = creativeRequestFingerprint(job.request); active(guard);
  const references = [];
  for (const source of job.request.references) { references.push(await reference(source, cas, guard)); active(guard); }
  return storedCreativeJobRecordSchema.parse({ fingerprint, job: { ...job, request: { ...job.request, references } }, artifacts: [] });
}
export async function externalizeCreativeArtifact(input: CreativeArtifact, cas: StudioOpfsAssetStore, guard: CreativeJobGuard) {
  const { artifact: { blob, ...metadata }, bytes, sha256 } = await verifyCreativeJobArtifact(input); active(guard);
  const ref = await put(bytes, blob.type, cas, guard, sha256);
  return storedCreativeArtifactSchema.parse({ ...metadata, ref });
}
async function bytesFor(ref: CreativeJobRef, cas: StudioOpfsAssetStore, guard: CreativeJobGuard): Promise<Uint8Array> {
  active(guard); const bytes = await cas.get(ref.hash, { verify: true }); active(guard);
  if (!bytes || bytes.length !== ref.bytes) throw corruptCreativeJobs(); return bytes;
}
export async function hydrateCreativeJob(record: StoredCreativeJobRecord, cas: StudioOpfsAssetStore, guard: CreativeJobGuard): Promise<CreativeJob> {
  const references: CreativeReference[] = [];
  for (const saved of record.job.request.references) {
    const bytes = await bytesFor(saved.ref, cas, guard); const encoded = base64(bytes);
    // 이전 입력의 패딩 비트 표기까지 보존해 공급자 요청 fingerprint가 달라지지 않게 한다.
    if (atob(saved.tail) !== atob(encoded.slice(-4))) throw corruptCreativeJobs();
    const { ref: _ref, prefix, tail, ...metadata } = saved;
    const source = { ...metadata, dataUrl: prefix + encoded.slice(0, -4) + tail };
    if (creativeReferenceBytes(source) !== saved.ref.bytes) throw corruptCreativeJobs(); references.push(source);
  }
  const job = creativeJobSchema.parse({ ...record.job, request: { ...record.job.request, references } });
  if (creativeRequestFingerprint(job.request) !== record.fingerprint) throw corruptCreativeJobs(); active(guard); return job;
}
export async function hydrateCreativeArtifacts(record: StoredCreativeJobRecord, cas: StudioOpfsAssetStore, guard: CreativeJobGuard): Promise<CreativeArtifact[]> {
  const artifacts: CreativeArtifact[] = [];
  for (const { ref, ...metadata } of record.artifacts) {
    const bytes = await bytesFor(ref, cas, guard);
    const artifact = { ...metadata, blob: new Blob([new Uint8Array(bytes)], { type: ref.mime }) };
    const checked = await verifyCreativeJobArtifact(artifact); active(guard);
    if ("sha256:" + checked.sha256 !== ref.hash) throw corruptCreativeJobs(); artifacts.push(artifact);
  }
  return artifacts;
}

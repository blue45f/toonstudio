import type { StudioComicWorldDocument } from "@toonstudio/contracts/studio-comic-world";

import type { StudioAiResolvedImageReference } from "../studio-ai-client";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { compileStudioComicWorldPrompt, inspectStudioComicPlaceSnapshot, type StudioComicPlaceSnapshot,
  type StudioComicWorldLibrary } from "./studio-comic-world-scene";
import { readStudioComicWorldLibrary, type StudioComicWorldLocalSnapshot } from "./studio-comic-world-store";
import { createStudioComicWorldTransport } from "./studio-comic-world-transport";
import { readStudioComicWorldReference, studioComicWorldReferenceDigest } from "./studio-comic-world-reference";

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function currentStudioComicWorldRules(local: StudioComicWorldLocalSnapshot, remote: StudioComicWorldDocument) {
  if (!local.dirty || equal(local.document.rules, local.baseRules)) return remote.rules;
  if (!equal(remote.rules, local.baseRules) && !equal(local.document.rules, remote.rules)) {
    throw new Error("기기와 계정의 공통 규칙이 함께 바뀌었어요. 자료실에서 두 규칙을 비교한 뒤 다시 생성해 주세요.");
  }
  return local.document.rules;
}

/** 매 요청마다 현재 권한을 확인한다. 저장된 컷의 장소 본문은 자동 갱신하지 않는다. */
export async function prepareStudioComicWorldScene(scene: { readonly worldPlaceSnapshot?: StudioComicPlaceSnapshot }, ownerId: string | null, signal?: AbortSignal): Promise<{
  readonly promptContext: string; readonly reference?: StudioAiResolvedImageReference;
}> {
  const scope = captureStudioComicAuthScope();
  const current = () => !signal?.aborted && scope.userId === ownerId && studioComicAuthScopeIsCurrent(scope);
  if (!current()) throw new Error("편집 계정이 바뀌었어요. 현재 원고에서 다시 생성해 주세요.");
  const local = await readStudioComicWorldLibrary(ownerId);
  if (!current()) throw new Error("세계관 조회가 취소되었거나 계정이 바뀌었어요.");
  let library: StudioComicWorldLibrary = { ownerId, revision: local.localRevision, document: local.document };
  if (ownerId !== null) {
    const remote = await createStudioComicWorldTransport(ownerId, scope.sessionToken).get(signal ?? new AbortController().signal);
    if (!current()) throw new Error("세계관 조회가 취소되었거나 계정이 바뀌었어요.");
    library = { ...remote, document: { ...remote.document, rules: currentStudioComicWorldRules(local, remote.document) } };
  }
  const snapshot = scene.worldPlaceSnapshot;
  if (!snapshot) return { promptContext: compileStudioComicWorldPrompt(null, library.document) };
  const inspection = inspectStudioComicPlaceSnapshot(snapshot, library);
  if (inspection.status === "blocked") throw new Error(inspection.message);
  if (local.dirty) {
    const pending = inspectStudioComicPlaceSnapshot(snapshot, { ownerId, revision: local.localRevision, document: local.document });
    if (pending.status === "blocked") throw new Error(pending.message);
    if (snapshot.referenceImageDigest !== null && pending.place.referenceImage !== inspection.place.referenceImage) {
      if (!pending.place.referenceImage) throw new Error("기기 초안에서 장소 참조를 해제했어요. 컷의 장소 설정을 갱신하거나 해제해 주세요.");
      const pendingDigest = await studioComicWorldReferenceDigest(await readStudioComicWorldReference(pending.place.referenceImage, signal));
      if (!current() || pendingDigest !== snapshot.referenceImageDigest) throw new Error("기기 초안의 장소 참조가 바뀌었어요. 자료실을 저장하고 컷의 장소를 갱신해 주세요.");
    }
  }
  const promptContext = compileStudioComicWorldPrompt(snapshot, library.document);
  if (snapshot.referenceImageDigest === null) return { promptContext };
  const source = inspection.place.referenceImage;
  if (!source) throw new Error("장소의 참조 이미지가 해제됐어요. 컷의 장소 설정을 갱신하거나 해제해 주세요.");
  const dataUrl = await readStudioComicWorldReference(source, signal);
  const digest = await studioComicWorldReferenceDigest(dataUrl);
  if (!current()) throw new Error("장소 참조 조회가 취소되었거나 계정이 바뀌었어요.");
  if (digest !== snapshot.referenceImageDigest) throw new Error("장소의 참조 그림이 바뀌었어요. ‘최신 장소로 갱신’한 뒤 다시 생성해 주세요.");
  return { promptContext, reference: { referenceId: `world-place:${snapshot.instanceId}`, role: "location", dataUrl,
    label: snapshot.name, guidance: "장소의 구조·색상·공간 배치만 참고하고 인물·화풍은 다른 승인 기준을 따릅니다." } };
}

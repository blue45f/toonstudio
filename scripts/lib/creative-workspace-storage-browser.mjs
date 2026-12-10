import assert from "node:assert/strict";

/** page.evaluate 안에서만 실행한다. 기본 제품 저장소를 열며 공급자 생성은 호출하지 않는다. */
async function probeCreativeStorage({ sourceData, profileKey, receipt }) {
  const [jobsModule, managerModule, requestModule, motionModule, editorModule, graphModule, storyModule, storyDocumentModule] = await Promise.all([
    import("/src/domains/creator/generative/creative-tools/creative-job-store.ts"),
    import("/src/domains/creator/generative/creative-tools/creative-job-manager.ts"),
    import("/src/domains/creator/generative/creative-tools/creative-provider-request.ts"),
    import("/src/domains/creator/generative/motion-workflow-storage.ts"),
    import("/src/domains/creator/generative/motion-workflow-editor.ts"),
    import("/src/domains/creator/generative/motion-workflow.ts"),
    import("/src/domains/creator/ai/story-workspace-storage.ts"),
    import("/src/domains/creator/ai/story-workspace-document.ts"),
  ]);
  const check = (condition, message) => { if (!condition) throw new Error("브라우저 저장 검증: " + message); };
  const digest = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (value) => value.toString(16).padStart(2, "0")).join("");
  const storyKeyFor = ({ ownerId, projectId }) => {
    const key = storyDocumentModule.storyWorkspaceStorageKey(JSON.stringify(["story", ownerId, projectId]));
    check(typeof key === "string" && key.length > 0, "스토리 fixture의 문서 범위를 만들지 못했습니다.");
    return key;
  };
  const storyFixtureTitle = "명시적 브라우저 저장 검증용 스토리";
  const currentDocument = () => true;
  check(typeof sourceData === "string" && sourceData.startsWith("data:image/png;base64,"), "PNG 원본이 필요합니다.");
  const bytes = Uint8Array.from(atob(sourceData.slice(sourceData.indexOf(",") + 1)), (value) => value.charCodeAt(0));
  const sourceSha256 = await digest(bytes);
  const jobs = jobsModule.createCreativeJobStore();
  const motion = motionModule.createMotionWorkflowRepository();
  let expected = receipt;
  if (!expected) {
    const ownerId = "browser-storage-" + crypto.randomUUID();
    const projectId = "storage-fixture-" + profileKey;
    const fixtureKey = "fixture-not-a-provider-key-" + crypto.randomUUID();
    const scope = managerModule.creativeJobScope(ownerId, projectId, fixtureKey);
    const motionScope = { ownerId, projectId };
    check((await jobs.list(scope)).length === 0, "새 작업 범위가 비어 있지 않습니다.");
    check(await motion.load(motionScope) === null, "새 제작 흐름 범위가 비어 있지 않습니다.");
    const storyKey = storyKeyFor(motionScope);
    check(await storyModule.readStoryWorkspace(storyKey, currentDocument) === null, "새 스토리 범위가 비어 있지 않습니다.");
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const reference = { id: "browser-storage-source", name: "browser-storage-source.png", kind: "image", role: "source",
      dataUrl: sourceData, width: bitmap.width, height: bitmap.height };
    bitmap.close();
    check(requestModule.creativeReferenceBytes(reference) === bytes.byteLength, "입력 PNG의 실제 바이트 수가 다릅니다.");
    const prompt = "브라우저 저장·복원 fixture: 공급자가 생성한 결과가 아닙니다.";
    const request = { operation: "image-edit", prompt, references: [reference], costConfirmed: false };
    const jobId = crypto.randomUUID();
    const now = new Date().toISOString();
    const requestFingerprint = requestModule.creativeRequestFingerprint(request);
    await jobs.prepare(scope, { id: jobId, operation: request.operation, prompt, request,
      state: "prepared", artifactCount: 0, createdAt: now, updatedAt: now });
    const prepared = await jobs.get(scope, jobId);
    check(prepared.state === "prepared" && !prepared.providerRequestId && prepared.request.references[0]?.dataUrl === sourceData,
      "준비 상태의 실제 입력 원본을 복원하지 못했습니다.");
    check(requestModule.creativeRequestFingerprint(prepared.request) === requestFingerprint, "준비 입력 지문이 바뀌었습니다.");
    // 완료 저장 계약을 검사하기 위한 명시적 로컬 fixture다. 실제 접수 영수증이나 생성 성공의 증거가 아니다.
    await jobs.update(scope, jobId, { state: "submission-unknown", updatedAt: now });
    await jobs.update(scope, jobId, { state: "queued", providerRequestId: "browser-storage-fixture-" + jobId, updatedAt: now });
    await jobs.complete(scope, jobId, [{ name: "browser-storage-fixture.png", kind: "image", blob: new Blob([bytes], { type: "image/png" }) }]);
    const graph = editorModule.createMotionWorkflow();
    graph.title = "브라우저 저장 검증용 제작 흐름";
    const first = await motion.save(motionScope, graph, null);
    const updated = { ...graph, title: "브라우저 저장 검증용 제작 흐름 · 수정본" };
    const saved = await motion.save(motionScope, updated, first.revision);
    check(saved.revision !== first.revision, "제작 흐름 수정 revision이 바뀌지 않았습니다.");
    // 생성 응답·개인 원고를 사용하지 않는 명시적 fixture다. 기본 제품 SQLite 포트만 사용한다.
    const story = { ...storyDocumentModule.createStoryWorkspaceDocument(
      "브라우저 저장 검증용 첫 컷입니다.\n-----\n브라우저 저장 검증용 둘째 컷입니다."), title: storyFixtureTitle };
    check(story.cuts.length === 2, "스토리 fixture의 두 컷을 만들지 못했습니다.");
    const firstStory = await storyModule.saveStoryWorkspace(storyKey, story, null, currentDocument);
    const updatedStory = { ...story, title: storyFixtureTitle + " · 수정본", cuts: story.cuts.map((cut, index) =>
      index === 0 ? { ...cut, description: "사용자가 수정한 컷을 보존하는 브라우저 fixture입니다.", isModified: true } : cut) };
    const savedStory = await storyModule.saveStoryWorkspace(storyKey, updatedStory, firstStory, currentDocument);
    check(savedStory.revision === firstStory.revision + 1, "스토리 수정 revision이 증가하지 않았습니다.");
    expected = {
      evidenceKind: "explicit-browser-storage-fixture", aiRequestsExecuted: 0, documentTimeOrigin: performance.timeOrigin,
      scope, jobId, requestFingerprint, sourceSha256, bytes: bytes.byteLength,
      otherScopes: [managerModule.creativeJobScope(ownerId + "-other", projectId, fixtureKey),
        managerModule.creativeJobScope(ownerId, projectId + "-other", fixtureKey),
        managerModule.creativeJobScope(ownerId, projectId, fixtureKey + "-other")],
      motionScope, motionRevision: saved.revision, previousMotionRevision: first.revision,
      motionSha256: await digest(new TextEncoder().encode(graphModule.serializeMotionWorkflow(updated))),
      storyRevision: savedStory.revision, previousStoryRevision: firstStory.revision,
      storySha256: await digest(new TextEncoder().encode(savedStory.raw)),
      previousStorySha256: await digest(new TextEncoder().encode(firstStory.raw)),
    };
  } else {
    check(performance.timeOrigin !== expected.documentTimeOrigin, "새 문서로 reload한 뒤 복원을 확인해야 합니다.");
  }
  check(sourceSha256 === expected.sourceSha256 && bytes.byteLength === expected.bytes, "검증 PNG 원본이 바뀌었습니다.");
  const summaries = await jobs.list(expected.scope);
  check(summaries.length === 1 && summaries[0].id === expected.jobId && summaries[0].state === "completed",
    "완료 작업 목록이 보존되지 않았습니다.");
  check(summaries.every((job) => !("request" in job)) && !JSON.stringify(summaries).includes("data:"),
    "작업 목록이 원본 요청을 함께 읽었습니다.");
  const restored = await jobs.get(expected.scope, expected.jobId);
  check(restored.request.references.length === 1 && restored.request.references[0].dataUrl === sourceData,
    "입력 data URL을 정확히 복원하지 못했습니다.");
  check(restored.request.costConfirmed === false && requestModule.creativeRequestFingerprint(restored.request) === expected.requestFingerprint,
    "요청 지문이나 비용 확인 상태가 바뀌었습니다.");
  const artifacts = await jobs.getArtifacts(expected.scope, expected.jobId);
  check(artifacts.length === 1 && artifacts[0].blob.type === "image/png" && artifacts[0].blob.size === expected.bytes,
    "보관한 결과 fixture의 형식이나 크기가 다릅니다.");
  const artifactSha256 = await digest(await artifacts[0].blob.arrayBuffer());
  check(artifactSha256 === expected.sourceSha256, "보관한 결과 fixture의 실제 바이트가 다릅니다.");
  for (const otherScope of expected.otherScopes) check((await jobs.list(otherScope)).length === 0, "다른 계정·작품·키에 작업이 노출됐습니다.");
  const graph = await motion.load(expected.motionScope);
  check(graph?.revision === expected.motionRevision, "제작 흐름 revision을 복원하지 못했습니다.");
  check(await digest(new TextEncoder().encode(graphModule.serializeMotionWorkflow(graph.value))) === expected.motionSha256,
    "제작 흐름 원본이 바뀌었습니다.");
  let staleRejected = false;
  try { await motion.save(expected.motionScope, { ...graph.value, title: "저장되면 안 되는 낡은 fixture" }, expected.previousMotionRevision); }
  catch (cause) {
    if (!(cause instanceof motionModule.MotionWorkflowStorageError) || cause.code !== "conflict") throw cause;
    staleRejected = true;
  }
  check(staleRejected, "낡은 revision이 현재 제작 흐름을 덮어썼습니다.");
  const unchanged = await motion.load(expected.motionScope);
  check(unchanged?.revision === expected.motionRevision
    && await digest(new TextEncoder().encode(graphModule.serializeMotionWorkflow(unchanged.value))) === expected.motionSha256,
  "revision 충돌 뒤 기존 제작 흐름이 바뀌었습니다.");
  check(await motion.load({ ...expected.motionScope, ownerId: expected.motionScope.ownerId + "-other" }) === null,
    "다른 계정에 제작 흐름이 노출됐습니다.");
  check(await motion.load({ ...expected.motionScope, projectId: expected.motionScope.projectId + "-other" }) === null,
    "다른 작품에 제작 흐름이 노출됐습니다.");
  const storyKey = storyKeyFor(expected.motionScope);
  const story = await storyModule.readStoryWorkspace(storyKey, currentDocument);
  check(story?.revision === expected.storyRevision, "스토리 revision을 복원하지 못했습니다.");
  check(await digest(new TextEncoder().encode(story.raw)) === expected.storySha256,
    "스토리 본문·설정·수정한 컷 원본이 바뀌었습니다.");
  // 이전 문서 원문을 receipt에 넣지 않고 검증용 변경만 되돌려 정확한 오래된 CAS 기준을 재구성한다.
  const previousStoryDocument = { ...story.document, title: storyFixtureTitle,
    cuts: story.document.cuts.map(cut => ({ ...cut, description: cut.originalDescription, isModified: false })) };
  const previousStoryRaw = JSON.stringify({ version: 1, revision: expected.previousStoryRevision, document: previousStoryDocument });
  check(await digest(new TextEncoder().encode(previousStoryRaw)) === expected.previousStorySha256,
    "오래된 스토리 CAS 검증 기준이 원본과 다릅니다.");
  let staleStoryRejected = false;
  try {
    await storyModule.saveStoryWorkspace(storyKey, { ...story.document, title: "저장되면 안 되는 낡은 스토리 fixture" },
      { raw: previousStoryRaw, revision: expected.previousStoryRevision, document: previousStoryDocument }, currentDocument);
  } catch (cause) {
    if (!(cause instanceof storyModule.StoryWorkspaceStorageError) || cause.code !== "conflict") throw cause;
    staleStoryRejected = true;
  }
  check(staleStoryRejected, "낡은 CAS가 현재 스토리 원고를 덮어썼습니다.");
  const unchangedStory = await storyModule.readStoryWorkspace(storyKey, currentDocument);
  check(unchangedStory?.revision === expected.storyRevision
    && await digest(new TextEncoder().encode(unchangedStory.raw)) === expected.storySha256,
  "CAS 충돌 뒤 기존 스토리 원고가 바뀌었습니다.");
  for (const otherScope of [{ ...expected.motionScope, ownerId: expected.motionScope.ownerId + "-other" },
    { ...expected.motionScope, projectId: expected.motionScope.projectId + "-other" }]) {
    check(await storyModule.readStoryWorkspace(storyKeyFor(otherScope), currentDocument) === null,
      "다른 계정·문서 범위에 스토리가 노출됐습니다.");
  }
  await jobs.close();
  check((await motion.load(expected.motionScope))?.revision === expected.motionRevision, "작업 저장소 종료가 공용 SQLite를 닫았습니다.");
  check((await storyModule.readStoryWorkspace(storyKey, currentDocument))?.revision === expected.storyRevision,
    "작업 저장소 종료가 스토리의 공용 SQLite 연결을 닫았습니다.");
  return { receipt: expected, artifactSha256, checks: {
    metadataOnlyList: true, exactInputDataUrl: true, requestFingerprintVerified: true, artifactBytesVerified: true,
    accountProjectKeyIsolation: true, motionRevisionVerified: true, staleMotionRevisionRejected: true, sharedDatabaseStillOpen: true,
    storyRevisionVerified: true, storyExactDocumentVerified: true, storyWorkspaceIsolation: true, staleStoryRevisionRejected: true,
  } };
}

/** 기존 page.reload() 직전에 호출한다. receipt에는 원본·Blob·키 원문을 담지 않는다. */
export async function prepareCreativeStorageBrowser(page, { sourceData, profileKey }) {
  const result = await page.evaluate(probeCreativeStorage, { sourceData, profileKey, receipt: null });
  assert.equal(result.artifactSha256, result.receipt.sourceSha256);
  return result.receipt;
}

/** 실제 reload 뒤 호출하고 반환 요약을 브라우저 보고서의 actions에 추가한다. */
export async function verifyCreativeStorageBrowser(page, { sourceData, receipt }) {
  const result = await page.evaluate(probeCreativeStorage, { sourceData, receipt });
  assert.deepEqual(result.receipt, receipt);
  return { action: "creative-jobs-motion-sqlite-opfs-reload", evidenceKind: receipt.evidenceKind, aiRequestsExecuted: 0,
    sourceSha256: receipt.sourceSha256, artifactSha256: result.artifactSha256, bytes: receipt.bytes,
    motionRevision: receipt.motionRevision, motionSha256: receipt.motionSha256,
    storyRevision: receipt.storyRevision, storySha256: receipt.storySha256, ...result.checks, restoredAfterReload: true };
}

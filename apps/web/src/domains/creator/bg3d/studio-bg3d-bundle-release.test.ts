import { randomUUID, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getBuildFixedStudioBg3dBundleRelease, getStudioBg3dBundleReleaseCompletionBinding,
  requireStudioBg3dBundleRelease } from "./studio-bg3d-bundle-release";
import { releaseCompletionRequestNonce, releaseFixture } from "./studio-bg3d-bundle-release.test-fixture";
import { findStudioBg3dBundleAsset, getLoadedStudioBg3dBundleThemePacks, getStudioBg3dBundleThemePacksPublicationRevision, loadStudioBg3dBundleDeployAvailability,
  loadStudioBg3dBundleThemePacks, parseStudioBg3dBundleThemePacks, resetStudioBg3dBundleThemePacksCache,
  STUDIO_BG3D_BUNDLE_THEME_PACKS_URL, STUDIO_BG3D_BUNDLE_DEPLOY_INDEX_URL } from "./studio-bg3d-bundle-theme-packs";

vi.mock("./studio-bg3d-bundle-release", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./studio-bg3d-bundle-release")>();
  return { ...actual, getBuildFixedStudioBg3dBundleRelease: vi.fn() };
});

function expectCompletionRequest(input: unknown, completion: { readonly url: string }): string {
  const url = String(input);
  expect(releaseCompletionRequestNonce(url, completion.url)).not.toBeNull();
  return url;
}

function deferredResponse() {
  let resolve: (value: Response) => void = () => { throw new Error("응답 준비 전입니다."); };
  let reject: (reason: Error) => void = () => { throw new Error("응답 준비 전입니다."); };
  const promise = new Promise<Response>((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  resetStudioBg3dBundleThemePacksCache();
  vi.stubGlobal("crypto", { subtle: webcrypto.subtle, randomUUID });
  vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(releaseFixture().release);
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); resetStudioBg3dBundleThemePacksCache(); });

describe("빌드에 고정한 번들 catalog/index 원문 결합", () => {
  it("실제 Nature·Luma 5,434개와 합성 완료 응답을 불러오고 기존 5,229개 전체를 유지한다", async () => {
    const actual = await vi.importActual<typeof import("./studio-bg3d-bundle-release")>("./studio-bg3d-bundle-release");
    const release = actual.getBuildFixedStudioBg3dBundleRelease();
    const completion = getStudioBg3dBundleReleaseCompletionBinding(release);
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(release);
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      const live = releaseCompletionRequestNonce(path, completion.url) !== null;
      if (![release.catalog.url, release.index.url].includes(path) && !live) throw new Error("현재 발행 쌍 밖의 요청입니다.");
      // 완료 경로는 같은 정적 index 원문으로 명시 매핑한 mock이며 실제 R2 검증이 아니다.
      const source = live ? release.index.url : path;
      const body = readFileSync(new URL("../../../../public" + source, import.meta.url));
      return new Response(Uint8Array.from(body).buffer, { headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetcher);
    const data = await loadStudioBg3dBundleThemePacks();
    expect(data.assets).toHaveLength(5434);
    expect(data.assets.reduce((sum, asset) => sum + asset.bytes, 0)).toBe(4459482140);
    expect(data.packs.find(pack => pack.catalogIds.includes("cbv1-030-nature-megapack-extended"))?.placeable).toBe(3300);
    expect(data.packs.find(pack => pack.catalogIds.includes("cbv1-028-lumagrove-wonky-woods"))?.placeable).toBe(205);
    const legacy = parseStudioBg3dBundleThemePacks(JSON.parse(readFileSync(new URL(
      "../../../../public/assets/3d/environments/bundle-v1/theme-packs.json", import.meta.url), "utf8")));
    expect(legacy.assets).toHaveLength(1929);
    const currentById = new Map(data.assets.map(asset => [asset.id, asset]));
    for (const asset of legacy.assets) expect(currentById.get(asset.id)).toEqual(asset);
    const previous = parseStudioBg3dBundleThemePacks(JSON.parse(readFileSync(new URL(
      "../../../../public/assets/3d/environments/bundle-v1/theme-packs.e855c272c15db1f75a7a398c93f01c9ce6ff27342f2b10b2707e4daf9abe3ce4.json",
      import.meta.url), "utf8")));
    expect(previous.assets).toHaveLength(5229);
    for (const asset of previous.assets) expect(currentById.get(asset.id)).toEqual(asset);
    expect(data.themes).toEqual(previous.themes);
    expect(data.packs.map(pack => pack.catalogIds)).toEqual(previous.packs.map(pack => pack.catalogIds));
    for (const id of ["cbv1-012-cemetery-statues", "cbv1-077-small-props-pack"]) {
      expect(data.packs.find(pack => pack.catalogIds.includes(id))?.rights?.status).toBe("licensed");
    }
    expect(await loadStudioBg3dBundleDeployAvailability(data)).toBe("available");
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      release.catalog.url, release.index.url, expectCompletionRequest(fetcher.mock.calls[2]?.[0], completion),
    ]);
  });

  it("기본 호출이 실제 SHA가 맞는 새 catalog와 그 객체에 결합된 index를 요청한다", async () => {
    const fixture = releaseFixture();
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === fixture.release.catalog.url) return fixture.response("catalog");
      if (String(url) === fixture.release.index.url) return fixture.response("index");
      if (fixture.completionNonce(url) !== null) return fixture.response("index");
      throw new Error("예상하지 않은 legacy 또는 다른 release 요청");
    });
    vi.stubGlobal("fetch", fetcher);
    const data = await loadStudioBg3dBundleThemePacks();
    expect(data.assets[0]?.id).toBe("cbv1-ingest-fixture-nature-leaf");
    expect(await loadStudioBg3dBundleDeployAvailability(data)).toBe("available");
    const liveRequest = expectCompletionRequest(fetcher.mock.calls[2]?.[0], fixture.completion);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      fixture.release.catalog.url, fixture.release.index.url, liveRequest,
    ]);
    expect(fixture.completion).toEqual({ url: `/assets/studio/bundle-v2/release-index/${fixture.release.index.sha256}.json`,
      sha256: fixture.release.index.sha256, bytes: fixture.release.index.bytes });
    expect(fetcher).toHaveBeenCalledWith(fixture.release.catalog.url, expect.objectContaining({ cache: "force-cache", credentials: "same-origin", redirect: "error" }));
    expect(fetcher).toHaveBeenCalledWith(fixture.release.index.url, expect.objectContaining({ cache: "force-cache", credentials: "same-origin", redirect: "error" }));
    expect(fetcher).toHaveBeenCalledWith(liveRequest, expect.objectContaining({ cache: "no-store", credentials: "same-origin", redirect: "error" }));
  });

  it("완료 확인을 재시도할 때마다 같은 binding에 서로 다른 암호학적 nonce를 붙인다", async () => {
    const fixture = releaseFixture();
    const data = await loadStudioBg3dBundleThemePacks({ release: fixture.release, fetcher: async () => fixture.response("catalog") });
    const requests: string[] = [];
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === fixture.release.index.url) return fixture.response("index");
      requests.push(expectCompletionRequest(url, fixture.completion));
      return fixture.response("index");
    });
    expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher })).toBe("available");
    expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher })).toBe("available");
    expect(requests).toHaveLength(2);
    expect(new Set(requests.map(url => fixture.completionNonce(url))).size).toBe(2);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      fixture.release.index.url, requests[0], fixture.release.index.url, requests[1],
    ]);
    expect(fixture.completion.url).toBe(`/assets/studio/bundle-v2/release-index/${fixture.release.index.sha256}.json`);
  });

  it("암호학적 nonce 생성기가 없으면 시간·고정값 fallback 없이 완료 확인을 닫는다", async () => {
    const fixture = releaseFixture();
    const data = await loadStudioBg3dBundleThemePacks({ release: fixture.release, fetcher: async () => fixture.response("catalog") });
    vi.stubGlobal("crypto", { subtle: webcrypto.subtle });
    const fetcher = vi.fn(async () => fixture.response("index"));
    expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher })).toBe("unavailable");
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(fixture.release.index.url, expect.objectContaining({ cache: "force-cache" }));
  });

  it.each(["missing", "legacy"] as const)("실제 Nature·Luma 5,434개 정적 쌍이 정상이어도 R2 완료 응답이 %s면 닫는다", async mode => {
    const actual = await vi.importActual<typeof import("./studio-bg3d-bundle-release")>("./studio-bg3d-bundle-release");
    const release = actual.getBuildFixedStudioBg3dBundleRelease();
    const completion = getStudioBg3dBundleReleaseCompletionBinding(release);
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(release);
    const legacy = parseStudioBg3dBundleThemePacks(JSON.parse(readFileSync(new URL(
      "../../../../public/assets/3d/environments/bundle-v1/theme-packs.json", import.meta.url), "utf8")));
    expect(legacy.assets).toHaveLength(1929);
    const legacyIndexText = JSON.stringify({ schema: "toonstudio.bundle-v2-deploy-index.v1", version: 1,
      keyScheme: "sha256", files: legacy.assets.length, bytes: legacy.assets.reduce((sum, asset) => sum + asset.bytes, 0) });
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const path = String(url);
      if (releaseCompletionRequestNonce(path, completion.url) !== null) return mode === "missing" ? new Response(null, { status: 404 })
        : new Response(legacyIndexText, { headers: { "content-type": "application/json" } });
      if (![release.catalog.url, release.index.url].includes(path)) throw new Error("미등록 발행 경로입니다.");
      return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + path, import.meta.url))).buffer,
        { headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetcher);
    const data = await loadStudioBg3dBundleThemePacks();
    expect(data.assets).toHaveLength(5434);
    expect(await loadStudioBg3dBundleDeployAvailability(data)).toBe("unavailable");
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      release.catalog.url, release.index.url, expectCompletionRequest(fetcher.mock.calls[2]?.[0], completion),
    ]);
  });

  it("기본 경로는 검증한 같은 발행을 반복 파싱하지 않고 주입 포트와 명시 초기화는 재검증한다", async () => {
    const fixture = releaseFixture();
    const fetcher = vi.fn(async () => fixture.response("catalog"));
    vi.stubGlobal("fetch", fetcher);
    const first = await loadStudioBg3dBundleThemePacks();
    expect(await loadStudioBg3dBundleThemePacks()).toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(loadStudioBg3dBundleThemePacks({ fetcher: async () => fixture.response("catalog",
      fixture.catalogText.replace("합성 자연", "변조 자연")) })).rejects.toThrow("SHA");
    expect(await loadStudioBg3dBundleThemePacks()).not.toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
    resetStudioBg3dBundleThemePacksCache();
    await loadStudioBg3dBundleThemePacks();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it.each(["첫", "후속"] as const)("공유 요청의 %s 소비자 취소는 다른 소비자·원문 전송·검증 캐시를 취소하지 않는다", async consumer => {
    const fixture = releaseFixture(), response = deferredResponse();
    const firstController = new AbortController(), secondController = new AbortController();
    const aborted = consumer === "첫" ? firstController : secondController;
    const active = consumer === "첫" ? secondController : firstController;
    const abortedAdd = vi.spyOn(aborted.signal, "addEventListener");
    const abortedRemove = vi.spyOn(aborted.signal, "removeEventListener");
    const activeAdd = vi.spyOn(active.signal, "addEventListener");
    const activeRemove = vi.spyOn(active.signal, "removeEventListener");
    const fetcher = vi.fn(async () => response.promise);
    vi.stubGlobal("fetch", fetcher);
    const first = loadStudioBg3dBundleThemePacks({ signal: firstController.signal });
    const second = loadStudioBg3dBundleThemePacks({ signal: secondController.signal });
    const cancelled = consumer === "첫" ? first : second;
    const continued = consumer === "첫" ? second : first;
    const revision = getStudioBg3dBundleThemePacksPublicationRevision();
    const reason = new DOMException("패널을 닫았어요.", "AbortError");
    const cancelledOutcome = expect(cancelled).rejects.toBe(reason);
    aborted.abort(reason);
    await cancelledOutcome;
    expect(getStudioBg3dBundleThemePacksPublicationRevision()).toBe(revision);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(fixture.release.catalog.url, expect.objectContaining({ signal: undefined }));
    expect(abortedRemove).toHaveBeenCalledWith("abort", abortedAdd.mock.calls[0]?.[1]);
    response.resolve(fixture.response("catalog"));
    const accepted = await continued;
    expect(activeRemove).toHaveBeenCalledWith("abort", activeAdd.mock.calls[0]?.[1]);
    const acceptedRevision = getStudioBg3dBundleThemePacksPublicationRevision();
    expect(await loadStudioBg3dBundleThemePacks()).toBe(accepted);
    expect(getStudioBg3dBundleThemePacksPublicationRevision()).toBe(acceptedRevision);
    expect(findStudioBg3dBundleAsset(accepted.assets[0]?.id ?? "")).toBe(accepted.assets[0]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("소비자가 모두 떠난 뒤 검증을 마친 고정 원문도 다음 패널에서 재사용한다", async () => {
    const fixture = releaseFixture(), response = deferredResponse();
    const controller = new AbortController();
    const fetcher = vi.fn(async () => response.promise);
    vi.stubGlobal("fetch", fetcher);
    const pending = loadStudioBg3dBundleThemePacks({ signal: controller.signal });
    const outcome = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await outcome;
    response.resolve(fixture.response("catalog"));
    await vi.waitFor(() => expect(getLoadedStudioBg3dBundleThemePacks()).not.toBeNull());
    const published = getLoadedStudioBg3dBundleThemePacks();
    expect(await loadStudioBg3dBundleThemePacks()).toBe(published);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("소비자 취소 뒤의 늦은 전송 실패를 처리하고 다음 패널은 정상 재시도한다", async () => {
    const fixture = releaseFixture(), response = deferredResponse();
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    const fetcher = vi.fn().mockReturnValueOnce(response.promise).mockImplementation(async () => fixture.response("catalog"));
    vi.stubGlobal("fetch", fetcher);
    const pending = loadStudioBg3dBundleThemePacks({ signal: controller.signal });
    const outcome = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await outcome;
    const revision = getStudioBg3dBundleThemePacksPublicationRevision();
    response.reject(new Error("늦은 연결 실패"));
    await vi.waitFor(() => expect(getStudioBg3dBundleThemePacksPublicationRevision()).toBeGreaterThan(revision));
    expect(getLoadedStudioBg3dBundleThemePacks()).toBeNull();
    expect(remove).toHaveBeenCalled();
    const retry = await loadStudioBg3dBundleThemePacks();
    expect(findStudioBg3dBundleAsset("cbv1-ingest-fixture-nature-leaf")).toBe(retry.assets[0]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each(["HTTP", "SHA"] as const)("살아 있는 공유 소비자에게 %s 오류를 그대로 전달하고 재시도를 허용한다", async failure => {
    const fixture = releaseFixture(), controller = new AbortController();
    const add = vi.spyOn(controller.signal, "addEventListener");
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    const broken = failure === "HTTP" ? new Response(null, { status: 404 })
      : fixture.response("catalog", fixture.catalogText.replace("합성 자연", "변조 자연"));
    const fetcher = vi.fn().mockResolvedValueOnce(broken).mockImplementation(async () => fixture.response("catalog"));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStudioBg3dBundleThemePacks({ signal: controller.signal })).rejects
      .toThrow(failure === "HTTP" ? "불러오지 못했어요" : "SHA");
    expect(remove).toHaveBeenCalledWith("abort", add.mock.calls[0]?.[1]);
    expect(getLoadedStudioBg3dBundleThemePacks()).toBeNull();
    expect((await loadStudioBg3dBundleThemePacks()).assets).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("이미 취소된 소비자는 진행 중 요청과 검증된 발행을 바꾸거나 다시 가져오지 않는다", async () => {
    const fixture = releaseFixture(), response = deferredResponse();
    const fetcher = vi.fn(async () => response.promise);
    vi.stubGlobal("fetch", fetcher);
    const first = loadStudioBg3dBundleThemePacks();
    const controller = new AbortController();
    controller.abort();
    const pendingRevision = getStudioBg3dBundleThemePacksPublicationRevision();
    await expect(loadStudioBg3dBundleThemePacks({ signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(getStudioBg3dBundleThemePacksPublicationRevision()).toBe(pendingRevision);
    response.resolve(fixture.response("catalog"));
    const accepted = await first;
    const revision = getStudioBg3dBundleThemePacksPublicationRevision();
    // 이미 취소된 요청의 잘못된 URL도 정상 발행 캐시를 초기화하지 않아야 한다.
    await expect(loadStudioBg3dBundleThemePacks({ signal: controller.signal, release: fixture.release,
      url: "/different-catalog.json" })).rejects.toMatchObject({ name: "AbortError" });
    expect(getLoadedStudioBg3dBundleThemePacks()).toBe(accepted);
    expect(getStudioBg3dBundleThemePacksPublicationRevision()).toBe(revision);
    expect(await loadStudioBg3dBundleThemePacks()).toBe(accepted);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["success", "failure"] as const)("소비자가 떠난 이전 요청의 늦은 %s는 새 발행을 바꾸지 않는다", async completion => {
    const older = releaseFixture(), newer = releaseFixture("b".repeat(64)), response = deferredResponse();
    const controller = new AbortController();
    const fetcher = vi.fn(async () => response.promise);
    vi.stubGlobal("fetch", fetcher);
    const first = loadStudioBg3dBundleThemePacks({ signal: controller.signal });
    const outcome = expect(first).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await outcome;
    // 종료를 기다릴 관찰자는 원래 공유 요청에 합류한 뒤, 새 발행을 선택한다.
    const observer = loadStudioBg3dBundleThemePacks();
    const observed = observer.then(data => data, (error: unknown) => error);
    const accepted = await loadStudioBg3dBundleThemePacks({ release: newer.release, fetcher: async () => newer.response("catalog") });
    const revision = getStudioBg3dBundleThemePacksPublicationRevision();
    if (completion === "success") response.resolve(older.response("catalog"));
    else response.reject(new Error("이전 원문 실패"));
    await observed;
    expect(getLoadedStudioBg3dBundleThemePacks()).toBe(accepted);
    expect(getStudioBg3dBundleThemePacksPublicationRevision()).toBe(revision);
    expect(findStudioBg3dBundleAsset("cbv1-ingest-fixture-nature-leaf")?.sha256).toBe(`sha256:${"b".repeat(64)}`);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("주입 fetcher의 고정 원문 요청은 호출자 signal을 계속 사용하고 늦은 취소 응답을 게시하지 않는다", async () => {
    const fixture = releaseFixture(), response = deferredResponse(), controller = new AbortController();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).toBe(controller.signal);
      return response.promise;
    });
    const pending = loadStudioBg3dBundleThemePacks({ signal: controller.signal, fetcher });
    const outcome = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    response.resolve(fixture.response("catalog"));
    await outcome;
    expect(getLoadedStudioBg3dBundleThemePacks()).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("검증 캐시로 이전 선택에 복귀한 뒤 같은 후속 발행을 다시 요청해도 오래된 promise에 합치지 않는다", async () => {
    const first = releaseFixture(), second = releaseFixture("b".repeat(64));
    let finish: ((response: Response) => void) | undefined;
    const oldPending = new Promise<Response>(resolve => { finish = resolve; });
    let secondRequests = 0;
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === first.release.catalog.url) return first.response("catalog");
      if (String(url) === second.release.catalog.url) {
        secondRequests += 1;
        return secondRequests === 1 ? oldPending : second.response("catalog");
      }
      throw new Error("미등록 발행 요청입니다.");
    });
    vi.stubGlobal("fetch", fetcher);
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(first.release);
    const original = await loadStudioBg3dBundleThemePacks();
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(second.release);
    const oldRequest = loadStudioBg3dBundleThemePacks();
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(first.release);
    expect(await loadStudioBg3dBundleThemePacks()).toBe(original);
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(second.release);
    const current = await loadStudioBg3dBundleThemePacks();
    finish?.(second.response("catalog"));
    await oldRequest;
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(findStudioBg3dBundleAsset("cbv1-ingest-fixture-nature-leaf")).toEqual(current.assets[0]);
    expect(current.assets[0]?.sha256).toBe(`sha256:${"b".repeat(64)}`);
  });

  it("명시 포트의 최신 발행 뒤 기본 요청을 이전 세대의 진행 중 promise에 합치지 않는다", async () => {
    const first = releaseFixture(), second = releaseFixture("b".repeat(64));
    let finish: ((response: Response) => void) | undefined;
    const oldPending = new Promise<Response>(resolve => { finish = resolve; });
    let requests = 0;
    const fetcher = vi.fn(async () => {
      requests += 1;
      return requests === 1 ? oldPending : first.response("catalog");
    });
    vi.stubGlobal("fetch", fetcher);
    const oldRequest = loadStudioBg3dBundleThemePacks();
    await loadStudioBg3dBundleThemePacks({ release: second.release, fetcher: async () => second.response("catalog") });
    const currentRequest = loadStudioBg3dBundleThemePacks();
    finish?.(first.response("catalog"));
    const current = await currentRequest;
    await oldRequest;
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(findStudioBg3dBundleAsset("cbv1-ingest-fixture-nature-leaf")).toEqual(current.assets[0]);
    expect(current.assets[0]?.sha256).toBe(`sha256:${"a".repeat(64)}`);
  });

  it("원문이 검증된 권리 A→B→A 발행도 이전 lease 세대로 돌아가지 않는다", async () => {
    const first = releaseFixture();
    const restricted = releaseFixture(undefined, {}, catalog => {
      const pack = catalog.packs[0];
      if (!pack) throw new Error("권리 ABA 회귀의 팩이 없습니다.");
      pack.rights.commercialUse = false;
    });
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const fixture = String(url) === first.release.catalog.url ? first : restricted;
      return fixture.response("catalog");
    });
    vi.stubGlobal("fetch", fetcher);
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(first.release);
    const original = await loadStudioBg3dBundleThemePacks();
    const revisionA = getStudioBg3dBundleThemePacksPublicationRevision();
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(restricted.release);
    const denied = await loadStudioBg3dBundleThemePacks();
    const revisionB = getStudioBg3dBundleThemePacksPublicationRevision();
    expect(denied.packs[0]?.rights?.commercialUse).toBe(false);
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValue(first.release);
    const restored = await loadStudioBg3dBundleThemePacks();
    expect(restored).toEqual(original);
    expect(revisionB).toBeGreaterThan(revisionA);
    expect(getStudioBg3dBundleThemePacksPublicationRevision()).toBeGreaterThan(revisionB);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("fetcher 주입만으로 기본 원문 검증을 생략하지 않으며 SHA 변조와 JSON-only 응답을 거부한다", async () => {
    const fixture = releaseFixture();
    await expect(loadStudioBg3dBundleThemePacks({
      fetcher: async () => fixture.response("catalog", fixture.catalogText.replace("합성 자연", "변조 자연")),
    })).rejects.toThrow("SHA");
    expect(findStudioBg3dBundleAsset("cbv1-ingest-fixture-nature-leaf")).toBeNull();
    await expect(loadStudioBg3dBundleThemePacks({ fetcher: async () => ({ ok: true, status: 200,
      json: async () => fixture.catalog }) })).rejects.toThrow("원문 응답");
  });

  it("명시 custom URL은 기존 JSON-only 계약을 유지한다", async () => {
    const fixture = releaseFixture();
    const data = await loadStudioBg3dBundleThemePacks({ url: "/custom-theme-packs.json",
      fetcher: async () => ({ ok: true, status: 200, json: async () => fixture.catalog }) });
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      expect(String(url)).toBe(STUDIO_BG3D_BUNDLE_DEPLOY_INDEX_URL);
      return { ok: true, status: 200, json: async () => fixture.index };
    });
    expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher })).toBe("available");
  });

  it("명시 release:null은 기존 live manifest 한 번만 확인하고 새 완료 경로를 요청하지 않는다", async () => {
    const fixture = releaseFixture();
    const data = await loadStudioBg3dBundleThemePacks({ release: null,
      fetcher: async () => ({ ok: true, status: 200, json: async () => fixture.catalog }) });
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, json: async () => fixture.index }));
    expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher })).toBe("available");
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(STUDIO_BG3D_BUNDLE_DEPLOY_INDEX_URL,
      expect.objectContaining({ cache: "no-cache", credentials: "same-origin" }));
  });

  it("원문 SHA가 맞아도 권리 거부와 실제 항목·합계 불일치를 우회하지 않는다", async () => {
    const invalid = [
      releaseFixture(undefined, {}, catalog => {
        const pack = catalog.packs[0];
        if (!pack) throw new Error("권리 거부 회귀의 팩이 없습니다.");
        pack.rights.serve = "hold";
      }),
      releaseFixture(undefined, {}, catalog => { catalog.totals.placeableAssets = 2; }),
    ];
    for (const fixture of invalid) {
      await expect(loadStudioBg3dBundleThemePacks({ release: fixture.release,
        fetcher: async () => fixture.response("catalog") })).rejects.toThrow();
    }
  });

  it("진행 중인 서로 다른 기본 release를 합치거나 늦은 이전 응답으로 새 색인을 덮지 않는다", async () => {
    const first = releaseFixture(), second = releaseFixture("b".repeat(64));
    let finish: ((response: Response) => void) | undefined;
    const pendingFirst = new Promise<Response>(resolve => { finish = resolve; });
    vi.mocked(getBuildFixedStudioBg3dBundleRelease).mockReturnValueOnce(first.release).mockReturnValueOnce(second.release);
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === first.release.catalog.url) return pendingFirst;
      if (String(url) === second.release.catalog.url) return second.response("catalog");
      throw new Error("미등록 release 요청");
    });
    vi.stubGlobal("fetch", fetcher);
    const oldRequest = loadStudioBg3dBundleThemePacks();
    const current = await loadStudioBg3dBundleThemePacks();
    finish?.(first.response("catalog"));
    expect((await oldRequest).assets[0]?.sha256).toBe(`sha256:${"a".repeat(64)}`);
    expect(current.assets[0]?.sha256).toBe(`sha256:${"b".repeat(64)}`);
    expect(findStudioBg3dBundleAsset("cbv1-ingest-fixture-nature-leaf")?.sha256).toBe(`sha256:${"b".repeat(64)}`);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("개수·바이트가 같은 두 release의 index를 섞지 않고 이전 객체도 자기 결합을 유지한다", async () => {
    const first = releaseFixture(), second = releaseFixture("b".repeat(64));
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      for (const fixture of [first, second]) {
        if (String(url) === fixture.release.catalog.url) return fixture.response("catalog");
        if (String(url) === fixture.release.index.url) return fixture.response("index");
        if (fixture.completionNonce(url) !== null) return fixture.response("index");
      }
      throw new Error("미등록 release 요청");
    });
    const old = await loadStudioBg3dBundleThemePacks({ fetcher, release: first.release });
    const current = await loadStudioBg3dBundleThemePacks({ fetcher, release: second.release });
    expect(await loadStudioBg3dBundleDeployAvailability(old, { fetcher })).toBe("available");
    expect(await loadStudioBg3dBundleDeployAvailability(current, { fetcher })).toBe("available");
    expect(await loadStudioBg3dBundleDeployAvailability(old, { fetcher, url: second.release.index.url })).toBe("unavailable");
    expect(await loadStudioBg3dBundleDeployAvailability(old, { fetcher: async () => second.response("index") })).toBe("unavailable");
    expect(await loadStudioBg3dBundleDeployAvailability(old, { fetcher: async url =>
      String(url) === first.release.index.url ? first.response("index") : second.response("index") })).toBe("unavailable");
  });

  it("index 원문 해시가 맞아도 catalogSha256 또는 합계가 다르면 가용성을 열지 않는다", async () => {
    for (const patch of [{ catalogSha256: "d".repeat(64) }, { files: 2 }, { bytes: 129 }, { keyScheme: "path" }]) {
      const fixture = releaseFixture(undefined, patch);
      const data = await loadStudioBg3dBundleThemePacks({ release: fixture.release, fetcher: async () => fixture.response("catalog") });
      expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher: async () => fixture.response("index") })).toBe("unavailable");
    }
  });

  it("압축 전송 길이 대신 브라우저가 제공하는 압축 해제 원문 바이트를 검사한다", async () => {
    const fixture = releaseFixture();
    const response = fixture.response("catalog");
    response.headers.set("content-encoding", "br");
    response.headers.set("content-length", "17");
    const data = await loadStudioBg3dBundleThemePacks({ fetcher: async () => response });
    expect(data.totals.placeableAssets).toBe(1);
  });

  it("외부·encoded·query·fragment·잘못된 파일명 SHA·미지원 필드·크기를 거부한다", () => {
    const fixture = releaseFixture();
    for (const url of ["https://example.test/catalog.json", "//example.test/a.json", fixture.release.catalog.url + "?v=1",
      fixture.release.catalog.url + "#part", fixture.release.catalog.url.replace("theme-packs.", "%74heme-packs."),
      fixture.release.catalog.url.replace(fixture.release.catalog.sha256, "e".repeat(64)), STUDIO_BG3D_BUNDLE_THEME_PACKS_URL]) {
      expect(() => requireStudioBg3dBundleRelease({ ...fixture.release, catalog: { ...fixture.release.catalog, url } })).toThrow();
    }
    for (const patch of [{ bytes: 0 }, { bytes: 32 * 1024 * 1024 + 1 }, { sha256: "A".repeat(64) }, { future: true }]) {
      expect(() => requireStudioBg3dBundleRelease({ ...fixture.release, catalog: { ...fixture.release.catalog, ...patch } })).toThrow();
    }
    expect(() => requireStudioBg3dBundleRelease({ ...fixture.release, future: true })).toThrow();
  });
});

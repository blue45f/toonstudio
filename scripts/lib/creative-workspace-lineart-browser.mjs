import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const FIXTURE = "/src/domains/creator/__fixtures__/studio-creative-lineart-browser-fixture.tsx";
const HOST = '[data-studio-creative-lineart-handoff="true"]';
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

async function settleLayout(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function verifyViewport(page, viewport, short) {
  await page.setViewportSize(viewport); await settleLayout(page);
  const host = page.locator(HOST); await host.waitFor({ state: "visible" });
  await host.evaluate((node) => { node.scrollTop = 0; });
  const layout = await host.evaluate((node) => {
    const bounds = node.getBoundingClientRect(); const menu = document.querySelector('[data-lineart-fixture-menubar="true"]');
    return { width: innerWidth, height: innerHeight, position: getComputedStyle(node).position,
      top: bounds.top, left: bounds.left, right: bounds.right, bottom: bounds.bottom,
      clientHeight: node.clientHeight, scrollHeight: node.scrollHeight, overflowY: getComputedStyle(node).overflowY,
      menuBottom: menu?.getBoundingClientRect().bottom ?? null };
  });
  assert.equal(layout.position, "fixed", "실제 수신 Host가 화면 기준 고정 영역이어야 합니다.");
  assert.ok(layout.menuBottom !== null && layout.top >= layout.menuBottom, "상단 메뉴가 수신 제목을 가리지 않아야 합니다.");
  assert.ok(layout.left >= 0 && layout.right <= viewport.width + 1 && layout.bottom <= viewport.height + 1,
    `수신 화면이 viewport 안에 있어야 합니다: ${JSON.stringify(layout)}`);
  if (short) {
    assert.ok(layout.scrollHeight > layout.clientHeight, "짧은 화면에서 실제 내용이 내부 스크롤을 필요로 해야 합니다.");
    assert.ok(["auto", "scroll"].includes(layout.overflowY), "짧은 화면의 실제 수신 Host에 내부 스크롤이 있어야 합니다.");
  }
  const buttons = host.getByRole("button"); const count = await buttons.count();
  assert.equal(count, 4, "추가·원본 다운로드·실제 SVG 다운로드·닫기 버튼을 모두 검사합니다.");
  assert.equal(await host.getByRole("button", { name: "이 페이지에 추가", exact: true }).isEnabled(), true);
  const controls = [];
  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    if (index === 0) await button.focus(); else await page.keyboard.press("Tab");
    assert.equal(await button.evaluate((node) => node === document.activeElement), true, "실제 Tab 순서가 각 버튼에 도달해야 합니다.");
    await button.scrollIntoViewIfNeeded();
    // trial은 이벤트 수신 가능성만 검사한다. 원고에 추가하거나 다운로드를 실행하지 않는다.
    await button.click({ trial: true });
    const fact = await button.evaluate((node) => {
      const rect = node.getBoundingClientRect(); const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return { name: (node.getAttribute("aria-label") || node.textContent || "").trim(), width: rect.width, height: rect.height,
        top: rect.top, bottom: rect.bottom, reachable: hit !== null && (hit === node || node.contains(hit)) };
    });
    assert.ok(fact.name.length > 0 && fact.width >= 43.5 && fact.height >= 43.5, `버튼의 이름과 44px 목표 크기를 확인합니다: ${JSON.stringify(fact)}`);
    assert.ok(fact.reachable && fact.top >= layout.top - 1 && fact.bottom <= viewport.height + 1, `스크롤 뒤 버튼이 실제로 눌릴 수 있어야 합니다: ${JSON.stringify(fact)}`);
    controls.push(fact);
  }
  const scrolled = await host.evaluate((node) => node.scrollTop);
  if (short) assert.ok(scrolled > 0, "짧은 화면에서 마지막 버튼까지 실제 내부 스크롤이 진행되어야 합니다.");
  await host.evaluate((node) => { node.scrollTop = 0; });
  return { ...layout, scrolled, controls };
}

/** 실제 trace/점 편집/SVG는 기능 증거이고, 수신 Host는 저장하지 않는 명시적 시각 fixture이다. */
export async function verifyCreativeLineartControls(page, capture, profileKey, result, output) {
  const originalViewport = page.viewportSize(); assert.ok(originalViewport);
  let fixtureMounted = false;
  try {
    const trace = await page.evaluate(async (path) => {
      const fixture = await import(path); return fixture.prepareStudioCreativeLineartBrowserFixture();
    }, FIXTURE);
    assert.equal(trace.worker.created, 1); assert.equal(trace.worker.ready, 1); assert.equal(trace.worker.success, 1); assert.equal(trace.worker.failures, 0);
    assert.ok(trace.worker.urls.every((url) => url.includes("studio-image-trace.worker")));
    assert.ok(trace.worker.protocolVersions.every((version) => version === 1));
    assert.equal(trace.worker.gridWidth, 96); assert.equal(trace.worker.gridHeight, 72); assert.ok(trace.worker.layerCount > 0);
    assert.deepEqual(trace.pixels.black, [0, 0, 0, 255]); assert.deepEqual(trace.pixels.white, [255, 255, 255, 255]);
    assert.equal(trace.width, 96); assert.equal(trace.height, 72); assert.equal(trace.sampledWidth, 96); assert.equal(trace.sampledHeight, 72);
    assert.ok(trace.geometry.pieces > 0 && trace.geometry.points >= 3);
    for (const field of ["editableDrawElements", "finiteCoordinates", "finiteEditedCoordinates", "originalUnchanged"]) assert.equal(trace.geometry[field], true, field);
    assert.notDeepEqual(trace.geometry.movedPoint.before, trace.geometry.movedPoint.after);
    for (const facts of [trace.traceSvg, trace.originalSvg, trace.editedSvg]) {
      assert.equal(facts.parseErrors, 0); assert.equal(facts.rasterImages, 0); assert.equal(facts.finitePaths, true); assert.ok(facts.paths.length > 0);
    }
    assert.notDeepEqual(trace.originalSvg.paths, trace.editedSvg.paths, "기존 점 이동 뒤 기존 SVG exporter의 실제 path가 달라져야 합니다.");
    assert.equal(trace.originalExport.elementCount, trace.geometry.pieces); assert.equal(trace.editedExport.elementCount, trace.geometry.pieces);
    assert.deepEqual(trace.originalExport.skipped, []); assert.deepEqual(trace.editedExport.skipped, []);
    const png = Buffer.from(trace.sourcePng.split(",")[1], "base64");
    const artifacts = { png: `${profileKey}-lineart-source.png`, traced: `${profileKey}-lineart-traced.svg`,
      beforeEdit: `${profileKey}-lineart-before-edit.svg`, afterEdit: `${profileKey}-lineart-after-edit.svg` };
    await writeFile(join(output, artifacts.png), png);
    await writeFile(join(output, artifacts.traced), trace.tracedSvg);
    await writeFile(join(output, artifacts.beforeEdit), trace.originalExportSvg);
    await writeFile(join(output, artifacts.afterEdit), trace.editedExportSvg);
    result.actions.push({ action: "lineart-real-worker-default-selection-node-edit-svg", aiRequestsExecuted: 0,
      worker: trace.worker, selectionEntryPoint: trace.selectionEntryPoint, geometry: trace.geometry,
      svgPaths: { trace: trace.traceSvg.paths.length, beforeEdit: trace.originalSvg.paths.length, afterEdit: trace.editedSvg.paths.length },
      artifacts, sha256: { png: sha256(png), traced: sha256(trace.tracedSvg), beforeEdit: sha256(trace.originalExportSvg), afterEdit: sha256(trace.editedExportSvg) } });
    const fixture = await page.evaluate(async (path) => {
      const module = await import(path); return module.mountStudioCreativeLineartBrowserFixture();
    }, FIXTURE);
    fixtureMounted = true;
    const layouts = [];
    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }, { width: 375, height: 320 }]) {
      layouts.push(await verifyViewport(page, viewport, viewport.height === 320));
    }
    await page.setViewportSize(originalViewport); await settleLayout(page);
    await page.locator(HOST).evaluate((node) => { node.scrollTop = 0; });
    await capture(page, profileKey, "lineart-handoff", result, HOST);
    const observed = await page.evaluate(async (path) => {
      const module = await import(path); return module.readStudioCreativeLineartBrowserFixture();
    }, FIXTURE);
    assert.equal(observed.mounted, true); assert.equal(observed.commitAttempts, 0); assert.equal(observed.applied, false);
    result.actions.push({ action: "lineart-handoff-actual-component-visual-fixture", ...fixture,
      layouts, commitAttempts: observed.commitAttempts, manuscriptAppendTested: false, manuscriptReloadTested: false, aiRequestsExecuted: 0 });
    await page.locator(HOST).getByRole("button", { name: "전달 닫기", exact: true }).click();
    await page.locator(HOST).waitFor({ state: "hidden" });
  } finally {
    // 실패해도 원래 앱과 viewport를 복구한다. 오류는 잡아 숨기지 않는다.
    try {
      await page.evaluate(async (path) => { const module = await import(path); module.unmountStudioCreativeLineartBrowserFixture(); }, FIXTURE);
    } finally {
      if (fixtureMounted) await page.setViewportSize(originalViewport);
    }
  }
}

import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { sampleStudio3dAuditImages } from "./studio-3d-production-image-audit.mjs";
import { test } from "vitest";

import {
  classifyStudio3dCanvas,
  classifyStudio3dImage,
  studio3dProductionAuditFailures,
  summarizeStudio3dProductionAudit,
} from "./studio-3d-production-audit-policy.mjs";

test("닫힌 details의 양수 이미지 사각형과 실제 summary 그림을 혼동하지 않는다", () => {
  // Chromium can return nonzero layout bounds for native collapsed disclosure contents.
  const node = (tagName, parentElement = null) => {
    const element = { tagName, parentElement, children: [], contains(target) {
      for (let current = target; current; current = current.parentElement) if (current === this) return true;
      return false;
    } };
    parentElement?.children.push(element);
    return element;
  };
  const details = node("DETAILS"); details.open = false;
  const summary = node("SUMMARY", details);
  const inner = node("DETAILS", details); inner.open = true;
  const img = (parent, complete, naturalWidth, top = 0) => ({
    ...node("IMG", parent), complete, naturalWidth, naturalHeight: naturalWidth, alt: "",
    currentSrc: "", src: "/fixture.webp",
    getBoundingClientRect: () => ({ width: 128, height: 128, top, left: 0, right: 128, bottom: top + 128 }),
  });
  const collapsed = img(details, false, 0);
  const nested = img(inner, false, 0);
  const paintedSummary = img(summary, false, 0);
  const paintedBroken = img(null, true, 0);
  // Offscreen placement is diagnostic only; painted and reachable art still blocks on failure.
  const belowFoldLazy = img(null, false, 0, 4_000);
  const document = { images: [collapsed, nested, paintedSummary, paintedBroken, belowFoldLazy] };
  const sample = () => JSON.parse(JSON.stringify(runInNewContext(
    `(${sampleStudio3dAuditImages.toString()})({deviceScaleFactor: 1})`,
    {
      document,
      window: { innerWidth: 1_440, innerHeight: 1_000 },
      getComputedStyle: () => ({ visibility: "visible", display: "block", opacity: "1" }),
    },
  )));
  const before = sample().map(classifyStudio3dImage);
  assert.deepEqual(before.map(item => item.visible), [false, false, true, true, true]);
  assert.deepEqual(before.map(item => item.incomplete), [false, false, true, false, true]);
  assert.equal(before[4].inViewport, false);
  assert.equal(before[4].relevant, true);
  assert.equal(before[3].broken, true);
  details.open = true;
  const opened = sample().map(classifyStudio3dImage);
  assert.equal(opened[0].incomplete, true);
  assert.equal(opened[2].incomplete, true);
  assert.equal(opened[3].broken, true);
});

test("페이지 스크롤 뒤의 요청된 eager·lazy 미완료 그림과 깨진 그림을 보존한다", () => {
  const details = { tagName: "DETAILS", open: false, children: [], parentElement: null };
  const img = (alt, top, complete, naturalWidth, loading, parentElement = null) => ({
    tagName: "IMG", parentElement, complete, naturalWidth, naturalHeight: naturalWidth,
    loading, currentSrc: `/fixture/${alt}.webp`, src: `/fixture/${alt}.webp`, alt,
    getBoundingClientRect: () => ({ width: 128, height: 128, top, left: 0, bottom: top + 128, right: 128 }),
  });
  const document = { images: [
    img("previous-pending", -2_500, false, 0, "lazy"),
    img("previous-broken", -2_500, true, 0, "lazy"),
    img("closed-lazy", -2_300, false, 0, "lazy", details),
    img("offscreen-eager", 2_500, false, 0, "eager"),
    img("far-lazy", 7_000, false, 0, "lazy"),
  ] };
  const samples = JSON.parse(JSON.stringify(runInNewContext(
    `(${sampleStudio3dAuditImages.toString()})({deviceScaleFactor: 1})`,
    { document, window: { innerWidth: 375, innerHeight: 812 },
      getComputedStyle: () => ({ visibility: "visible", display: "block", opacity: "1" }) },
  ))).map(classifyStudio3dImage);
  assert.deepEqual(samples.map(item => item.inViewport), [false, false, false, false, false]);
  assert.deepEqual(samples.map(item => item.incomplete), [true, false, false, true, true]);
  assert.deepEqual(samples.map(item => item.broken), [false, true, false, false, false]);
  assert.deepEqual(samples.map(item => item.relevant), [true, true, false, true, true]);
  assert.deepEqual(studio3dProductionAuditFailures(summarizeStudio3dProductionAudit([{
    images: samples, webgl: { available: true }, canvases: [{ relevant: true, potentiallyBlurry: false }],
  }])), ["1 broken visible image(s)", "3 incomplete visible image(s)"]);
});

test("긴 도구 모음에서 이미 스크롤을 지나간 깨진 이미지와 미완료 이미지를 차단한다", () => {
  const details = { tagName: "DETAILS", open: true, parentElement: null };
  const nav = { tagName: "NAV", parentElement: details, contains: image => image.parentElement === nav };
  const img = (top, complete, naturalWidth, parentElement = nav) => ({
    tagName: "IMG", parentElement, complete, naturalWidth, naturalHeight: naturalWidth,
    currentSrc: "", src: "/fixture.webp", alt: "",
    getBoundingClientRect: () => ({ width: 128, height: 128, top, left: 0, bottom: top + 128, right: 128 }),
  });
  const document = {
    querySelector: () => nav,
    images: [img(-3_800, true, 0), img(-1_900, false, 0), img(0, true, 128), img(-100, true, 0, null)],
  };
  const samples = JSON.parse(JSON.stringify(runInNewContext(
    `(${sampleStudio3dAuditImages.toString()})({deviceScaleFactor: 1, scopeSelector: "nav"})`,
    { document, window: { innerWidth: 375, innerHeight: 812 },
      getComputedStyle: () => ({ visibility: "visible", display: "block", opacity: "1" }) },
  ))).map(classifyStudio3dImage);
  assert.deepEqual(samples.map(item => item.inViewport), [false, false, true]);
  assert.deepEqual(samples.map(item => item.relevant), [true, true, true]);
  assert.deepEqual(samples.map(item => item.broken), [true, false, false]);
  assert.deepEqual(samples.map(item => item.incomplete), [false, true, false]);
  const summary = summarizeStudio3dProductionAudit([{
    images: samples, webgl: { available: true }, canvases: [{ relevant: true, potentiallyBlurry: false }],
  }]);
  assert.deepEqual(studio3dProductionAuditFailures(summary), [
    "1 broken visible image(s)", "1 incomplete visible image(s)",
  ]);
});

test("도구 모음 표본이 열렸지만 이미지가 실패하거나 도구를 열지 못하면 감사를 차단한다", () => {
  const failed = classifyStudio3dImage({ visible: true, displayedWidth: 96, displayedHeight: 54,
    complete: false, naturalWidth: 0, naturalHeight: 0, deviceScaleFactor: 2 });
  const broken = classifyStudio3dImage({ ...failed, complete: true });
  const summary = summarizeStudio3dProductionAudit([{
    images: [failed, broken], canvases: [{ relevant: true, potentiallyBlurry: false }], webgl: { available: true },
    specialtyToolImageAudit: { opened: false, images: [], error: "fixture disclosure unreachable" },
  }]);
  assert.equal(summary.specialtyToolImageFailures, 1);
  assert.deepEqual(studio3dProductionAuditFailures(summary), [
    "1 broken visible image(s)", "1 incomplete visible image(s)", "1 specialty toolbox image audit failure(s)",
  ]);
});

test("canvas quality uses a deliberate 2x audit ceiling on high-DPR devices", () => {
  const sample = classifyStudio3dCanvas({
    visible: true,
    cssWidth: 500,
    cssHeight: 300,
    bitmapWidth: 1_000,
    bitmapHeight: 600,
    deviceScaleFactor: 3,
  });
  assert.equal(sample.effectiveDpr, 2);
  assert.equal(sample.potentiallyBlurry, false);
});

test("canvas quality flags a materially undersized backing store", () => {
  const sample = classifyStudio3dCanvas({
    visible: true,
    cssWidth: 1_000,
    cssHeight: 800,
    bitmapWidth: 1_000,
    bitmapHeight: 800,
    deviceScaleFactor: 2,
  });
  assert.equal(sample.potentiallyBlurry, true);
});

test("image quality ignores tiny icons but catches broken and enlarged card art", () => {
  assert.equal(
    classifyStudio3dImage({
      visible: true,
      displayedWidth: 24,
      displayedHeight: 24,
      complete: true,
      naturalWidth: 0,
      naturalHeight: 0,
      deviceScaleFactor: 2,
    }).relevant,
    false,
  );
  const broken = classifyStudio3dImage({
    visible: true,
    displayedWidth: 128,
    displayedHeight: 128,
    complete: true,
    naturalWidth: 0,
    naturalHeight: 0,
    deviceScaleFactor: 2,
  });
  assert.equal(broken.broken, true);
  const upscaled = classifyStudio3dImage({
    visible: true,
    displayedWidth: 256,
    displayedHeight: 256,
    complete: true,
    naturalWidth: 128,
    naturalHeight: 128,
    deviceScaleFactor: 1,
  });
  assert.equal(upscaled.incomplete, false);
  assert.equal(upscaled.potentiallyUpscaled, true);

  const incomplete = classifyStudio3dImage({
    visible: true,
    displayedWidth: 128,
    displayedHeight: 128,
    complete: false,
    naturalWidth: 0,
    naturalHeight: 0,
    deviceScaleFactor: 1,
  });
  assert.equal(incomplete.relevant, true);
  assert.equal(incomplete.broken, false);
  assert.equal(incomplete.incomplete, true);
});

test("summary and severe failure policy keep warnings separate from blockers", () => {
  const summary = summarizeStudio3dProductionAudit([
    {
      navigationError: null,
      pageErrors: [],
      consoleErrors: ["third-party warning"],
      failedRequests: [{ url: "analytics" }],
      httpErrors: [],
      webgl: { available: true },
      threeDEntrypoints: [{ text: "3D 장면" }],
      images: [
        { relevant: true, broken: false, potentiallyUpscaled: true },
      ],
      canvases: [
        { relevant: true, potentiallyBlurry: false },
      ],
    },
  ]);
  assert.equal(summary.targetCount, 1);
  assert.equal(summary.targetsWithRelevantCanvas, 1);
  assert.equal(summary.incompleteImages, 0);
  assert.equal(summary.consoleErrors, 1);
  assert.equal(summary.upscaledImages, 1);
  assert.deepEqual(studio3dProductionAuditFailures(summary), []);
});

test("broken visible art, uncaught errors and blurry canvases block the audit", () => {
  const failures = studio3dProductionAuditFailures({
    navigationFailures: 0,
    pageErrors: 1,
    consoleErrors: 0,
    failedRequests: 0,
    httpErrors: 0,
    brokenImages: 2,
    upscaledImages: 0,
    blurryCanvases: 1,
    relevantCanvases: 1,
    webglTargets: 1,
    threeDEntrypoints: 2,
  });
  assert.equal(failures.length, 3);
});

test("incomplete images, partial WebGL loss across targets, and missing relevant canvas block the audit", () => {
  const summary = summarizeStudio3dProductionAudit([
    {
      navigationError: null,
      pageErrors: [],
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      webgl: { available: true },
      threeDEntrypoints: [],
      images: [
        classifyStudio3dImage({
          visible: true,
          displayedWidth: 120,
          displayedHeight: 120,
          complete: false,
          naturalWidth: 0,
          naturalHeight: 0,
          deviceScaleFactor: 1,
        }),
      ],
      canvases: [],
    },
    {
      navigationError: null,
      pageErrors: [],
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      webgl: { available: false },
      threeDEntrypoints: [],
      images: [],
      canvases: [],
    },
  ]);
  assert.equal(summary.targetCount, 2);
  assert.equal(summary.webglTargets, 1);
  assert.equal(summary.incompleteImages, 1);
  assert.equal(summary.targetsWithRelevantCanvas, 0);
  const failures = studio3dProductionAuditFailures(summary);
  assert.equal(failures.length, 3);
  assert.match(failures[0], /incomplete visible image/u);
  assert.match(failures[1], /1\/2 audit target/u);
  assert.match(failures[2], /No visible relevant canvas/u);
});

test("partial relevant canvas loss across multiple targets blocks the audit", () => {
  const summary = summarizeStudio3dProductionAudit([
    {
      navigationError: null,
      pageErrors: [],
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      webgl: { available: true },
      threeDEntrypoints: [],
      images: [],
      canvases: [{ relevant: true, potentiallyBlurry: false }],
    },
    {
      navigationError: null,
      pageErrors: [],
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      webgl: { available: true },
      threeDEntrypoints: [],
      images: [],
      canvases: [],
    },
  ]);
  assert.equal(summary.targetCount, 2);
  assert.equal(summary.targetsWithRelevantCanvas, 1);
  const failures = studio3dProductionAuditFailures(summary);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /No visible relevant canvas on 1\/2 audit target/u);
});

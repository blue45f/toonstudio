#!/usr/bin/env node
/** 실제 제품 첨부 UI·CSS·인증 스토어의 DEV Chrome 증거. HTTP는 명시적 loopback fixture다. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect as playwrightExpect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createServer } from "vite";
import { verifyBoard } from "./lib/community-board-browser.mjs";

const expect = playwrightExpect.configure({ timeout: 20_000 });
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(process.env.COMMUNITY_ATTACHMENTS_BROWSER_OUTPUT || join(root, "artifacts/community-attachments-browser"));
const entry = "/__community-attachments-browser";
const groupPath = "/api/community/cafes/browser-attachments";
const fixtureHtml = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="icon" href="data:,"><link rel="stylesheet" href="/fonts/pretendard/v1.3.9/pretendardvariable-dynamic-subset.css">
  <link rel="stylesheet" href="/src/app/styles/globals.css">
  <link rel="stylesheet" href="/src/app/styles/design-themes.css">
  <link rel="stylesheet" href="/src/app/styles/unified-theme-contract.css">
  <title>그룹 첨부 실제 화면 검증</title></head><body class="bg-canvas text-fg"><div id="root"></div>
  <script type="module" src="/src/domains/community/__fixtures__/community-attachments-browser-entry.ts"></script></body></html>`;
const actors = { a: "attachment-browser-a", b: "attachment-browser-b" };
const themes = ["light", "dark", "contrast"];
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }]
  .flatMap((profile) => themes.map((theme) => ({ ...profile, theme })));
const selectedProfile = process.env.COMMUNITY_ATTACHMENTS_BROWSER_PROFILE;
const selectedTheme = process.env.COMMUNITY_ATTACHMENTS_BROWSER_THEME;
if (selectedProfile && !profiles.some((profile) => profile.name === selectedProfile)) throw new Error("검증 profile은 desktop 또는 mobile이어야 합니다.");
if (selectedTheme && !themes.includes(selectedTheme)) throw new Error("검증 theme은 light, dark 또는 contrast여야 합니다.");
const requestedProfiles = profiles.filter((profile) => (!selectedProfile || profile.name === selectedProfile) && (!selectedTheme || profile.theme === selectedTheme));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const withTone = (profile) => profile.theme !== "dark";
const toneCaptions = Buffer.from("WEBVTT\n\n00:00.000 --> 00:01.000\n[낮은 신호음]\n\n00:01.000 --> 00:02.500\n[높은 신호음]\n", "utf8");
const report = {
  scope: "실제 BoardManuscriptTools/BoardPostLink/CommunityAttachmentComposer/useCommunityUploads/useFanCafeComposerDraft/useFanCafePostSubmission/CommunityPostAttachments, 제품 CSS, 인증 스토어. 클립보드는 대역.",
  audioScope: "실제 원본 바이트는 변경하지 않습니다. 웹 영상은 무음 미리보기이며 원본 소리 재생은 다운로드 경로입니다.",
  captionReview: {
    rule: "video-caption", wcag: "SC 1.2.2", reviewOutcome: "fixture-specific",
    basis: "어두운 테마의 합성 WebM은 오디오 트랙이 없을 때만 적용 대상에서 제외합니다. 밝은 테마와 고대비 테마에서는 두 음높이에 맞는 자막을 각각 확인합니다.",
    method: "원본·다운로드 SHA-256, 단일 영상의 실제·기본 무음, 재생 중 무음, 안내와 다운로드 동선을 확인합니다. 소리 포함 원본은 Opus 트랙과 자막 파일 인증 읽기, 활성 큐의 시간·문구, 끄기·켜기, 전체 자막을 추가로 검사합니다.",
    limits: "합성 신호음과 자막의 대응만 검증합니다. 실제 사용자 음성의 정확도, 다운로드 후 재생 접근성, SC 1.2.1의 영상 대체 설명, 사이트 전체 WCAG 준수 여부는 검증하지 않습니다.",
    sources: [
      "https://dequeuniversity.com/rules/axe/4.14/video-caption",
      "https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md",
      "https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html",
      "https://www.w3.org/WAI/standards-guidelines/act/rules/eac66b/proposed/",
      "https://www.w3.org/WAI/WCAG22/Understanding/audio-only-and-video-only-prerecorded.html",
    ],
  },
  apiEvidence: "명시적 loopback HTTP·HttpOnly fixture 쿠키. 운영 R2/API/PG 권한 검증과 별개이며 이 보고서가 대체하지 않습니다.",
  expectedFailures: "각 profile에서 첫 파일 PUT을 503으로 실패시킨 뒤 원고 보존과 재시도를 검증합니다. 예상/비예상 네트워크 오류를 모두 기록합니다.",
  sourceHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  workingTreeDirty: Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()),
  startedAt: new Date().toISOString(), requestedProfiles, fullMatrixRequested: requestedProfiles.length === 6, profiles: [], errors: [], serverErrors: [],
};
let server; let browser; let origin = ""; let fixture = freshFixture();
const log = (message) => console.log(`[community-attachments-browser] ${message}`);
function freshFixture() { return { rows: new Map(), posts: new Map(), requests: [], plannedFailures: [], failNextUpload: true, inFlight: 0 }; }
function actorOf(request) {
  const cookie = /(?:^|;\s*)community-attachments-browser=([^;]+)/u.exec(request.headers.cookie ?? "");
  return cookie && Object.hasOwn(actors, cookie[1]) ? actors[cookie[1]] : null;
}
function json(response, status, body) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store, max-age=0" });
  response.end(JSON.stringify(body));
}
async function readBody(request, maximum = 20_000) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; assert.ok(size <= maximum, "fixture 본문 한도를 넘었습니다."); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function inputJson(request) { return JSON.parse((await readBody(request)).toString("utf8") || "{}"); }
function metadata(row) { return { id: row.id, fileName: row.fileName, contentType: row.contentType, byteLength: row.byteLength, expiresAt: row.expiresAt }; }

async function fixtureApi(request, response, pathname) {
  const actor = actorOf(request);
  fixture.requests.push({ method: request.method, path: pathname, actor });
  if (pathname === "/__community-attachments-fixture/session" && request.method === "POST") {
    const input = await inputJson(request); assert.ok(Object.hasOwn(actors, input.actor));
    response.setHeader("Set-Cookie", `community-attachments-browser=${input.actor}; HttpOnly; SameSite=Strict; Path=/`);
    json(response, 200, { fixture: true, userId: actors[input.actor] }); return;
  }
  if (!actor) { json(response, 401, { message: "명시적 브라우저 fixture 계정이 필요해요." }); return; }
  if (!["GET", "HEAD"].includes(request.method)) assert.equal(request.headers["x-toonstudio-csrf"], "1", "제품 API 클라이언트의 CSRF 증명이 누락됐습니다.");
  if (pathname === `${groupPath}/attachment-policy` && request.method === "GET") { json(response, 200, { available: true }); return; }
  if (pathname === `${groupPath}/attachments/intents` && request.method === "POST") {
    const input = await inputJson(request);
    assert.deepEqual(Object.keys(input).sort(), ["byteLength", "contentType", "fileName", "operationId"]);
    assert.match(input.operationId, /^[a-f0-9-]{36}$/u); assert.ok(input.byteLength > 0 && input.byteLength <= 16 * 1024 * 1024);
    assert.ok(["text/markdown", "video/webm", "text/plain"].includes(input.contentType), "fixture가 제공한 파일만 접수합니다.");
    if (input.contentType === "text/plain") assert.equal(input.fileName, "수업-영상.vtt.txt");
    const existing = [...fixture.rows.values()].find((row) => row.operationId === input.operationId && row.owner === actor);
    const row = existing ?? { ...input, id: randomUUID(), owner: actor, state: "reserved", expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
    fixture.rows.set(row.id, row); json(response, 201, { attachmentId: row.id, expiresAt: row.expiresAt }); return;
  }
  if (pathname.startsWith(`${groupPath}/attachments/`)) {
    const [id, action] = pathname.slice(`${groupPath}/attachments/`.length).split("/");
    const row = fixture.rows.get(id);
    if (!row || row.owner !== actor) { json(response, 404, { code: "community_attachment_not_found" }); return; }
    if (request.method === "DELETE" && !action) {
      if (row.state === "bound") { json(response, 409, { code: "community_attachment_already_attached" }); return; }
      row.state = "deleted"; json(response, 200, { deleted: true }); return;
    }
    if (request.method === "PUT" && action === "content") {
      assert.equal(row.state, "reserved", "완료·취소된 fixture intent를 재사용했습니다.");
      const body = await readBody(request, 16 * 1024 * 1024 + 4096);
      const envelope = new Request("http://127.0.0.1/fixture-multipart", { method: "PUT", headers: { "Content-Type": request.headers["content-type"] }, body });
      const form = await envelope.formData(); assert.deepEqual([...form.keys()], ["file"]);
      const file = form.get("file"); assert.ok(file && typeof file !== "string");
      const bytes = Buffer.from(await file.arrayBuffer()); assert.equal(bytes.length, row.byteLength); assert.equal(file.type, row.contentType);
      if (fixture.failNextUpload) {
        fixture.failNextUpload = false; fixture.plannedFailures.push({ path: pathname, method: "PUT", status: 503 });
        json(response, 503, { code: "community_attachment_upload_unavailable" }); return;
      }
      row.bytes = bytes; row.state = "ready"; row.sha256 = hash(bytes); json(response, 200, metadata(row)); return;
    }
  }
  if (pathname === "/api/community/posts" && request.method === "POST") {
    const input = await inputJson(request); assert.equal(input.scope, "cafe"); assert.equal(input.targetId, "browser-attachments");
    assert.ok(input.title.trim().length >= 2 && input.text.includes("\n"));
    const count = fixture.captioned ? 3 : 2;
    assert.equal(input.attachmentIds.length, count); assert.equal(new Set(input.attachmentIds).size, count);
    const rows = input.attachmentIds.map((id) => fixture.rows.get(id));
    assert.ok(rows.every((row) => row && row.owner === actor && row.state === "ready"));
    const id = randomUUID();
    const post = { ...input, id, author: { id: actor, name: "검증 회원 A" }, createdAt: new Date().toISOString(), replyCount: 0,
      attachmentsAvailable: true, attachments: rows.map((row) => {
        row.state = "bound"; row.postId = id;
        const file = { id: row.id, fileName: row.fileName, contentType: row.contentType, byteLength: row.byteLength };
        return { ...file, contentUrl: `/api/community/posts/${id}/attachments/${row.id}/content` };
      }) };
    delete post.attachmentIds; fixture.posts.set(id, post); json(response, 201, post); return;
  }
  const match = /^\/api\/community\/posts\/([^/]+)\/attachments\/([^/]+)\/content$/u.exec(pathname);
  if (match && request.method === "GET") {
    const row = fixture.rows.get(match[2]);
    assert.ok(row && row.owner === actor && row.state === "bound" && row.postId === match[1], "첨부 권한 또는 게시물 연결을 확인하지 못했습니다.");
    const headers = { "Content-Type": row.contentType, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
    if (row.contentType === "video/webm") headers["Content-Length"] = String(row.bytes.length);
    response.writeHead(200, headers);
    // 문서는 실제 chunked 응답으로 보내 무 Content-Length 스트림 완성 검사를 통과해야 한다.
    response.write(row.bytes.subarray(0, 7)); response.end(row.bytes.subarray(7)); return;
  }
  throw new Error(`허용하지 않은 fixture API: ${request.method} ${pathname}`);
}

async function capture(page, key, state, result, previewEvidence) {
  await page.evaluate(async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(done)); });
  const selector = '[data-testid="community-attachments-fixture"]';
  const facts = await page.evaluate((value) => {
    const scope = document.querySelector(value); if (!scope) throw new Error("첨부 검증 화면이 없어요.");
    const visible = (node) => { const rect = node.getBoundingClientRect(); const style = getComputedStyle(node);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && !node.closest('[hidden],[aria-hidden="true"]'); };
    const targets = [...scope.querySelectorAll("button,input,textarea,select,a[href],summary")].filter(visible).map((node) => {
      const rect = node.getBoundingClientRect(); return { tag: node.tagName, text: (node.getAttribute("aria-label") || node.textContent || "").trim().slice(0, 100), width: rect.width, height: rect.height };
    });
    return { theme: document.documentElement.dataset.designTheme, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      scopeOverflow: Math.max(0, scope.scrollWidth - scope.clientWidth), wordBreak: getComputedStyle(scope).wordBreak,
      brokenImages: [...document.images].filter(visible).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.alt),
      targets, smallTargets: targets.filter((target) => target.width < 43.5 || target.height < 43.5) };
  }, selector);
  const screenshot = `${key}-${state}.png`; await page.screenshot({ path: join(output, screenshot), fullPage: true });
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const incomplete = axe.incomplete.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  const manualVerified = []; const unresolved = [];
  for (const issue of incomplete) {
    const target = issue.nodes[0]?.target;
    if (["video-playing", "caption-transcript"].includes(state) && issue.id === "video-caption" && issue.nodes.length === 1
      && target?.length === 1 && target[0] === "video" && previewEvidence?.verified === true
      && await page.locator("video").count() === 1 && await page.getByTestId("published-attachments").locator("video").count() === 1) {
      if (previewEvidence.sourceAudioTracks === 0 && state === "video-playing" && !withTone(result.profile)) {
        manualVerified.push({ ...issue, outcome: "inapplicable-no-audio-in-this-fixture", evidence: previewEvidence });
      } else if (previewEvidence.sourceAudioTracks === 1 && withTone(result.profile) && previewEvidence.captionEvidence?.verified) {
        manualVerified.push({ ...issue, outcome: "verified-two-tone-caption-timing", evidence: previewEvidence });
      } else unresolved.push(issue);
    } else unresolved.push(issue);
  }
  result.states.push({ state, screenshot, ...facts, incomplete, manualVerified, unresolved,
    violations: axe.violations.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) })),
  });
  log(`${key} ${state}: overflow=${facts.overflow}/${facts.scopeOverflow}, axe=${axe.violations.length}, manualVerified=${manualVerified.length}, unresolved=${unresolved.length}, smallTargets=${facts.smallTargets.length}`);
}

// 96×64 VP9, 12fps 30프레임. 동일 영상의 무음판과 Opus 신호음(330Hz → 660Hz)판이다.
// 실시간 녹화는 기기 절전 시 오디오가 빠질 수 있어, 원본을 고정한 뒤 재생과 자막은 실제 브라우저에서 검증한다.
async function readVideoFixture(page, captioned) {
  const fileName = captioned ? "board-tones.webm" : "board-silent.webm";
  const bytes = await readFile(join(root, "scripts/fixtures", fileName));
  assert.equal(hash(bytes), captioned
    ? "adbbab09f008457bb3420114ffb993dfc76a8b65f0e5d5cd8f76fa4bfcc99879"
    : "bc12ab6674c28e35138b1f8eaba69b60fd8b931ed244845c7d473b03be70268c");
  assert.ok(bytes.includes(Buffer.from("V_VP9")));
  const audioTracks = Number(bytes.includes(Buffer.from("A_OPUS")));
  assert.equal(audioTracks, Number(captioned), "WebM의 Opus 트랙이 예상과 다릅니다.");
  const tones = !captioned ? [] : await page.evaluate(async (base64) => {
    const context = new OfflineAudioContext(1, 48000, 48000);
    const data = Uint8Array.from(atob(base64), (value) => value.charCodeAt(0));
    const audio = await context.decodeAudioData(data.buffer);
    const samples = audio.getChannelData(0);
    // 전환 시점에서 충분히 떨어진 0.5초씩의 양의 영점 통과를 센다.
    return [0.25, 1.25].map((start) => {
      let rises = 0;
      const first = Math.round(start * audio.sampleRate);
      for (let i = first; i < first + audio.sampleRate / 2; i++) {
        if (samples[i - 1] <= 0 && samples[i] > 0) rises++;
      }
      return rises * 2;
    });
  }, bytes.toString("base64"));
  if (captioned) {
    assert.ok(Math.abs(tones[0] - 330) <= 4 && Math.abs(tones[1] - 660) <= 4,
      `실제 신호음과 자막이 일치하지 않습니다. 측정값 ${tones.join(", ")} Hz`);
  }
  return { bytes, facts: { fileName, audioTracks, codec: captioned ? "vp9,opus" : "vp9", tones } };
}

async function checkCaptionControls(page, item) {
  const sidecar = [...fixture.rows.values()].find((row) => row.contentType === "text/plain");
  assert.ok(sidecar && sidecar.state === "bound" && sidecar.sha256 === hash(toneCaptions));
  const reads = fixture.requests.filter((request) => request.method === "GET" && request.path.endsWith("/attachments/" + sidecar.id + "/content"));
  assert.equal(reads.length, 1); assert.equal(reads[0].actor, actors.a);
  const track = item.locator('video track[kind="captions"][default]');
  await expect(track).toHaveCount(1);
  await expect.poll(() => track.evaluate((node) => node.readyState)).toBe(2);
  const { url, mode, cues } = await track.evaluate((node) => ({
    url: node.src, mode: node.track.mode, cues: Array.from(node.track.cues, (cue) => [cue.startTime, cue.endTime, cue.text]),
  }));
  assert.ok(url.startsWith("blob:")); assert.equal(mode, "showing");
  assert.deepEqual(cues, [[0, 1, "[낮은 신호음]"], [1, 2.5, "[높은 신호음]"]]);
  await item.getByRole("button", { name: "자막 끄기", exact: true }).click();
  await expect.poll(() => track.evaluate((node) => node.track.mode)).toBe("disabled");
  await item.getByRole("button", { name: "자막 켜기", exact: true }).click();
  await expect.poll(() => track.evaluate((node) => node.track.mode)).toBe("showing");
  const summary = item.locator("summary").filter({ hasText: "전체 자막 보기" });
  await summary.click();
  const transcript = item.getByRole("textbox", { name: "시간별 자막", exact: true });
  await expect(transcript).toBeVisible();
  await expect(transcript).toHaveValue("00:00.000  [낮은 신호음]\n\n00:01.000  [높은 신호음]");
  assert.equal(await transcript.evaluate((element) => element.readOnly), true);
  await summary.click(); await expect(transcript).toBeHidden();
  await page.evaluate(() => {
    const video = document.querySelector("video");
    const timeline = []; window.communityCaptionTimeline = timeline;
    video.addEventListener("timeupdate", () => {
      const track = video.textTracks[0];
      if (!video.paused && track?.mode === "showing" && track.activeCues?.length === 1) {
        timeline.push({ time: video.currentTime, text: track.activeCues[0].text });
      }
    });
  });
  return { url, cues, authenticatedRead: true, sha256: sidecar.sha256, toggled: true, readOnlyTranscript: true };
}

async function checkCaptionPlayback(page, controls) {
  await page.waitForFunction(() => window.communityCaptionTimeline.some((sample) => sample.time > 1.05));
  const timeline = await page.evaluate(() => window.communityCaptionTimeline);
  assert.ok(timeline.some(({ time, text }) => time > 0 && time < 0.95 && text === "[낮은 신호음]"));
  assert.ok(timeline.some(({ time, text }) => time > 1.05 && time < 2.5 && text === "[높은 신호음]"));
  return { ...controls, timeline, verified: true };
}

async function runProfile(profile) {
  fixture = freshFixture(); const key = `${profile.name}-${profile.theme}`;
  fixture.captioned = withTone(profile);
  const result = { profile, actions: [], states: [], consoleErrors: [], pageErrors: [], failedRequests: [], failedResponses: [], blockedRequests: [], functionalPass: false };
  report.profiles.push(result);
  const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", reducedMotion: "reduce",
    colorScheme: profile.theme === "light" ? "light" : "dark", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile", serviceWorkers: "block", acceptDownloads: true });
  await context.addInitScript(() => {
    // 테스트 중 운영체제 클립보드를 건드리지 않고 전달된 URL만 관찰한다.
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value) => { window.boardLinkCapture = value; } } });
    const create = URL.createObjectURL.bind(URL); const revoke = URL.revokeObjectURL.bind(URL);
    const record = { created: [], revoked: [], active: new Set() }; window.communityAttachmentObjectUrls = record;
    URL.createObjectURL = (blob) => { const url = create(blob); record.created.push({ url, type: blob.type, bytes: blob.size }); record.active.add(url); return url; };
    URL.revokeObjectURL = (url) => { record.revoked.push(url); record.active.delete(url); revoke(url); };
  });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) {
      result.blockedRequests.push({ origin: url.origin, path: url.pathname }); await route.abort("blockedbyclient"); return;
    }
    await route.continue();
  });
  const page = await context.newPage(); page.setDefaultTimeout(20_000);
  const planned = (path, status) => fixture.plannedFailures.some((value) => value.path === path && value.status === status);
  page.on("console", (message) => { if (message.type() === "error") {
    const location = message.location(); let path = ""; try { path = new URL(location.url).pathname; } catch { /* 인라인 오류도 원문을 기록한다. */ }
    result.consoleErrors.push({ message: message.text().slice(0, 1200), url: location.url,
      expected: /\b503\b/u.test(message.text()) && planned(path, 503) });
  } });
  page.on("pageerror", (error) => result.pageErrors.push(error.stack || String(error)));
  page.on("response", (response) => { if (response.status() >= 400) { const path = new URL(response.url()).pathname;
    result.failedResponses.push({ path, method: response.request().method(), status: response.status(), expected: planned(path, response.status()) }); } });
  page.on("requestfailed", (request) => result.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  try {
    await page.goto(`${origin}${entry}?theme=${profile.theme}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await expect(page.getByTestId("fixture-actor")).toContainText(actors.a);
    assert.equal(await page.evaluate(() => window.communityAttachmentsBrowserFixture.actorId()), actors.a);
    const composer = page.getByTestId("attachment-composer"); await expect(composer.getByRole("button", { name: "파일 선택", exact: true })).toBeEnabled();
    const title = "첨부와 함께 보존할 수업 원고"; const text = "업로드가 실패해도 이 원고는 남아야 합니다.\n줄바꿈과 두 번째 문장도 보존합니다.";
    await composer.getByLabel("게시물 제목", { exact: true }).fill(title); await composer.getByLabel("게시물 본문", { exact: true }).fill(text);
    await composer.getByRole("button", { name: "작품 소개 양식 추가" }).click();
    const withIntro = await composer.getByLabel("게시물 본문").inputValue();
    assert.ok(withIntro.includes("AI 활용 과정:") && withIntro.endsWith(text));
    const exportEvent = page.waitForEvent("download");
    await composer.getByRole("button", { name: "본문 TXT 저장" }).click();
    const manuscript = await exportEvent;
    const exportedPath = join(output, `${key}-manuscript.txt`);
    await manuscript.saveAs(exportedPath); assert.equal(await manuscript.failure(), null);
    assert.equal(await readFile(exportedPath, "utf8"), withIntro);
    result.actions.push({ action: "manuscript-export", exactText: true });
    await composer.getByRole("button", { name: "빈 소개 양식 빼기" }).click();
    await expect(composer.getByLabel("게시물 본문")).toHaveValue(text);
    await capture(page, key, "compose", result);
    const docName = `${"수업_".repeat(20)}자료.md`; const document = Buffer.from("# 수업 자료\r\n선택한 원문과 줄바꿈을 보존합니다.\r\n", "utf8");
    await composer.getByLabel("영상·문서 선택", { exact: true }).setInputFiles({ name: docName, mimeType: "text/markdown", buffer: document });
    await expect(composer.getByRole("button", { name: "다시 올리기", exact: true })).toBeVisible();
    assert.equal(await composer.getByLabel("게시물 제목").inputValue(), title); assert.equal(await composer.getByLabel("게시물 본문").inputValue(), text);
    await expect(composer.getByTestId("ready-attachment-count")).toHaveText("0"); await expect(composer.getByRole("button", { name: "그룹에 게시", exact: true })).toBeDisabled();
    await capture(page, key, "upload-failure-preserved", result);
    await composer.getByRole("button", { name: "다시 올리기", exact: true }).click(); await expect(composer.getByTestId("ready-attachment-count")).toHaveText("1");
    const video = await readVideoFixture(page, fixture.captioned);
    await composer.getByLabel("영상·문서 선택", { exact: true }).setInputFiles({ name: "수업-영상.webm", mimeType: "video/webm", buffer: video.bytes });
    await expect(composer.getByTestId("ready-attachment-count")).toHaveText("2"); await expect(composer.getByRole("button", { name: "그룹에 게시", exact: true })).toBeEnabled();
    const voice = composer.locator("summary").filter({ hasText: "음성으로 자막 초안 만들기" });
    await voice.click();
    const aiSettings = composer.getByRole("link", { name: "AI 설정에서 내 Groq 키 등록하기" });
    await expect(aiSettings).toHaveAttribute("href", "/settings/ai");
    assert.equal(await aiSettings.getAttribute("target"), null);
    await voice.click();
    if (fixture.captioned) {
      await composer.locator("summary").filter({ hasText: "영상에 자막 넣기" }).click();
      await expect(composer.getByText(/수업\.vtt\.txt/u)).toBeVisible();
      await composer.getByLabel("영상·문서 선택", { exact: true }).setInputFiles({ name: "수업-영상.vtt", mimeType: "text/vtt", buffer: toneCaptions });
      await expect(composer.getByTestId("ready-attachment-count")).toHaveText("3");
      await expect(composer.getByText(/영상과 자막 이름이 일치해요/u)).toBeVisible();
      await expect(composer.getByRole("button", { name: "파일 선택", exact: true })).toBeDisabled();
      await expect(composer.getByRole("button", { name: "그룹에 게시", exact: true })).toBeEnabled();
    }
    assert.equal(await composer.getByLabel("게시물 본문").inputValue(), text);
    const descriptionText = "파란 화면에서 흰 정사각형이 오른쪽으로 움직인다.";
    const postText = text + "\n[영상 설명] 수업-영상.webm | " + descriptionText;
    await composer.locator("summary").filter({ hasText: "영상 설명 작성" }).click();
    await composer.getByLabel("수업-영상.webm 영상 설명", { exact: true }).fill(descriptionText);
    await expect(composer.getByLabel("게시물 본문")).toHaveValue(postText);
    await capture(page, key, "ready-to-publish", result);
    await composer.getByRole("button", { name: "그룹에 게시", exact: true }).click();
    const published = page.getByTestId("published-attachments"); await expect(published.getByRole("heading", { name: title, exact: true })).toBeVisible();
    const linkButton = published.getByRole("button", { name: "보드 글 링크 복사", exact: true });
    await linkButton.click();
    await expect(published.getByText("글 링크를 복사했어요.", { exact: true })).toBeVisible();
    const copied = await page.evaluate(() => window.boardLinkCapture);
    assert.equal(copied, `${origin}/community/post/${[...fixture.posts.keys()][0]}`);
    result.actions.push({ action: "board-post-link", canonicalOnly: true, clipboard: "fixture" });
    await expect(composer.getByLabel("게시물 본문")).toHaveValue(""); await expect(published.getByText(postText, { exact: true })).toBeVisible();
    const documentItem = published.getByRole("listitem").filter({ hasText: docName });
    const downloadEvent = page.waitForEvent("download"); await documentItem.getByRole("button", { name: "다운로드", exact: true }).click();
    const download = await downloadEvent; const downloadedPath = join(output, `${key}-downloaded.md`); await download.saveAs(downloadedPath);
    assert.equal(await download.failure(), null); assert.equal(download.suggestedFilename(), docName); assert.equal(hash(await readFile(downloadedPath)), hash(document));
    result.actions.push({ action: "failure-retry-post-download", originalText: text, documentSha256: hash(document), exactDownloadedBytes: true,
      sourceVideo: { ...video.facts, bytes: video.bytes.length, sha256: hash(video.bytes) }, posts: fixture.posts.size });
    const videoItem = published.getByRole("listitem").filter({ hasText: "수업-영상.webm" });
    await videoItem.locator("summary").filter({ hasText: "영상 설명 읽기" }).click();
    await expect(videoItem.getByText(descriptionText, { exact: true })).toBeVisible();
    const videoDownloadEvent = page.waitForEvent("download"); await videoItem.getByRole("button", { name: "다운로드", exact: true }).click();
    const originalVideo = await videoDownloadEvent; const originalVideoPath = join(output, `${key}-downloaded.webm`); await originalVideo.saveAs(originalVideoPath);
    assert.equal(await originalVideo.failure(), null); assert.equal(hash(await readFile(originalVideoPath)), hash(video.bytes));
    await videoItem.getByRole("button", { name: "무음 미리보기", exact: true }).click();
    const player = videoItem.locator("video"); await expect(player).toBeVisible();
    await page.waitForFunction(() => { const video = document.querySelector("video"); return video && video.readyState >= 2 && video.videoWidth === 96 && video.videoHeight === 64; });
    const previewSettings = await player.evaluate((video) => {
      const ids = (video.getAttribute("aria-describedby") || "").split(" ");
      const description = document.getElementById(ids[0]);
      const visualDescription = document.getElementById(ids[1])?.textContent;
      const settings = { visualDescription, muted: video.muted, defaultMuted: video.defaultMuted, controls: video.controls,
        accessibleName: video.getAttribute("aria-label"), description: description?.textContent,
        describedInItem: Boolean(description && video.closest("li")?.contains(description)),
        descriptionVisible: Boolean(description && description.getBoundingClientRect().height > 0 && getComputedStyle(description).visibility !== "hidden") };
      const samples = []; window.communityAttachmentPreviewSamples = samples;
      for (const event of ["play", "playing", "timeupdate", "volumechange", "pause", "ended"]) {
        video.addEventListener(event, () => samples.push({ event, time: video.currentTime, muted: video.muted, defaultMuted: video.defaultMuted, controls: video.controls }));
      }
      return settings;
    });
    assert.equal(previewSettings.visualDescription, descriptionText);
    assert.ok(previewSettings.muted && previewSettings.defaultMuted && !previewSettings.controls);
    assert.ok(previewSettings.describedInItem && previewSettings.descriptionVisible);
    assert.match(previewSettings.accessibleName, /무음 미리보기/u); assert.match(previewSettings.description, /무음 미리보기.+원본을 다운로드.+변경하지 않아요/u);
    await expect(videoItem.getByRole("button", { name: "다운로드", exact: true })).toBeEnabled();
    const captionControls = fixture.captioned ? await checkCaptionControls(page, videoItem) : null;
    if (!captionControls) {
      await expect(player.locator("track")).toHaveCount(0);
      await expect(videoItem.getByRole("button", { name: "자막 끄기", exact: true })).toHaveCount(0);
    }
    await videoItem.getByRole("button", { name: "미리보기 재생", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0);
    await videoItem.getByRole("button", { name: "미리보기 일시정지", exact: true }).click();
    assert.equal(await player.evaluate((video) => video.paused), true);
    const replay = videoItem.getByRole("button", { name: "처음부터 재생", exact: true });
    await replay.focus(); await page.keyboard.press("Enter"); await expect(replay).toBeFocused();
    const focus = await replay.evaluate((button) => { const style = getComputedStyle(button); return { visible: button.matches(":focus-visible"),
      outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, boxShadow: style.boxShadow }; });
    assert.equal(focus.visible, true); assert.ok((focus.outlineStyle !== "none" && Number.parseFloat(focus.outlineWidth) > 0) || focus.boxShadow !== "none");
    await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0);
    const decoded = await player.evaluate((video) => ({ width: video.videoWidth, height: video.videoHeight, currentTime: video.currentTime, duration: video.duration, source: video.currentSrc, muted: video.muted, nativeControls: video.controls }));
    assert.ok(decoded.source.startsWith("blob:"));
    assert.equal(decoded.width, 96);
    assert.equal(decoded.height, 64);
    assert.ok(decoded.duration >= 2.49 && decoded.duration < 2.6);
    const captionEvidence = captionControls ? await checkCaptionPlayback(page, captionControls) : null;
    const samples = await page.evaluate(() => window.communityAttachmentPreviewSamples);
    assert.ok(samples.some((sample) => sample.event === "playing"));
    assert.ok(samples.some((sample) => sample.event === "pause"));
    assert.ok(samples.every((sample) => sample.muted && sample.defaultMuted && !sample.controls));
    const originalSha256 = hash(video.bytes); const downloadedSha256 = hash(await readFile(originalVideoPath));
    assert.equal(originalSha256, downloadedSha256); assert.equal(video.facts.audioTracks, fixture.captioned ? 1 : 0);
    const previewEvidence = { verified: true, sourceAudioTracks: video.facts.audioTracks, originalSha256, downloadedSha256,
      settings: previewSettings, playbackSamples: samples, downloadControlEnabled: true, captionEvidence };
    await capture(page, key, "video-playing", result, previewEvidence);
    if (captionEvidence) {
      result.actions.push({ action: "timed-captions", ...captionEvidence });
      await videoItem.locator("summary").filter({ hasText: "전체 자막 보기" }).click();
      await expect(videoItem.getByRole("textbox", { name: "시간별 자막" })).toBeVisible();
      await capture(page, key, "caption-transcript", result, previewEvidence);
    }
    assert.equal(await player.evaluate((video) => video.muted && video.defaultMuted && !video.controls), true);
    await videoItem.getByRole("button", { name: "영상 닫기", exact: true }).click(); await expect(player).toHaveCount(0);
    assert.equal(await page.evaluate((url) => window.communityAttachmentObjectUrls.revoked.includes(url), decoded.source), true);
    if (captionEvidence) {
      assert.equal(await page.evaluate((url) => window.communityAttachmentObjectUrls.revoked.includes(url), captionEvidence.url), true);
      await expect(videoItem.getByLabel("시간별 자막")).toHaveCount(0);
    }
    await verifyBoard(page, key, result, output, capture);
    await videoItem.getByRole("button", { name: "무음 미리보기", exact: true }).click(); await expect(player).toBeVisible();
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    const before = await page.evaluate(() => [...window.communityAttachmentObjectUrls.active]); assert.ok(before.length >= 1);
    if (captionEvidence) {
      const currentTrack = await player.locator("track").evaluate((node) => node.src);
      assert.notEqual(currentTrack, captionEvidence.url); assert.ok(before.includes(currentTrack));
      await expect(videoItem.getByLabel("시간별 자막")).toHaveCount(1);
    }
    await page.getByRole("button", { name: "계정 B로 전환", exact: true }).click(); await expect(page.getByTestId("fixture-actor")).toContainText(actors.b);
    await expect(page.getByRole("button", { name: "계정 B로 전환", exact: true })).toHaveAttribute("aria-pressed", "true");
    assert.equal(await page.evaluate(() => window.communityAttachmentsBrowserFixture.actorId()), actors.b);
    await expect(linkButton).toHaveCount(0);
    await expect(published.locator("video")).toHaveCount(0);
    await expect(published.getByLabel("시간별 자막")).toHaveCount(0);
    await page.waitForFunction((previous) => previous.every((url) => !window.communityAttachmentObjectUrls.active.has(url)), before);
    await expect(composer.getByLabel("게시물 본문")).toHaveValue(""); await expect(composer.getByTestId("ready-attachment-count")).toHaveText("0");
    result.actions.push({ action: "silent-preview-decode-close-account-switch", decoded, revokedBeforeSwitch: decoded.source,
      originalVideoDownloadSha256: hash(await readFile(originalVideoPath)), replayKeyboardFocus: focus,
      revokedOnAccountSwitch: before, urls: await page.evaluate(() => ({ created: window.communityAttachmentObjectUrls.created, revoked: window.communityAttachmentObjectUrls.revoked, active: [...window.communityAttachmentObjectUrls.active] })) });
    await capture(page, key, "account-switched", result);
    await expect.poll(() => fixture.inFlight).toBe(0);
    assert.equal(fixture.plannedFailures.length, 1); assert.equal(fixture.posts.size, 1);
    result.functionalPass = true;
  } catch (error) {
    result.error = error.stack || String(error); log(`${key}: ${error.message}`);
    await page.screenshot({ path: join(output, `${key}-failure.png`), fullPage: true }).catch((cause) => { result.screenshotError = cause.message; });
  } finally {
    result.fixture = { plannedFailures: fixture.plannedFailures, requests: fixture.requests,
      files: [...fixture.rows.values()].map((row) => ({ ...metadata(row), operationId: row.operationId, owner: row.owner,
        state: row.state, sha256: row.sha256, postId: row.postId })), postCount: fixture.posts.size };
    await context.close();
    result.unexpectedErrorsZero = result.consoleErrors.every((value) => value.expected) && result.pageErrors.length === 0
      && result.failedRequests.length === 0 && result.failedResponses.every((value) => value.expected) && result.blockedRequests.length === 0;
    await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  }
}

try {
  await mkdir(output, { recursive: true });
  process.env.NEST_API_URL = "http://127.0.0.1:1";
  const dependencies = await realpath(join(root, "node_modules"));
  server = await createServer({ root: join(root, "apps/web"), configFile: join(root, "apps/web/vite.config.ts"),
    cacheDir: join(output, "vite-cache"), logLevel: "warn", define: { "import.meta.env.VITE_API_BASE": JSON.stringify("") },
    server: { host: "127.0.0.1", port: Number(process.env.COMMUNITY_ATTACHMENTS_BROWSER_PORT || 0), strictPort: true, watch: null, hmr: false, fs: { allow: [root, dependencies] } },
    plugins: [{ name: "explicit-community-attachments-browser-fixture",
      config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true,
        include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "zustand", "@toonstudio/react-compiler-runtime-cjs"] }; },
      configureServer(vite) { vite.middlewares.use(async (request, response, next) => {
        const pathname = new URL(request.url || "/", "http://127.0.0.1").pathname;
        if (pathname === entry) {
          try { const html = await vite.transformIndexHtml(entry, fixtureHtml);
            response.setHeader("Content-Type", "text/html; charset=utf-8"); response.setHeader("Cache-Control", "no-store"); response.end(html);
          } catch (error) { next(error); } return;
        }
        if (pathname.startsWith("/api/") || pathname.startsWith("/__community-attachments-fixture/")) {
          const state = fixture; state.inFlight += 1;
          try { await fixtureApi(request, response, pathname); }
          catch (error) { report.serverErrors.push({ path: pathname, error: error.stack || String(error) }); json(response, 500, { code: "unexpected_fixture_request" }); }
          finally { state.inFlight -= 1; } return;
        }
        next();
      }); },
    }],
  });
  await server.listen(); const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("loopback Vite 주소가 없어요."); origin = `http://127.0.0.1:${address.port}`;
  const executablePath = process.env.CHROME_EXECUTABLE_PATH || process.env.PLAYWRIGHT_EXECUTABLE_PATH
    || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: "chrome" }), args: ["--no-sandbox"] });
  report.browserVersion = browser.version(); report.origin = origin;
  for (const profile of requestedProfiles) await runProfile(profile);
} catch (error) { report.errors.push(error.stack || String(error)); }
finally {
  await browser?.close(); await server?.close(); report.completedAt = new Date().toISOString();
  report.manualVerified = report.profiles.flatMap((result) => result.states.flatMap((state) => state.manualVerified.map(({ id, outcome }) => ({
    profile: result.profile.name, theme: result.profile.theme, state: state.state, id, outcome,
  }))));
  report.passed = report.errors.length === 0 && report.serverErrors.length === 0 && report.profiles.length === requestedProfiles.length
    && report.profiles.every((result) => result.functionalPass && result.unexpectedErrorsZero
      && result.states.length === (withTone(result.profile) ? 7 : 6) && result.states.every((state) =>
      state.theme === result.profile.theme && state.overflow === 0 && state.scopeOverflow === 0 && state.wordBreak === "keep-all" && state.brokenImages.length === 0
      && state.smallTargets.length === 0 && state.violations.length === 0 && state.unresolved.length === 0));
  await mkdir(output, { recursive: true }); await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
}
log(`${report.passed ? "PASS" : "미충족"}: ${join(output, "report.json")}`);
if (!report.passed) process.exitCode = 1;

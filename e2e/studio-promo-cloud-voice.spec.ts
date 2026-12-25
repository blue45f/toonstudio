import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Download, type Page } from "@playwright/test";

import { emptyPromoProject, parsePromoProject, type PromoProject } from "../apps/web/src/domains/creator/promo/promo-model";

import { openPromoSteps } from "./helpers/studio-promo-steps";

function wave(seconds: number): Buffer {
  const rate = 24_000;
  const samples = Math.round(seconds * rate);
  const output = Buffer.alloc(44 + samples * 2);
  output.write("RIFF");
  output.writeUInt32LE(output.length - 8, 4);
  output.write("WAVEfmt ", 8);
  output.writeUInt32LE(16, 16);
  output.writeUInt16LE(1, 20);
  output.writeUInt16LE(1, 22);
  output.writeUInt32LE(rate, 24);
  output.writeUInt32LE(rate * 2, 28);
  output.writeUInt16LE(2, 32);
  output.writeUInt16LE(16, 34);
  output.write("data", 36);
  output.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    output.writeInt16LE(Math.round(Math.sin(index * Math.PI * 2 * 220 / rate) * 6_000), 44 + index * 2);
  }
  return output;
}

function status(enabled: boolean) {
  const unavailable = { status: "not_configured", reason: "fixture" };
  return {
    schema: "toonstudio.creator-intelligence.status.v1",
    references: { openverse: unavailable, pexels: unavailable, pixabay: unavailable },
    translation: { deepl: unavailable, libretranslate: unavailable },
    voice: { gemini: { status: "ready", reason: "fixture" }, deepgram: unavailable },
    scene: unavailable,
    anilist: unavailable,
    freesound: unavailable,
    soundEffects: unavailable,
    meshy: unavailable,
    safeSearch: unavailable,
    paidExecution: {
      enabled,
      distributed: false,
      requiresAuthentication: true,
      requiresIdempotencyKey: true,
      failClosedInProduction: true,
      reason: enabled ? "ready" : "disabled",
    },
  };
}

async function downloadBytes(download: Download): Promise<Buffer> {
  const path = await download.path();
  if (!path) throw new Error("다운로드 파일을 찾지 못했어요.");
  return readFile(path);
}

async function exportProject(page: Page): Promise<PromoProject> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "프로젝트 JSON 저장", exact: true }).click(),
  ]);
  const input: unknown = JSON.parse((await downloadBytes(download)).toString("utf8"));
  return parsePromoProject(input);
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`클라우드 원본을 자르지 않고 시간만 바꿔 적용·저장한다 (${viewport.width}px)`, async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    if (!baseURL) throw new Error("브라우저 테스트 서버 주소가 필요해요.");
    const origin = new URL(baseURL).origin;
    const original = wave(1.52);
    const previous = `data:audio/wav;base64,${wave(0.25).toString("base64")}`;
    const generatedAt = "2026-12-09T03:00:00.000Z";
    const errors: string[] = [];
    const externalRequests: string[] = [];
    const synthesisRequests: string[] = [];
    let enabled = true;
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") errors.push(message.text());
    });
    page.on("requestfailed", (request) => errors.push(`${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}`));
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    // 실제 공급자를 호출하지 않고 HTTP 응답만 대체한다. 디코딩·합성·저장·초안은 실제 코드다.
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith("/creator-intelligence/status")) {
        await route.fulfill({ json: status(enabled) });
      } else if (url.pathname.endsWith("/creator-intelligence/voice/synthesize")) {
        synthesisRequests.push(request.postData() ?? "");
        await route.fulfill({ json: {
          status: "ready", provider: "gemini", model: "fixture-tts-model", voice: "Kore",
          generatedAt, mimeType: "audio/wav", audioBase64: original.toString("base64"),
        } });
      } else if (url.pathname.startsWith("/api/")) {
        await route.fulfill({ json: { configured: false, requiresAuth: true } });
      } else if (url.origin !== origin && ["http:", "https:"].includes(url.protocol)) {
        externalRequests.push(request.url());
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await page.setViewportSize(viewport);
    await page.goto("/tools/browser-harnesses/promo-e2e.html");
    await openPromoSteps(page, "plan", "export", "sound");
    await expect(page.locator("#promo-work-title")).toBeEnabled();
    const picture = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 180;
      canvas.height = 270;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("테스트 캔버스를 만들지 못했어요.");
      context.fillStyle = "#264355";
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    });
    const project: PromoProject = {
      ...emptyPromoProject(), title: "원본 음성 보존 검증", cta: "",
      panels: [{ id: "panel", src: picture, description: "", caption: "Hi.", motion: "still", fit: "contain", weight: 1 }],
      voiceover: { src: previous, startSec: 0, durationSec: 0.25, volume: 0.9 },
      voiceStudio: {
        version: 1, captionMode: "scene", pronunciations: [],
        speakers: [{ id: "narrator", name: "내레이터", gender: "neutral", voiceKey: "", presetId: "natural", rate: 1, pitch: 1, volume: 0.9 }],
        clips: [{ id: "line", speakerId: "narrator", text: "Hi.", startSec: 0, durationSec: 1.5 }],
      },
    };
    await page.locator("#promo-import").setInputFiles({
      name: "voice-project.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)),
    });
    const generate = page.getByRole("button", { name: /Gemini.*음성.*(?:만들기|생성)/u });
    await expect(generate).toBeEnabled();
    await generate.click();
    const recovery = page.getByTestId("promo-cloud-voice-recovery");
    await expect(recovery).toBeVisible();
    await expect(recovery).toContainText("1.52");
    await expect(page.getByRole("button", { name: "프로젝트 JSON 저장", exact: true })).toBeEnabled();
    expect(synthesisRequests).toHaveLength(1);
    expect((await exportProject(page)).voiceover?.src).toBe(previous);

    const [sourceDownload] = await Promise.all([
      page.waitForEvent("download"),
      recovery.getByRole("button", { name: /원본.*(?:저장|다운로드)/u }).first().click(),
    ]);
    expect(await downloadBytes(sourceDownload)).toEqual(original);
    await page.locator("#promo-clip-duration-line").fill("2");
    enabled = false;
    await page.getByRole("button", { name: "상태 다시 확인", exact: true }).click();
    await expect(generate).toBeDisabled();
    const apply = recovery.getByRole("button", { name: /보관한 음성.*적용/u });
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(page.getByRole("button", { name: "프로젝트 JSON 저장", exact: true })).toBeEnabled();
    const saved = await exportProject(page);
    expect(saved.voiceover?.src).not.toBe(previous);
    expect(saved.voiceStudio?.clips[0]?.durationSec).toBe(2);
    expect(saved.voiceover?.generation?.clips[0]).toMatchObject({
      clipId: "line", provider: "gemini", model: "fixture-tts-model", voice: "Kore", generatedAt,
      startSec: 0, outputHash: createHash("sha256").update(original).digest("hex"),
    });
    expect(saved.voiceover?.generation?.clips[0]?.durationSec).toBeCloseTo(1.52, 4);
    expect(saved.voiceover?.generation?.clips[0]?.inputHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(synthesisRequests).toHaveLength(1);
    const source = saved.voiceover?.src;
    if (!source) throw new Error("적용된 내레이션이 없어요.");
    const audio = await page.evaluate(async (src) => {
      const context = new AudioContext();
      try {
        const response = await fetch(src);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        const samples = buffer.getChannelData(0);
        const peak = (from: number, to: number) => samples.slice(Math.floor(from * buffer.sampleRate), Math.floor(to * buffer.sampleRate))
          .reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0);
        return { duration: buffer.duration, tailPeak: peak(1.515, 1.52), afterPeak: peak(1.54, 1.60) };
      } finally { await context.close(); }
    }, source);
    expect(audio.duration).toBeCloseTo(15, 4);
    expect(audio.tailPeak).toBeGreaterThan(0.15);
    expect(audio.afterPeak).toBeLessThan(0.001);

    for (const theme of ["dark", "light", "contrast"] as const) {
      await page.emulateMedia({ colorScheme: theme === "light" ? "light" : "dark", forcedColors: theme === "contrast" ? "active" : "none" });
      await page.evaluate((dark) => {
        document.documentElement.classList.toggle("dark", dark);
        document.documentElement.dataset.theme = dark ? "dark" : "light";
        document.documentElement.dataset.designTheme = dark ? "dark" : "light";
      }, theme !== "light");
      await recovery.scrollIntoViewIfNeeded();
      const layout = await recovery.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const buttons = [...element.querySelectorAll("button")].map((button) => {
          const rect = button.getBoundingClientRect();
          return { width: rect.width, height: rect.height, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        });
        const overlapping = buttons.flatMap((button, index) => buttons.slice(index + 1).filter((other) => (
          Math.min(button.right, other.right) - Math.max(button.left, other.left) > 1
          && Math.min(button.bottom, other.bottom) - Math.max(button.top, other.top) > 1
        ))).length;
        return {
          overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
          clipped: buttons.filter((button) => button.left < bounds.left - 1 || button.right > bounds.right + 1).length,
          undersized: buttons.filter((button) => button.width < 44 || button.height < 44).length,
          overlapping,
          clippedText: [...element.querySelectorAll("p, li")].filter((item) => item.scrollWidth > item.clientWidth + 1).length,
          brokenImages: [...document.images].filter((image) => image.complete && image.naturalWidth === 0).length,
          wordBreak: getComputedStyle(element).wordBreak,
        };
      });
      expect(layout.overflow).toBe(0);
      expect(layout.clipped).toBe(0);
      expect(layout.undersized).toBe(0);
      expect(layout.overlapping).toBe(0);
      expect(layout.clippedText).toBe(0);
      expect(layout.brokenImages).toBe(0);
      expect(layout.wordBreak).toBe("keep-all");
      const accessibility = await new AxeBuilder({ page }).include('[data-testid="promo-cloud-voice-recovery"]').analyze();
      expect(accessibility.violations).toEqual([]);
      await apply.focus();
      await page.keyboard.press("Tab");
      const focus = await page.locator(":focus").evaluate((element) => ({
        visible: element.matches(":focus-visible"),
        width: Number.parseFloat(getComputedStyle(element).outlineWidth),
      }));
      expect(focus.visible).toBe(true);
      expect(focus.width).toBeGreaterThanOrEqual(2);
      await testInfo.attach(`recovery-${theme}.json`, { body: JSON.stringify({ layout, accessibility }, null, 2), contentType: "application/json" });
      await page.screenshot({ path: testInfo.outputPath(`recovery-${theme}.png`) });
    }

    await expect(page.locator(".promo-draft-status")).toContainText("자동 저장됨");
    page.on("dialog", (dialog) => void dialog.accept());
    await page.reload();
    await openPromoSteps(page, "plan", "export", "sound");
    await expect(page.locator("#promo-work-title")).toHaveValue(project.title);
    const restored = await exportProject(page);
    expect(restored.voiceover).toEqual(saved.voiceover);
    expect(restored.voiceStudio).toEqual(saved.voiceStudio);
    expect(synthesisRequests).toHaveLength(1);

    // 첫 생성부터 길이가 맞는 경우도 onChange 직후의 프로젝트를 덮어쓰거나 적용을 취소하지 않는다.
    const voiceStudio = project.voiceStudio;
    if (!voiceStudio) throw new Error("대사 설정이 없어요.");
    const readyProject: PromoProject = {
      ...project,
      title: "첫 생성 바로 적용",
      voiceStudio: { ...voiceStudio, clips: voiceStudio.clips.map((clip) => ({ ...clip, durationSec: 2 })) },
    };
    await page.locator("#promo-import").setInputFiles({
      name: "ready-project.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(readyProject)),
    });
    enabled = true;
    await page.getByRole("button", { name: "상태 다시 확인", exact: true }).click();
    await expect(generate).toBeEnabled();
    await generate.click();
    await expect(page.locator(".promo-feedback")).toContainText("자르지 않고");
    const firstReady = await exportProject(page);
    expect(firstReady.title).toBe(readyProject.title);
    expect(firstReady.voiceStudio).toEqual(readyProject.voiceStudio);
    expect(firstReady.voiceover?.src).not.toBe(previous);
    expect(firstReady.voiceover?.generation?.clips).toHaveLength(1);
    expect(synthesisRequests).toHaveLength(2);
    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
}

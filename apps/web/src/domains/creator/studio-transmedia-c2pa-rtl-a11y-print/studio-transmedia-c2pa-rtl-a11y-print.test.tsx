// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  TransmediaProtectionGlobalPrintPanel,
} from "./TransmediaProtectionGlobalPrintPanel";
import {
  SAMPLE_ACCESSIBLE_EPISODE,
  SAMPLE_ARABIC_RTL_PAGE,
  SAMPLE_JAPANESE_TATEGAKI_MARKUP,
  SAMPLE_TANKOBON_CUTS,
  SAMPLE_TRANSMEDIA_EPISODE,
  UNICODE_LRI,
  UNICODE_PDI,
  UNICODE_RLI,
  applyDeterministicAiCloakPerturbation,
  compileAccessibleComicNarration,
  compileEpisodeThreeWay,
  compileRenpyScript,
  compileShortFormShotList,
  compileSsmlAudioDrama,
  createC2paSoftBindingManifest,
  createSampleWebtoonCanvasBuffer,
  escapeRenpyString,
  escapeXmlEntity,
  hmacSha256Hex,
  mirrorEpisodeForArabicRtl,
  parseJapaneseRubyMarkup,
  reflowVerticalWebtoonToTankobon,
  sha256Hex,
  typesetJapaneseTategaki,
  verifyC2paSoftBindingManifest,
  type EpisodeStructuredScript,
} from "./index";

afterEach(() => {
  cleanup();
});

describe("A. 3-Way 트랜스미디어 IP 컴파일러 (Ren'Py · SSML · 9:16 숏폼)", () => {
  it("동일한 에피소드를 결정론적으로 3종 산출물로 컴파일한다", () => {
    const first = compileEpisodeThreeWay(SAMPLE_TRANSMEDIA_EPISODE, { bpm: 120, shortsBudgetSec: 60 });
    const second = compileEpisodeThreeWay(SAMPLE_TRANSMEDIA_EPISODE, { bpm: 120, shortsBudgetSec: 60 });

    expect(first).toEqual(second);
    expect(first.renpy.characterDefinitions.length).toBe(2);
    expect(first.renpy.scriptText).toContain("with dissolve");
    expect(first.renpy.scriptText).toContain("menu:");
    expect(first.ssml.ssmlXml).toContain("<speak version=\"1.1\"");
    expect(first.ssml.ssmlXml).toContain("<prosody ");
    expect(first.ssml.ssmlXml).toContain("<break time=");
    expect(first.shortForm.aspectRatio).toBe("9:16");
    expect(first.shortForm.resolutionLabel).toBe("1080x1920");
    expect(first.shortForm.shots[0]?.parallaxLayers.map((l) => l.parallaxMultiplier)).toEqual([1.4, 1, 0.5]);
  });

  it("Ren'Py 문자열·주석 인젝션 및 SSML XML 인젝션을 100% 차단한다", () => {
    const hostileEpisode: EpisodeStructuredScript = {
      episodeId: "ep-hostile-01",
      title: "악성 <!-- --> <script> \"제목\"",
      locale: "ko-KR",
      cuts: [
        {
          cutId: "cut-sec",
          sceneId: "scene-1",
          sceneTitle: "씬 --> <img src=x>",
          stageDirection: "지문\npython: __import__('os').system('id') -- 끝-",
          gutterAfterPx: 200,
          layers: [{ id: "l1", label: "배경", depthBand: "background" }],
          sfxCues: [{ id: "s1", label: "쾅 <audio src=\"evil\"/> & --", assetSlug: "../../etc/passwd" }],
          dialogues: [
            {
              id: "d1",
              speakerId: "atk",
              speakerName: "공격자 \"[secret]\" <tag>",
              text: "대사 \"탈출\" \\역슬래시 100% [player] {b}굵게{/b}\n$ hack = True & <break time=\"9999ms\"/> \u0000\u0007",
              emotion: "anger",
            },
          ],
          choices: [{ id: "c1", label: "\"선택\" [hp] {color}", targetCutId: "missing-cut" }],
        },
      ],
    };

    expect(escapeRenpyString("\"\\ % [a] {b}\nnext")).toBe("\\\"\\\\ %% [[a] {{b}\\nnext");
    expect(escapeXmlEntity("<tag attr=\"x\" & 'y'>\u0000\u0007")).toBe("&lt;tag attr=&quot;x&quot; &amp; &apos;y&apos;&gt;");

    const renpy = compileRenpyScript(hostileEpisode);
    expect(renpy.scriptText).not.toContain("\npython:");
    expect(renpy.scriptText).not.toContain("\n$ hack");
    expect(renpy.scriptText).toContain("[[player]");
    expect(renpy.scriptText).toContain("{{b}");
    expect(renpy.scriptText).toContain("100%%");
    expect(renpy.scriptText).not.toContain("../../etc/passwd");
    expect(renpy.warnings.length).toBeGreaterThan(0);

    const ssml = compileSsmlAudioDrama(hostileEpisode, { gutterMsPerPx: 4.5 });
    expect(ssml.ssmlXml).not.toContain("<script>");
    expect(ssml.ssmlXml).not.toContain("<break time=\"9999ms\"/>");
    expect(ssml.ssmlXml).not.toContain("\u0000");
    expect(ssml.ssmlXml).toContain("&lt;break time=&quot;9999ms&quot;/&gt;");
    expect(ssml.ssmlXml).toContain("<break time=\"900ms\"/>");
    // XML 주석 내부에 금지된 '--' 시퀀스가 남아있지 않아야 한다
    const commentMatches = ssml.ssmlXml.match(/<!--([\s\S]*?)-->/g) ?? [];
    for (const comment of commentMatches) {
      const inner = comment.slice(4, -3);
      expect(inner).not.toContain("--");
    }
  });

  it("9:16 숏폼 러닝타임이 60초 쇼츠 예산을 초과하면 초과 경고를 반환한다", () => {
    const longCuts = Array.from({ length: 22 }, (_, i) => ({
      ...SAMPLE_TRANSMEDIA_EPISODE.cuts[0],
      cutId: `cut-long-${i + 1}`,
    }));
    const result = compileShortFormShotList(
      { ...SAMPLE_TRANSMEDIA_EPISODE, cuts: longCuts },
      { bpm: 100, shortsBudgetSec: 60 },
    );

    expect(result.budgetStatus).toBe("over-budget");
    expect(result.totalDurationMs).toBeGreaterThan(60_000);
    expect(result.overBudgetMs).toBe(result.totalDurationMs - 60_000);
    expect(result.warnings[0]).toContain("초과");
  });
});

describe("B. C2PA Soft-Binding & 옵트인 AI-Cloak 창작자 보호 실드", () => {
  it("순수 TS SHA-256(FIPS 180-4) 및 HMAC-SHA256(RFC 4231) 표준 테스트 벡터와 일치한다", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  it("C2PA 2.1 매니페스트 서명·정직한 로컬 모드 표기·변조 탐지·Soft-Binding 연속성을 검증한다", () => {
    const canvas = createSampleWebtoonCanvasBuffer(32, 32);
    const secret = "creator-local-attestation-key-2026-strong";
    const manifest = createC2paSoftBindingManifest({
      episodeId: "ep07",
      title: "시계탑의 약속",
      creatorId: "creator-1",
      creatorName: "김서연",
      actionType: "c2pa.created",
      createdAtIso: "2026-12-01T11:00:00Z",
      episodePayload: "episode-canonical-data",
      rightsBomPayload: "rights-bom-canonical-data",
      allowAiTraining: false,
      imageBuffer: canvas,
      localAttestationSecret: secret,
    });

    expect(manifest.specVersion).toBe("2.1");
    expect(manifest.signatureMode).toBe("hmac-local-attestation");
    expect(manifest.honestDisclosureKo).toContain("X.509");
    expect(manifest.assertions["c2pa.training-mining"].entries["c2pa.ai_training"].use).toBe("notAllowed");
    expect(manifest.assertions["c2pa.soft-binding"]?.dHashHex64).toHaveLength(16);

    const okVerify = verifyC2paSoftBindingManifest(manifest, secret, { currentImage: canvas });
    expect(okVerify.valid).toBe(true);
    expect(okVerify.doNotTrainDeclared).toBe(true);
    expect(okVerify.dHashDistance).toBe(0);

    // Do-Not-Train 변조 시 즉시 실패
    const tampered = {
      ...manifest,
      assertions: {
        ...manifest.assertions,
        "c2pa.training-mining": {
          entries: {
            ...manifest.assertions["c2pa.training-mining"].entries,
            "c2pa.ai_training": { use: "allowed" as const, constraintInfoKo: "tampered" },
          },
        },
      },
    };
    const tamperedVerify = verifyC2paSoftBindingManifest(tampered, secret);
    expect(tamperedVerify.valid).toBe(false);
    expect(tamperedVerify.payloadDigestMatched).toBe(false);
    expect(tamperedVerify.hmacMatched).toBe(false);

    // 잘못된 키로 검증 시 실패
    const wrongKeyVerify = verifyC2paSoftBindingManifest(manifest, "wrong-secret-key-with-sufficient-32bytes!");
    expect(wrongKeyVerify.valid).toBe(false);
    expect(wrongKeyVerify.hmacMatched).toBe(false);
    expect(wrongKeyVerify.doNotTrainDeclared).toBe(false);
  });

  it("AI-Cloak은 기본 비활성(옵트인 필수)이며, 활성 시 L∞ <= 6 · PSNR >= 38dB 및 결정론을 보장한다", () => {
    const canvas = createSampleWebtoonCanvasBuffer(32, 32);

    // 기본값: 옵트인 미활성 시 원본 유지
    const blocked = applyDeterministicAiCloakPerturbation({
      pixels: canvas.pixels,
      width: canvas.width,
      height: canvas.height,
      seed: "seed-1",
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("opt-in-required");
    expect(blocked.applied).toBe(false);
    expect(blocked.outputPixels).toEqual(canvas.pixels);

    // 잘못된 버퍼 크기 / 비유한 설정 fail-closed 거부
    const invalidBuf = applyDeterministicAiCloakPerturbation({
      pixels: new Uint8ClampedArray(10),
      width: 8,
      height: 8,
      optInEnabled: true,
      seed: "seed-1",
    });
    expect(invalidBuf.ok).toBe(false);
    expect(invalidBuf.status).toBe("invalid-buffer");

    const invalidCfg = applyDeterministicAiCloakPerturbation({
      pixels: canvas.pixels,
      width: canvas.width,
      height: canvas.height,
      optInEnabled: true,
      seed: "seed-1",
      maxDelta: Number.NaN,
    });
    expect(invalidCfg.ok).toBe(false);
    expect(invalidCfg.status).toBe("invalid-config");

    // 옵트인 활성화 + 결정론 + PSNR/L∞ 수학 불변식 검증
    const run1 = applyDeterministicAiCloakPerturbation({
      pixels: canvas.pixels,
      width: canvas.width,
      height: canvas.height,
      optInEnabled: true,
      seed: "ep07-seed",
      maxDelta: 5,
    });
    const run2 = applyDeterministicAiCloakPerturbation({
      pixels: canvas.pixels,
      width: canvas.width,
      height: canvas.height,
      optInEnabled: true,
      seed: "ep07-seed",
      maxDelta: 5,
    });

    expect(run1.ok).toBe(true);
    expect(run1.applied).toBe(true);
    expect(run1.outputPixels).toEqual(run2.outputPixels);
    expect(run1.maxAbsDelta).toBeGreaterThan(0);
    expect(run1.maxAbsDelta).toBeLessThanOrEqual(6);
    expect(run1.psnrDb).toBeGreaterThanOrEqual(38);
    expect(run1.ssimApprox).toBeGreaterThan(0.95);
    expect(run1.visualQualityPassed).toBe(true);
    // 알파 채널 원본 무손상 확인
    for (let i = 3; i < canvas.pixels.length; i += 4) {
      expect(run1.outputPixels[i]).toBe(canvas.pixels[i]);
    }
    // AI-Cloak 적용 후에도 C2PA Soft-Binding 지각 해시 연속성 통과
    const postCloakSecret = "creator-post-cloak-verify-secret-key-32bytes!";
    const manifest = createC2paSoftBindingManifest({
      episodeId: "ep07",
      title: "클록 테스트",
      creatorId: "c1",
      creatorName: "작가",
      actionType: "c2pa.edited",
      createdAtIso: "2026-12-01T11:00:00Z",
      episodePayload: "payload",
      rightsBomPayload: "bom",
      imageBuffer: canvas,
      localAttestationSecret: postCloakSecret,
    });
    const postCloakVerify = verifyC2paSoftBindingManifest(manifest, postCloakSecret, {
      currentImage: { pixels: run1.outputPixels, width: canvas.width, height: canvas.height },
    });
    expect(postCloakVerify.valid).toBe(true);
    expect(postCloakVerify.softBindingMatched).toBe(true);
  });
});

describe("C. 아랍어 RTL 보호 미러링 & 일본어 세로쓰기(Tategaki)·후리가나 조판", () => {
  it("아랍어 RTL 미러링 시 패널 좌표는 반전하되 보호 요소의 아트워크 수평 반전은 금지한다", () => {
    const result = mirrorEpisodeForArabicRtl(SAMPLE_ARABIC_RTL_PAGE);

    expect(result.readingDirection).toBe("rtl");
    // 말풍선(el-balloon-1) 포함 보호 요소 5건, 일반 반전 1건(el-hero-body)
    expect(result.protectedElementCount).toBe(5);
    expect(result.mirroredArtworkCount).toBe(1);
    expect(result.bidiIsolatedCount).toBe(1);

    // 원본 좌측 패널(x=40, w=340, pageWidth=800) -> mirroredX = 800 - 380 = 420 -> 우측 최우선 읽기(1번)
    const firstPanel = result.mirroredPanels[0];
    expect(firstPanel?.panelId).toBe("panel-left-watch");
    expect(firstPanel?.mirroredX).toBe(420);
    expect(firstPanel?.rtlReadingOrder).toBe(1);

    const watch = firstPanel?.elements.find((e) => e.elementId === "el-wristwatch");
    const signboard = firstPanel?.elements.find((e) => e.elementId === "el-signboard");
    const hero = firstPanel?.elements.find((e) => e.elementId === "el-hero-body");
    const balloon = firstPanel?.elements.find((e) => e.elementId === "el-balloon-1");

    expect(watch?.mirrorArtworkX).toBe(false);
    expect(watch?.mirroredX).toBe(340 - (220 + 48));
    expect(signboard?.mirrorArtworkX).toBe(false);
    expect(hero?.mirrorArtworkX).toBe(true);

    // 말풍선 꼬리 방향 반전(left -> right) 및 Unicode Bidi RLI/LRI/PDI 격리 검증
    expect(balloon?.mirroredTailSide).toBe("right");
    expect(balloon?.bidiIsolatedText?.startsWith(UNICODE_RLI)).toBe(true);
    expect(balloon?.bidiIsolatedText?.endsWith(UNICODE_PDI)).toBe(true);
    expect(balloon?.bidiIsolatedText).toContain(`${UNICODE_LRI}24${UNICODE_PDI}`);
    expect(balloon?.bidiIsolatedText).toContain(`${UNICODE_LRI}ToonStudio${UNICODE_PDI}`);
  });

  it("일본어 세로쓰기 후리가나·縦中横·괄호 회전·행두 금칙·오버플로우 경고를 정확히 처리한다", () => {
    const segments = parseJapaneseRubyMarkup(SAMPLE_JAPANESE_TATEGAKI_MARKUP);
    const result = typesetJapaneseTategaki(segments, {
      maxCharsPerColumn: 6,
      maxColumns: 3,
      autoTateChuYoko: true,
    });

    expect(result.writingMode).toBe("vertical-rl");
    expect(result.rubyGroupCount).toBe(3);
    expect(result.tateChuYokoCount).toBe(2); // "24", "!?"
    expect(result.rotatedPunctuationCount).toBeGreaterThanOrEqual(2);
    expect(result.hasOverflow).toBe(true);
    expect(result.warningsKo.length).toBeGreaterThan(0);

    // 컬럼은 우→좌 순서로 xPx가 감소해야 함
    for (let i = 1; i < result.columns.length; i += 1) {
      expect(result.columns[i].xPx).toBeLessThan(result.columns[i - 1].xPx);
    }

    const allGlyphs = result.columns.flatMap((c) => c.glyphs);
    expect(allGlyphs.some((g) => g.originalText === "「" && g.displayText === "﹁")).toBe(true);
    expect(allGlyphs.some((g) => g.originalText === "」" && g.displayText === "﹂")).toBe(true);
    expect(allGlyphs.some((g) => g.tateChuYoko && g.displayText === "24")).toBe(true);
    expect(allGlyphs.some((g) => g.tateChuYoko && g.displayText === "!?")).toBe(true);
    expect(allGlyphs.some((g) => g.displayText === "時計塔" && g.rubyText === "とけいとう")).toBe(true);

    // 행두 금칙 문자(。、」っ 등)로 시작하는 열이 0개여야 한다
    const gyotoBanned = new Set(["。", "、", "」", "っ", "ッ"]);
    for (const col of result.columns) {
      const first = col.glyphs[0];
      expect(first ? gyotoBanned.has(first.originalText) : false).toBe(false);
    }
  });
});

describe("D. WCAG/EPUB3 접근성 내레이션 + 세로 웹툰→B5/A5 단행본 자동 조판", () => {
  it("정상 원고는 WCAG 100점과 EPUB3 SMIL 3.0을 생성하고 결함 원고는 4종 위반을 검출한다", () => {
    const clean = compileAccessibleComicNarration(SAMPLE_ACCESSIBLE_EPISODE);
    expect(clean.wcagScore).toBe(100);
    expect(clean.complianceGrade).toBe("AAA-ready");
    expect(clean.issues).toHaveLength(0);
    expect(clean.epub3SmilXml).toContain("xmlns:epub=\"http://www.idpf.org/2007/ops\"");
    expect(clean.epub3SmilXml).toContain("clipBegin=\"00:00:00.000\"");

    const broken = compileAccessibleComicNarration({
      episodeId: "ep-broken",
      title: "결함 <테스트>",
      language: "ko",
      cuts: [
        { cutId: "c1", declaredReadingOrder: 2, sceneDescription: "충분한 장면 설명이 들어 있습니다." },
        {
          cutId: "c2",
          declaredReadingOrder: 1,
          sceneDescription: "짧음",
          dialogues: [{ id: "d1", speakerName: "", text: "누구?" }],
          sfxItems: [{ label: "쾅", semanticMeaning: "" }],
        },
      ],
    });
    expect(broken.complianceGrade).toBe("needs-remediation");
    expect(broken.wcagScore).toBeLessThan(85);
    const kinds = new Set(broken.issues.map((i) => i.kind));
    expect(kinds.has("missing-alt-text")).toBe(true);
    expect(kinds.has("missing-speaker")).toBe(true);
    expect(kinds.has("missing-sfx-meaning")).toBe(true);
    expect(kinds.has("reading-order-inversion")).toBe(true);
  });

  it("JIS B5/A5 300DPI 규격·대칭 제본 여백·클라이맥스 양면 스프레드·제본선 말풍선 경고를 계산한다", () => {
    const b5Ltr = reflowVerticalWebtoonToTankobon(SAMPLE_TANKOBON_CUTS, {
      trimPreset: "JIS-B5",
      bindingDirection: "ko-ltr",
      gutterInsideMm: 14, // 18mm 미만 입력 -> 18mm 자동 보정 검증
      bleedMm: 3,
    });

    expect(b5Ltr.trimMetrics.trimWidthMm).toBe(182);
    expect(b5Ltr.trimMetrics.trimHeightMm).toBe(257);
    expect(b5Ltr.trimMetrics.trimWidthPx).toBe(2150);
    expect(b5Ltr.trimMetrics.trimHeightPx).toBe(3035);
    expect(b5Ltr.trimMetrics.fullWidthWithBleedMm).toBe(188);
    expect(b5Ltr.trimMetrics.gutterInsideMm).toBe(18);
    expect(b5Ltr.printNotesKo.some((n) => n.includes("18mm"))).toBe(true);
    expect(b5Ltr.doubleSpreadCount).toBe(1);
    expect(b5Ltr.spineIntrusionWarnings.length).toBeGreaterThanOrEqual(1);

    // 홀수(우면)와 짝수(좌면) 안전영역 좌우 대칭 검증
    const rightPage = b5Ltr.pages.find((p) => p.side === "right");
    const leftPage = b5Ltr.pages.find((p) => p.side === "left");
    expect(rightPage?.safeAreaMm.xMinMm).toBe(18);
    expect(rightPage?.safeAreaMm.spineEdgeXMm).toBe(0);
    expect(leftPage?.safeAreaMm.xMaxMm).toBe(182 - 18);
    expect(leftPage?.safeAreaMm.spineEdgeXMm).toBe(182);
    expect(rightPage?.safeAreaMm.widthMm).toBe(leftPage?.safeAreaMm.widthMm);

    // 일본 우철(jp-rtl) A5 규격에서 같은 행의 첫 번째 컷이 오른쪽 열에 배치되어야 함
    const a5Rtl = reflowVerticalWebtoonToTankobon(SAMPLE_TANKOBON_CUTS, {
      trimPreset: "A5",
      bindingDirection: "jp-rtl",
      gutterInsideMm: 20,
    });
    expect(a5Rtl.trimMetrics.trimWidthMm).toBe(148);
    expect(a5Rtl.trimMetrics.trimHeightMm).toBe(210);
    expect(a5Rtl.trimMetrics.trimWidthPx).toBe(1748);
    const firstNormalPage = a5Rtl.pages[0];
    expect(firstNormalPage.panels[0].xMm).toBeGreaterThan(firstNormalPage.panels[1].xMm);
  });
});

describe("E. Calm Atelier 통합 UI · WAI-ARIA 키보드 접근성 · 정적 위생 검증", () => {
  it("5개 탭의 로빙 tabIndex, 화살표/Home/End 포커스 이동 및 hidden 마운트를 보장한다", () => {
    render(<TransmediaProtectionGlobalPrintPanel />);

    const tablist = screen.getByRole("tablist");
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(5);

    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[0].getAttribute("tabindex")).toBe("0");
    expect(tabs[1].getAttribute("tabindex")).toBe("-1");
    expect(screen.getByTestId("track21-panel-transmedia").hidden).toBe(false);
    expect(screen.getByTestId("track21-panel-protection").hidden).toBe(true);

    // 강제 색상 모드 안전 포커스 클래스 포함 검증
    expect(tabs[0].className).toContain("focus-visible:outline-2");
    expect(tabs[0].className).toContain("focus-visible:outline-transparent");
    expect(tabs[0].className).toContain("focus-visible:ring-2");

    // ArrowRight -> 두 번째 탭(C2PA·AI-Cloak)으로 선택 + 포커스 이동
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);
    expect(screen.getByTestId("track21-panel-protection").hidden).toBe(false);

    // UI 인터랙션: 옵트인 AI-Cloak 활성화 및 변조 시뮬레이션 검증
    expect(screen.getByTestId("ai-cloak-status-card").textContent).toContain("미적용");
    fireEvent.click(screen.getByTestId("toggle-ai-cloak-optin"));
    expect(screen.getByTestId("ai-cloak-status-card").textContent).toContain("적용 완료");
    fireEvent.click(screen.getByTestId("toggle-tamper-sim"));
    expect(screen.getByTestId("c2pa-verify-card").textContent).toContain("매니페스트 변조 감지");

    // End -> 마지막 탭(B5 단행본)으로 이동 및 A5 전환
    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(tabs[4].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[4]);
    expect(screen.getByTestId("track21-panel-tankobon").hidden).toBe(false);
    fireEvent.click(screen.getByTestId("tankobon-preset-A5"));
    expect(screen.getByTestId("tankobon-metrics-summary").textContent).toContain("1748×2480px");

    // ArrowLeft -> 접근성 내레이션 탭 / Home -> 첫 번째 탭 복귀
    fireEvent.keyDown(tabs[4], { key: "ArrowLeft" });
    expect(tabs[3].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);

    fireEvent.keyDown(tabs[3], { key: "Home" });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);
  });

  it("트랙 21 전 파일의 줄 수 상한 및 안티슬롭·시맨틱 토큰 위생 규칙을 100% 준수한다", () => {
    const dir = path.resolve(
      process.cwd(),
      "apps/web/src/domains/creator/studio-transmedia-c2pa-rtl-a11y-print",
    );
    const entries = fs.readdirSync(dir).filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"));
    expect(entries.length).toBeGreaterThanOrEqual(6);

    const bannedTokens = [
      ["Sp", "arkles"].join(""),
      "\u2728",
      ["transition", "-all"].join(""),
      ["bg-clip", "-text"].join(""),
      ["local", "Storage"].join(""),
      ["session", "Storage"].join(""),
    ];
    const rawColorRegex = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/;

    for (const fileName of entries) {
      const fullPath = path.join(dir, fileName);
      const source = fs.readFileSync(fullPath, "utf-8");
      const lineCount = source.split("\n").length;

      if (fileName.endsWith(".test.tsx") || fileName.endsWith(".test.ts")) {
        expect(lineCount, `${fileName} 테스트 줄 수 초과`).toBeLessThanOrEqual(650);
        continue;
      }

      expect(lineCount, `${fileName} 프로덕션 줄 수 초과`).toBeLessThanOrEqual(680);
      for (const token of bannedTokens) {
        expect(source.includes(token), `${fileName}에 금지 토큰(${token}) 포함`).toBe(false);
      }
      expect(rawColorRegex.test(source), `${fileName}에 원시 색상 리터럴 포함`).toBe(false);
    }
  });
});

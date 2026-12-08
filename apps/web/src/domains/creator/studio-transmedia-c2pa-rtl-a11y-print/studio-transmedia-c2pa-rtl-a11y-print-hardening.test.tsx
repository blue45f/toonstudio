// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  TransmediaProtectionGlobalPrintPanel,
} from "./TransmediaProtectionGlobalPrintPanel";
import {
  SAMPLE_TRANSMEDIA_EPISODE,
  UNICODE_LRI,
  UNICODE_PDI,
  UNICODE_RLI,
  applyDeterministicAiCloakPerturbation,
  canonicalizeJson,
  compileAccessibleComicNarration,
  compileRenpyScript,
  compileShortFormShotList,
  compileSsmlAudioDrama,
  computePerceptualHashes,
  createC2paSoftBindingManifest,
  createSampleWebtoonCanvasBuffer,
  generateLocalSessionAttestationKeyHex,
  hammingDistanceHex64,
  isolateArabicBidiText,
  mirrorEpisodeForArabicRtl,
  parseJapaneseRubyMarkup,
  reflowVerticalWebtoonToTankobon,
  typesetJapaneseTategaki,
  validateAttestationSecret,
  verifyC2paSoftBindingManifest,
  type EpisodeStructuredScript,
} from "./index";

afterEach(() => {
  cleanup();
});

const STRONG_TEST_KEY = "toonstudio-fable52-audit-secret-key-256bit-valid";

describe("P0-1. 단행본 양면 클라이맥스 스프레드 jp-rtl/ko-ltr 로컬 좌표 및 말풍선 귀속", () => {
  it("jp-rtl 양면 스프레드는 시작(우면) [0.5,1]·파트너(좌면) [0,0.5] 페이지 로컬 좌표로 분리하고 말풍선을 정확 귀속한다", () => {
    const cuts = [
      { cutId: "c1", title: "도입 컷", heightRatio: 1 },
      {
        cutId: "climax",
        title: "클라이맥스 양면",
        heightRatio: 1.8,
        isClimaxSpread: true,
        balloons: [
          // 좌면 쪽 접힘선 인접 말풍선 (spread center=0.5 좌측)
          { balloonId: "b-left-fold", textPreview: "좌면 대사", normX: 0.42, normY: 0.2, normWidth: 0.06, normHeight: 0.1 },
          // 우면 쪽 접힘선 인접 말풍선 (spread center=0.5 우측)
          { balloonId: "b-right-fold", textPreview: "우면 대사", normX: 0.52, normY: 0.2, normWidth: 0.06, normHeight: 0.1 },
        ],
      },
    ];

    const jp = reflowVerticalWebtoonToTankobon(cuts, { trimPreset: "JIS-B5", bindingDirection: "jp-rtl", gutterInsideMm: 20 });
    const startPage = jp.pages.find((p) => p.isDoubleSpreadStart);
    const contPage = jp.pages.find((p) => p.isDoubleSpreadContinuation);

    expect(startPage?.pageNumber).toBe(2);
    expect(startPage?.side).toBe("right");
    expect(contPage?.pageNumber).toBe(3);
    expect(contPage?.side).toBe("left");

    // 양쪽 모두 페이지 로컬 좌표(<= 182mm) 및 물리 좌/우 sourceCropNormX 검증
    expect(startPage?.panels[0].xMm).toBe(0);
    expect(startPage?.panels[0].widthMm).toBe(170);
    expect(startPage?.panels[0].sourceCropNormX).toEqual([0.5, 1]);
    expect(contPage?.panels[0].xMm).toBe(12);
    expect(contPage?.panels[0].widthMm).toBe(170);
    expect(contPage?.panels[0].sourceCropNormX).toEqual([0, 0.5]);

    // jp-rtl에서는 좌면=3쪽, 우면=2쪽이므로 말풍선 경고가 실제 속한 페이지에 귀속되어야 함
    const leftWarn = jp.spineIntrusionWarnings.find((w) => w.balloonId === "b-left-fold");
    const rightWarn = jp.spineIntrusionWarnings.find((w) => w.balloonId === "b-right-fold");
    expect(leftWarn?.pageNumber).toBe(3);
    expect(rightWarn?.pageNumber).toBe(2);

    // ko-ltr에서는 좌면=2쪽, 우면=3쪽으로 대칭 성립
    const ko = reflowVerticalWebtoonToTankobon(cuts, { trimPreset: "JIS-B5", bindingDirection: "ko-ltr", gutterInsideMm: 20 });
    const koStart = ko.pages.find((p) => p.isDoubleSpreadStart);
    const koCont = ko.pages.find((p) => p.isDoubleSpreadContinuation);
    expect(koStart?.side).toBe("left");
    expect(koStart?.panels[0].sourceCropNormX).toEqual([0, 0.5]);
    expect(koCont?.side).toBe("right");
    expect(koCont?.panels[0].sourceCropNormX).toEqual([0.5, 1]);
    expect(ko.spineIntrusionWarnings.find((w) => w.balloonId === "b-left-fold")?.pageNumber).toBe(2);
    expect(ko.spineIntrusionWarnings.find((w) => w.balloonId === "b-right-fold")?.pageNumber).toBe(3);
  });
});

describe("P1·P2. 트랜스미디어 컴파일러 하드닝", () => {
  it("비허용 transitionEffect 인젝션을 차단하고 에피소드·중복 cutId 전역 라벨 충돌을 방지한다", () => {
    const dupEp: EpisodeStructuredScript = {
      ...SAMPLE_TRANSMEDIA_EPISODE,
      episodeId: "ep-A",
      cuts: [
        { ...SAMPLE_TRANSMEDIA_EPISODE.cuts[0], cutId: "cut-same" },
        { ...SAMPLE_TRANSMEDIA_EPISODE.cuts[1], cutId: "cut-same" },
      ],
    };
    const injected = compileRenpyScript(dupEp, {
      transitionEffect: "dissolve\npython: evil()" as unknown as "dissolve",
    });
    expect(injected.scriptText).not.toContain("python: evil()");
    expect(injected.scriptText).toContain("with dissolve");
    expect(new Set(injected.emittedLabels).size).toBe(injected.emittedLabels.length);
    expect(injected.warnings.some((w) => w.includes("중복 라벨"))).toBe(true);

    const epB = compileRenpyScript({ ...dupEp, episodeId: "ep-B" });
    const overlap = injected.emittedLabels.filter((lbl) => epB.emittedLabels.includes(lbl));
    expect(overlap).toHaveLength(0);
  });

  it("SSML 1.1 표준 <voice>·가산 pitchOffsetPct·코드포인트 안전 자르기·정확한 누적 BPM을 적용한다", () => {
    const emojiEp: EpisodeStructuredScript = {
      episodeId: "ep-bpm",
      title: "리듬 테스트",
      locale: "ko-KR",
      cuts: [
        {
          cutId: "c1",
          sceneId: "s1",
          sceneTitle: "씬1",
          stageDirection: "지문",
          gutterAfterPx: 100,
          layers: [],
          dialogues: [
            {
              id: "d1",
              speakerId: "sp1",
              speakerName: "서연",
              text: `${"가".repeat(35)}🔥🌟끝`,
              emotion: "joy", // +6%
              pitchOffsetPct: 5, // base(-6%) + joy(+6%) + offset(+5%) = +5%
            },
          ],
        },
        {
          cutId: "c2",
          sceneId: "s1",
          sceneTitle: "씬2",
          stageDirection: "지문2",
          gutterAfterPx: 100,
          layers: [],
          dialogues: [{ id: "d2", speakerId: "sp1", speakerName: "서연", text: "짧은 대사" }],
        },
      ],
    };

    const ssml = compileSsmlAudioDrama(emojiEp);
    expect(ssml.ssmlXml).toContain("<voice name=\"ko-kr-speaker-1\">");
    expect(ssml.ssmlXml).not.toContain("data-speaker=");
    expect(ssml.ssmlXml).toContain("pitch=\"+5%\"");

    const sf = compileShortFormShotList(emojiEp, { bpm: 110 });
    const totalBeats = sf.shots.reduce((s, sh) => s + sh.beatCount, 0);
    expect(sf.totalDurationMs).toBe(Math.round((totalBeats * 60_000) / 110));
    expect(sf.shots[0].captionSummary).toContain("🔥");
    // 고립 서로게이트 없음 검증
    expect(encodeURIComponent(sf.shots[0].captionSummary).length).toBeGreaterThan(0);
  });
});

describe("P1·P2. C2PA Soft-Binding & AI-Cloak 보안·수학 하드닝", () => {
  it("32바이트 미만/예측 키 거부, honestDisclosureKo 서명 보호, 비정형 입력 무예외, 미인증 Do-Not-Train 차단을 보장한다", () => {
    expect(validateAttestationSecret("short-key").ok).toBe(false);
    expect(validateAttestationSecret("a".repeat(40)).ok).toBe(false);
    expect(generateLocalSessionAttestationKeyHex()).toHaveLength(64);

    const canvas = createSampleWebtoonCanvasBuffer(24, 24);
    expect(() =>
      createC2paSoftBindingManifest({
        episodeId: "ep1", title: "제목", creatorId: "c1", creatorName: "작가",
        actionType: "c2pa.created", createdAtIso: "2026-12-01T12:00:00Z",
        episodePayload: "raw", rightsBomPayload: "bom", localAttestationSecret: "too-short",
      }),
    ).toThrow();

    const manifest = createC2paSoftBindingManifest({
      episodeId: "ep1", title: "제목", creatorId: "c1", creatorName: "작가",
      actionType: "c2pa.created", createdAtIso: "2026-12-01T12:00:00Z",
      episodePayload: "raw", rightsBomPayload: "bom", imageBuffer: canvas,
      localAttestationSecret: STRONG_TEST_KEY,
    });
    expect(manifest.manifestId).toMatch(
      /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    // honestDisclosureKo 변조 시 즉시 HMAC/해시 검증 실패
    const forgedDisclosure = { ...manifest, honestDisclosureKo: "CA X.509 hardware HSM signed" };
    const disclosureCheck = verifyC2paSoftBindingManifest(forgedDisclosure, STRONG_TEST_KEY);
    expect(disclosureCheck.valid).toBe(false);
    expect(disclosureCheck.hmacMatched).toBe(false);
    expect(disclosureCheck.doNotTrainDeclared).toBe(false);

    // c2pa.ai_inference만 allowed여도 doNotTrainDeclared는 false
    const inferenceAllowed = {
      ...manifest,
      assertions: {
        ...manifest.assertions,
        "c2pa.training-mining": {
          entries: {
            ...manifest.assertions["c2pa.training-mining"].entries,
            "c2pa.ai_inference": { use: "allowed" as const, constraintInfoKo: "override" },
          },
        },
      },
    };
    expect(verifyC2paSoftBindingManifest(inferenceAllowed, STRONG_TEST_KEY).doNotTrainDeclared).toBe(false);

    // 비정형·null·비순수 객체 입력에도 절대 예외 throw 금지
    expect(() => verifyC2paSoftBindingManifest(null, STRONG_TEST_KEY)).not.toThrow();
    expect(verifyC2paSoftBindingManifest({ broken: true }, STRONG_TEST_KEY).valid).toBe(false);
    expect(() => canonicalizeJson({ bad: Number.NaN })).toThrow();
    expect(() => canonicalizeJson({ bad: new Date() })).toThrow();
    expect(hammingDistanceHex64("not-hex", "0123456789abcdef")).toBe(Number.POSITIVE_INFINITY);
  });

  it("평탄 이미지 AI-Cloak 0-변화 시 no-op 실패 반환 + 정직 고지 + 알파 프리멀티플라이를 검증한다", () => {
    // 완전 평탄 단색 이미지 -> 엣지 0 -> no-op
    const flat = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < flat.length; i += 4) {
      flat[i] = 128; flat[i + 1] = 128; flat[i + 2] = 128; flat[i + 3] = 255;
    }
    const flatHashes = computePerceptualHashes({ pixels: flat, width: 16, height: 16 });
    expect(flatHashes.isLowEntropyFlat).toBe(true);
    expect(flatHashes.lowEntropyWarningKo).toBeTruthy();

    const flatCloak = applyDeterministicAiCloakPerturbation({
      pixels: flat, width: 16, height: 16, optInEnabled: true, seed: "flat-seed", maxDelta: 1, edgePriority: 1,
    });
    expect(flatCloak.ok).toBe(false);
    expect(flatCloak.status).toBe("no-op");
    expect(flatCloak.applied).toBe(false);
    expect(flatCloak.outputPixels).toEqual(flat);
    expect(flatCloak.honestCloakDisclosureKo).toContain("JPEG");

    // 알파=0 픽셀의 숨겨진 RGB 차이는 지각 해시에 영향을 주지 않음
    const transA = new Uint8ClampedArray(16 * 16 * 4);
    const transB = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < transA.length; i += 4) {
      transA[i] = 255; transA[i + 3] = 0;
      transB[i + 2] = 255; transB[i + 3] = 0;
    }
    expect(computePerceptualHashes({ pixels: transA, width: 16, height: 16 }).dHashHex64).toBe(
      computePerceptualHashes({ pixels: transB, width: 16, height: 16 }).dHashHex64,
    );
  });
});

describe("P1·P2. RTL Bidi · 말풍선 반전 차단 · 선형 루비 파서 · 연속 금칙 하드닝", () => {
  it("비-ASCII 라틴어(café)·줄 단위 Bidi 격리·말풍선 무조건 mirrorArtworkX=false·추이적 RTL 정렬을 보장한다", () => {
    const isolated = isolateArabicBidiText("مرحبا café و Ελλάδα\nالسطر 2 في Москва\u200e");
    const lines = isolated.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(`${UNICODE_LRI}café${UNICODE_PDI}`);
    expect(lines[0]).toContain(`${UNICODE_LRI}Ελλάδα${UNICODE_PDI}`);
    expect(lines[1].startsWith(UNICODE_RLI)).toBe(true);
    expect(lines[1]).toContain(`${UNICODE_LRI}Москва${UNICODE_PDI}`);
    expect(isolated).not.toContain("\u200e");

    const rtl = mirrorEpisodeForArabicRtl({
      pageId: "p-rtl-guard",
      pageWidth: 800,
      pageHeight: 1000,
      panels: [
        {
          panelId: "p1", readingOrder: 1, x: 20, y: 0, width: 200, height: 100,
          elements: [
            {
              elementId: "b1", label: "강제반전시도 말풍선", kind: "general", flipPolicy: "mirror-artwork",
              x: 10, y: 10, width: 80, height: 40, isDialogueBalloon: true, tailSide: "left", text: "مرحبا café",
            },
          ],
        },
        { panelId: "p2", readingOrder: 2, x: 260, y: 20, width: 200, height: 100, elements: [] },
        { panelId: "p3", readingOrder: 3, x: 500, y: 40, width: 200, height: 100, elements: [] },
      ],
    });
    const balloon = rtl.mirroredPanels.flatMap((p) => p.elements).find((e) => e.elementId === "b1");
    expect(balloon?.mirrorArtworkX).toBe(false);
    expect(balloon?.mirroredTailSide).toBe("right");
    expect(rtl.mirroredPanels.map((p) => p.rtlReadingOrder)).toEqual([1, 2, 3]);
  });

  it("선형 O(n) 루비 파서(과포착 방지·명시적 ｜·ReDoS 방어)와 연속 금칙(。」)·전각 縦中横을 정확히 처리한다", () => {
    expect(parseJapaneseRubyMarkup("私は漢字《かんじ》を読む")).toEqual([
      { type: "text", text: "私は" },
      { type: "ruby", base: "漢字", ruby: "かんじ" },
      { type: "text", text: "を読む" },
    ]);
    expect(parseJapaneseRubyMarkup("ここは｜東京タワー《とうきょうたわー》だ")).toEqual([
      { type: "text", text: "ここは" },
      { type: "ruby", base: "東京タワー", ruby: "とうきょうたわー" },
      { type: "text", text: "だ" },
    ]);

    // ReDoS 내성: 15,000자 미닫힘 입력이 수 ms 내 선형 종료
    const startMs = performance.now();
    const evil = `${"漢".repeat(15_000)}《未閉`;
    const parsedEvil = parseJapaneseRubyMarkup(evil);
    expect(parsedEvil.length).toBeGreaterThan(0);
    expect(performance.now() - startMs).toBeLessThan(150);

    // 연속 금칙(。」) 및 전각 ２４/！？ 縦中横 + 컬럼 초과 루비 분할
    const consecutive = typesetJapaneseTategaki(
      [{ type: "text", text: "あいうえお。」２４！？" }, { type: "ruby", base: "超長大漢字熟語", ruby: "ちょうちょうだいかんじじゅくご" }],
      { maxCharsPerColumn: 5, maxColumns: 6, autoTateChuYoko: true },
    );
    const gyoto = new Set(["。", "」", "っ", "、"]);
    for (const col of consecutive.columns) {
      expect(gyoto.has(col.glyphs[0]?.originalText ?? "")).toBe(false);
    }
    const all = consecutive.columns.flatMap((c) => c.glyphs);
    expect(all.some((g) => g.tateChuYoko && g.displayText === "２４")).toBe(true);
    expect(all.some((g) => g.tateChuYoko && g.displayText === "！？")).toBe(true);
    expect(consecutive.warningsKo.some((w) => w.includes("자동 분할"))).toBe(true);
  });
});

describe("P1·P2. 접근성 내레이션 · 단행본 제본선 검증 · Calm Atelier UI 하드닝", () => {
  it("중복 비-ASCII cutId 고유 NCName, 확장자 보존, 빈 에피소드 0점, 실측 타이밍, 단행본 NaN/내측여백+4mm를 검증한다", () => {
    const empty = compileAccessibleComicNarration({ episodeId: "empty", title: "빈 화", language: "invalid lang!", cuts: [] });
    expect(empty.wcagScore).toBe(0);
    expect(empty.complianceGrade).toBe("needs-remediation");
    expect(empty.language).toBe("ko");
    expect(empty.epub3SmilXml).not.toContain("<seq");

    const dupIds = compileAccessibleComicNarration({
      episodeId: "ep-id",
      title: "ID 테스트",
      language: "ko-KR",
      chapterFileName: "ch01.xhtml",
      audioFileName: "ep01.m4a",
      cuts: [
        { cutId: "컷1", declaredReadingOrder: 0, sceneDescription: "첫 번째 장면 설명입니다.", clipBeginMs: 0, clipEndMs: 2500 },
        { cutId: "컷2", declaredReadingOrder: 1, sceneDescription: "두 번째 장면 설명입니다.", clipBeginMs: 2500, clipEndMs: 5000 },
      ],
    });
    expect(dupIds.wcagScore).toBe(100);
    expect(dupIds.estimatedTimings).toBe(false);
    expect(dupIds.chapterFile).toBe("ch01.xhtml");
    expect(dupIds.audioFile).toBe("audio/ep01.m4a");
    expect(dupIds.cues[0].fragmentId).not.toBe(dupIds.cues[1].fragmentId);
    expect(dupIds.cues[0].fragmentId).toMatch(/^[A-Za-z_][A-Za-z0-9_-]*$/);
    expect(dupIds.epub3AriaHtmlSnippet).toContain("xml:lang=\"ko-KR\"");

    // 단행본: 단일 페이지 제본선 + 4mm 버퍼 침범 & NaN 말풍선 검출 + 1px 대칭 도련 검증
    const printAudit = reflowVerticalWebtoonToTankobon(
      [
        {
          cutId: "p-single",
          title: "단일 컷",
          heightRatio: 1,
          balloons: [
            { balloonId: "near-spine", textPreview: "제본선 밀착 대사", normX: 0.01, normY: 0.1, normWidth: 0.2, normHeight: 0.1 },
            { balloonId: "nan-box", textPreview: "비유한 좌표", normX: Number.NaN, normY: 0.1, normWidth: 0.2, normHeight: 0.1 },
          ],
        },
      ],
      { trimPreset: "JIS-B5", bindingDirection: "ko-ltr", gutterInsideMm: 20, bleedMm: 3 },
    );
    expect(printAudit.trimMetrics.fullWidthWithBleedPx).toBe(
      printAudit.trimMetrics.trimWidthPx + 2 * printAudit.trimMetrics.bleedPx,
    );
    expect(printAudit.spineIntrusionWarnings.some((w) => w.balloonId === "near-spine")).toBe(true);
    expect(printAudit.spineIntrusionWarnings.some((w) => w.balloonId === "nan-box" && w.severity === "error")).toBe(true);
  });

  it("UI 잘못된 initialTab 폴백, 숫자 입력 지우기/블러 클램핑, 강제색상·라이브리전·정적 라벨 및 하드코딩 키 부재를 검증한다", () => {
    render(<TransmediaProtectionGlobalPrintPanel initialTab={"invalid-tab" as unknown as "transmedia"} />);

    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    expect(tabs[0].getAttribute("tabindex")).toBe("0");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[0].className).toContain("forced-colors:border-[Highlight]");
    expect(tabs[0].className).toContain("motion-safe:enabled:active:scale-[0.98]");

    // 숫자 입력 지우기 허용 및 blur 시 [min, max] 클램핑
    const bpmInput = screen.getByTestId("input-bpm") as HTMLInputElement;
    fireEvent.change(bpmInput, { target: { value: "" } });
    expect(bpmInput.value).toBe("");
    fireEvent.change(bpmInput, { target: { value: "999" } });
    fireEvent.blur(bpmInput);
    expect(bpmInput.value).toBe("220");

    // 스크롤 코드 영역 키보드 포커스 가능 및 role="region" 확인
    const preview = screen.getByTestId("transmedia-output-preview");
    expect(preview.getAttribute("tabindex")).toBe("0");
    expect(preview.getAttribute("role")).toBe("region");

    // 정적 aria-pressed 라벨 및 변조 시 role="alert" 전환 확인
    fireEvent.click(tabs[1]);
    const tamperBtn = screen.getByTestId("toggle-tamper-sim");
    const labelBefore = tamperBtn.textContent?.replace("✓", "").trim();
    fireEvent.click(tamperBtn);
    const labelAfter = tamperBtn.textContent?.replace("✓", "").trim();
    expect(labelAfter).toBe(labelBefore);
    expect(screen.getByTestId("c2pa-verify-card").getAttribute("role")).toBe("alert");

    // 클라이언트 패널 소스에 하드코딩된 서명 키 문자열이 없어야 함
    const panelSource = fs.readFileSync(
      path.resolve(process.cwd(), "apps/web/src/domains/creator/studio-transmedia-c2pa-rtl-a11y-print/TransmediaProtectionGlobalPrintPanel.tsx"),
      "utf-8",
    );
    expect(panelSource).not.toContain("DEMO_LOCAL_ATTESTATION_KEY");
  });
});

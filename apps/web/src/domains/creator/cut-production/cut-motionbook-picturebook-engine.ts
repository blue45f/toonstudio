import type { MultiBranchScenarioOption } from "./cut-novel-episode-and-branch-engine";
import type { StoryboardCutSpec, StoryboardShotType } from "./cut-script-consistency-workbench-engine";

export const MOTIONBOOK_PRESET_IDS = [
  "picturebook-4x3",
  "motionbook-16x9",
  "interactive-branchbook",
] as const;

export type MotionBookPresetId = (typeof MOTIONBOOK_PRESET_IDS)[number];

export interface MotionBookPresetSpec {
  readonly id: MotionBookPresetId;
  readonly labelKo: string;
  readonly aspectRatio: string;
  readonly descriptionKo: string;
  readonly defaultMotion: MotionBookCameraMotion;
}

export type MotionBookCameraMotion = "pan-right" | "zoom-in" | "tilt-up" | "ken-burns" | "static";

export const MOTIONBOOK_CAMERA_LABELS: Readonly<Record<MotionBookCameraMotion, string>> = Object.freeze({
  "pan-right": "좌→우 패닝",
  "zoom-in": "천천히 줌인",
  "tilt-up": "아래→위 틸트",
  "ken-burns": "부드러운 시선 이동",
  static: "정지 감상",
});

export const MOTIONBOOK_PRESET_SPECS: Readonly<Record<MotionBookPresetId, MotionBookPresetSpec>> = Object.freeze({
  "picturebook-4x3": {
    id: "picturebook-4x3",
    labelKo: "그림책 4:3",
    aspectRatio: "4:3",
    descriptionKo: "넓은 그림과 짧은 내레이션을 한 장씩 넘기는 그림책 레이아웃",
    defaultMotion: "static",
  },
  "motionbook-16x9": {
    id: "motionbook-16x9",
    labelKo: "모션북 그래픽 노블 16:9",
    aspectRatio: "16:9",
    descriptionKo: "컷별 카메라 모션과 장면 전환을 넣은 와이드 모션북 구성",
    defaultMotion: "ken-burns",
  },
  "interactive-branchbook": {
    id: "interactive-branchbook",
    labelKo: "인터랙티브 분기 그림책",
    aspectRatio: "16:9",
    descriptionKo: "독자가 선택지를 눌러 결말 페이지를 바꾸는 참여형 북 뷰어",
    defaultMotion: "zoom-in",
  },
});

export interface MotionBookChoice {
  readonly id: string;
  readonly labelKo: string;
  readonly toneLabelKo: string;
  readonly targetPageId: string;
}

export interface MotionBookPage {
  readonly pageId: string;
  readonly pageNumber: number;
  readonly kind: "story" | "branch-hub" | "branch-ending";
  readonly titleKo: string;
  readonly shotType: StoryboardShotType;
  readonly cameraMotion: MotionBookCameraMotion;
  readonly narrationKo: string;
  readonly speaker: string;
  readonly dialogue: string;
  readonly previewDataUrl: string | null;
  readonly transitionKo: string;
  readonly choices: readonly MotionBookChoice[];
}

export interface MotionPictureBookPackage {
  readonly packageKind: "toonstudio-motionbook-picturebook";
  readonly presetId: MotionBookPresetId;
  readonly titleKo: string;
  readonly aspectRatio: string;
  readonly soundtrackCueKo: string;
  readonly totalPages: number;
  readonly branchCount: number;
  readonly estimatedPlaySec: number;
  readonly pages: readonly MotionBookPage[];
  readonly summaryKo: string;
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u;

/** 오프라인 HTML·미리보기에 삽입 가능한 안전 래스터 data URL만 통과시킨다. */
export function sanitizeDataImageUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed || !SAFE_DATA_IMAGE_RE.test(trimmed)) return null;
  return trimmed;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function serializeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function mapShotToCameraMotion(shotType: StoryboardShotType, fallback: MotionBookCameraMotion): MotionBookCameraMotion {
  if (fallback === "static") return "static";
  switch (shotType) {
    case "wide": return "pan-right";
    case "low-angle": return "tilt-up";
    case "closeup":
    case "extreme-closeup":
      return "zoom-in";
    default:
      return fallback;
  }
}

/** 컷 목록과 분기 시나리오 후보로 그림책·모션북·인터랙티브 분기북 패키지를 조립한다. */
export function buildMotionPictureBookPackage(input: {
  readonly presetId: MotionBookPresetId;
  readonly titleKo: string;
  readonly cuts: readonly StoryboardCutSpec[];
  readonly branches?: readonly MultiBranchScenarioOption[];
  readonly previewDataUrl?: string | null;
  readonly soundtrackCueKo?: string;
}): MotionPictureBookPackage {
  const preset = MOTIONBOOK_PRESET_SPECS[input.presetId];
  const titleKo = input.titleKo.trim() || "툰스튜디오 모션북";
  const soundtrackCueKo = (input.soundtrackCueKo ?? "").trim() || "잔잔한 피아노와 공간음 앰비언트";
  const safePreview = sanitizeDataImageUrl(input.previewDataUrl);
  const branches = input.branches ?? [];

  const sourceCuts: readonly StoryboardCutSpec[] = input.cuts.length > 0
    ? input.cuts
    : [{
        id: "cut-1",
        index: 1,
        shotType: "wide",
        actionSummaryKo: "첫 장면이 조용히 열리며 이야기가 시작됩니다.",
        speaker: "내레이터",
        dialogue: "어떤 선택을 하게 될까요?",
        emotionKo: "집중",
        locationKo: "첫 장면",
        propHints: [],
      }];

  const pages: MotionBookPage[] = [];
  const includeBranches = branches.length > 0 && input.presetId !== "picturebook-4x3";

  sourceCuts.forEach((cut, idx) => {
    const isLastStoryCut = idx === sourceCuts.length - 1;
    const isHub = includeBranches && isLastStoryCut;
    pages.push({
      pageId: isHub ? `page-hub-${idx + 1}` : `page-story-${idx + 1}`,
      pageNumber: pages.length + 1,
      kind: isHub ? "branch-hub" : "story",
      titleKo: cut.locationKo && cut.locationKo !== "미지정 배경" ? `${cut.index}컷 · ${cut.locationKo}` : `${cut.index}컷 장면`,
      shotType: cut.shotType,
      cameraMotion: mapShotToCameraMotion(cut.shotType, preset.defaultMotion),
      narrationKo: cut.actionSummaryKo,
      speaker: cut.speaker,
      dialogue: cut.dialogue,
      previewDataUrl: idx === 0 ? safePreview : null,
      transitionKo: isHub ? "선택지 분기 대기" : idx % 2 === 0 ? "부드러운 페이드" : "측면 슬라이드",
      choices: isHub
        ? branches.map((branch, bIdx) => ({
            id: `choice-${bIdx + 1}`,
            labelKo: branch.choiceLabelKo,
            toneLabelKo: branch.toneLabelKo,
            targetPageId: `page-branch-${bIdx + 1}`,
          }))
        : [],
    });
  });

  if (includeBranches) {
    branches.forEach((branch, bIdx) => {
      const lastBranchCut = branch.cuts[branch.cuts.length - 1];
      pages.push({
        pageId: `page-branch-${bIdx + 1}`,
        pageNumber: pages.length + 1,
        kind: "branch-ending",
        titleKo: `분기 ${bIdx + 1} · ${branch.toneLabelKo}`,
        shotType: lastBranchCut?.shotType ?? "closeup",
        cameraMotion: mapShotToCameraMotion(lastBranchCut?.shotType ?? "closeup", preset.defaultMotion),
        narrationKo: branch.summaryKo,
        speaker: lastBranchCut?.speaker ?? "",
        dialogue: lastBranchCut?.dialogue ?? "",
        previewDataUrl: null,
        transitionKo: "엔딩 디졸브",
        choices: [],
      });
    });
  }

  const branchCount = includeBranches ? branches.length : 0;
  const estimatedPlaySec = pages.length * (input.presetId === "picturebook-4x3" ? 6 : 8);
  return {
    packageKind: "toonstudio-motionbook-picturebook",
    presetId: input.presetId,
    titleKo,
    aspectRatio: preset.aspectRatio,
    soundtrackCueKo,
    totalPages: pages.length,
    branchCount,
    estimatedPlaySec,
    pages,
    summaryKo: `${preset.labelKo} · 총 ${pages.length}페이지 · 분기 ${branchCount}갈래 · 예상 감상 ${estimatedPlaySec}초`,
  };
}

/** 외부 CDN·네트워크 호출 없는 오프라인 단일 HTML 인터랙티브 뷰어를 생성한다. */
export function renderStandaloneMotionBookHtml(pkg: MotionPictureBookPackage): string {
  const safePkg: MotionPictureBookPackage = {
    ...pkg,
    pages: pkg.pages.map((page) => ({
      ...page,
      previewDataUrl: sanitizeDataImageUrl(page.previewDataUrl),
    })),
  };
  const safeTitle = escapeHtml(safePkg.titleKo);
  const safeSoundtrack = escapeHtml(safePkg.soundtrackCueKo);
  const serialized = serializeJsonForScriptTag(safePkg);
  const ratioCss = safePkg.aspectRatio === "4:3" ? "4 / 3" : "16 / 9";

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle}</title>
<style>
  :root { color-scheme: light; --bg: #FAF8F3; --card: #FFFFFF; --line: rgba(34, 62, 48, 0.14); --fg: #1C2621; --fg2: #4A5A52; --accent: #1F4435; --on-accent: #FFFFFF; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; background: var(--bg); color: var(--fg); line-height: 1.55; word-break: keep-all; }
  .shell { max-width: 820px; margin: 0 auto; padding: 20px 16px 40px; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px; border-bottom: 1px solid var(--line); padding-bottom: 12px; margin-bottom: 16px; }
  h1 { font-size: 20px; margin: 0; }
  .meta { font-size: 13px; color: var(--fg2); font-variant-numeric: tabular-nums; }
  .stage { background: var(--card); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; }
  .frame { aspect-ratio: ${ratioCss}; background: #F3F0E8; display: flex; align-items: center; justify-content: center; overflow: hidden; position: relative; padding: 16px; }
  .frame img { width: 100%; height: 100%; object-fit: contain; }
  .scene-card { max-width: 560px; text-align: center; color: var(--fg); font-size: 15px; }
  .scene-badge { display: inline-block; padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; color: var(--fg2); background: var(--card); margin-bottom: 10px; }
  @keyframes kbZoomIn { from { transform: scale(1); } to { transform: scale(1.06); } }
  @keyframes kbPanRight { from { transform: translateX(-2%) scale(1.04); } to { transform: translateX(2%) scale(1.04); } }
  @keyframes kbTiltUp { from { transform: translateY(2%) scale(1.04); } to { transform: translateY(-2%) scale(1.04); } }
  .motion-zoom-in img { animation: kbZoomIn 3.2s ease-out both; }
  .motion-ken-burns img { animation: kbZoomIn 4.2s ease-in-out both; }
  .motion-pan-right img { animation: kbPanRight 4.2s ease-in-out both; }
  .motion-tilt-up img { animation: kbTiltUp 4.2s ease-in-out both; }
  .body { padding: 16px; border-top: 1px solid var(--line); display: grid; gap: 10px; }
  .dialogue { padding: 10px 12px; border-radius: 10px; background: #F3F0E8; font-size: 15px; }
  .choices { display: grid; gap: 8px; margin-top: 4px; }
  button { min-height: 44px; min-width: 44px; padding: 10px 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--card); color: var(--fg); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; transition: background-color 150ms, border-color 150ms, transform 150ms; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .nav { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-top: 14px; }
  .cue { font-size: 12px; color: var(--fg2); margin-top: 12px; }
  @media (prefers-reduced-motion: reduce) {
    .motion-zoom-in img, .motion-ken-burns img, .motion-pan-right img, .motion-tilt-up img { animation: none; transform: none; }
    button { transition: none; }
  }
</style>
</head>
<body>
<main class="shell">
  <header>
    <h1>${safeTitle}</h1>
    <div id="progress" class="meta" aria-live="polite"></div>
  </header>
  <section class="stage" aria-label="모션북 장면">
    <div id="frame" class="frame"></div>
    <div class="body">
      <div id="pageTitle" class="meta" tabindex="-1"></div>
      <div id="narration"></div>
      <div id="dialogue" class="dialogue" hidden></div>
      <div id="choices" class="choices" aria-label="분기 선택지"></div>
    </div>
  </section>
  <nav class="nav" aria-label="페이지 이동">
    <button id="prevBtn" type="button">이전 페이지</button>
    <button id="restartBtn" type="button">처음으로</button>
    <button id="nextBtn" type="button" class="primary">다음 페이지</button>
  </nav>
  <p class="cue">사운드트랙 큐: ${safeSoundtrack}</p>
</main>
<script id="book-data" type="application/json">${serialized}</script>
<script>
(function () {
  var pkg = JSON.parse(document.getElementById("book-data").textContent || "{}");
  var pages = Array.isArray(pkg.pages) ? pkg.pages : [];
  var motionLabels = { "pan-right": "좌→우 패닝", "zoom-in": "천천히 줌인", "tilt-up": "아래→위 틸트", "ken-burns": "부드러운 시선 이동", "static": "정지 감상" };
  var index = 0;

  var hubIndex = pages.findIndex(function (p) { return p.kind === "branch-hub"; });

  function render(focusTitle) {
    var page = pages[index];
    if (!page) return;
    var motionLabel = Object.prototype.hasOwnProperty.call(motionLabels, page.cameraMotion) ? motionLabels[page.cameraMotion] : "정지 감상";
    document.getElementById("progress").textContent = (index + 1) + " / " + pages.length + " · " + motionLabel;
    var pageTitleEl = document.getElementById("pageTitle");
    pageTitleEl.textContent = page.titleKo + " · " + page.transitionKo;
    document.getElementById("narration").textContent = page.narrationKo || "";

    var frame = document.getElementById("frame");
    frame.className = "frame motion-" + (page.cameraMotion || "static");
    frame.textContent = "";
    if (page.previewDataUrl && /^data:image\\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(page.previewDataUrl)) {
      var img = document.createElement("img");
      img.src = page.previewDataUrl;
      img.alt = page.titleKo || "장면 이미지";
      frame.appendChild(img);
    } else {
      var card = document.createElement("div");
      card.className = "scene-card";
      var badge = document.createElement("div");
      badge.className = "scene-badge";
      badge.textContent = page.kind === "branch-hub" ? "독자 분기 선택" : page.kind === "branch-ending" ? "분기 결말" : "장면 콘티";
      var text = document.createElement("div");
      text.textContent = page.narrationKo || page.titleKo || "";
      card.appendChild(badge);
      card.appendChild(text);
      frame.appendChild(card);
    }

    var dialogueEl = document.getElementById("dialogue");
    if (page.dialogue) {
      dialogueEl.hidden = false;
      dialogueEl.textContent = (page.speaker ? page.speaker + ": " : "") + "\\u201C" + page.dialogue + "\\u201D";
    } else {
      dialogueEl.hidden = true;
      dialogueEl.textContent = "";
    }

    var choicesEl = document.getElementById("choices");
    choicesEl.textContent = "";
    (page.choices || []).forEach(function (choice) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "primary";
      btn.textContent = "[" + choice.toneLabelKo + "] " + choice.labelKo;
      btn.addEventListener("click", function () {
        var target = pages.findIndex(function (p) { return p.pageId === choice.targetPageId; });
        if (target >= 0) { index = target; render(true); }
      });
      choicesEl.appendChild(btn);
    });
    if (page.kind === "branch-ending" && hubIndex >= 0) {
      var backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.textContent = "분기로 돌아가기";
      backBtn.addEventListener("click", function () { index = hubIndex; render(true); });
      choicesEl.appendChild(backBtn);
    }

    document.getElementById("prevBtn").disabled = index <= 0;
    document.getElementById("nextBtn").disabled = index >= pages.length - 1 || page.kind !== "story";
    if (focusTitle && pageTitleEl && typeof pageTitleEl.focus === "function") { pageTitleEl.focus(); }
  }

  function movePrevious() {
    if (pages[index] && pages[index].kind === "branch-ending" && hubIndex >= 0) {
      index = hubIndex; render(true);
    } else if (index > 0) { index -= 1; render(false); }
  }
  function moveNext() {
    if (index < pages.length - 1 && pages[index] && pages[index].kind === "story") {
      index += 1; render(false);
    }
  }
  document.getElementById("prevBtn").addEventListener("click", movePrevious);
  document.getElementById("nextBtn").addEventListener("click", moveNext);
  document.getElementById("restartBtn").addEventListener("click", function () { index = 0; render(true); });
  document.addEventListener("keydown", function (event) {
    if (event.key === "ArrowLeft") movePrevious();
    if (event.key === "ArrowRight") moveNext();
  });
  render(false);
})();
</script>
</body>
</html>`;
}

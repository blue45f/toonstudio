/**
 * 외부 네트워크·로그인 없이 단일 파일로 즉시 열람·공유 가능한
 * 스튜디오 오프라인 피칭 덱 & 375px 모바일 세로 웹툰 리더 HTML5(`.html`) 내보내기 엔진.
 *
 * - 모든 사용자 텍스트·대사·프롬프트는 엄격한 HTML 엔티티 이스케이프(`escapeHtml`)를 거쳐 XSS를 원천 차단한다.
 * - 순수 CSS 라디오 탭(스크립트 0줄)으로 [375px 모바일 웹툰 스크롤 뷰]와 [감독용 컷 디렉션 시트]를 전환한다.
 */
import { PLOTR_FORMAT_META, type PlotrDocumentState } from "./story-beat-types";
import { renderLocalContiCutImage } from "./story-local-conti-rasterizer";

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeImageDataUrl(url: string | undefined): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (
    trimmed.startsWith("data:image/png;base64,") ||
    trimmed.startsWith("data:image/jpeg;base64,") ||
    trimmed.startsWith("data:image/webp;base64,")
  ) {
    return trimmed.replace(/[^A-Za-z0-9+/=:;,_-]/gu, "");
  }
  return "";
}

/**
 * 현재 `PlotrDocumentState`를 독립 실행형 HTML5 모바일 리더 + 감독용 피칭 보드 문자열로 직렬화한다.
 */
export function buildStandaloneStoryPitchReaderHtml(doc: PlotrDocumentState): string {
  const title = escapeHtml(doc.title.trim() || "스토리 콘티 피칭 보드");
  const formatMeta = PLOTR_FORMAT_META[doc.format];
  const genre = escapeHtml(doc.helper.genre || "웹툰");
  const logline = escapeHtml(
    doc.helper.logline.trim() || "등록된 한 줄 로그라인이 아직 없어요.",
  );

  const cutFrames = doc.cuts.map((cut, idx) => {
    const existingUrl = sanitizeImageDataUrl(
      cut.generatedImage?.dataUrl ?? cut.contiSketchDataUrl,
    );
    const resolvedUrl =
      existingUrl || sanitizeImageDataUrl(renderLocalContiCutImage(doc, cut).dataUrl);
    return {
      cut,
      cutNumber: idx + 1,
      imageUrl: resolvedUrl,
    };
  });

  const characterBadgesHtml = doc.assets
    .filter((a) => a.category === "character")
    .map((ch) => {
      const safeName = escapeHtml(ch.name);
      const safeNote = escapeHtml(ch.visualNote || ch.costumeOrMaterial || "주요 등장인물");
      const safeSwatch = /^oklch\([0-9.\s%/A-Za-z-]+\)$/u.test(ch.swatchOklch.trim())
        ? ch.swatchOklch.trim()
        : "oklch(0.62 0.16 255)";
      return `<li class="cast-chip"><span class="swatch" style="background:${safeSwatch}"></span><div><strong>${safeName}</strong><p>${safeNote}</p></div></li>`;
    })
    .join("");

  const mobileStripPanelsHtml = cutFrames
    .map(({ cut, cutNumber, imageUrl }) => {
      const bubblesHtml = cut.dialogues
        .map((dlg) => {
          const text = escapeHtml(dlg.text);
          const speaker = escapeHtml(dlg.speaker);
          return dlg.kind === "narration"
            ? `<div class="bubble narration">${text}</div>`
            : `<div class="bubble speech"><strong>${speaker || "인물"}</strong><span>${text}</span></div>`;
        })
        .join("");
      const sfxHtml = cut.sfxText.trim()
        ? `<div class="sfx-tag">${escapeHtml(cut.sfxText)}</div>`
        : "";
      const imgHtml = imageUrl
        ? `<img src="${imageUrl}" alt="${cutNumber}컷 콘티 이미지" loading="lazy" />`
        : "";

      return `<article class="strip-panel" data-cut="${cutNumber}">
        <div class="panel-art">${imgHtml}${sfxHtml}</div>
        ${bubblesHtml ? `<div class="bubble-stack">${bubblesHtml}</div>` : ""}
      </article>`;
    })
    .join("\n");

  const directorRowsHtml = cutFrames
    .map(({ cut, cutNumber, imageUrl }) => {
      const dlgSummary =
        cut.dialogues.length > 0
          ? cut.dialogues
              .map((d) =>
                d.kind === "narration"
                  ? `[나레이션] ${escapeHtml(d.text)}`
                  : `<strong>${escapeHtml(d.speaker || "화자")}:</strong> “${escapeHtml(d.text)}”`,
              )
              .join("<br />")
          : "<em>대사 없음</em>";
      return `<tr>
        <td class="num">#${cutNumber}</td>
        <td class="thumb">${imageUrl ? `<img src="${imageUrl}" alt="${cutNumber}컷" />` : ""}</td>
        <td>
          <strong>${escapeHtml(cut.sceneTitle)}</strong>
          <div class="meta">${escapeHtml(cut.cameraShot)} · ${escapeHtml(cut.locationName)} · 텐션 ${Math.round(cut.tensionScore)}점</div>
          <p>${escapeHtml(cut.actionSummary)}</p>
        </td>
        <td>${dlgSummary}</td>
      </tr>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} — ToonStudio 스토리 피칭 &amp; 모바일 리더</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: oklch(0.16 0.02 255);
      --panel: oklch(0.21 0.02 255);
      --card: oklch(0.25 0.02 255);
      --line: oklch(0.33 0.02 255);
      --fg: oklch(0.95 0.01 255);
      --fg-muted: oklch(0.74 0.02 255);
      --accent: oklch(0.66 0.17 255);
      --paper: oklch(0.98 0.005 260);
      --ink: oklch(0.18 0.02 255);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px 64px;
      font-family: "Pretendard", -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
      background: var(--bg);
      color: var(--fg);
      word-break: keep-all;
      line-height: 1.55;
    }
    .shell { max-width: 980px; margin: 0 auto; }
    header.hero {
      padding: 20px;
      border-radius: 16px;
      border: 1px solid var(--line);
      background: var(--panel);
      margin-bottom: 18px;
    }
    .badge-row { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; color: var(--fg-muted); }
    .badge { padding: 3px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); }
    h1 { margin: 10px 0 6px; font-size: 22px; }
    .logline { margin: 0; font-size: 13px; color: var(--fg-muted); }
    .cast-list {
      list-style: none; padding: 0; margin: 14px 0 0;
      display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
    }
    .cast-chip {
      display: flex; align-items: flex-start; gap: 10px;
      padding: 10px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); font-size: 12px;
    }
    .cast-chip p { margin: 2px 0 0; color: var(--fg-muted); font-size: 11px; }
    .swatch { width: 14px; height: 14px; border-radius: 999px; flex-shrink: 0; margin-top: 3px; }
    input[name="view-tab"] { display: none; }
    .tab-bar { display: flex; gap: 8px; margin-bottom: 16px; }
    .tab-label {
      min-height: 44px; display: inline-flex; align-items: center; padding: 0 16px;
      border-radius: 10px; border: 1px solid var(--line); background: var(--panel);
      font-size: 13px; font-weight: 600; cursor: pointer;
    }
    #tab-mobile:checked ~ .tab-bar label[for="tab-mobile"],
    #tab-sheet:checked ~ .tab-bar label[for="tab-sheet"] {
      background: var(--accent); color: var(--paper); border-color: var(--accent);
    }
    .view-mobile, .view-sheet { display: none; }
    #tab-mobile:checked ~ .view-mobile { display: block; }
    #tab-sheet:checked ~ .view-sheet { display: block; }
    .mobile-frame {
      width: min(100%, 375px); margin: 0 auto;
      background: var(--paper); color: var(--ink);
      border-radius: 20px; padding: 18px 12px; border: 3px solid var(--line);
    }
    .strip-panel { margin-bottom: 44px; }
    .panel-art { position: relative; border: 2px solid var(--ink); overflow: hidden; background: var(--card); }
    .panel-art img { display: block; width: 100%; height: auto; }
    .sfx-tag {
      position: absolute; top: 10px; right: 10px;
      background: var(--accent); color: var(--paper);
      padding: 3px 9px; border-radius: 8px; font-weight: 700; font-size: 12px;
    }
    .bubble-stack { display: flex; flex-direction: column; gap: 8px; margin-top: -14px; position: relative; padding: 0 10px; }
    .bubble {
      background: var(--paper); color: var(--ink); border: 2px solid var(--ink);
      padding: 9px 12px; font-size: 13px;
    }
    .bubble.speech { border-radius: 18px; }
    .bubble.speech strong { display: block; font-size: 11px; margin-bottom: 2px; }
    .bubble.narration { border-radius: 6px; font-style: italic; }
    table.director-table {
      width: 100%; border-collapse: collapse; background: var(--panel);
      border-radius: 14px; overflow: hidden; font-size: 13px;
    }
    .director-table th, .director-table td {
      border-bottom: 1px solid var(--line); padding: 12px; text-align: left; vertical-align: top;
    }
    .director-table .num { width: 52px; font-variant-numeric: tabular-nums; font-weight: 700; }
    .director-table .thumb { width: 132px; }
    .director-table .thumb img { width: 116px; border-radius: 8px; border: 1px solid var(--line); display: block; }
    .director-table .meta { font-size: 11px; color: var(--fg-muted); margin: 3px 0 6px; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <main class="shell">
    <header class="hero">
      <div class="badge-row">
        <span class="badge">${escapeHtml(formatMeta.labelKo)} (${escapeHtml(formatMeta.aspectRatioCode)})</span>
        <span class="badge">${genre}</span>
        <span class="badge">총 ${doc.cuts.length}컷 · 화풍 ${escapeHtml(doc.artStyle.labelKo)}</span>
      </div>
      <h1>${title}</h1>
      <p class="logline">${logline}</p>
      ${characterBadgesHtml ? `<ul class="cast-list">${characterBadgesHtml}</ul>` : ""}
    </header>

    <input type="radio" name="view-tab" id="tab-mobile" checked />
    <input type="radio" name="view-tab" id="tab-sheet" />
    <div class="tab-bar">
      <label class="tab-label" for="tab-mobile">375px 모바일 세로 스크롤 리더</label>
      <label class="tab-label" for="tab-sheet">감독용 컷 디렉션 시트</label>
    </div>

    <section class="view-mobile" aria-label="375px 모바일 웹툰 리더">
      <div class="mobile-frame">
        ${mobileStripPanelsHtml}
      </div>
    </section>

    <section class="view-sheet" aria-label="감독용 컷 디렉션 표">
      <table class="director-table">
        <thead>
          <tr><th>컷</th><th>미리보기</th><th>연출 · 지문</th><th>대사 · 내레이션</th></tr>
        </thead>
        <tbody>
          ${directorRowsHtml}
        </tbody>
      </table>
    </section>
  </main>
</body>
</html>`;
}

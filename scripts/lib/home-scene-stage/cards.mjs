// "어떻게 시작할까요" 카드 그림 3장 × 2비율(16:10, 4:5). 2차: 무대와 같은 종이·먹, 기운 원고 더미가 카드 밖으로 잘려 나간다.
import { ribbon, balloon, intersect, fmt as f, P } from "./geometry.mjs";
import { sceneDraw, sceneFinish, contiParts, STORY_LINES, toneDefs, guides } from "./scenes.mjs";
import { grainDataUri } from "./grain.mjs";

const C = {
  desk: "oklch(0.12 0.006 65)", paper: "oklch(0.955 0.012 85)", shade: "oklch(0.885 0.016 80)", ink: "oklch(0.17 0.01 60)",
  guide: "oklch(0.8 0.022 70)", accent: "oklch(0.72 0.185 42)", onAccent: "oklch(0.2 0.02 60)",
};

function style(cls, finale = false) {
  const c = `.${cls}`;
  return `<style>
${c}{--ink:${C.ink};--paper:${C.paper};--accent:var(--color-accent,${C.accent});--on-accent:var(--color-on-accent,${C.onAccent})}
${c} .desk{fill:${C.desk}}
${c} .paper,${c} .balloon-fill{fill:var(--paper)}
${c} .paper-under{fill:${C.shade}} ${c} .paper-under2{fill:color-mix(in oklch,${C.shade} 82%,${C.ink})} ${c} .paper-cast{fill:oklch(0.08 0.006 60/.62)}
${c} .grain,${c} .ink,${c} .dot,${c} .phone{fill:var(--ink)}
${c} .g-trim,${c} .g-frame,${c} .g-tick,${c} .g-mark{fill:none;stroke:${C.guide};stroke-width:1.4} ${c} .g-frame{stroke-width:2}
${c} .knock{fill:var(--paper);stroke:var(--paper);stroke-linejoin:round}
${c} .rule{fill:none;stroke:var(--ink);stroke-width:7;stroke-linejoin:miter}
${c} .rule-thin{fill:none;stroke:var(--ink);stroke-width:5.5}
${c} .slot{fill:none;stroke:var(--paper);stroke-width:4;stroke-linecap:round}
${c} .comp,${c} .comp-soft,${c} .comp-faint,${c} .comp-bold{fill:none;stroke:var(--ink);stroke-width:3.4;stroke-linecap:round;stroke-linejoin:round}
${c} .comp-soft{stroke:color-mix(in oklch,var(--ink) 50%,var(--paper));stroke-width:2.6}
${c} .comp-faint{stroke:color-mix(in oklch,var(--ink) 25%,var(--paper));stroke-width:2}
${c} .comp-bold{stroke-width:5.5}
${c} .nib,${c} .caret{fill:var(--accent)}
${c} .t-script{font:700 44px var(--font-serif,"Nanum Myeongjo",serif);fill:var(--ink)}
${c} .t-num{font:800 30px var(--font-sans,"Pretendard Variable",sans-serif);fill:var(--ink)}
${c} .t-say{font:800 92px var(--font-sans,"Pretendard Variable",sans-serif);fill:var(--ink);letter-spacing:-.02em}
${c} .t-memo{font:700 34px var(--font-sans,"Pretendard Variable",sans-serif);fill:var(--ink);letter-spacing:-.01em}
${c} .t-chip{font:800 26px var(--font-sans,"Pretendard Variable",sans-serif)}
${c} .chip-me{fill:var(--accent)} ${c} .chip-me-t{fill:var(--on-accent)}
${c} .chip-you{fill:var(--ink)} ${c} .chip-you-t{fill:var(--paper)}
${c} .cursor-me{fill:var(--accent);stroke:var(--ink);stroke-width:3;stroke-linejoin:round}
${c} .cursor-you{fill:var(--paper);stroke:var(--ink);stroke-width:4;stroke-linejoin:round}
${c} .select{fill:none;stroke:var(--ink);stroke-width:3;stroke-dasharray:12 9}
${c} .memo{fill:var(--paper);stroke:var(--ink);stroke-width:4}${finale ? `
${c} .panel-rule{fill:none;stroke:var(--ink);stroke-width:5}
${c} .comp-ink{fill:none;stroke:var(--ink);stroke-width:3.4;stroke-linecap:round}
${c} .comp-ink-soft{fill:none;stroke:color-mix(in oklch,var(--ink) 50%,var(--paper));stroke-width:2.6;stroke-linecap:round}
${c} .wipe{fill:white}` : ""}
</style>`;
}

/**
 * 카드 한 장: 책상 위에 −5° 기운 원고 더미. place는 종이 좌표(1000단위) → 카드 좌표 변환.
 * over는 원고 더미 위에 카드 좌표로 얹는 그림(마무리 밴드의 휴대폰), finale은 그 그림이 쓰는 클래스.
 */
function wrap(cls, W, H, place, content, { extraDefs = "", over = "", finale = false } = {}) {
  const grain = grainDataUri();
  const defs = `<pattern id="${cls}-gp" width="64" height="64" patternUnits="userSpaceOnUse"><image href="${grain}" width="64" height="64"/></pattern>`
    + `<mask id="${cls}-gm" maskUnits="userSpaceOnUse" x="-100" y="-100" width="2600" height="2600"><rect x="-100" y="-100" width="2600" height="2600" fill="url(#${cls}-gp)"/></mask>${toneDefs()}${extraDefs}`;
  const stack = `<rect class="paper-under2" x="-30" y="40" width="2400" height="2400" transform="rotate(-5)"/><rect class="paper-under" x="-6" y="-30" width="2400" height="2400" transform="rotate(3.2)"/><rect class="paper-cast" x="16" y="22" width="2400" height="2400"/>`
    + `<rect class="paper" width="2400" height="2400"/><rect class="grain" width="2400" height="2400" mask="url(#${cls}-gm)"/>${guides()}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-hidden="true">${style(cls, finale)}<defs>${defs}</defs><rect class="desk" width="${W}" height="${H}"/><g transform="translate(${place.x} ${place.y}) rotate(-5) scale(${place.s})">${stack}${content}</g>${over}</svg>`;
}

/* 1. 바로 그리기: 1장면 끝 그림(콘티 한 장)의 축약 + 획 끝에 남은 주황 펜촉. */
function cardStart(W, H) {
  const tall = H > W;
  const cls = `card-start-${tall ? "4x5" : "16x10"}`;
  const d = sceneDraw({ still: true, key: `${cls}-s` });
  const content = `<defs>${d.defs}</defs>${d.body}<circle class="nib" cx="1020" cy="66" r="13"/>`;
  const place = tall ? { x: 40, y: 92, s: 0.62 } : { x: 40, y: 60, s: 0.72 };
  return { name: `start-${tall ? "4x5" : "16x10"}`, svg: wrap(cls, W, H, place, content) };
}

/* 2. 이야기부터: 글 세 줄 → 콘티 세 칸(톤·먹칠이 들어간 확정 칸). 글자 크게. */
function cardStory(W, H) {
  const tall = H > W;
  const cls = `card-story-${tall ? "4x5" : "16x10"}`;
  const lines = tall ? { x: 70, ys: [130, 200, 270] } : { x: 70, ys: [150, 222, 294] };
  const boxes = tall ? { x: 70, w: 600, h: 200, ys: [360, 590, 820] } : { x: 610, w: 380, h: 230, ys: [74, 334, 594] };
  const p = contiParts(boxes);
  const [b1, b2] = boxes.ys;
  let c = "";
  STORY_LINES.forEach((ln, i) => {
    c += `<text class="t-script" x="${lines.x}" y="${lines.ys[i]}" textLength="${Math.round(ln.w * 44 / 52)}" lengthAdjust="spacingAndGlyphs">${ln.text}</text>`;
  });
  c += `<rect class="caret" x="${lines.x + Math.round(STORY_LINES[2].w * 44 / 52) + 8}" y="${lines.ys[2] - 40}" width="6" height="52"/>`;
  c += tall
    ? `<path class="ink" d="${ribbon("M400 296 C406 316 400 330 402 344", { w: 9, tin: 0.1, tout: 0.4 })}"/><path class="comp-bold" d="M384 330L402 350L420 330"/>`
    : `<path class="ink" d="${ribbon("M440 370 C480 392 530 398 572 392", { w: 10, tin: 0.1, tout: 0.4 })}"/><path class="comp-bold" d="M552 372L576 392L554 412"/>`;
  const band = (p.hy - b1) / 5;
  c += `<clipPath id="${cls}-b1"><rect x="${boxes.x}" y="${b1}" width="${boxes.w}" height="${boxes.h}"/></clipPath><g clip-path="url(#${cls}-b1)">${[0, 1, 2, 3, 4].map((i) => `<rect x="${boxes.x}" y="${f(b1 + band * i)}" width="${boxes.w}" height="${f(band + 0.6)}" fill="url(#tone-${i})"/>`).join("")}</g>`;
  boxes.ys.forEach((y, i) => { c += `<rect class="rule-thin" x="${boxes.x}" y="${y}" width="${boxes.w}" height="${boxes.h}"/><text class="t-num" x="${boxes.x + 14}" y="${y + 36}">${i + 1}</text>`; });
  c += `<path class="comp" d="${p.horizon}${p.rain}"/><path class="comp-soft" d="${p.persp}"/><path class="comp-faint" d="${p.thirds}"/><path class="ink" d="${p.subj}"/><path class="slot" d="${p.slot}"/><path class="comp-bold" d="${p.arrow}${p.zoom}"/><path class="comp" d="${p.focus}"/>`;
  void b2;
  const place = tall ? { x: 40, y: 100, s: 0.66 } : { x: 34, y: 66, s: 0.64 };
  return { name: `story-${tall ? "4x5" : "16x10"}`, svg: wrap(cls, W, H, place, c) };
}

/* 3. 함께 완성하기: 한 원고 위에 색이 다른 커서 둘(나=주황, 지우=먹)과 메모. */
function cardTogether(W, H) {
  const tall = H > W;
  const cls = `card-together-${tall ? "4x5" : "16x10"}`;
  const F = { x0: 60, y0: 60, x1: 940, y1: 940 };
  const cutL = [F.x0, 430], cutR = [F.x1, 500];
  const d1 = [cutR[0] - cutL[0], cutR[1] - cutL[1]];
  const y1 = (x) => cutL[1] + (d1[1] / d1[0]) * (x - cutL[0]);
  const C2 = [520, y1(520)], d2 = [-40, F.y1 - y1(520)];
  const g = 12;
  const poly = (pts) => `M${pts.map(P).join("L")}Z`;
  const top = poly([[F.x0, F.y0], [F.x1, F.y0], [F.x1, y1(F.x1) - g], [F.x0, y1(F.x0) - g]]);
  const B = intersect([F.x0, y1(F.x0) + g], d1, [C2[0] - g, C2[1]], d2);
  const Cc = intersect([C2[0] - g, C2[1]], d2, [0, F.y1], [1, 0]);
  const bl = poly([[F.x0, y1(F.x0) + g], B, Cc, [F.x0, F.y1]]);
  const B2 = intersect([F.x0, y1(F.x0) + g], d1, [C2[0] + g, C2[1]], d2);
  const G = intersect([C2[0] + g, C2[1]], d2, [0, F.y1], [1, 0]);
  const br = poly([B2, [F.x1, y1(F.x1) + g], [F.x1, F.y1], G]);
  let c = `<clipPath id="${cls}-br"><path d="${br}"/></clipPath><clipPath id="${cls}-bl"><path d="${bl}"/></clipPath><clipPath id="${cls}-top"><path d="${top}"/></clipPath>`;
  // 위 칸: 그라데이션 톤 + 말풍선, 동료가 말풍선을 고르고 있다
  c += `<g clip-path="url(#${cls}-top)">${[0, 1, 2, 3, 4].map((i) => `<rect x="60" y="${60 + i * 76}" width="880" height="77" fill="url(#tone-${i})"/>`).join("")}</g>`;
  // 왼쪽 아래: 먹칠 모서리 + 내 커서
  c += `<g clip-path="url(#${cls}-bl)"><path class="ink" d="M40 440L540 470L520 600C400 620 260 680 170 760C120 810 90 870 40 920Z"/></g>`;
  // 오른쪽 아래: 톤을 반쯤 깔다 만 칸(메모가 가리키는 곳)
  c += `<g clip-path="url(#${cls}-br)"><rect x="520" y="480" width="230" height="500" fill="url(#tone-flat)"/></g>`;
  c += `<path class="rule" d="${top}"/><path class="rule" d="${bl}"/><path class="rule" d="${br}"/>`;
  const b = balloon({ cx: 470, cy: 240, rx: 280, ry: 132, tip: [1010, 250], spread: 0.14, w: 9, heavy: 2.5, ph: 0.4, bend: 0.06 });
  c += `<path class="knock" d="${b.fill}" stroke-width="10"/><path class="balloon-fill" d="${b.fill}"/><path class="ink" fill-rule="evenodd" d="${b.outline}"/><text class="t-say" x="456" y="272" text-anchor="middle">여기야!</text>`;
  c += `<rect class="select" x="172" y="92" width="600" height="300"/>`;
  const cursor = (x, y, k, cl) => `<path class="${cl}" d="M${x} ${y}l0 ${52 * k}l${14 * k} ${-13 * k}l${9 * k} ${21 * k}l${9 * k} ${-4 * k}l${-9 * k} ${-20 * k}l${19 * k} ${-1 * k}Z"/>`;
  const chip = (x, y, text, kind, w) => `<rect class="chip-${kind}" x="${x}" y="${y}" width="${w}" height="44" rx="10"/><text class="t-chip chip-${kind}-t" x="${x + w / 2}" y="${y + 31}" text-anchor="middle">${text}</text>`;
  c += cursor(760, 380, 1, "cursor-you") + chip(786, 430, "지우", "you", 80);
  c += cursor(250, 690, 1, "cursor-me") + chip(276, 740, "나", "me", 52);
  c += `<g transform="rotate(5 740 720)"><rect x="608" y="650" width="300" height="160" fill="url(#tone-shadow)"/><rect class="memo" x="596" y="636" width="300" height="160"/><text class="t-memo" x="624" y="700">여기 톤 넣자</text><text class="t-memo" x="624" y="752" style="opacity:.6">— 지우</text></g>`;
  const place = tall ? { x: 40, y: 110, s: 0.6 } : { x: 40, y: 56, s: 0.66 };
  return { name: `together-${tall ? "4x5" : "16x10"}`, svg: wrap(cls, W, H, place, c) };
}

export function stripSceneMotionStyles(markup) {
  return markup.replace(/ style="([^"]*)"/g, (attribute, value) => {
    const declarations = value.split(";");
    if (declarations.at(-1) === "") declarations.pop();
    return declarations.length > 0 && declarations.every((declaration) => /^--[a-z]+:/u.test(declaration))
      ? ""
      : attribute;
  });
}

/**
 * 4. 마무리 밴드: 완성본 — 빈 원고 위에 놓인 휴대폰, 화면 속 세로 원고의 마지막 두 칸(비 오는 거리 · 먹칠 위 "…").
 * 시작 카드 셋의 "여기야!"·"좋아, 간다!"와 다른 컷이고 글자가 없어 영어 화면에서도 그대로 쓴다.
 * 무대 장면의 움직임 값(--d·--t 등)은 지우고 끝 상태(transform 값)만 남겨 정적 그림으로 만든다.
 * 휴대폰은 카드 가운데에 둔다(밴드가 가운데 기준으로 잘라 쓴다). 원고 더미가 나머지 면을 채운다.
 */
function cardFinale(W, H) {
  const tall = H > W;
  const cls = `card-finale-${tall ? "4x5" : "16x10"}`;
  const inner = stripSceneMotionStyles(sceneFinish({ scrollY: -850, from: 2 }).svg
    .replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")
    .replace(/<path class="burst[^>]*\/>/g, "")
    .replace(/style="[^"]*?--to:([^;"]+)[^"]*?transform:var\(--to\)"/g, 'style="transform:$1"'))
    .replace(/ class="a-[a-z]+"/g, "")
    .replace(/ class="([a-z-]+) a-[a-z]+"/g, ' class="$1"')
    .replace(/s4-/g, `${cls}-`);
  // 휴대폰 중심(장면 좌표 650)을 카드 가운데에, 4칸 아래 끝(장면 좌표 978)을 카드가 보여 주는 범위 안에 둔다.
  const phone = tall ? { s: 0.5, cx: W / 2, bottom: 470 } : { s: 0.48, cx: W / 2, bottom: 482 };
  const over = `<g transform="translate(${f(phone.cx - 650 * phone.s)} ${f(phone.bottom - 978 * phone.s)}) scale(${phone.s})">${inner}</g>`;
  const paper = tall ? { x: 40, y: 92, s: 0.62 } : { x: 20, y: 28, s: 0.72 };
  return { name: `finale-${tall ? "4x5" : "16x10"}`, svg: wrap(cls, W, H, paper, "", { over, finale: true }) };
}

export function cards() {
  return [cardStart(800, 500), cardStart(640, 800), cardStory(800, 500), cardStory(640, 800), cardTogether(800, 500), cardTogether(640, 800), cardFinale(800, 500), cardFinale(640, 800)];
}

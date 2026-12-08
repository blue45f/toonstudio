import { LockKeyhole, Shuffle, UnlockKeyhole } from "lucide-react";
import { useState } from "react";

import { SharePageButton } from "@/shared/components/share-page-button";
import { escapeXml, freshSeed, HARMONIES, paletteFor, PALETTE_PRESETS, svgDocument, type Harmony } from "../../lab/creative-core";
import { downloadFile } from "../../lab/creative-export";
import { CopyButton, DraftNotice, ExportDrawing, StudioBridge } from "../../lab/LabShared";
import { recordResult, usePlayDraft } from "../../lab/play-storage";

const validColor = (value: unknown): value is string => typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
type Draft = { colors: string[]; locks: boolean[]; harmony: Harmony; name: string };
const validDraft = (value: unknown): value is Draft => {
  if (!value || typeof value !== "object") return false;
  const v = value as Draft;
  return Array.isArray(v.colors) && v.colors.length === 5 && v.colors.every(validColor) && Array.isArray(v.locks) && v.locks.length === 5 && v.locks.every((l) => typeof l === "boolean") && Object.hasOwn(HARMONIES, v.harmony) && typeof v.name === "string" && v.name.length <= 80;
};
export default function PaletteLab() {
  const { value, setValue, saved } = usePlayDraft<Draft>("palette", () => ({ colors: [...PALETTE_PRESETS[0].colors], locks: [false, false, false, false, false], harmony: "analogous", name: PALETTE_PRESETS[0].name }), validDraft);
  const [message, setMessage] = useState("");
  const css = `/* ${value.name.replace(/[\r\n*/]/g, " ")} · ToonStudio */\n:root {\n${value.colors.map((color, i) => `  --toon-color-${i + 1}: ${color};`).join("\n")}\n}`;
  const svg = svgDocument(`<text x="40" y="57" fill="#322b28" font-family="sans-serif" font-size="28">${escapeXml(value.name)}</text>${value.colors.map((color, index) => `<rect x="${40 + index * 184}" y="90" width="176" height="330" rx="12" fill="${color}"/><text x="${48 + index * 184}" y="462" font-family="monospace" font-size="22" fill="#322b28">${color.toUpperCase()}</text>`).join("")}<text x="40" y="508" fill="#685d51" font-family="sans-serif" font-size="16">ToonStudio · Palette Lab</text>`, 1000, 540, value.name);
  return <div className="play-lab-content">
    <div className="play-exercise-heading"><div><h2>한 장면의 분위기, 다섯 가지 색.</h2><p>배색을 바꾸고 마음에 드는 색은 잠가 두세요. 완성한 팔레트는 작업 자료로 가져갈 수 있어요.</p></div>
      <button type="button" className="play-button primary" disabled={value.locks.every(Boolean)} onClick={() => { const generated = paletteFor(freshSeed(), value.harmony); setValue({ ...value, colors: value.colors.map((color, i) => value.locks[i] ? color : generated[i]), name: `${HARMONIES[value.harmony]} 창작 팔레트` }); setMessage("잠긴 색을 유지하며 새 배색을 만들었어요."); }}><Shuffle size={16} />새 배색 만들기</button>
    </div>
    <div className="play-actions" aria-label="배색 규칙">{(Object.entries(HARMONIES) as [Harmony, string][]).map(([id, label]) => <button type="button" className="play-chip" key={id} aria-pressed={value.harmony === id} onClick={() => setValue({ ...value, harmony: id })}>{label}</button>)}</div>
    <div className="my-2 flex items-center gap-3 rounded-xl border border-line/70 bg-panel/60 px-3 py-2">
      <svg viewBox="0 0 64 64" width="48" height="48" className="shrink-0 text-fg-2" aria-hidden="true">
        <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
        {(value.harmony === "complementary"
          ? [[32, 8], [32, 56]]
          : value.harmony === "triadic"
            ? [[32, 8], [53, 44], [11, 44]]
            : value.harmony === "mono"
              ? [[32, 8], [32, 20], [32, 32]]
              : [[20, 11], [32, 8], [44, 11]]
        ).map(([cx, cy], idx) => (
          <g key={idx}>
            <line x1="32" y1="32" x2={cx} y2={cy} stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
            <circle cx={cx} cy={cy} r="5" fill={value.colors[idx % value.colors.length]} stroke="currentColor" strokeWidth="1" />
          </g>
        ))}
      </svg>
      <p className="text-xs text-fg-2 [word-break:keep-all]">
        {HARMONIES[value.harmony]} · 색상환 기준 배색 각도 미리보기
      </p>
    </div>
    <div className="play-palette">{value.colors.map((color, index) => <div className="play-palette-color" key={index} style={{ background: color }}><div className="play-palette-controls">
      <button type="button" className="play-icon-button" aria-label={`${index + 1}번 색 ${value.locks[index] ? "잠금 해제" : "잠그기"}`} aria-pressed={value.locks[index]} onClick={() => setValue({ ...value, locks: value.locks.map((lock, i) => i === index ? !lock : lock) })}>{value.locks[index] ? <LockKeyhole size={16} /> : <UnlockKeyhole size={16} />}</button>
      <label><span className="sr-only">{index + 1}번 색 직접 선택</span><input type="color" value={color} onChange={(event) => setValue({ ...value, colors: value.colors.map((c, i) => i === index ? event.target.value : c) })} /><code>{color.toUpperCase()}</code></label>
    </div></div>)}</div>
    <label className="play-field"><span>팔레트 이름</span><input maxLength={80} value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} /></label>
    <section><h3 className="play-subheading">장면에서 시작하는 오리지널 배색</h3><div className="play-palette-presets">{PALETTE_PRESETS.map((preset) => <button type="button" key={preset.name} className="play-palette-preset" onClick={() => { setValue({ ...value, name: preset.name, colors: value.colors.map((color, i) => value.locks[i] ? color : preset.colors[i]) }); setMessage("잠긴 색은 유지하고 장면 배색을 적용했어요."); }}><span className="play-mini-palette" aria-hidden="true">{preset.colors.map((color) => <i key={color} style={{ background: color }} />)}</span>{preset.name}</button>)}</div></section>
    <div className="play-actions"><CopyButton text={css} label="CSS 변수 복사" /><button type="button" className="play-button" onClick={() => downloadFile(css, "toonstudio-palette.css", "text/css;charset=utf-8")}>CSS 파일 저장</button><button className="play-button" type="button" onClick={() => setMessage(recordResult({ id: `palette-${value.colors.join("").replaceAll("#", "")}`, game: "palette-lab", label: value.name || "나의 배색" }) ? "완성한 배색을 내 창작 기록에 남겼어요." : "기록 저장이 차단됐어요. 팔레트를 파일로 보관해 주세요.")}>배색 완성</button><SharePageButton path="/play?game=palette-lab" text="팔레트 랩 — 한 장면의 분위기, 다섯 가지 색" /></div>
    <ExportDrawing svg={svg} name="toonstudio-palette" width={1000} height={540} />
    <p className="play-feedback" role="status">{message}</p><DraftNotice saved={saved} /><StudioBridge />
  </div>;
}

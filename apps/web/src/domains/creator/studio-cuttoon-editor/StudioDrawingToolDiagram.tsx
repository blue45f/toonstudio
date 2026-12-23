import type { ReactNode } from "react";

/** 도구의 목적을 설명하는 도식이다. 현재 문서나 실행 완료 상태를 대신하지 않는다. */
export function StudioDrawingToolDiagram({ tool, compact = false }: {
  readonly tool: string;
  readonly compact?: boolean;
}) {
  const paper = "var(--studio-diagram-paper, var(--color-card))";
  const accent = "var(--studio-diagram-accent, var(--color-accent))";
  const soft = "var(--studio-diagram-soft, var(--color-accent-soft))";
  let drawing: ReactNode;
  if (["brush", "drawing", "all", "expanded"].includes(tool)) {
    drawing = <>
      <rect x="22" y="12" width="116" height="64" rx="8" fill={paper} />
      <path d="M37 31C52 16 65 43 80 29S108 20 121 28" strokeWidth="2.5" pathLength="1" className="studio-drawing-diagram-ink" />
      <path d="M37 50C54 33 68 65 85 49S109 40 121 47" stroke={accent} strokeWidth="7" pathLength="1" className="studio-drawing-diagram-ink" />
      <path d="m103 69 20-20 6 6-20 20-8 2z" fill={paper} />
    </>;
  } else if (tool === "fill") {
    drawing = <>
      <rect x="22" y="10" width="116" height="68" rx="8" fill={paper} />
      <path d="M35 61C28 42 43 24 60 28s29 13 27 27-17 14-29 13-20 1-23-7Z" fill={soft} stroke={accent} strokeWidth="2.5" className="studio-drawing-diagram-accent" />
      <path d="m106 20 19 19-15 15a5 5 0 0 1-7 0L91 42a5 5 0 0 1 0-7z" fill={paper} strokeWidth="2" />
      <path d="M90 40h34M106 20l-7-6" strokeWidth="2" />
      <path d="M125 49c4 6 6 9 6 12a6 6 0 0 1-12 0c0-3 2-6 6-12Z" fill={soft} stroke={accent} strokeWidth="2" />
    </>;
  } else if (tool === "cut") {
    drawing = <>
      <rect x="45" y="7" width="70" height="74" rx="5" fill={paper} />
      <path d="M53 15h54v24H53z" />
      <path d="M53 47h23v26H53zM84 47h23v26H84z" fill={soft} stroke={accent} strokeWidth="2" className="studio-drawing-diagram-accent" />
      <path d="M80 43v34" stroke={accent} strokeWidth="2" strokeDasharray="3 4" />
    </>;
  } else if (tool === "layers") {
    drawing = <>
      <path d="m25 53 55-25 55 25-55 25z" fill={paper} />
      <path d="m25 40 55-25 55 25-55 25z" fill={paper} />
      <path d="m25 27 55-20 55 20-55 25z" fill={soft} stroke={accent} className="studio-drawing-diagram-accent" />
      <path d="m58 27 16-6 26 5-16 7z" stroke={accent} strokeWidth="2" />
    </>;
  } else if (tool === "bubble") {
    drawing = <>
      <rect x="27" y="12" width="106" height="65" rx="5" fill={paper} />
      <path d="M45 22h66a10 10 0 0 1 10 10v17a10 10 0 0 1-10 10H72L56 69l3-10H45a10 10 0 0 1-10-10V32a10 10 0 0 1 10-10Z" fill={soft} stroke={accent} />
      <path d="M51 35h52M51 45h35" strokeWidth="3" pathLength="1" className="studio-drawing-diagram-ink" />
    </>;
  } else if (tool === "assets") {
    drawing = <>
      <rect x="18" y="15" width="55" height="58" rx="7" fill={paper} />
      <rect x="26" y="24" width="18" height="17" rx="3" fill={soft} stroke={accent} />
      <rect x="49" y="24" width="16" height="17" rx="3" />
      <rect x="26" y="47" width="39" height="17" rx="3" />
      <path d="M80 44h19m-7-7 7 7-7 7" stroke={accent} strokeWidth="2.5" />
      <rect x="105" y="22" width="35" height="47" rx="4" fill={paper} />
      <path d="m111 58 9-16 6 8 8-12v24h-23z" fill={soft} stroke={accent} className="studio-drawing-diagram-accent" />
    </>;
  } else if (["export", "output"].includes(tool)) {
    drawing = <>
      <rect x="31" y="11" width="61" height="62" rx="5" fill={paper} />
      <rect x="38" y="19" width="48" height="47" rx="3" fill={soft} />
      <path d="m43 56 13-18 8 9 11-14 7 9" stroke={accent} strokeWidth="2.5" />
      <path d="M111 25v31m-10-10 10 10 10-10M99 65h25" stroke={accent} strokeWidth="3" />
    </>;
  } else if (tool === "team") {
    drawing = <>
      <path d="M48 37h64M48 37l32 33 32-33" strokeDasharray="3 4" />
      <circle cx="48" cy="32" r="15" fill={paper} /><circle cx="112" cy="32" r="15" fill={paper} />
      <circle cx="80" cy="63" r="15" fill={soft} stroke={accent} />
      <path d="M41 35q7-14 14 0M105 35q7-14 14 0M73 66q7-14 14 0" />
    </>;
  } else if (["document", "pages", "preview", "history"].includes(tool)) {
    drawing = <>
      <rect x="33" y="10" width="81" height="63" rx="5" fill={paper} />
      <rect x="43" y="18" width="82" height="61" rx="5" fill={paper} />
      <path d="M51 27h32v19H51zM89 27h28v19H89zM51 52h66v18H51z" fill={soft} stroke={accent} />
      <path d="m56 42 7-8 7 7 5-4M56 64h32" strokeWidth="2" />
    </>;
  } else {
    drawing = <>
      <rect x="24" y="14" width="112" height="62" rx="7" fill={paper} />
      <path d="M24 28h112M49 28v48" />
      <path d="M61 42h60M61 58h60" />
      <circle cx="79" cy="42" r="6" fill={soft} stroke={accent} />
      <circle cx="104" cy="58" r="6" fill={soft} stroke={accent} />
    </>;
  }
  return <svg viewBox="0 0 160 88" aria-hidden="true" focusable="false"
    data-studio-tool-diagram={tool} data-preview-kind="schematic"
    className={`studio-drawing-tool-diagram${compact ? " studio-drawing-tool-diagram-compact" : ""}`}>
    <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{drawing}</g>
  </svg>;
}

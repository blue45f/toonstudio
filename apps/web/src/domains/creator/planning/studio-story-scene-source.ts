import { readStoryScriptLines } from "./story-beats/story-script-parser";

/** 번호가 있는 장면 제목과 영화 대본의 내·외부 헤딩만 일반 산문과 구분한다. */
const NUMBERED_HEADING = /^(?:S#\s*|#\s*|(?:씬|장면|SCENE)\s*#?\s*)(\d{1,4})(?=$|[\s.):：\-–—])\s*[.):：\-–—]?\s*(.*)$/iu;
const SCREEN_HEADING = /^(?:INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)\s+(.+)$/iu;

export function matchNamedStudioScene(line: string) {
  const heading = line.trim();
  if (!heading || heading.length > 240) return null;
  const numbered = NUMBERED_HEADING.exec(heading);
  if (numbered) return { heading, number: Number(numbered[1]), location: numbered[2]?.trim() || undefined };
  const screenplay = SCREEN_HEADING.exec(heading);
  return screenplay ? { heading, number: null, location: screenplay[1]?.trim() } : null;
}

export function readStudioStorySceneSources(body: string) {
  const source = body.replace(/\r\n?/gu, "\n");
  const headings: { heading: string; number: number | null; start: number; end: number }[] = [];
  const paragraphs: string[] = [];
  let paragraph: string[] = [];
  const finish = () => {
    if (paragraph.length) paragraphs.push(paragraph.join("\n").trim());
    paragraph = [];
  };
  // 화자와 닫는 따옴표 사이의 빈 줄, 번호, 장면 표기는 대사의 일부다.
  for (const { text, start } of readStoryScriptLines(source)) {
    const parsed = text.includes("\n") ? null : matchNamedStudioScene(text);
    if (parsed) {
      finish();
      const offset = start + text.indexOf(parsed.heading);
      headings.push({ heading: parsed.heading, number: parsed.number, start: offset, end: offset + parsed.heading.length });
    } else if (!headings.length) {
      if (text.trim()) paragraph.push(text);
      else finish();
    }
  }
  finish();
  return {
    headings,
    scenes: [
      ...paragraphs.map(text => ({ heading: null, text })),
      ...headings.map((scene, index) => ({ heading: scene.heading, text: source.slice(scene.end, headings[index + 1]?.start).trim() })),
    ],
  };
}

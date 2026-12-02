import { describe, expect, it } from "vitest";

import rea39Source from "../ai/StudioRea39ExtendedTabPanels.tsx?raw";
import brushSource from "../StudioProceduralArtisticBrushPanel.tsx?raw";
import onnxSource from "../StudioOnnxUpscalePanel.tsx?raw";
import workFxSource from "../WorkFxPanel.tsx?raw";

/**
 * 약어·영어 기술 용어 설명 계약 — 처음 나오는 곳에서 풀네임·한글 설명을
 * 툴팁(title/data-tooltip/<abbr>)으로 밝힌다. 해당 패널에 전용 렌더링
 * 테스트가 없어 소스 계약으로 고정한다.
 */
describe("약어·기술 용어 풀네임 설명", () => {
  it("OST 링크와 카드 제목에 오리지널 사운드트랙 설명을 단다", () => {
    expect(workFxSource).toContain('title="OST: 오리지널 사운드트랙(Original Soundtrack)');
    expect(rea39Source).toContain('data-tooltip="OST: 오리지널 사운드트랙(Original Soundtrack)');
  });

  it("WebGPU 언급에 <abbr>로 풀네임·한글 설명을 단다", () => {
    expect(onnxSource).toContain('<abbr title="WebGPU: 브라우저에서 그래픽카드(GPU)를 직접 쓰는 웹 표준 기술');
    expect(onnxSource).toContain(">WebGPU</abbr>");
  });

  it("WebGL2 상태 문구에 풀네임을 인라인으로 밝힌다", () => {
    // 상태 문구는 생성 버튼의 title 속성으로도 쓰여 <abbr>을 넣을 수 없어
    // 문장 안에 풀네임을 직접 밝힌다.
    expect(brushSource).toContain("WebGL2(웹 그래픽스 라이브러리 2세대) 렌더링 기능을 확인하고 있어요.");
    expect(brushSource).toContain("WebGL2(웹 그래픽스 라이브러리 2세대) 질감 렌더링을 사용할 수 없어요.");
  });
});

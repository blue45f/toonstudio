import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StudioMultiObjectPanel } from "../StudioMultiObjectPanel";

describe("StudioMultiObjectPanel 오브젝트 행 버튼", () => {
  it("아이콘만 있는 행 버튼에 오브젝트 이름이 들어간 한국어 라벨을 단다", () => {
    const html = renderToStaticMarkup(
      <StudioMultiObjectPanel
        objects={[
          {
            id: "obj_1",
            modelUrl: "/models/chair.glb",
            name: "의자",
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            visible: true,
          },
        ]}
        onObjectsChange={vi.fn()}
        onDuplicate={vi.fn()}
        onRemove={vi.fn()}
        onSnapToFloor={vi.fn()}
        onApplyRoomPreset={vi.fn()}
      />,
    );

    expect(html).toContain('aria-label="의자 바닥 스냅"');
    expect(html).toContain('aria-label="의자 복제"');
    expect(html).toContain('aria-label="의자 삭제"');
  });
});

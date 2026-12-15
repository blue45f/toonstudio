// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioAutoColorInspectorLifetime } from "./useStudioAutoColorInspectorLifetime";

vi.mock("../workspace/useStudioDeferredCommandSearch", () => ({
  useStudioDeferredCommandSearch: () => ({ request: null, handled: vi.fn(), onHostReadyChange: vi.fn() }),
}));
afterEach(() => { cleanup(); });

function Session({ active, lease, mounted, unmounted }: {
  active: boolean; lease: (active: boolean) => void; mounted: () => void; unmounted: () => void;
}) {
  useLayoutEffect(() => { mounted(); return unmounted; }, [mounted, unmounted]);
  useLayoutEffect(() => { lease(active); return () => lease(false); }, [active, lease]);
  return <div data-testid="existing-host-port" />;
}
function Owner(props: { open: boolean; active: boolean; mobile?: boolean; epoch?: string; mounted: () => void; unmounted: () => void }) {
  const lifetime = useStudioAutoColorInspectorLifetime(props.mobile ?? true, props.open, vi.fn());
  return lifetime.shouldMount ? <Session key={props.epoch} active={props.active}
    lease={lifetime.onActiveChange} mounted={props.mounted} unmounted={props.unmounted} /> : null;
}

describe("모바일 채색 세션의 속성 시트 수명", () => {
  it("실행 세션이 있으면 시트를 닫아도 기존 host를 그대로 유지하고 종료 시 정리한다", () => {
    const mounted = vi.fn(), unmounted = vi.fn();
    const view = render(<Owner open active mounted={mounted} unmounted={unmounted} />);
    expect(mounted).toHaveBeenCalledOnce();
    view.rerender(<Owner open={false} active mounted={mounted} unmounted={unmounted} />);
    expect(screen.getByTestId("existing-host-port")).toBeTruthy();
    expect(mounted).toHaveBeenCalledOnce();
    expect(unmounted).not.toHaveBeenCalled();
    view.rerender(<Owner open={false} active={false} mounted={mounted} unmounted={unmounted} />);
    expect(screen.queryByTestId("existing-host-port")).toBeNull();
    expect(unmounted).toHaveBeenCalledOnce();
  });

  it("세션이 없는 모바일은 기존 닫힘 정책을 유지하고 문서 전환은 이전 lease를 정리한다", () => {
    const mounted = vi.fn(), unmounted = vi.fn();
    const view = render(<Owner open={false} active={false} epoch="first" mounted={mounted} unmounted={unmounted} />);
    expect(mounted).not.toHaveBeenCalled();
    view.rerender(<Owner open active epoch="first" mounted={mounted} unmounted={unmounted} />);
    view.rerender(<Owner open={false} active={false} epoch="second" mounted={mounted} unmounted={unmounted} />);
    expect(screen.queryByTestId("existing-host-port")).toBeNull();
    expect(unmounted).toHaveBeenCalledTimes(2);
    view.rerender(<Owner open={false} active={false} mobile={false} mounted={mounted} unmounted={unmounted} />);
    expect(screen.getByTestId("existing-host-port")).toBeTruthy();
  });
});

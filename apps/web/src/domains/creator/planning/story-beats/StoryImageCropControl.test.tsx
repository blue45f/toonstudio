// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlotrDocumentState } from "./story-beat-types";
import { StoryImageCropControl } from "./StoryImageCropControl";
import { storyProductionDocument } from "./story-production-test-utils";

vi.mock("@/shared/lib/i18n", async (importOriginal) => ({ ...await importOriginal<typeof import("@/shared/lib/i18n")>(), useT: () => (key: string) => key }));
afterEach(cleanup);
describe("원본 크롭 편집의 늦은 저장 경계", () => {
  it("화면을 닫으면 원본이 같아도 대기 중인 크롭 저장 guard가 닫힌다", async () => {
    const document = storyProductionDocument(); let current: (() => boolean) | undefined; let finish: ((value: boolean) => void) | undefined;
    const mounted = render(<StoryImageCropControl document={document} readCurrent={() => document} cutId="panel-1" onUpdateDocument={(_update, _notice, guard) => { current = guard; return new Promise<boolean>((resolve) => { finish = resolve; }); }} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "cover" } }); expect(current?.()).toBe(true);
    mounted.unmount(); expect(current?.()).toBe(false); await act(async () => finish?.(false));
  });
  it("원본·선택이 달라진 동안 대기하던 크롭을 새 이미지에 적용하지 않는다", async () => {
    let document = storyProductionDocument();
    let pending: { update: (value: PlotrDocumentState) => PlotrDocumentState; guard?: () => boolean; finish: (value: boolean) => void } | null = null;
    const onUpdateDocument = vi.fn((update: (value: PlotrDocumentState) => PlotrDocumentState, _notice?: string, guard?: () => boolean) => new Promise<boolean>((finish) => { pending = { update, guard, finish }; }));
    const view = () => <StoryImageCropControl document={document} readCurrent={() => document} cutId="panel-1" onUpdateDocument={onUpdateDocument} />;
    const mounted = render(view());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "cover" } }); expect(onUpdateDocument).toHaveBeenCalledOnce();
    document = { ...document, cuts: document.cuts.map((cut) => cut.generatedImage ? { ...cut, generatedImage: { ...cut.generatedImage, inputFingerprint: "changed-source" } } : cut) };
    mounted.rerender(view());
    const job = pending as { update: (value: PlotrDocumentState) => PlotrDocumentState; guard?: () => boolean; finish: (value: boolean) => void } | null;
    if (!job) throw new Error("대기 중 저장 없음");
    expect(job.guard?.()).toBe(false); expect(() => job.update(document)).toThrow();
    await act(async () => job.finish(false)); expect(document.cuts[0]?.imageCrop).toBeUndefined();
  });
});

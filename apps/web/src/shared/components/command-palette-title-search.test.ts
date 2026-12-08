// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as searchClient from "@/platform/search-client";
import type { SearchResponse } from "@/platform/search-client";
import { makeTitle } from "@/shared/lib/__tests__/fixtures";
import { useCommandPaletteTitleSearch } from "./command-palette-title-search";

function response(title?: string): SearchResponse {
  return {
    items: title ? [makeTitle({ title })] : [],
    typeCount: { webtoon: title ? 1 : 0, webnovel: 0 },
    topTags: [],
  };
}

function deferredResponse() {
  const callbacks: { resolve?: (value: SearchResponse) => void; reject?: (error: Error) => void } = {};
  const promise = new Promise<SearchResponse>((resolve, reject) => {
    callbacks.resolve = resolve;
    callbacks.reject = reject;
  });
  return {
    promise,
    resolve(value: SearchResponse) {
      if (!callbacks.resolve) throw new Error("검색 응답 핸들러가 준비되지 않았어요.");
      callbacks.resolve(value);
    },
    reject(error: Error) {
      if (!callbacks.reject) throw new Error("검색 오류 핸들러가 준비되지 않았어요.");
      callbacks.reject(error);
    },
  };
}

const defaultOptions = {
  open: true, enabled: true, query: "첫 검색", debouncedQuery: "첫 검색", tagSearch: false,
};

describe("useCommandPaletteTitleSearch", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("입력이 바뀌면 debounce 전에 이전 요청을 취소하고 늦은 응답을 보여주지 않는다", async () => {
    const previous = deferredResponse();
    const search = vi.spyOn(searchClient, "fetchSearchResponse")
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce(response("새 검색 결과"));
    const { result, rerender } = renderHook(useCommandPaletteTitleSearch, { initialProps: defaultOptions });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));

    rerender({ ...defaultOptions, query: "새 검색" });
    expect(search.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(result.current.isLoading).toBe(true);
    await act(async () => previous.resolve(response("이전 검색 결과")));
    expect(result.current.results).toEqual([]);
    expect(search).toHaveBeenCalledTimes(1);

    rerender({ ...defaultOptions, query: "새 검색", debouncedQuery: "새 검색" });
    await waitFor(() => expect(result.current.results[0]?.title).toBe("새 검색 결과"));
    expect(result.current.failed).toBe(false);
  });

  it("실패한 같은 검색어를 재시도하고 완료 전까지 기존 오류를 숨긴다", async () => {
    const recovered = deferredResponse();
    const search = vi.spyOn(searchClient, "fetchSearchResponse")
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(recovered.promise);
    const { result } = renderHook(useCommandPaletteTitleSearch, { initialProps: defaultOptions });
    await waitFor(() => expect(result.current.failed).toBe(true));

    act(() => result.current.retry());
    expect(result.current.failed).toBe(false);
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    expect(search.mock.calls[0]?.[0]).toBe(search.mock.calls[1]?.[0]);
    await act(async () => recovered.resolve(response("복구한 결과")));
    expect(result.current.results[0]?.title).toBe("복구한 결과");
    expect(result.current.isLoading).toBe(false);
  });

  it("검색어를 지우거나 제목 검색 범위를 벗어나면 결과·오류·로딩을 남기지 않는다", async () => {
    const search = vi.spyOn(searchClient, "fetchSearchResponse").mockResolvedValue(response("기존 결과"));
    const { result, rerender } = renderHook(useCommandPaletteTitleSearch, { initialProps: defaultOptions });
    await waitFor(() => expect(result.current.results).toHaveLength(1));

    rerender({ ...defaultOptions, enabled: false });
    expect(result.current.results).toEqual([]);
    expect(result.current.failed).toBe(false);
    expect(result.current.isLoading).toBe(false);
    rerender({ ...defaultOptions, query: "" });
    expect(result.current.results).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("태그와 일반 작품 검색은 같은 입력이어도 별도 요청과 결과로 다룬다", async () => {
    const previous = deferredResponse();
    const search = vi.spyOn(searchClient, "fetchSearchResponse")
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce(response("태그 결과"));
    const { result, rerender } = renderHook(useCommandPaletteTitleSearch, { initialProps: defaultOptions });
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    rerender({ ...defaultOptions, tagSearch: true });
    expect(search.mock.calls[0]?.[1]?.aborted).toBe(true);
    await waitFor(() => expect(result.current.results[0]?.title).toBe("태그 결과"));
    await act(async () => previous.reject(new Error("늦은 실패")));
    expect(result.current.failed).toBe(false);
    expect(result.current.results[0]?.title).toBe("태그 결과");
    expect(String(search.mock.calls[1]?.[0])).toContain("tags=");
  });
});

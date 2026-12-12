// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ComicLocationPicker from "./ComicLocationPicker";
import { coordinates, locationGrid, prepareLocationPhoto, tourCoordinates } from "./comic-location";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/platform/api", () => ({ apiFetch: api, apiPath: (path: string) => path }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./comic-location", async (load) => ({
  ...await load<typeof import("./comic-location")>(), prepareLocationPhoto: vi.fn(),
}));

const publicPlace = {
  provider: "tourapi", status: "ready", hasMore: false, page: 1,
  items: [{
    provider: "tourapi", id: "tourapi:100", title: "경복궁", creator: "한국관광공사",
    description: "서울 종로구 · 좌표 37.5796, 126.9770 · 분류 A", license: "metadata-only",
    sourceUrl: "https://korean.visitkorea.or.kr/search/search_list.do", fetchedAt: "2026-12-01T00:00:00Z",
    imageUrl: "https://example.com/never-load.jpg",
  }],
};
const safeCopy = new File(["pixels"], "panorama.png", { type: "image/png", lastModified: 0 });
const add = (...names: string[]) => fireEvent.change(screen.getByLabelText(/파노라마 사진 추가/), {
  target: { files: names.map(name => new File(["metadata"], name, { type: "image/jpeg" })) },
});
const edit = (name: RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
function openPicker() {
  const onSelect = vi.fn();
  const view = render(<ComicLocationPicker disabled={false} onSelect={onSelect} />);
  fireEvent.click(screen.getByText("장소와 내 파노라마 찾기"));
  return { onSelect, ...view };
}

beforeEach(() => {
  api.mockReset().mockResolvedValue({ ok: true, json: async () => publicPlace });
  vi.mocked(prepareLocationPhoto).mockReset().mockResolvedValue({ thumbnail: "data:image/jpeg;base64,YQ==", file: safeCopy });
});
afterEach(cleanup);

describe("장소별 개인 파노라마 선택", () => {
  it("명시한 국내 장소 검색만 전송하며 공공 이미지나 위치를 사진으로 전달하지 않는다", async () => {
    const { onSelect } = openPicker();
    edit(/국내 장소 검색/, " 경복궁 ");
    expect(api).not.toHaveBeenCalled();
    click("장소 검색");
    await screen.findByText("경복궁");
    expect(api).toHaveBeenCalledWith("/api/creator-resources/search?provider=tourapi&q=%EA%B2%BD%EB%B3%B5%EA%B6%81&page=1",
      expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(document.querySelector("img")).toBeNull();
    click(/경복궁/);
    expect(screen.getByDisplayValue("37.5796, 126.9770")).toBeTruthy();
    add("private-photo.jpg", "other-photo.jpg");
    await screen.findByText("private-photo.jpg");
    expect(onSelect).not.toHaveBeenCalled();
    edit(/내 사진에서/, "PRIVATE -photo");
    expect(screen.queryByText("other-photo.jpg")).toBeNull();
    click(/이 사진으로 구도 잡기/);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(safeCopy);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("검색 서비스가 꺼져 있어도 장소와 좌표를 직접 붙이고 분포도에서 사진을 고른다", async () => {
    api.mockResolvedValue({ ok: true, json: async () => ({ ...publicPlace, items: [], status: "not_configured" }) });
    const { onSelect, rerender } = openPicker();
    edit(/국내 장소 검색/, "서울");
    click("장소 검색");
    await screen.findByRole("alert");
    edit(/위도, 경도/, "91, -170");
    expect(screen.getByLabelText(/파노라마 사진 추가/).hasAttribute("disabled")).toBe(true);
    edit(/위도, 경도/, "35, 128");
    edit(/장소 이름/, "바닷가");
    add("coast.jpg");
    await screen.findByText("coast.jpg");
    edit(/위도, 경도/, "37, 127");
    edit(/장소 이름/, "산책길");
    add("park.jpg");
    await screen.findByText("park.jpg");
    click("2");
    expect(screen.queryByText("coast.jpg")).toBeNull();
    expect(screen.getByText("park.jpg")).toBeTruthy();
    click("모든 사진 보기");
    click("coast.jpg 목록에서 제거");
    expect(screen.queryByText("coast.jpg")).toBeNull();
    rerender(<ComicLocationPicker disabled onSelect={onSelect} />);
    expect(screen.getByRole("button", { name: /이 사진으로 구도 잡기/ }).closest("fieldset")?.disabled).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("상한을 넘긴 묶음을 열지 않고 손상된 파일만 건너뛰며 닫은 뒤의 준비 작업은 취소한다", async () => {
    const { onSelect, unmount } = openPicker();
    add(...Array.from({ length: 9 }, (_, n) => n + ".jpg"));
    expect(prepareLocationPhoto).not.toHaveBeenCalled();
    vi.mocked(prepareLocationPhoto).mockRejectedValueOnce(new Error("손상"));
    add("corrupt.jpg", "good.jpg");
    await screen.findByText(/열지 못한 사진/);
    expect(screen.queryByText(/corrupt.jpg/u)).toBeNull();
    expect(screen.getByText(/good.jpg/u)).toBeTruthy();
    add("reading.jpg");
    const signal = vi.mocked(prepareLocationPhoto).mock.calls.at(-1)?.[1];
    unmount();
    expect(signal?.aborted).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it("좌표 파싱은 경계를 포함하고 형식 오류를 거르며 같은 장소는 한 칸으로 묶는다", () => {
    expect(coordinates("-90, 180")).toEqual({ lat: -90, lon: 180 });
    for (const input of ["90.1, 0", "1, -181", "0, NaN", "1, 2, 3", "x, 0", "0, 0 extra", ""])
      expect(coordinates(input)).toBeNull();
    expect(tourCoordinates("서울 · 좌표 95, 400")).toBe("");
    const photo = { file: safeCopy, thumbnail: "", name: "name", place: "", point: coordinates("0,0") };
    expect(locationGrid([{ ...photo, point: null }])).toBeNull();
    expect(locationGrid([photo, photo])?.cells.get(5)).toEqual([0, 1]);
  });
});

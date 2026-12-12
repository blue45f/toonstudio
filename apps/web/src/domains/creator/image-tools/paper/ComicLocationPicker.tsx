import { useEffect, useRef, useState } from "react";
import { apiFetch, apiPath } from "@/platform/api";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { parseSearchResult, type ResourceSearchResult } from "@/shared/lib/creator-resources";
import { coordinates, locationGrid, matchingPhotos, prepareLocationPhoto, tourCoordinates, type LocationPhoto } from "./comic-location";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const field = button + " block w-full min-w-0";
const limit = 8;

function PlaceSearch({ disabled, onChoose }: { disabled: boolean; onChoose: (place: string, point: string) => void }) {
  const bt = useBilingual("studio.comic.location");
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<ResourceSearchResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  async function search(page: number) {
    const text = term.trim();
    if (disabled || loading || pending.current || text.length < 2 || text.length > 80) return;
    const controller = new AbortController();
    pending.current = controller;
    setError(""); setLoading(true);
    const timer = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const params = new URLSearchParams({ provider: "tourapi", q: text, page: String(page) });
      const response = await apiFetch(apiPath("/api/creator-resources/search?" + params), {
        signal: controller.signal, headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("search");
      const next = parseSearchResult(await response.json());
      controller.signal.throwIfAborted();
      if (!next || next.provider !== "tourapi" || next.page !== page || !["ready", "partial"].includes(next.status)) throw new Error("places");
      setResults(next);
    } catch {
      if (pending.current === controller) setError(bt("장소를 찾을 수 없습니다. 다시 검색하거나 장소를 직접 입력하세요.",
        "Place search is unavailable. Retry or enter the location manually."));
    } finally {
      window.clearTimeout(timer);
      if (pending.current === controller) { pending.current = null; setLoading(false); }
    }
  }

  return <fieldset className="grid min-w-0 gap-2" disabled={disabled || loading}>
    <label>{bt("국내 장소 검색 (선택)", "Find a place in Korea (optional)")}
      <input className={field} type="search" maxLength={80} autoComplete="off" placeholder={bt("예) 경복궁", "Gyeongbokgung")}
        value={term} onChange={event => { setTerm(event.target.value); setResults(null); setError(""); }}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void search(1); }
        }} />
    </label>
    <p className="text-xs text-fg-2">{bt("검색 시 입력한 장소명만 한국관광공사 TourAPI에 보냅니다. 주소와 좌표를 확인한 뒤 사용할 사진은 직접 추가하세요.",
      "Search sends only the place name to Korea Tourism Organization’s TourAPI. Check the address and coordinates, then add your own photos.")}</p>
    <button className={button} type="button" disabled={term.trim().length < 2} onClick={() => void search(1)}>
      {loading ? bt("장소 검색 중…", "Searching…") : bt("장소 검색", "Find a place")}
    </button>
    {error && <p role="alert">{error}</p>}
    {results && <>
      {!results.items.length && <p role="status">{bt("검색 결과가 없습니다. 아래에 장소를 직접 입력할 수 있습니다.",
        "No places found. You can enter a location below.")}</p>}
      <ul className="grid max-h-60 min-w-0 gap-2 overflow-y-auto">
        {results.items.map(place => <li key={place.id}>
          <button type="button" className={button + " grid w-full gap-1 text-left"} onClick={() => {
            onChoose(place.title, tourCoordinates(place.description)); setResults(null);
          }}>
            <strong>{place.title}</strong>
            <span className="text-xs text-fg-2">{place.description}</span>
          </button>
        </li>)}
      </ul>
      {(results.hasMore || results.page > 1) && <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" className={button} disabled={results.page === 1} onClick={() => void search(results.page - 1)}>{bt("이전", "Previous")}</button>
        <span>{results.page}</span>
        <button type="button" className={button} disabled={!results.hasMore || results.page >= 20} onClick={() => void search(results.page + 1)}>{bt("다음", "Next")}</button>
      </div>}
    </>}
  </fieldset>;
}

export default function ComicLocationPicker({ disabled, onSelect }: { disabled: boolean; onSelect: (file: File) => void }) {
  const bt = useBilingual("studio.comic.location");
  const [place, setPlace] = useState("");
  const [position, setPosition] = useState("");
  const [photos, setPhotos] = useState<LocationPhoto[]>([]);
  const [filter, setFilter] = useState("");
  const [cell, setCell] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  const locked = disabled || reading;
  const point = coordinates(position);
  const invalid = Boolean(position.trim() && !point);
  const matches = matchingPhotos(photos, filter);
  const grid = locationGrid(matches);
  const selected = cell === null ? null : grid?.cells.get(cell);
  const resetFilter = () => { setCell(null); setFilter(""); };

  async function add(files: File[]) {
    if (locked || pending.current || !files.length || invalid) return;
    if (files.length + photos.length > limit) {
      setError(bt("최대 8장까지 담을 수 있습니다. 사진을 줄여 다시 추가하세요.", "Keep up to 8 photos. Choose fewer files and try again."));
      return;
    }
    setError(""); setReading(true);
    const controller = new AbortController();
    pending.current = controller;
    const next: LocationPhoto[] = [];
    try {
      for (const file of files) {
        try {
          const copy = await prepareLocationPhoto(file, controller.signal);
          next.push({ name: file.name, place: place.trim(), point, ...copy });
        } catch {
          if (controller.signal.aborted) return;
        }
      }
      if (controller.signal.aborted) return;
      if (next.length) { setPhotos(previous => previous.concat(next)); resetFilter(); }
      if (next.length < files.length) setError(bt("열지 못한 사진은 제외했습니다. 가로가 세로의 두 배인 PNG·JPEG·WebP 파일과 용량을 확인하세요.",
        "Some photos were skipped. Check size and use 2∶1 PNG, JPEG or WebP panoramas."));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setReading(false);
    }
  }

  return <details className="min-w-0 rounded-xl border border-line bg-panel p-3 [overflow-wrap:anywhere] [word-break:keep-all]">
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">{bt("장소와 내 파노라마 찾기", "Find places and my panoramas")}</summary>
    <div className="grid min-w-0 gap-3 text-sm">
      <PlaceSearch disabled={locked} onChoose={(title, coords) => { setPlace(title); setPosition(coords); }} />
      <fieldset disabled={locked} className="grid min-w-0 gap-2">
        <legend className="mb-2 font-semibold">{bt("이 위치에 사진 추가", "Add photos at this location")}</legend>
        <label>{bt("장소 이름 (선택)", "Location label (optional)")}
          <input className={field} maxLength={300} value={place} onChange={event => setPlace(event.target.value)} autoComplete="off" />
        </label>
        <label>{bt("위도, 경도 (선택)", "Latitude, longitude (optional)")}
          <input className={field} autoComplete="off" placeholder="37.5796, 126.9770" value={position} maxLength={84}
            aria-invalid={invalid} onChange={event => setPosition(event.target.value)} />
        </label>
        {invalid && <p role="alert">{bt("위도 −90~90과 경도 −180~180을 쉼표로 구분해 주세요.", "Separate latitude (−90 to 90) and longitude (−180 to 180) with a comma.")}</p>}
        <p className="text-xs text-fg-2">{bt("사용 권리가 있는 2∶1 사진을 추가하세요. 사진당 최대 8 MiB입니다. 목록은 이 도구를 닫으면 사라집니다. 선택 시 위치와 파일명을 뺀 최대 너비 2,048px의 사본을 엽니다.",
          "Add 2∶1 photos you have rights to use, up to 8 MiB each. This list clears when you leave the tool. Selection opens a copy up to 2,048px wide without location tags or the original filename.")}</p>
        <label>{bt("파노라마 사진 추가", "Add panoramas")} · {photos.length} / {limit}
          <input type="file" className={field + " px-1"} accept="image/png,image/jpeg,image/webp" multiple disabled={invalid || photos.length === limit}
            onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void add(files); }} />
        </label>
        {reading && <p role="status">{bt("이 기기에서 사진 확인 중…", "Checking photos on this device…")}</p>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
      {photos.length > 0 && <fieldset disabled={locked} className="grid min-w-0 gap-2">
        <label>{bt("내 사진에서 장소·파일명·좌표 찾기", "Filter my photos by place, filename or coordinates")}
          <input className={field} type="search" value={filter} maxLength={300} autoComplete="off"
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
            onChange={event => { setFilter(event.target.value); setCell(null); }} />
        </label>
        {grid && <div className="grid min-w-0 gap-1 text-xs text-fg-2">
          <p>{bt("사진 위치 분포 · 위쪽이 북쪽입니다. 번호를 눌러 해당 위치만 보세요.", "Photo locations · North is up. Select a number to filter by location.")}</p>
          <div className="grid grid-cols-4 grid-rows-3 gap-1 rounded-lg border border-line bg-raised p-1">
            {Array.from({ length: 12 }, (_, id) => {
              const indexes = grid.cells.get(id);
              return indexes ? <button key={id} className={button + " px-1 aria-pressed:border-accent aria-pressed:bg-accent-soft"}
                type="button" aria-pressed={cell === id} onClick={() => setCell(cell === id ? null : id)}>
                {indexes.map(index => index + 1).join(" · ")}
              </button> : <span key={id} className="min-h-11 rounded-lg border border-line" />;
            })}
          </div>
          <span>{bt("위도", "Latitude")} {grid.south} – {grid.north} · {bt("경도", "Longitude")} {grid.west} – {grid.east}</span>
        </div>}
        {(filter || selected) && <button type="button" className={button} onClick={resetFilter}>{bt("모든 사진 보기", "Show all photos")}</button>}
        {!matches.length && <p role="status">{bt("일치하는 사진이 없습니다.", "No matching photos.")}</p>}
        <ol className="grid min-w-0 gap-2 sm:grid-cols-2">
          {matches.map((photo, index) => selected && !selected.includes(index) ? null : <li key={photos.indexOf(photo)} className="grid min-w-0 gap-1">
            <button type="button" className={button + " grid min-w-0 gap-1 text-left"} onClick={() => onSelect(photo.file)}>
              <img className="aspect-[2/1] w-full rounded-lg object-contain" alt="" src={photo.thumbnail} />
              <strong>{index + 1} · {photo.place || photo.name}</strong>
              {photo.place && <span className="text-xs text-fg-2">{photo.name}</span>}
              {photo.point && <span className="text-xs text-fg-2">{photo.point.lat}, {photo.point.lon}</span>}
              <span className="underline">{bt("이 사진으로 구도 잡기", "Frame this photo")}</span>
            </button>
            <button type="button" className={button} aria-label={photo.name + " " + bt("목록에서 제거", "Remove from list")}
              onClick={() => { setPhotos(current => current.filter(item => item !== photo)); setCell(null); setError(""); }}>
              {bt("목록에서 제거", "Remove from list")}
            </button>
          </li>)}
        </ol>
      </fieldset>}
    </div>
  </details>;
}

import { ImagePlus, ScanLine } from "lucide-react";
import { useContext, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext } from "../cuttoon-editor/studio-artwork-selection";
import type { StagePosePicture } from "../reverse-kit/stage-picture-pose";
import { useStagePictureFocus } from "./useStagePictureFocus";
import { captureStudioArtworkValidity } from "../cuttoon-editor/studio-selected-artwork";

type Picture = StagePosePicture & { readonly selectionCurrent?: () => boolean };
type Point = { readonly x: number; readonly y: number };
type Problem = "picture" | "selection" | "changed" | "missing" | "scan";
type Options<T extends Point> = {
  readonly mode: "pose" | "face";
  readonly analyze: (picture: StagePosePicture, image: HTMLImageElement, confirmed: boolean, signal: AbortSignal) => Promise<readonly T[]>;
  readonly usable: (item: T) => boolean;
  readonly disabled: boolean;
  readonly button: string;
  readonly validTarget: () => boolean;
  readonly resetPreview: () => void;
};

/** 몸과 얼굴은 서로 독립적으로 판독한다. 원고 선택, 권리 확인, 취소와 다인 선택은 한 경로만 쓴다. */
export function useStagePictureReference<T extends Point>({
  disabled, button, validTarget, resetPreview, mode, analyze, usable,
}: Options<T>) {
  const face = mode === "face";
  const bt = useBilingual("StudioStagePicturePose");
  const input = useRef<HTMLInputElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const consent = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLSpanElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const [source, setSource] = useState<Picture>();
  const [confirmed, setConfirmed] = useState(false);
  const [working, setWorking] = useState<"reading" | "scanning">();
  const focus = useStagePictureFocus(face, disabled || !!working);
  const [issue, setIssue] = useState<Problem>();
  const [people, setPeople] = useState<readonly T[]>();
  const [choice, setChoice] = useState<number>();
  const [imageFraction, setImageFraction] = useState(1);
  const take = choice === undefined ? undefined : people?.[choice];
  const multiple = people && people.length > 1;
  const selection = useContext(StudioArtworkSelectionContext);
  const live = useRef({ selection, validTarget });
  const selected = selection && !selection.locked && selection.ids.length > 0 && selection.ownerId === useApp.getState().userId;

  function clear(problem?: Problem) {
    request.current?.abort();
    request.current = null;
    setWorking(undefined);
    setConfirmed(false);
    setSource(undefined);
    focus.clear();
    setIssue(problem);
    setPeople(undefined);
    setChoice(undefined);
  }

  const clearChangedSource = useEffectEvent(() => clear("changed"));

  useLayoutEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  useLayoutEffect(() => {
    live.current = { selection, validTarget };
    if (source?.selectionCurrent && !source.selectionCurrent()) clearChangedSource();
  }, [selection, source, validTarget]);
  useLayoutEffect(() => {
    const picture = image.current;
    const rail = picture?.parentElement;
    if (!multiple || !picture || !rail) return;
    // 세로 원고는 번호 줄보다 좁을 수 있다. 중앙 정렬한 실제 그림의 폭으로 선 끝만 보정한다.
    const measure = () => {
      const width = rail.getBoundingClientRect().width;
      const drawn = picture.getBoundingClientRect().width;
      if (width > 0 && drawn > 0) setImageFraction(drawn / width);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(picture);
    observer?.observe(rail);
    return () => observer?.disconnect();
  }, [multiple, source]);
  useLayoutEffect(() => {
    if (working) return;
    if (take) preview.current?.focus();
    else if (multiple) choices.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    else if (source) consent.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      openButton.current?.focus();
    }
  }, [working, source, take, multiple]);

  function dismiss() {
    returnFocus.current = true;
    clear();
  }

  async function open(file?: File) {
    if (disabled || request.current || !validTarget() || (!file && !selected)) return;
    resetPreview();
    clear();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setWorking("reading");
    try {
      const { readStagePosePicture } = await import("../reverse-kit/stage-picture-pose");
      if (signal.aborted) return;
      if (!live.current.validTarget()) return clear("changed");
      let picture: Picture;
      if (file) {
        picture = await readStagePosePicture(file, signal);
      } else {
        if (!selection) return;
        const current = captureStudioArtworkValidity(selection, () => live.current.selection);
        const { renderStudioArtworkProp } = await import("../cuttoon-editor/studio-artwork-prop-source");
        if (signal.aborted) return;
        const result = await renderStudioArtworkProp(selection, signal, () => current() && live.current.validTarget());
        if (signal.aborted) return;
        if (!result.ok) return clear(result.reason === "changed" ? "changed" : "selection");
        picture = { ...await readStagePosePicture(result.dataUrl, signal), selectionCurrent: current };
      }
      if (signal.aborted) return;
      if (!live.current.validTarget() || picture.selectionCurrent?.() === false) return clear("changed");
      setSource(picture);
    } catch {
      if (!signal.aborted) clear(file ? "picture" : "selection");
    } finally {
      if (request.current === controller) { request.current = null; setWorking(undefined); }
    }
  }

  function current() {
    return !!source && confirmed && live.current.validTarget() && source.selectionCurrent?.() !== false;
  }

  async function scan() {
    if (disabled || request.current || people || !source || !confirmed) return;
    if (!current()) return clear("changed");
    const controller = new AbortController();
    request.current = controller;
    setIssue(undefined);
    setWorking("scanning");
    try {
      if (!image.current) return clear("changed");
      const picture = focus.region ? { ...source, region: focus.region } : source;
      const candidates = await analyze(picture, image.current, confirmed, controller.signal);
      if (controller.signal.aborted) return;
      if (!current()) return clear("changed");
      if (!candidates.some(usable)) return setIssue("missing");
      setPeople(candidates);
      // 후보가 여럿이면 유효한 사람이 하나뿐이어도 자동으로 고르지 않는다.
      if (candidates.length === 1) setChoice(0);
    } catch {
      if (!controller.signal.aborted) setIssue("scan");
    } finally {
      if (request.current === controller) { request.current = null; setWorking(undefined); }
    }
  }

  function choose(index: number) {
    if (disabled || request.current || !people?.[index] || !usable(people[index])) return;
    if (!current()) return clear("changed");
    resetPreview();
    setChoice(index);
    if (choice === index) preview.current?.focus();
  }

  function location(person: T) {
    if (!usable(person)) return face ? bt("얼굴 불분명", "Unclear face") : bt("자세 불분명", "Unclear pose");
    const { x, y } = person;
    const column = x < 0.36 ? bt("왼쪽", "Left") : x > 0.64 ? bt("오른쪽", "Right") : bt("가운데", "Center");
    return column + (y < 0.34 ? bt(" 위", ", top") : y > 0.66 ? bt(" 아래", ", bottom") : "");
  }

  const messages = {
    picture: bt("그림을 읽지 못했어요. 16MB 이하의 PNG, JPEG, WebP를 골라 주세요.",
      "Could not read the image. Choose a PNG, JPEG or WebP up to 16 MB."),
    selection: bt("편집할 수 있는 그림이나 영역을 골라 주세요. 잠긴 그림과 외부 소재는 사용할 수 없어요.",
      "Choose an editable drawing or region. Locked or external assets cannot be used."),
    changed: bt("원고나 인물 상태가 달라졌어요. 다시 골라 주세요.", "The artwork or actor changed. Please choose again."),
    missing: face ? bt("표정을 읽을 수 없어요. 눈썹과 입이 선명한 얼굴을 크게 잘라 보세요.",
      "Crop closer around a face with visible brows and mouth.") : bt("자세를 찾지 못했어요. 한 사람의 어깨와 팔이 잘 보이는 그림을 골라 주세요.",
      "No pose found. Choose an image showing one person’s shoulders and arms clearly."),
    scan: face ? bt("표정 분석을 마치지 못했어요. 다시 시도하거나 다른 그림을 골라 주세요.",
      "Could not analyze the expression. Retry or choose a different image.") : bt("자세를 분석하지 못했어요. 다시 시도하거나 다른 그림을 골라 주세요.",
      "Could not analyze the pose. Retry or choose a different image."),
  };
  return {
    clear, dismiss, current, take, working, source, preview,
    sourceNumber: multiple && choice !== undefined ? choice + 1 : undefined,
    controls: <>
      <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp" aria-label={face ? bt("표정 참고 그림", "Expression reference image") : bt("포즈 참고 그림", "Pose reference image")}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void open(file);
        }} />
      <button type="button" ref={openButton} className={button + " w-full"} disabled={disabled || !!working} onClick={() => input.current?.click()}>
        <ImagePlus size={16} aria-hidden />{bt("그림 한 장 열기", "Open an image")}
      </button>
      {selected && <button type="button" className={button + " w-full"} disabled={disabled || !!working} onClick={() => void open()}>
        <ScanLine size={16} aria-hidden />{bt("원고에서 선택한 그림 사용", "Use selected artwork")}
      </button>}
      {source && <>
        <div className={multiple ? "relative mx-auto w-fit min-w-28 max-w-full border-t-[28px] border-transparent"
          : focus.region && !people ? "relative mx-auto w-fit max-w-full" : ""}>
          <img ref={image} src={source.dataUrl} alt={face ? bt("표정을 읽을 원본 그림", "Source image for the expression") : bt("자세를 읽을 원본 그림", "Source image for the pose")}
            className={"mx-auto block rounded-lg bg-raised " + (multiple || focus.region ? "h-auto max-h-56 w-auto max-w-full" : "max-h-40 w-full object-contain")}
            onError={() => clear("picture")} />
          {!people && focus.overlay}
          {multiple && people.map((person, index) => {
            if (!usable(person)) return null;
            const { x, y } = person;
            // 인물이 겹쳐도 번호는 원고 밖에서 한 줄로 보인다.
            const start = ((index + 0.5) / people.length) * 100 + "%";
            const line = { x1: start, y1: 0, x2: (50 + (x - 0.5) * imageFraction * 100) + "%", y2: y * 100 + "%" };
            return (
              <div key={index} aria-hidden="true" className="pointer-events-none absolute inset-0"
                style={{ opacity: choice === undefined || choice === index ? 1 : 0.5 }}>
                <svg className="absolute inset-0 h-full w-full overflow-visible">
                  <line {...line} stroke="var(--color-on-scrim)" strokeWidth={3} />
                  <line {...line} stroke="var(--color-reader-canvas)" strokeWidth={1.5} />
                  <circle cx={line.x2} cy={line.y2} r={4} fill="var(--color-reader-canvas)" stroke="var(--color-on-scrim)" strokeWidth={2} />
                </svg>
                <span style={{ left: start }}
                  className={"absolute -top-6 grid size-6 -translate-x-1/2 place-items-center rounded-full border-2 border-on-scrim font-bold shadow-sm "
                    + (choice === index ? "bg-on-scrim text-reader-canvas ring-2 ring-reader-canvas" : "bg-reader-canvas text-on-scrim")}>
                  {index + 1}
                </span>
              </div>
            );
          })}
        </div>
        {!people && focus.controls}
        <button className={button + " w-full"} type="button" disabled={disabled || !!working} onClick={() => {
          if (request.current || !current()) return;
          setIssue(undefined);
          resetPreview();
          if (people) {
            setChoice(undefined);
            setPeople(undefined);
          }
          if (focus.region && !people) focus.clear();
          else if (!focus.region) focus.begin(image.current);
        }}>
          {people ? bt("다른 범위 분석", "Try a different area") : focus.region
            ? bt("그림 전체 보기", "Use the full image") : bt("분석 범위 지정", "Select analysis area")}
        </button>
        {multiple && <>
          <p className="leading-relaxed" role="status">{face
            ? bt("표정을 가져올 얼굴을 골라 주세요.", "Choose the face to sample.")
            : bt("자세를 가져올 사람을 골라 주세요. 번호를 바꿔 비교할 수 있어요.",
            "Choose whose pose to use. Switch numbers to compare poses.")}</p>
          <div ref={choices} role="group" aria-label={bt("그림 속 인물", "People in the image")} className="grid grid-cols-2 gap-1">
            {people.map((person, index) => (
              <button key={index} type="button" className={button + " aria-pressed:border-accent aria-pressed:bg-accent-soft"}
                aria-pressed={choice === index} disabled={disabled || !usable(person)} onClick={() => choose(index)}
                onKeyDown={event => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  const buttons = Array.from(choices.current?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? []);
                  const focused = buttons.indexOf(event.currentTarget);
                  if (focused < 0) return;
                  event.preventDefault();
                  event.stopPropagation();
                  buttons[(focused + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
                }}>
                {bt(`${index + 1}번`, `#${index + 1}`)} · {location(person)}
              </button>
            ))}
          </div>
        </>}
        {!people && <>
          <p className="leading-relaxed text-fg-2">{bt("여러 명이면 최대 네 명 중에서 고를 수 있어요. 처음에는 분석 도구를 내려받아요.",
            "Choose from up to four people. The analysis tool downloads on first use.")}</p>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 leading-relaxed">
            <input ref={consent} type="checkbox" checked={confirmed} disabled={!!working || disabled}
              onChange={event => setConfirmed(event.currentTarget.checked)} />
            {bt("직접 권리를 보유하거나 이용 허락을 받은 그림입니다.", "I own this image or have permission to use it.")}
          </label>
          {!working && <button type="button" className={button + " w-full"} disabled={disabled || !confirmed}
            onClick={() => void scan()}>{face ? bt("이 기기에서 표정 분석", "Analyze expression on this device") : bt("이 기기에서 자세 분석", "Analyze pose on this device")}</button>}
        </>}
      </>}
      {working && <p role="status">{working === "reading" ? bt("그림을 열고 있어요.", "Opening image…")
        : face ? bt("표정을 읽고 있어요.", "Analyzing expression…") : bt("몸의 자세를 분석하고 있어요.", "Analyzing body pose…")}</p>}
      {issue && <p role="alert" className="leading-relaxed">{messages[issue]}</p>}
      {!take && (source || working) && <button type="button" className={button + " w-full"} onClick={dismiss}>
        {working ? bt("분석 취소", "Cancel analysis") : bt("그림 닫기", "Close image")}
      </button>}
    </>,
  };
}

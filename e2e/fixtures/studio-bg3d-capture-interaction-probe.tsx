import { StrictMode, useState, type CSSProperties, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";

import { StudioBg3dCaptureInteractionBoundary } from "@/domains/creator/bg3d/StudioBg3dCaptureInteractionBoundary";

type CaptureInput = {
  readonly presentationBusy: boolean;
  readonly previewOwner: boolean;
  readonly markers: number;
  readonly lateSibling: boolean;
  readonly phase: "idle" | "preview" | "draining" | "closed-draining" | "ordinary";
};
const IDLE: CaptureInput = { presentationBusy: false, previewOwner: false, markers: 1, lateSibling: false, phase: "idle" };
const buttonStyle: CSSProperties = { minWidth: 44, minHeight: 44, padding: "10px 14px", margin: 2,
  border: "1px solid #526071", borderRadius: 6, color: "#152030", background: "#ffffff", font: "inherit" };
const sectionStyle: CSSProperties = { display: "grid", gap: 8, padding: 12, border: "1px solid #526071", borderRadius: 6 };

/** 실제 제품 경계의 native inert만 검증한다. GPU 제출과 lease hook을 대신 구현하지 않는다. */
function CaptureInteractionProbe() {
  const [capture, setCapture] = useState<CaptureInput>(IDLE);
  const [sceneCount, setSceneCount] = useState(0), [previewCount, setPreviewCount] = useState(0);
  const [existingCount, setExistingCount] = useState(0);
  const [events, setEvents] = useState<readonly { readonly id: string; readonly trusted: boolean }[]>([]);
  const busy = capture.presentationBusy || capture.previewOwner;
  const record = (event: MouseEvent<HTMLButtonElement>) => {
    const id = event.currentTarget.id, trusted = event.nativeEvent.isTrusted;
    setEvents(previous => [...previous.slice(-79), { id, trusted }]);
  };
  const edit = (event: MouseEvent<HTMLButtonElement>) => { record(event); setSceneCount(count => count + 1); };
  const preview = (event: MouseEvent<HTMLButtonElement>) => { record(event); setPreviewCount(count => count + 1); };

  return <main data-testid="capture-interaction-probe" style={{ maxWidth: 900, margin: "0 auto", padding: 16,
    display: "grid", gap: 12, color: "#152030", background: "#f6f8fb", fontFamily: "system-ui, sans-serif", lineHeight: 1.5, wordBreak: "keep-all" }}>
    <h1 style={{ fontSize: 22, margin: 0 }}>촬영 입력 경계의 브라우저 검증</h1>
    <p style={{ margin: 0 }}>실제 제품 CaptureInteractionBoundary를 직접 마운트한 검사 화면입니다.
      아래 상태 입력은 통제된 테스트 조건이며 실제 GPU·임대 hook·모달·출력 선택기·전체 편집기를 검증하지 않습니다.</p>
    <section aria-label="통제된 수명 입력" style={sectionStyle}>
      <div>
        <button id="fixture-reset" type="button" style={buttonStyle} onClick={event => {
          setCapture(IDLE); setSceneCount(0); setPreviewCount(0); setExistingCount(0); setEvents([]); record(event);
        }}>초기 상태</button>
        <button id="fixture-ordinary" type="button" style={buttonStyle} onClick={event => {
          record(event); setCapture(previous => ({ ...previous, presentationBusy: true, previewOwner: false, phase: "ordinary" }));
        }}>일반 촬영 입력</button>
        <button id="fixture-release" type="button" style={buttonStyle} onClick={event => {
          record(event); setCapture(previous => ({ ...previous, presentationBusy: false, previewOwner: false, phase: "idle" }));
        }}>제출 정착·소유권 해제 입력</button>
      </div>
      <div>
        {[0, 1, 2].map(markers => <button key={markers} id={`fixture-markers-${markers}`} type="button" style={buttonStyle}
          onClick={event => { record(event); setCapture(previous => ({ ...previous, markers })); }}>허용 영역 {markers}개</button>)}
        <button id="fixture-add-sibling" type="button" style={buttonStyle} onClick={event => {
          record(event); setCapture(previous => ({ ...previous, lateSibling: true }));
        }}>늦은 형제 추가</button>
      </div>
      <pre id="probe-state" aria-live="polite" data-phase={capture.phase} data-busy={String(busy)}
        data-presentation-busy={String(capture.presentationBusy)} data-preview-owner={String(capture.previewOwner)}
        data-scene-count={sceneCount} data-preview-count={previewCount} data-existing-count={existingCount}
        style={{ margin: 0, padding: 8, height: 120, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>
        {JSON.stringify({ ...capture, busy, sceneCount, previewCount, existingCount, events }, null, 2)}
      </pre>
    </section>
    <button id="outside-before" type="button" style={buttonStyle}>경계 앞 Tab 기준점</button>
    <StudioBg3dCaptureInteractionBoundary busy={busy} previewCapture={capture.previewOwner} destructiveBusy={false}>
      <div id="scene-controls" style={{ ...sectionStyle, width: "100%", boxSizing: "border-box" }}>
        <button id="scene-before" type="button" style={buttonStyle} onClick={edit}>장면 변경 앞</button>
        <div id="preview-path" style={sectionStyle}>
          <button id="nested-scene-before" type="button" style={buttonStyle} onClick={edit}>중첩 장면 변경 앞</button>
          <div id="existing-inert" inert style={sectionStyle}>
            <button id="existing-locked" type="button" style={buttonStyle} onClick={event => {
              record(event); setExistingCount(count => count + 1);
            }}>원래 잠긴 컨트롤</button>
          </div>
          <div id="preview-container" style={sectionStyle}>
            <fieldset id="preview-region" data-bg3d-output-preview-interactive={capture.markers > 0 ? "true" : undefined}
              style={{ border: "1px solid #526071", padding: 8 }}>
              <legend>허용할 미리보기 입력</legend>
              <button id="preview-start" type="button" style={buttonStyle} onClick={event => {
                record(event); setCapture(previous => ({ ...previous, presentationBusy: true, previewOwner: true, phase: "preview" }));
              }}>미리보기 촬영 입력</button>
              <button id="preview-action" type="button" style={buttonStyle} onClick={preview}>허용된 미리보기 조작</button>
              <button id="preview-drain" type="button" style={buttonStyle} onClick={event => {
                record(event); setCapture(previous => ({ ...previous, presentationBusy: false, phase: "draining" }));
              }}>표시 복원·제출 정착 대기 입력</button>
              <button id="preview-close" type="button" style={buttonStyle} onClick={event => {
                record(event); setCapture(previous => ({ ...previous, presentationBusy: false, markers: 0, phase: "closed-draining" }));
              }}>허용 영역 닫기 입력</button>
            </fieldset>
            {capture.markers === 2 ? <fieldset id="duplicate-region" data-bg3d-output-preview-interactive="true">
              <legend>중복 허용 영역</legend>
              <button id="duplicate-preview" type="button" style={buttonStyle} onClick={preview}>중복 미리보기 조작</button>
            </fieldset> : null}
            <button id="nested-scene-after" type="button" style={buttonStyle} onClick={edit}>중첩 장면 변경 뒤</button>
          </div>
          {capture.lateSibling ? <button id="late-scene" type="button" style={buttonStyle} onClick={edit}>늦게 추가된 장면 변경</button> : null}
        </div>
        <button id="scene-after" type="button" style={buttonStyle} onClick={edit}>장면 변경 뒤</button>
      </div>
    </StudioBg3dCaptureInteractionBoundary>
    <button id="outside-after" type="button" style={buttonStyle}>경계 뒤 Tab 기준점</button>
  </main>;
}

const container = document.getElementById("root");
if (!container) throw new Error("검사 화면을 마운트할 root가 없어요.");
createRoot(container).render(<StrictMode><CaptureInteractionProbe /></StrictMode>);

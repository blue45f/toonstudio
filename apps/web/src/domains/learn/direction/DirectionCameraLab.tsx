import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CameraChoices, CameraRange } from "./direction-camera-controls";
import { CameraMovementLab } from "./direction-camera-movement";
import {
  CAMERA_SHOT_BOXES, cameraAngleFromPoint, cameraBoxString, cameraClamp, cameraObliqueBox, cameraPosition, cameraScreenPositions,
  cameraSide, normalizeCameraAngle, type CameraAngle, type CameraLabMode, type CameraShot,
} from "./direction-camera-model";
import { CameraAngleFigure, CameraFigure, CameraFrame } from "./direction-camera-scene";
import "./direction-camera-lab.css";

function ShotLab() {
  const t = useBilingual("learn.direction.shots");
  const [shot, setShot] = useState<CameraShot>("long");
  const names: Record<CameraShot, string> = {
    "extreme-long": t("원경", "Extreme long"), long: t("전신", "Full shot"), medium: t("허리 위", "Medium"),
    close: t("얼굴", "Close-up"), "extreme-close": t("눈", "Extreme close-up"),
  };
  const captions: Record<CameraShot, string> = {
    "extreme-long": t("인물보다 장소가 먼저 읽혀요. 어디에서 벌어지는 일인지 보여 주세요.", "The place reads before the person. Establish where the action happens."),
    long: t("몸의 방향과 주변의 관계가 보여요. 행동을 처음 소개할 때 비교해 보세요.", "Body language and surroundings remain visible. Try this when introducing an action."),
    medium: t("손의 행동과 표정을 함께 볼 수 있어요. 봉투를 쥔 이유가 궁금해지나요?", "Hands and facial expression appear together. What makes the envelope matter?"),
    close: t("배경 정보가 줄고 표정에 집중해요. 앞 컷에서 장소를 알려 주었는지 확인하세요.", "Less background leaves more attention for expression. Has the previous panel established the location?"),
    "extreme-close": t("눈의 작은 변화가 크게 읽혀요. 같은 크기를 이어 쓰면 어떤 느낌인지 비교하세요.", "A small change in the eyes becomes prominent. Compare the effect of repeating this scale."),
  };
  return <>
    <CameraChoices label={t("샷 크기", "Shot size")} value={shot} onChange={setShot} choices={([
      "extreme-long", "long", "medium", "close", "extreme-close",
    ] as const).map((value) => ({ value, label: names[value] }))} />
    <CameraFrame title={`${t("같은 장면의 샷 크기", "Shot scale in the same scene")} · ${names[shot]}`} description={captions[shot]} viewBox={cameraBoxString(CAMERA_SHOT_BOXES[shot])} />
    <p className="direction-camera-caption" aria-live="polite">{captions[shot]}</p>
    <details className="direction-camera-reference"><summary>{t("거리와 자르는 위치 더 보기", "More distances and crop positions")}</summary>
      <dl>{[
        ["ELS", t("장소가 중심", "Place first")], ["LS", t("인물과 주변", "Person and surroundings")],
        ["FS", t("발끝까지", "Head to toe")], ["KS", t("무릎 위", "Above the knees")],
        ["WS", t("허리 위", "Above the waist")], ["BS", t("가슴 위", "Above the chest")],
        ["CU", t("얼굴 중심", "Face first")], ["BCU", t("정수리 일부를 자름", "Top of the head cropped")],
        ["ECU", t("눈이나 입 일부", "Eyes or mouth detail")],
      ].map(([name, description]) => <div key={name}><dt>{name}</dt><dd>{description}</dd></div>)}</dl>
      <p className="direction-camera-note">{t("명칭의 경계보다 컷이 전달할 정보와 감정을 먼저 정하세요. 관절에 딱 맞춘 절단은 어색하지 않은지 살펴보세요.", "Choose the information and emotion before the label. Check whether cropping exactly at a joint looks awkward.")}</p>
    </details>
  </>;
}

function AngleLab() {
  const t = useBilingual("learn.direction.angles");
  const id = useId();
  const [angle, setAngle] = useState<CameraAngle>("eye");
  const [alternate, setAlternate] = useState(false);
  const [horizon, setHorizon] = useState(50);
  const [perspective, setPerspective] = useState<"front" | "oblique">("front");
  const horizonY = 315 - cameraClamp(horizon, 0, 100) * 2.7;
  const obliqueBox = cameraObliqueBox(horizonY);
  const names: Record<CameraAngle, string> = {
    eye: t("눈높이", "Eye level"), high: t("내려다보기", "High angle"), bird: t("수직으로 위에서", "Bird's-eye"),
    low: t("올려다보기", "Low angle"), worm: t("아주 낮은 곳에서", "Worm's-eye"),
  };
  const leftVanishing = perspective === "front" ? 190 : 25;
  const rightVanishing = perspective === "front" ? 190 : 355;
  return <>
    <CameraChoices label={t("카메라 앵글", "Camera angle")} value={angle} onChange={setAngle} choices={([
      "eye", "high", "bird", "low", "worm",
    ] as const).map((value) => ({ value, label: names[value] }))} />
    <div className="direction-camera-angle-layout">
      <figure>
        <svg className="direction-camera-angle-figure" role="img" aria-labelledby={`${id}-angle`} viewBox="0 0 320 360" data-camera-angle={angle}>
          <title id={`${id}-angle`}>{`${t("인물을 바라보는 높이", "Viewing height")} · ${names[angle]}`}</title>
          <CameraAngleFigure angle={angle} alternate={alternate} />
        </svg>
        <figcaption>{names[angle]}</figcaption>
      </figure>
      <div className="direction-camera-angle-copy">
        <strong>{t("눈높이와 카메라 방향을 구분해요", "Distinguish eye level from viewing direction")}</strong>
        <p>{t("위에서는 머리와 바닥이, 아래에서는 턱과 몸의 아랫면이 더 드러나요. 크기만 바꾼 샷과 비교해 보세요.", "Higher views reveal the top of the head and the ground; lower views reveal the chin and undersides. Compare this with simply changing shot size.")}</p>
        <button type="button" aria-pressed={alternate} onClick={() => setAlternate((value) => !value)}>{t("다른 위치에서 비교", "Compare another position")}</button>
      </div>
    </div>
    <h3>{t("눈높이를 옮겨 투시를 확인하세요", "Move eye level to inspect perspective")}</h3>
    <CameraChoices label={t("투시 방향", "Perspective direction")} value={perspective} onChange={setPerspective} choices={[
      { value: "front", label: t("정면", "Front") }, { value: "oblique", label: t("비스듬히 35°", "Oblique 35°") },
    ]} />
    <svg className="direction-camera-perspective" role="img" aria-labelledby={`${id}-perspective`} viewBox="0 0 380 360" data-horizon={horizon} data-perspective={perspective}>
      <title id={`${id}-perspective`}>{`${t("눈높이에 따른 상자의 보이는 면", "Box faces visible at this eye level")} · ${horizon}%`}</title>
      <rect width="380" height="360" fill="var(--color-panel)" />
      <line x1="10" y1={horizonY} x2="370" y2={horizonY} stroke="var(--color-accent)" strokeWidth="2" strokeDasharray="8 5" />
      <g fill="none" stroke="var(--color-line-strong)" strokeDasharray="5 5">
        {[160, 275].map((y) => <g key={y}><path d={`M120 ${y} L${leftVanishing} ${horizonY} M260 ${y} L${rightVanishing} ${horizonY}`} /></g>)}
      </g>
      {perspective === "front" ? <g stroke="var(--color-fg)" strokeWidth="2.5" strokeLinejoin="round">
        <path d={`M120 160 L151 ${160 + (horizonY - 160) * .44} H229 L260 160Z`} fill="var(--color-accent-soft)" />
        <path d={`M120 275 L151 ${275 + (horizonY - 275) * .44} H229 L260 275Z`} fill="var(--color-accent-soft)" />
        <rect x="120" y="160" width="140" height="115" fill="var(--color-raised)" />
      </g> : <g stroke="var(--color-fg)" strokeWidth="2.5" strokeLinejoin="round">
        <polygon points={obliqueBox.upper} fill="var(--color-panel)" />
        <polygon points={obliqueBox.lower} fill="var(--color-panel)" />
        <polygon points={obliqueBox.left} fill="var(--color-accent-soft)" />
        <polygon points={obliqueBox.right} fill="var(--color-raised)" />
      </g>}
      <circle cx={leftVanishing} cy={horizonY} r="5" fill="var(--color-accent)" />
      {perspective === "oblique" && <circle cx={rightVanishing} cy={horizonY} r="5" fill="var(--color-accent)" />}
    </svg>
    <CameraRange label={t("눈높이", "Eye-level height")} value={horizon} onChange={(value) => setHorizon(cameraClamp(value, 0, 100))} />
    <p className="direction-camera-note">{t("점선은 눈높이, 점은 소실점이에요. 같은 방향으로 평행한 모서리가 같은 소실점으로 향하는지 보세요.", "The dashed line is eye level and the dots are vanishing points. Parallel edges in the same direction converge together.")}</p>
  </>;
}

function FramingLab() {
  const t = useBilingual("learn.direction.framing");
  const [headroom, setHeadroom] = useState(25);
  const [grid, setGrid] = useState(true);
  const id = useId();
  const personY = 66 + cameraClamp(headroom, 0, 100) * 1.58;
  return <>
    <svg className="direction-camera-frame" role="img" aria-labelledby={`${id}-title`} viewBox="0 0 440 320" data-headroom={headroom}>
      <title id={`${id}-title`}>{`${t("인물 위의 여백", "Headroom above the figure")} · ${headroom}%`}</title>
      <rect width="440" height="320" fill="var(--color-raised)" />
      {grid && <g stroke="var(--color-line-strong)" strokeDasharray="6 5"><path d="M146.6 0 V320 M293.3 0 V320 M0 106.6 H440 M0 213.3 H440" /></g>}
      <CameraFigure x={220} y={personY} accent />
      <g stroke="var(--color-accent)" strokeWidth="3" fill="none"><path d={`M285 12 V${personY - 44} M278 12 H292 M278 ${personY - 44} H292`} /></g>
    </svg>
    <CameraRange label={t("머리 위 여백", "Headroom")} value={headroom} onChange={(value) => setHeadroom(cameraClamp(value, 0, 100))} />
    <div className="direction-camera-actions"><button type="button" aria-pressed={grid} onClick={() => setGrid((value) => !value)}>{t("삼분할선", "Rule-of-thirds guides")}</button><button type="button" onClick={() => setHeadroom(25)}>{t("기준으로 복귀", "Restore reference")}</button></div>
    <p className="direction-camera-caption">{headroom < 15
      ? t("머리가 프레임 가까이에 있어요. 압박감이 필요한 장면인지, 단순히 잘린 것인지 비교하세요.", "The head is close to the edge. Compare deliberate pressure with an accidental crop.")
      : headroom > 65
        ? t("인물 위 공간이 넓어졌어요. 비어 있는 공간도 시선을 끌고 정보가 될 수 있어요.", "There is more space above the person. Empty space can attract attention and carry information.")
        : t("눈과 손이 함께 읽혀요. 여백의 크기를 바꾸면서 같은 인물의 인상이 어떻게 달라지는지 보세요.", "Eyes and hands remain readable. Change the space to compare the impression of the same person.")}</p>
  </>;
}

function SpaceLab({ active }: { active: boolean }) {
  const t = useBilingual("learn.direction.space");
  const [angle, setAngle] = useState(270);
  const dragging = useRef(false);
  const id = useId();
  const position = cameraPosition(angle);
  const projected = cameraScreenPositions(angle);
  const side = cameraSide(angle);
  const order = side === "same" ? "A → B" : side === "opposite" ? "B → A" : "A + B";
  const updatePoint = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    setAngle(cameraAngleFromPoint((event.clientX - bounds.left) / bounds.width * 440, (event.clientY - bounds.top) / bounds.height * 300));
  };
  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") setAngle((value) => normalizeCameraAngle(value + step));
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") setAngle((value) => normalizeCameraAngle(value - step));
    else if (event.key === "Home") setAngle(0);
    else if (event.key === "End") setAngle(359);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return <>
    <div className="direction-camera-axis-layout">
      <div>
        <div
          className="direction-camera-orbit"
          role="slider"
          aria-label={t("카메라 위치를 드래그하거나 방향키로 이동", "Drag the camera or use arrow keys")}
          aria-valuemin={0} aria-valuemax={359} aria-valuenow={angle} aria-valuetext={`${angle}° · ${order}`}
          tabIndex={0}
          onKeyDown={handleKey}
          onPointerDown={(event) => { dragging.current = true; event.currentTarget.focus(); event.currentTarget.setPointerCapture?.(event.pointerId); updatePoint(event); }}
          onPointerMove={(event) => { if (dragging.current) updatePoint(event); }}
          onPointerUp={() => { dragging.current = false; }}
          onPointerCancel={() => { dragging.current = false; }}
          onLostPointerCapture={() => { dragging.current = false; }}
        >
          <svg viewBox="0 0 440 300" aria-hidden="true">
            <rect width="440" height="300" fill="var(--color-panel)" />
            <path d="M40 150 H400" stroke="var(--color-fg)" strokeWidth="2" strokeDasharray="8 6" />
            <ellipse cx="220" cy="150" rx="170" ry="112" fill="none" stroke="var(--color-line-strong)" strokeWidth="2" />
            <path d={`M${position.x} ${position.y} L170 150 L270 150Z`} fill="var(--color-accent-soft)" opacity=".65" />
            <circle cx="150" cy="150" r="22" fill="var(--color-accent-soft)" stroke="var(--color-fg)" strokeWidth="2" />
            <circle cx="290" cy="150" r="22" fill="var(--color-panel)" stroke="var(--color-fg)" strokeWidth="2" />
            <g fill="var(--color-fg)" fontSize="20" textAnchor="middle" fontWeight="700"><text x="150" y="157">A</text><text x="290" y="157">B</text></g>
            <g transform={`translate(${position.x} ${position.y})`} fill="var(--color-accent)" stroke="var(--color-panel)" strokeWidth="2"><rect x="-17" y="-14" width="30" height="28" rx="6" /><path d="M13 -8 L24 -14 V14 L13 8Z" /></g>
          </svg>
        </div>
        <p className="direction-camera-note">{t("위에서 본 무대 · 점선이 두 사람을 잇는 축이에요", "Stage seen from above · the dashed line joins the two people")}</p>
      </div>
      <figure>
        <svg className="direction-camera-frame" role="img" aria-labelledby={`${id}-projection`} viewBox="0 0 440 300" data-screen-order={side}>
          <title id={`${id}-projection`}>{`${t("카메라에 보이는 좌우 순서", "Left-to-right order in the camera")} · ${order}`}</title>
          <rect width="440" height="300" fill="var(--color-raised)" />
          <path d="M0 250 H440" stroke="var(--color-line-strong)" strokeWidth="2" />
          {[{ name: "A", x: projected.a, fill: "var(--color-accent-soft)" }, { name: "B", x: projected.b, fill: "var(--color-panel)" }].map((person) => <g key={person.name} stroke="var(--color-fg)" strokeWidth="2.5">
            <path d={`M${person.x - 25} 130 Q${person.x} 118 ${person.x + 25} 130 L${person.x + 35} 250 H${person.x - 35}Z`} fill={person.fill} />
            <circle cx={person.x} cy="100" r="27" fill={person.fill} />
            <text x={person.x} y="190" fill="var(--color-fg)" stroke="none" textAnchor="middle" fontSize="24" fontWeight="700">{person.name}</text>
          </g>)}
        </svg>
        <figcaption><strong>{order}</strong> · {angle}°</figcaption>
      </figure>
    </div>
    <div className="direction-camera-choices" role="group" aria-label={t("카메라 위치 프리셋", "Camera position presets")}>
      {[
        { angle: 225, label: t("왼쪽 앞", "Front left") }, { angle: 270, label: t("정면", "Front") },
        { angle: 315, label: t("오른쪽 앞", "Front right") }, { angle: 90, label: t("반대편", "Opposite side") },
      ].map((preset) => <button type="button" key={preset.angle} aria-pressed={angle === preset.angle} onClick={() => setAngle(preset.angle)}>{preset.label}</button>)}
    </div>
    <CameraRange label={t("카메라 방위", "Camera azimuth")} value={angle} max={359} unit="°" onChange={(value) => setAngle(normalizeCameraAngle(value))} />
    <p className="direction-camera-caption" aria-live="polite">{side === "aligned"
      ? t("축 위에서는 두 사람이 겹쳐 보여요. 중립 컷이나 이동을 보여 주면 반대편으로 넘어가는 과정을 설명할 수 있어요.", "On the axis, the people overlap. A neutral shot or visible movement can explain a transition across the axis.")
      : side === "opposite"
        ? t("축을 넘어 좌우가 바뀌었어요. 독자가 이동을 이해할 단서가 있는지 확인하세요.", "Crossing the axis reverses left and right. Check that readers have a cue explaining the change.")
        : t("같은 쪽에서는 A와 B의 좌우 관계가 유지돼요. 카메라를 반대편으로 옮겨 비교하세요.", "On the same side, A and B retain their left-right relationship. Move across the axis to compare.")}</p>
    <CameraMovementLab active={active} />
  </>;
}

export function DirectionCameraLab({ mode, active = true }: { mode: CameraLabMode; active?: boolean }) {
  const t = useBilingual("learn.direction.camera");
  const id = useId();
  const headings: Record<CameraLabMode, string> = {
    shots: t("거리로 바꾸는 이야기", "Tell a story through distance"), angles: t("시점의 높이를 바꿔 보세요", "Change the height of the viewpoint"),
    framing: t("프레임 안의 여백", "Space inside the frame"), space: t("인물의 방향과 카메라", "Character direction and camera position"),
  };
  return <section className="direction-camera-lab" aria-labelledby={`${id}-heading`} data-camera-mode={mode}>
    <h2 id={`${id}-heading`}>{headings[mode]}</h2>
    {mode === "shots" ? <ShotLab /> : mode === "angles" ? <AngleLab /> : mode === "framing" ? <FramingLab /> : <SpaceLab active={active} />}
  </section>;
}

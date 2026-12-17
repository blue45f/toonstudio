import { useState } from "react";
import type { ReactNode } from "react";

/** 파이프라인 씬의 단계별 상세. 아티팩트 플레이어의 단계 설명을 그대로 옮겼다. */
const PIPELINE_STEPS: { name: string; flow: string; body: ReactNode }[] = [
  { name: "기획·콘티", flow: "STORY → PANEL", body: <><b>Project Brief</b>와 작품 구조를 잡고, 회차 대본의 대사와 지문을 <b>컷 단위로 콘티에 연결</b>해요. 장르·로그라인·회차 구성과 컷 배치·말풍선이 작품 안에 남아서, 이후 모든 단계가 같은 기획을 참조합니다. 대본에서 고친 대사는 콘티의 말풍선에도 반영돼요.</> },
  { name: "3D·소재·리서치", flow: "3D · ASSETS · RESEARCH", body: <>3D 배경으로 구도와 원근을 탐색하고, 사용할 소재의 이용 조건과 도구의 준비 상태를 확인한 뒤 현재 컷의 제작에 연결해요. 레퍼런스와 리서치도 작품 안에 함께 남습니다.</> },
  { name: "작화·채색·식자", flow: "DRAW · COLOR · LETTER", body: <><b>필압·질감 브러시와 GPU 렌더링</b>으로 작화하고 채색·식자까지 같은 캔버스에서 이어가요. 콘티가 그대로 밑그림이 되니까 다시 그리는 일이 줄어듭니다.</> },
  { name: "검수·연재 협업", flow: "REVIEW → APPROVE", body: <>역할별 검수와 승인 흐름이 작품 안에 있어요. 피드백이 메신저 캡처로 흩어지지 않고 <b>컷과 원고에 직접 붙어서</b>, 수정 이력과 함께 남습니다.</> },
  { name: "출고·독자 발견", flow: "PUBLISH PACKAGE", body: <>검수를 마친 원고는 <b>Publish Package</b>로 묶어 플랫폼 규격에 맞춰 내보내요. 연재가 시작된 뒤의 회차 일정과 게시 상태, 다음 화의 제작 진행도 같은 작품 데이터 안에서 관리합니다.</> },
];

export function PipelineWidget() {
  const [step, setStep] = useState(0);
  const current = PIPELINE_STEPS[step];
  return (
    <>
      <div className="pipe-steps rv" role="tablist" aria-label="제작 파이프라인 단계">
        {PIPELINE_STEPS.map((item, index) => (
          <button
            key={item.name}
            className={index === step ? "pipe-step active" : "pipe-step"}
            role="tab"
            aria-selected={index === step}
            type="button"
            onClick={() => setStep(index)}
          >
            <span className="idx">STEP {index + 1}</span>
            <span className="name">{item.name}</span>
          </button>
        ))}
      </div>
      <div className="pipe-detail rv" aria-live="polite">
        <h3>
          <span className="flow">{current.flow}</span>
          {current.name}
        </h3>
        <p>{current.body}</p>
      </div>
    </>
  );
}


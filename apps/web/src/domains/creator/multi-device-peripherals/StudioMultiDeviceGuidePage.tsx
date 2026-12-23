/** 보조 기기 안내(`/devices`). 편집기가 실제로 듣는 기기를 연결하고, 아직 연결되지 않는 기기는 그렇다고 적는다. */
import { PenTool } from "lucide-react";
import { useId } from "react";

import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { StudioDeviceInputPanel } from "../device-input/StudioDeviceInputPanel";
import { LocalBridgeHealthPanel } from "./LocalBridgeHealthPanel";
import { MultiDeviceSetupVisualStrip } from "./MultiDeviceSetupVisualStrip";

import "./devices-guide.css";

export function StudioMultiDeviceGuidePage() {
  const bt = useBilingual("studio.deviceGuide");
  const titleId = useId();
  const guides = [
    {
      title: bt("발판 페달 · 매크로 패드", "Foot pedal · macro pad"),
      steps: [
        bt("USB나 블루투스로 연결해요. 컴퓨터에는 키보드로 잡혀요.", "Connect it over USB or Bluetooth. Your computer sees it as a keyboard."),
        bt("제조사 앱에서 단추마다 F13, F14, F15처럼 보통 키보드에 없는 키를 보내게 정해요.", "In the maker's app, set each button to send a key most keyboards lack, such as F13, F14 or F15."),
        bt("이 페이지에서 밟아 보고 할 일을 골라요. 그런 키를 고를 수 없는 기기는 «다른 키 잇기»를 쓰세요.", "Press it on this page and choose what it does. If your device can't send those keys, use “Connect another key”."),
      ],
    },
    {
      title: bt("게임패드", "Gamepad"),
      steps: [
        bt("USB나 블루투스로 연결하고 단추를 한 번 눌러요.", "Connect it over USB or Bluetooth and press any button."),
        bt("왼쪽 스틱은 화면을 옮기고 오른쪽 스틱은 브러시 크기를 바꿔요. 다른 일로 바꿀 수 있어요.", "The left stick pans the view and the right stick changes brush size. You can pick something else."),
        bt("단추 자리가 표준과 다른 기기는 단추만 쓸 수 있어요.", "Devices with a non-standard layout can use buttons only."),
      ],
    },
    {
      title: bt("MIDI 건반 · 노브", "MIDI keys · knobs"),
      steps: [
        bt("«MIDI 기기 허용»을 누르고 브라우저가 물으면 허용해요.", "Press “Allow MIDI devices” and accept the browser's prompt."),
        bt("건반을 누르거나 노브를 돌려 할 일을 골라요.", "Press a key or turn a knob, then choose what it does."),
        bt("편집기는 여기서 허용한 뒤에만 연결하고, 그림을 그리는 중에 권한을 묻지 않아요.", "The editor connects only after you allow it here, so it never asks while you draw."),
      ],
    },
    {
      title: bt("펜 태블릿의 단축 단추", "Pen tablet express keys"),
      steps: [
        bt("태블릿 앱에서 편집기 단축키나 F13~F24를 보내게 정하면 돼요.", "In the tablet's app, set them to send an editor shortcut or F13–F24."),
      ],
    },
  ];

  return (
    <div data-route-ready="true" className="min-h-dvh bg-canvas py-3 text-fg sm:py-5">
      <Container className="space-y-3 sm:space-y-4">
        <SceneHead
          scene="devices"
          size="hero"
          title={bt("기기", "Devices")}
          titleId={titleId}
          action={{ label: bt("그리러 가기", "Start drawing"), to: "/studio/canvas", icon: PenTool }}
        />
        <MultiDeviceSetupVisualStrip />
        <StudioDeviceInputPanel />

        <details className="devices-fold">
          <summary>{bt("기기마다 연결하는 방법", "How to connect each device")}</summary>
          <div className="devices-fold__body grid gap-5 md:grid-cols-2">
            {guides.map(({ title, steps }) => (
              <div key={title}>
                <h3 className="text-sm font-bold text-fg">{title}</h3>
                <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
                  {steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
              </div>
            ))}
          </div>
        </details>

        <section className="space-y-1.5 rounded-2xl border border-line bg-panel p-4 sm:p-5" data-devices-not-connected="true">
          <h2 className="text-base font-bold text-fg">{bt("아직 연결되지 않는 기기", "Not connected yet")}</h2>
          <p className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt("휴대폰, 스마트워치, 전자잉크 태블릿으로는 다른 기기에서 열어 둔 편집기를 조작할 수 없어요. 지금은 편집기를 연 기기에 직접 연결한 것만 쓸 수 있어요.", "Phones, smartwatches and e-ink tablets can't control an editor open on another device. For now, only devices connected to the one running the editor work.")}
          </p>
        </section>

        <LocalBridgeHealthPanel />

        <p className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("내 PC의 그래픽 카드로 AI를 돌리고 싶다면", "Want to run AI on your own graphics card?")}{" "}
          <Link href="/studio/ai-runtime" className="inline-flex min-h-11 items-center font-semibold text-accent underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            {bt("내 컴퓨터로 만들기", "Create on my computer")}
          </Link>
        </p>
      </Container>
    </div>
  );
}

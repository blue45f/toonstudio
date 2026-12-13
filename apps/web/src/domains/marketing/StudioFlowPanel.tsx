/** 소개 화면에서 한 회차를 따라가는 여섯 컷. 옆에 붙는 대본이 같은 내용을 설명한다. */
export type StudioFlowScene = "plan" | "storyboard" | "create" | "review" | "publish" | "collaborate";

const paper = "var(--strip-paper)";
const ink = "currentColor";
const pigment = "var(--strip-pigment)";

function Gull() {
  return (
    <g strokeWidth="2">
      <path fill={paper} d="M-4-2Q-24-12-46-36Q-25-30-3-13L9-2Z" />
      <path fill={paper} d="M-36 6L-25 0Q-9 1 3-4C12-10 16-7 20-1L26 1L19 4C10 5 5 12-10 11L-23 7L-35 10L-31 7Z" />
      <path fill={pigment} d="M21-1L30 2L20 4Z" />
      <circle cx="15" cy="-2" r="1.5" stroke="none" fill={ink} />
      <path fill={paper} d="M5 2Q-1-16-26-23L-60-16L-46-14L-52-10L-24-13L-12 4" />
      <path strokeWidth="1.3" d="M-28-18L-40-16M-7 5L-21 3M-25 5L-31 8" />
    </g>
  );
}

function Page() {
  return (
    <g strokeWidth="2">
      <path fill={paper} d="M-16-21H10L17-14V22H-16Z" />
      <path d="M10-21V-14H17M-10-14H4" />
      <path fill={pigment} d="M-10-8H11V4H-10Z" />
      <path d="M-10 10H10M-10 15H0" />
    </g>
  );
}

function Scene({ scene }: { readonly scene: StudioFlowScene }) {
  switch (scene) {
    case "plan":
      return (
        <>
          <path d="M12 62L83 50M7 73L62 64M33 81L81 70" />
          <g className="studio-strip__moving">
            <g transform="translate(106 47) rotate(-10)"><Gull /></g>
            <g transform="translate(148 64) rotate(-25)"><Page /></g>
          </g>
          <path d="M161 41L170 30M168 47L186 43M175 53L183 55" />
        </>
      );
    case "storyboard":
      return (
        <g transform="rotate(-4 100 54)">
          <path fill={paper} d="M12 19H63L48 88H12ZM69 19H137L120 88H54ZM143 19H188V88H126Z" />
          <path d="M18 38H43M19 44H32M25 68H38M37 29L55 24M138 77L163 69M157 78L177 72" />
          <path fill={pigment} d="M45 36L53 38L44 53L32 61L18 59L21 51L34 48Z" />
          <path fill={ink} d="M72 55Q100 28 126 57Q95 45 72 55Z" />
          <path d="M76 60Q96 73 117 60M76 40L116 32" />
          <g className="studio-strip__moving">
            <circle fill={pigment} cx="99" cy="58" r="11" />
            <circle fill={ink} cx="101" cy="56" r="5" />
            <circle fill={paper} stroke="none" cx="103" cy="53" r="3" />
          </g>
          <g transform="translate(163 49) rotate(13) scale(.85)"><Page /></g>
        </g>
      );
    case "create":
      return (
        <>
          <path d="M13 85L45 76L50 62L71 60L105 80L137 69L178 72M41 90L90 85M56 67L63 68" />
          <g transform="translate(91 57) scale(.84)"><Gull /></g>
          <path d="M19 71Q66 5 125 46" strokeWidth="1.3" strokeDasharray="4 5" />
          <g className="studio-strip__moving">
            <path fill={pigment} d="M111 59L121 42L169 10Q177 7 181 21L132 54Z" />
            <path fill={paper} d="M111 59L121 42L130 54Z" />
            <path d="M121 42L132 54M162 15L173 26M128 43L163 20" />
            <path d="M111 59Q143 45 181 63" strokeWidth="3" />
          </g>
        </>
      );
    case "review":
      return (
        <>
          <path fill={paper} d="M24 19H129V86H24Z" />
          <g transform="translate(76 51) rotate(-6) scale(.66)"><Gull /></g>
          <g transform="translate(100 66) rotate(-20) scale(.65)"><Page /></g>
          <path d="M33 75L59 72M36 66L44 65M33 32H52" />
          <g className="studio-strip__moving">
            <path stroke={pigment} strokeWidth="4" d="M117 51C103 36 72 49 77 72C82 96 133 88 123 57Q118 44 103 45M121 58L144 48" />
            <path fill={pigment} d="M151 17C188 17 188 55 154 55L137 65L141 53C114 42 122 17 151 17Z" />
            <path d="M151 43V29M144 36H158" stroke={paper} strokeWidth="4" />
          </g>
        </>
      );
    case "publish":
      return (
        <>
          <path d="M22 36H47M38 45H53M34 63H48M22 77H57" />
          <g transform="rotate(6 90 54)">
            <rect fill={paper} x="63" y="11" width="53" height="85" rx="8" />
            <path d="M82 17H97M84 89H94M71 25H108V61H71ZM71 67H108V82H71Z" />
            <g transform="translate(97 48) scale(.39)"><Gull /></g>
            <path fill={pigment} d="M72 78L89 72L95 76L104 70L107 72V81H72Z" />
          </g>
          <g className="studio-strip__moving">
            <path fill={pigment} d="M144 21H156V45H168L150 64L132 45H144Z" />
            <path d="M129 65V78H173V65" strokeWidth="4" />
          </g>
        </>
      );
    case "collaborate":
      return (
        <>
          <g transform="rotate(-5 99 51)">
            <rect x="40" y="19" width="105" height="70" rx="5" fill={paper} />
            <path fill={pigment} d="M40 38V24Q40 19 45 19H140Q145 19 145 24V38Z" />
            <path strokeWidth="4" d="M62 12V26M123 12V26" />
            <path strokeWidth="1.7" d="M52 53H59M72 53H79M92 53H99M112 53H119M52 70H59M72 70H79M92 70H99M112 70H119" />
            <g className="studio-strip__moving">
              <path stroke={pigment} strokeWidth="3.5" d="M119 43C94 39 96 65 117 65C138 65 138 43 119 43Z" />
              <path fill={pigment} d="M145 53C180 53 180 93 150 93C122 93 119 53 145 53Z" />
              <path stroke={paper} strokeWidth="4" d="M137 72L145 80L161 63" />
            </g>
          </g>
          <path d="M152 31L166 20M160 42L175 37M32 64L25 68" />
        </>
      );
  }
}

export function StudioFlowPanel({ scene }: { readonly scene: StudioFlowScene }) {
  return (
    <svg viewBox="0 0 200 106" fill="none" stroke={ink} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false">
      <Scene scene={scene} />
    </svg>
  );
}

/**
 * docs/05-design-tokens.md "토큰만 사용" 규칙을 ESLint로 강제한다.
 * 문자열(클래스 이름, style 값 등)에서 다음을 찾으면 오류:
 *  1. hex·rgb·hsl 등 직접 쓴 색
 *  2. 색·radius·그림자·글자 크기의 임의 값 (bg-[#..], rounded-[..], shadow-[..], text-[13px] ...)
 *  3. globals.css에서 비워 둔 Tailwind 기본 이름 (rounded-md, shadow-sm, text-sm, bg-gray-500 ...).
 *     Tailwind는 없는 클래스를 조용히 무시하므로, shadcn 코드를 들여올 때 남는 것을 잡는다.
 * 토큰 정의는 src/app/globals.css에만 있고 CSS 파일은 ESLint 대상이 아니다.
 */

const PALETTE =
  "white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|violet|purple|fuchsia|pink|rose";
const COLOR_UTIL =
  "bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|fill|stroke|divide|decoration|from|via|to|accent|caret|placeholder|shadow";

const CHECKS = [
  {
    re: /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/,
    message: "직접 쓴 hex 색은 금지입니다. globals.css 토큰(예: bg-primary, text-ink)을 쓰세요.",
  },
  {
    re: /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(/,
    message: "직접 쓴 색 함수는 금지입니다. 토큰을 쓰세요.",
  },
  {
    re: new RegExp(`(?:^|[\\s:])(?:${COLOR_UTIL})-\\[(?!length:|\\d)`),
    message: "색 임의 값([..])은 금지입니다. 토큰을 쓰세요.",
  },
  {
    re: /(?:^|[\s:])(?:rounded(?:-[trblse]{1,2})?|shadow|inset-shadow|drop-shadow)-\[/,
    message: "radius·그림자 임의 값은 금지입니다. rounded-{plate|chip|input|card|sheet}, shadow-{sheet|toast}를 쓰세요.",
  },
  {
    re: /(?:^|[\s:])(?:text-\[(?:length:)?\d|leading-\[|tracking-\[|font-\[)/,
    message: "글자 크기·행간·자간 임의 값은 금지입니다. text-{time|title-lg|title|body|body-sm|label|caption}을 쓰세요.",
  },
  {
    re: /(?:^|[\s:])rounded(?:-[trblse]{1,2})?-(?:xs|sm|md|lg|xl|[2-4]xl)\b/,
    message: "Tailwind 기본 radius는 꺼져 있습니다. rounded-{plate|chip|input|card|sheet}를 쓰세요.",
  },
  {
    re: /(?:^|[\s:])shadow-(?:2xs|xs|sm|md|lg|xl|2xl|inner)\b/,
    message: "Tailwind 기본 그림자는 꺼져 있습니다. 그림자는 떠 있는 요소에만 shadow-{sheet|toast}로 씁니다.",
  },
  {
    re: /(?:^|[\s:])text-(?:xs|sm|base|lg|xl|[2-9]xl)\b/,
    message: "Tailwind 기본 글자 크기는 꺼져 있습니다. text-{time|title-lg|title|body|body-sm|label|caption}을 쓰세요.",
  },
  {
    re: new RegExp(
      `(?:^|[\\s:])(?:${COLOR_UTIL})-(?:(?:${PALETTE})(?:-\\d{2,3})?|indigo-(?:50|[2-5]00|[7-9]00|950))\\b`,
    ),
    message: "Tailwind 기본 팔레트는 꺼져 있습니다. 토큰 색(soju, indigo-600/100, ember, plum, ink ...)을 쓰세요.",
  },
];

function check(context, node, text) {
  for (const { re, message } of CHECKS) {
    if (re.test(text)) {
      context.report({ node, message });
      return;
    }
  }
}

const noRawDesignValues = {
  meta: {
    type: "problem",
    docs: { description: "디자인 토큰 밖의 색·radius·그림자·글자 크기 금지" },
    schema: [],
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === "string") check(context, node, node.value);
      },
      TemplateElement(node) {
        check(context, node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

const plugin = {
  meta: { name: "jt-design-tokens" },
  rules: { "no-raw-design-values": noRawDesignValues },
};

export default plugin;

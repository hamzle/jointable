import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jtDesignTokens from "./eslint/jt-design-tokens.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { jt: jtDesignTokens },
    rules: { "jt/no-raw-design-values": "error" },
  },
  // 로그는 src/lib/log를 거친다(JT-906): 한 줄 JSON + 개인정보 마스킹
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/log/**"],
    rules: { "no-console": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 자동 생성 파일 (pnpm gen:types)
    "src/types/database.ts",
  ]),
]);

export default eslintConfig;

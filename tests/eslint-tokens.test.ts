import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: `${__dirname}/..` });

async function messages(className: string) {
  const code = `export const C = () => <div className="${className}" />;\n`;
  const [result] = await eslint.lintText(code, { filePath: "src/__fixture__.tsx" });
  return result.messages.filter((m) => m.ruleId === "jt/no-raw-design-values");
}

describe("jt/no-raw-design-values", () => {
  it.each([
    "bg-[#ffffff]",
    "text-[rgb(0,0,0)]",
    "rounded-[10px]",
    "shadow-[0_1px_2px_black]",
    "text-[13px]",
    "rounded-md",
    "shadow-sm",
    "text-sm",
    "bg-gray-500",
    "hover:text-white",
    "text-indigo-500",
  ])("rejects %s", async (cls) => {
    expect(await messages(cls)).toHaveLength(1);
  });

  it("rejects hex in style values", async () => {
    const code = `export const C = () => <div style={{ color: "#0E6B4D" }} />;\n`;
    const [result] = await eslint.lintText(code, { filePath: "src/__fixture__.tsx" });
    expect(result.messages.some((m) => m.ruleId === "jt/no-raw-design-values")).toBe(true);
  });

  it("accepts token classes and non-visual arbitrary values", async () => {
    expect(
      await messages(
        "bg-primary text-ink text-title rounded-card shadow-sheet text-indigo-600 bg-indigo-100 border-[1.5px] w-[448px] h-12 text-muted-foreground",
      ),
    ).toHaveLength(0);
  });
}, 60_000);

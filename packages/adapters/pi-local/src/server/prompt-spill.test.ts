import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createPiPromptSpill, PI_ARGV_SPILL_THRESHOLD_BYTES } from "./prompt-spill.js";

describe("createPiPromptSpill", () => {
  it("keeps small prompts inline", async () => {
    const spill = createPiPromptSpill({ enabled: true });
    expect(await spill.systemPromptArg("sys")).toBe("sys");
    expect(await spill.userPromptArgs("hello")).toEqual(["hello"]);
    await spill.cleanup();
  });

  it("spills oversized prompts to files and cleans up", async () => {
    const spill = createPiPromptSpill({ enabled: true });
    const big = "é".repeat(PI_ARGV_SPILL_THRESHOLD_BYTES);
    const sys = await spill.systemPromptArg(big);
    const user = await spill.userPromptArgs(big);
    expect(user).toHaveLength(2);
    expect(user[0]!.startsWith("@")).toBe(true);
    const userFile = user[0]!.slice(1);
    expect(readFileSync(userFile, "utf8")).toBe(big);
    expect(readFileSync(sys, "utf8")).toBe(big);
    await spill.cleanup();
    expect(existsSync(userFile)).toBe(false);
  });

  it("never spills when disabled", async () => {
    const spill = createPiPromptSpill({ enabled: false });
    const big = "x".repeat(PI_ARGV_SPILL_THRESHOLD_BYTES * 3);
    expect(await spill.userPromptArgs(big)).toEqual([big]);
    expect(await spill.systemPromptArg(big)).toBe(big);
  });
});

import { describe, expect, it } from "vitest";
import { isAiConnectionCompatible } from "./ai-connections.js";

const grant = { grantId: "00000000-0000-4000-8000-000000000002", connectionId: "00000000-0000-4000-8000-000000000001" };

describe("pi_local gateway connections", () => {
  it("accepts fixed api_key binding with paperclip/ model", () => {
    expect(isAiConnectionCompatible({ provider: "anthropic", method: "api_key", mode: "shared", ...grant }, "pi_local", "paperclip/Sonnet-Daily-Use")).toBe(true);
  });
  it("rejects fixed binding with unrelated model prefix", () => {
    expect(isAiConnectionCompatible({ provider: "anthropic", method: "api_key", mode: "shared", ...grant }, "pi_local", "gpt-4")).toBe(false);
  });
  it("keeps provider-prefixed direct keys", () => {
    expect(isAiConnectionCompatible({ provider: "openai", method: "api_key", mode: "shared", ...grant }, "pi_local", "openai/gpt-5")).toBe(true);
  });
});

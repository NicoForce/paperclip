import { describe, expect, it } from "vitest";
import { parsePiStdoutLine } from "./parse-stdout.js";

const ts = "2026-08-20T10:00:00.000Z";

describe("parsePiStdoutLine message_end", () => {
  it("renders user messages as user transcript entries", () => {
    const line = JSON.stringify({
      type: "message_end",
      message: {
        role: "user",
        content: [{ type: "text", text: "## Paperclip Wake Payload" }],
      },
    });

    expect(parsePiStdoutLine(line, ts)).toEqual([
      { kind: "user", ts, text: "## Paperclip Wake Payload" },
    ]);
  });

  it("does not duplicate tool-result messages", () => {
    const line = JSON.stringify({
      type: "message_end",
      message: {
        role: "toolResult",
        content: [{ type: "text", text: "file contents" }],
      },
    });

    expect(parsePiStdoutLine(line, ts)).toEqual([]);
  });

  it("keeps assistant text and thinking entries", () => {
    const line = JSON.stringify({
      type: "message_end",
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "checking" },
          { type: "text", text: "done" },
        ],
      },
    });

    expect(parsePiStdoutLine(line, ts)).toEqual([
      { kind: "thinking", ts, text: "checking" },
      { kind: "assistant", ts, text: "done" },
    ]);
  });

  it("ignores unsupported message roles", () => {
    const line = JSON.stringify({
      type: "message_end",
      message: { role: "system", content: "internal message" },
    });

    expect(parsePiStdoutLine(line, ts)).toEqual([]);
  });
});

describe("parsePiStdoutLine duplicate suppression", () => {
  const message = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "reasoning" },
      { type: "text", text: "FINAL" },
    ],
  };
  const events = [
    { type: "agent_start" },
    { type: "message_start", message },
    { type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "reasoning" } },
    { type: "message_update", assistantMessageEvent: { type: "thinking_end", content: "reasoning" } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "FIN" } },
    { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "AL" } },
    { type: "message_update", assistantMessageEvent: { type: "text_end", content: "FINAL" } },
    { type: "message_end", message },
    { type: "turn_end", message, toolResults: [] },
    { type: "agent_end", messages: [message] },
  ];

  it("emits streamed assistant text and thinking once", () => {
    const entries = events.flatMap((e) => parsePiStdoutLine(JSON.stringify(e), ts));
    const assistant = entries.filter((e) => e.kind === "assistant").map((e) => (e as { text: string }).text);
    const thinking = entries.filter((e) => e.kind === "thinking").map((e) => (e as { text: string }).text);
    expect(assistant.join("")).toBe("FINAL");
    expect(thinking.join("")).toBe("reasoning");
  });

  it("emits non-streamed final text once across message_end/turn_end/agent_end", () => {
    const entries = events
      .filter((e) => !["message_update"].includes(e.type))
      .flatMap((e) => parsePiStdoutLine(JSON.stringify(e), ts));
    expect(entries.filter((e) => e.kind === "assistant")).toHaveLength(1);
    expect(entries.filter((e) => e.kind === "thinking")).toHaveLength(1);
  });

  it("does not suppress identical text in a later message", () => {
    const run = () =>
      [{ type: "message_start", message }, { type: "message_end", message }]
        .flatMap((e) => parsePiStdoutLine(JSON.stringify(e), ts))
        .filter((e) => e.kind === "assistant");
    expect(run()).toHaveLength(1);
    expect(run()).toHaveLength(1);
  });
});

describe("parsePiStdoutLine tool turn duplicate suppression", () => {
  it("emits assistant text and tool result once across a tool turn", () => {
    const assistant = {
      role: "assistant",
      content: [{ type: "text", text: "Checking files." }, { type: "toolCall", id: "t1", name: "bash" }],
    };
    const toolResult = { role: "toolResult", toolCallId: "t1", content: [{ type: "text", text: "ok" }] };
    const events = [
      { type: "agent_start" },
      { type: "message_start", message: assistant },
      { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "Checking files." } },
      { type: "message_update", assistantMessageEvent: { type: "text_end", content: "Checking files." } },
      { type: "message_end", message: assistant },
      { type: "tool_execution_start", toolCallId: "t1", toolName: "bash", args: {} },
      { type: "tool_execution_end", toolCallId: "t1", toolName: "bash", result: "ok" },
      { type: "message_start", message: toolResult },
      { type: "message_end", message: toolResult },
      { type: "turn_end", message: assistant, toolResults: [toolResult] },
    ];
    const entries = events.flatMap((e) => parsePiStdoutLine(JSON.stringify(e), ts));
    expect(entries.filter((e) => e.kind === "assistant")).toHaveLength(1);
    expect(entries.filter((e) => e.kind === "tool_result")).toHaveLength(1);
  });
});

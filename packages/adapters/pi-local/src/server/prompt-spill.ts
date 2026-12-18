import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Linux caps a single argv/env string at MAX_ARG_STRLEN (128 KiB). Prompts
 * carrying long task histories exceed it and `spawn` fails with E2BIG before
 * Pi starts. Spill anything above this size to a file Pi reads itself.
 */
export const PI_ARGV_SPILL_THRESHOLD_BYTES = 64 * 1024;

export const PI_SPILLED_PROMPT_MESSAGE =
  "Your task instructions and context are in the attached file. Follow them as the user prompt.";

export interface PiPromptSpill {
  /** Value for `--append-system-prompt`: inline text, or a file path when oversized. */
  systemPromptArg(text: string): Promise<string>;
  /** Positional args for the user prompt: inline text, or `@file` plus a short message. */
  userPromptArgs(text: string): Promise<string[]>;
  cleanup(): Promise<void>;
}

export function createPiPromptSpill(options: { enabled: boolean; thresholdBytes?: number }): PiPromptSpill {
  const threshold = options.thresholdBytes ?? PI_ARGV_SPILL_THRESHOLD_BYTES;
  let dir: string | null = null;
  let counter = 0;

  const oversized = (text: string) => options.enabled && Buffer.byteLength(text, "utf8") > threshold;
  const spill = async (name: string, text: string): Promise<string> => {
    if (!dir) dir = await fs.mkdtemp(path.join(os.tmpdir(), "paperclip-pi-prompt-"));
    const file = path.join(dir, `${counter++}-${name}.md`);
    await fs.writeFile(file, text, { encoding: "utf8", mode: 0o600 });
    return file;
  };

  return {
    systemPromptArg: async (text) => (oversized(text) ? spill("system-prompt", text) : text),
    userPromptArgs: async (text) => (oversized(text)
      ? [`@${await spill("prompt", text)}`, PI_SPILLED_PROMPT_MESSAGE]
      : [text]),
    cleanup: async () => {
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      dir = null;
    },
  };
}

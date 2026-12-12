import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../..");
const roots = ["skills", "skills-releases"];

function collect(dir: string, out: string[] = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, out);
    else if (entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

describe("shipped skills", () => {
  it("never instruct agents to add a Paperclip co-author trailer", () => {
    const offenders = roots
      .flatMap((root) => collect(path.join(repoRoot, root)))
      .filter((file) => /MUST add[^\n]*Co-Authored-By: Paperclip/i.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(repoRoot, file));
    expect(offenders).toEqual([]);
  });
});

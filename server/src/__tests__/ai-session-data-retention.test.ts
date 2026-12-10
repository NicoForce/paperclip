import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { aiSessionDataRetentionService, removeAiSessionDataForAgent } from "../services/ai-session-data-retention.js";

const exists = (p: string) => stat(p).then(() => true, () => false);

function fakeDb(agentIds: string[], grantIds: string[], active: boolean) {
  let call = 0;
  const chain = (rows: () => unknown[]) => ({
    from: () => ({ where: () => ({ limit: async () => rows() }) }),
  });
  return {
    select: () => {
      call += 1;
      return chain(() => []);
    },
    _agents: agentIds,
    _grants: grantIds,
    _active: active,
    _call: () => call,
  };
}

describe("ai session data retention", () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
  });

  it("removes agent dir and ignores unsafe ids", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "aisd-"));
    roots.push(root);
    await mkdir(path.join(root, "c1", "a1", "g1", "t1"), { recursive: true });
    expect(await removeAiSessionDataForAgent("c1", "../x", root)).toBe(false);
    expect(await removeAiSessionDataForAgent("c1", "a1", root)).toBe(true);
    expect(await exists(path.join(root, "c1", "a1"))).toBe(false);
  });

  it("removes orphan agent dirs, honors dry run", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "aisd-"));
    roots.push(root);
    const dir = path.join(root, "c1", "a1", "g1", "t1", "opencode");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "auth.json"), "{}");
    const old = new Date(Date.now() - 40 * 86400_000);
    await utimes(dir, old, old);
    const db = fakeDb([], [], false) as never;
    const dry = await aiSessionDataRetentionService(db, { root, maxAgeMs: 1000, dryRun: true }).tick();
    expect(dry.removed).toBe(1);
    expect(await exists(path.join(root, "c1", "a1"))).toBe(true);
    const real = await aiSessionDataRetentionService(db, { root, maxAgeMs: 1000 }).tick();
    expect(real.removed).toBe(1);
    expect(await exists(path.join(root, "c1", "a1"))).toBe(false);
  });
});

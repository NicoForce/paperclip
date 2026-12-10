import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { agents, connectionGrants, heartbeatRuns, type Db } from "@paperclipai/db";
import { resolvePaperclipInstanceRoot } from "../home-paths.js";

export function aiSessionDataRoot(instanceRoot = resolvePaperclipInstanceRoot()) {
  return path.join(instanceRoot, "ai-session-data");
}

const SAFE_SEGMENT = /^[A-Za-z0-9_-]+$/;

export async function removeAiSessionDataForAgent(
  companyId: string,
  agentId: string,
  root = aiSessionDataRoot(),
) {
  if (!SAFE_SEGMENT.test(companyId) || !SAFE_SEGMENT.test(agentId)) return false;
  const dir = path.join(root, companyId, agentId);
  await rm(dir, { recursive: true, force: true });
  return true;
}

async function listDirs(dir: string) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

async function latestMtimeMs(dir: string, depth = 3): Promise<number> {
  let latest = 0;
  try {
    latest = (await stat(dir)).mtimeMs;
    if (depth === 0) return latest;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const child = path.join(dir, entry.name);
      if (entry.isDirectory()) latest = Math.max(latest, await latestMtimeMs(child, depth - 1));
      else latest = Math.max(latest, (await stat(child)).mtimeMs);
    }
  } catch {
    return latest;
  }
  return latest;
}

export type AiSessionDataRetentionResult = {
  checked: number;
  removed: number;
  failed: number;
  skipped: number;
  truncated: boolean;
};

export function aiSessionDataRetentionService(
  db: Db,
  opts: {
    root?: string;
    maxAgeMs: number;
    dryRun?: boolean;
    maxRemovalsPerTick?: number;
    now?: () => number;
    shouldContinue?: () => boolean;
    onRemove?: (dir: string, reason: "orphan_agent" | "orphan_grant" | "stale") => void;
  },
) {
  const root = opts.root ?? aiSessionDataRoot();
  const now = opts.now ?? Date.now;
  const limit = opts.maxRemovalsPerTick ?? 200;
  const shouldContinue = opts.shouldContinue ?? (() => true);

  async function tick(): Promise<AiSessionDataRetentionResult> {
    const result: AiSessionDataRetentionResult = { checked: 0, removed: 0, failed: 0, skipped: 0, truncated: false };
    const remove = async (dir: string, reason: "orphan_agent" | "orphan_grant" | "stale") => {
      if (result.removed >= limit) {
        result.truncated = true;
        return;
      }
      opts.onRemove?.(dir, reason);
      if (opts.dryRun) {
        result.removed += 1;
        return;
      }
      try {
        await rm(path.join(dir, "opencode", "auth.json"), { force: true });
        await rm(dir, { recursive: true, force: true });
        result.removed += 1;
      } catch {
        result.failed += 1;
      }
    };
    for (const companyId of await listDirs(root)) {
      for (const agentId of await listDirs(path.join(root, companyId))) {
        if (!shouldContinue() || result.truncated) return result;
        const agentDir = path.join(root, companyId, agentId);
        const [agent] = await db.select({ id: agents.id }).from(agents).where(eq(agents.id, agentId)).limit(1);
        if (!agent) {
          result.checked += 1;
          await remove(agentDir, "orphan_agent");
          continue;
        }
        const [active] = await db
          .select({ id: heartbeatRuns.id })
          .from(heartbeatRuns)
          .where(and(eq(heartbeatRuns.agentId, agentId), inArray(heartbeatRuns.status, ["queued", "running"])))
          .limit(1);
        for (const grantId of await listDirs(agentDir)) {
          const grantDir = path.join(agentDir, grantId);
          const [grant] = await db
            .select({ id: connectionGrants.id })
            .from(connectionGrants)
            .where(eq(connectionGrants.id, grantId))
            .limit(1);
          if (!grant) {
            result.checked += 1;
            if (active) result.skipped += 1;
            else await remove(grantDir, "orphan_grant");
            continue;
          }
          for (const taskHash of await listDirs(grantDir)) {
            if (!shouldContinue() || result.truncated) return result;
            result.checked += 1;
            if (active) {
              result.skipped += 1;
              continue;
            }
            const taskDir = path.join(grantDir, taskHash);
            if (now() - (await latestMtimeMs(taskDir)) < opts.maxAgeMs) {
              result.skipped += 1;
              continue;
            }
            await remove(taskDir, "stale");
          }
        }
      }
    }
    return result;
  }

  return { tick };
}

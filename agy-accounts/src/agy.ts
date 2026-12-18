import { execFile } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { pathExists } from "./fs.ts";
import type { AccountQuota, QuotaBucket, QuotaGroup } from "./types.ts";

const execFileAsync = promisify(execFile);
const DEFAULT_USAGE_TIMEOUT_MS = 30_000;

type ExecFileFn = (
  file: string,
  args: string[],
  options: { timeoutMs: number },
) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFile: ExecFileFn = async (file, args, options) => {
  const result = await execFileAsync(file, args, {
    encoding: "utf8",
    timeout: options.timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    stdout: result.stdout,
    stderr: result.stderr,
  };
};

export async function resolveAgyBin(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const explicit = env.AGY_BIN?.trim();
  if (explicit) return explicit;

  const localBin = path.join(homedir(), ".local", "bin", "agy");
  if (await pathExists(localBin)) {
    return localBin;
  }
  return "agy";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonPayload(output: string): Record<string, unknown> {
  const trimmed = output.trim();
  if (trimmed.length === 0) {
    throw new Error("agy usage --json 返回空输出。");
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isRecord(parsed)) return parsed;
  } catch {
    // Fall through to line-by-line extraction when CLI prints log lines around JSON.
  }

  const lines = trimmed.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]?.trim();
    if (!line || !line.startsWith("{")) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isRecord(parsed) && "command" in parsed) {
        return parsed;
      }
    } catch {
      continue;
    }
  }

  throw new Error("无法解析 agy usage --json 输出。");
}

function parseBucket(raw: unknown): QuotaBucket | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    typeof raw.name !== "string" ||
    typeof raw.window !== "string" ||
    typeof raw.remaining_fraction !== "number" ||
    !Number.isFinite(raw.remaining_fraction)
  ) {
    return null;
  }

  const clamped = Math.max(0, Math.min(1, raw.remaining_fraction));
  const resetTime =
    typeof raw.reset_time === "string" && raw.reset_time.trim().length > 0
      ? raw.reset_time.trim()
      : null;
  const description =
    typeof raw.description === "string" && raw.description.trim().length > 0
      ? raw.description.trim()
      : null;

  return {
    id: raw.id,
    name: raw.name,
    window: raw.window,
    remainingFraction: clamped,
    percentLeft: Math.round(clamped * 100),
    resetTime,
    description,
  };
}

function parseGroup(raw: unknown): QuotaGroup | null {
  if (!isRecord(raw) || typeof raw.name !== "string" || !Array.isArray(raw.buckets)) {
    return null;
  }
  const buckets = raw.buckets
    .map(parseBucket)
    .filter((bucket): bucket is QuotaBucket => bucket !== null);

  const description =
    typeof raw.description === "string" && raw.description.trim().length > 0
      ? raw.description.trim()
      : null;

  return {
    name: raw.name,
    description,
    buckets,
  };
}

export function parseAgyUsageOutput(
  stdout: string,
  now: Date = new Date(),
): AccountQuota {
  const payload = parseJsonPayload(stdout);

  if (typeof payload.status === "string" && payload.status !== "SUCCESS") {
    const detail =
      typeof payload.response === "string" && payload.response.trim().length > 0
        ? payload.response.trim()
        : payload.status;
    throw new Error(`agy usage 返回失败状态：${detail}`);
  }

  const command = payload.command;
  const data = isRecord(command) ? command.data : null;
  const rawGroups = isRecord(data) && Array.isArray(data.groups) ? data.groups : null;
  if (rawGroups === null) {
    throw new Error("agy usage 输出缺少 command.data.groups 字段。");
  }

  const groups = rawGroups
    .map(parseGroup)
    .filter((group): group is QuotaGroup => group !== null);

  if (groups.length === 0) {
    throw new Error("agy usage 输出中未包含任何额度分组。");
  }

  return {
    version: 1,
    groups,
    updatedAt: now.toISOString(),
  };
}

export async function fetchAgyQuota(
  options: {
    agyBin?: string;
    timeoutMs?: number;
    exec?: ExecFileFn;
    now?: Date;
  } = {},
): Promise<AccountQuota> {
  const agyBin = options.agyBin ?? (await resolveAgyBin());
  const exec = options.exec ?? defaultExecFile;
  const timeoutMs = options.timeoutMs ?? DEFAULT_USAGE_TIMEOUT_MS;

  try {
    const { stdout } = await exec(agyBin, ["usage", "--json"], { timeoutMs });
    return parseAgyUsageOutput(stdout, options.now);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("agy usage")) {
      throw error;
    }
    const err = error as Error & { stderr?: string; stdout?: string; code?: string | number };
    if (err.code === "ENOENT") {
      throw new Error(`未找到 agy 命令（${agyBin}），请确认已安装 Antigravity CLI。`);
    }
    const detail =
      typeof err.stderr === "string" && err.stderr.trim().length > 0
        ? err.stderr.trim().split(/\r?\n/).slice(-3).join(" | ")
        : err instanceof Error
          ? err.message
          : String(error);
    throw new Error(`查询 agy quota 失败：${detail}`);
  }
}

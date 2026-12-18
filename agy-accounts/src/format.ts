import chalk from "chalk";
import type {
  AccountQuota,
  AccountSummary,
  QuotaBucket,
  QuotaGroup,
} from "./types.ts";

const BAR_WIDTH = 20;

export function renderProgressBar(percentLeft: number, width = BAR_WIDTH): string {
  const clamped = Math.max(0, Math.min(100, Math.round(percentLeft)));
  const filled = Math.round((clamped / 100) * width);
  const empty = Math.max(0, width - filled);
  const bar = `${"█".repeat(filled)}${"░".repeat(empty)}`;
  return colorizeByPercent(clamped, bar);
}

function colorizeByPercent(percentLeft: number, text: string): string {
  if (percentLeft <= 10) return chalk.red(text);
  if (percentLeft <= 25) return chalk.yellow(text);
  if (percentLeft <= 50) return chalk.cyan(text);
  return chalk.green(text);
}

function formatPercentBadge(percentLeft: number): string {
  const label = `${percentLeft}%`.padStart(4);
  if (percentLeft === 0) return `${chalk.bgRed.white.bold(` ${label} `)} ${chalk.red.bold("EMPTY")}`;
  if (percentLeft <= 10) return `${chalk.red.bold(label)} ${chalk.red.bold("LOW")}`;
  if (percentLeft <= 25) return `${chalk.yellow.bold(label)} ${chalk.yellow.bold("LOW")}`;
  if (percentLeft <= 50) return chalk.cyan.bold(label);
  return chalk.green.bold(label);
}

function formatWindowLabel(bucket: QuotaBucket): string {
  const w = bucket.window.toLowerCase();
  if (w === "5h") return "5h";
  if (w === "weekly") return "weekly";
  return bucket.window;
}

export function formatRelativeDuration(targetIso: string, now: Date = new Date()): string | null {
  const target = new Date(targetIso);
  if (Number.isNaN(target.getTime())) return null;

  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) return "now";

  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `in ${days}d ${hours}h` : `in ${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `in ${hours}h ${minutes}m` : `in ${hours}h`;
  }
  return `in ${minutes}m`;
}

export function formatDateTime(value: string | null): string {
  if (value === null || value.trim().length === 0) return "unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hour = pad(date.getHours());
  const minute = pad(date.getMinutes());
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

function formatResetTime(resetTime: string | null, now: Date): string {
  if (resetTime === null) return chalk.dim("full");
  const date = new Date(resetTime);
  if (Number.isNaN(date.getTime())) return chalk.dim(`resets ${resetTime}`);

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timePart = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const formatted = sameDay
    ? timePart
    : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${timePart}`;

  const relative = formatRelativeDuration(resetTime, now);
  return relative !== null
    ? chalk.dim(`resets ${formatted} (${relative})`)
    : chalk.dim(`resets ${formatted}`);
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function sortBuckets(buckets: QuotaBucket[]): QuotaBucket[] {
  const rank = (window: string): number => {
    const w = window.toLowerCase();
    if (w === "5h") return 0;
    if (w === "weekly") return 1;
    return 2;
  };
  return [...buckets].sort((a, b) => rank(a.window) - rank(b.window));
}

export function renderQuotaGroups(
  quota: AccountQuota,
  options: { indent?: string; now?: Date } = {},
): string[] {
  const indent = options.indent ?? "  ";
  const now = options.now ?? new Date();
  const lines: string[] = [];

  for (const group of quota.groups) {
    lines.push(`${indent}${chalk.bold.white(group.name)}`);
    const buckets = sortBuckets(group.buckets);
    for (const bucket of buckets) {
      const label = formatWindowLabel(bucket).padEnd(7);
      const bar = renderProgressBar(bucket.percentLeft);
      const percent = formatPercentBadge(bucket.percentLeft);
      const reset = formatResetTime(bucket.resetTime, now);
      lines.push(`${indent}  ${chalk.dim(label)} ${bar} ${percent}  ${reset}`);
    }
  }

  return lines;
}

export function renderQuotaCard(
  title: string,
  quota: AccountQuota,
  options: {
    subtitle?: string | null;
    isActive?: boolean;
    now?: Date;
  } = {},
): string {
  const marker = options.isActive ? chalk.green.bold("*") : " ";
  const activeTag = options.isActive ? chalk.green("  active") : "";
  const subtitle = options.subtitle ? chalk.dim(`  ${options.subtitle}`) : "";
  const lines = [
    `${marker} ${chalk.bold(title)}${activeTag}${subtitle}`,
    ...renderQuotaGroups(quota, { indent: "  ", ...(options.now ? { now: options.now } : {}) }),
    `  ${chalk.dim(`updated ${formatDateTime(quota.updatedAt)}`)}`,
  ];
  return lines.join("\n");
}

export function renderAccountSummaries(
  summaries: AccountSummary[],
  options: {
    liveFingerprint?: string | null;
    now?: Date;
  } = {},
): string {
  if (summaries.length === 0) {
    return "暂无已保存的 agy 账号。可先运行 bun cli save [alias] 保存当前账号。";
  }

  const now = options.now ?? new Date();
  const cards = summaries.map((item) => {
    const marker = item.isActive ? chalk.green.bold("*") : " ";
    const name = item.isActive ? chalk.bold.green(item.alias) : chalk.bold(item.alias);
    const badges: string[] = [];
    if (item.isActive) badges.push(chalk.green("active"));
    if (item.meta?.email) badges.push(chalk.dim(item.meta.email));
    if (!item.hasAuth) {
      badges.push(chalk.red("凭证缺失"));
    } else if (
      options.liveFingerprint !== undefined &&
      options.liveFingerprint !== null &&
      item.meta?.fingerprint === options.liveFingerprint
    ) {
      badges.push(chalk.cyan("Keychain 已匹配"));
    }

    const header =
      badges.length > 0 ? `${marker} ${name}  ${badges.join(chalk.dim(" · "))}` : `${marker} ${name}`;

    const lines = [header];
    if (item.quota !== null) {
      lines.push(...renderQuotaGroups(item.quota, { indent: "  ", now }));
      lines.push(`  ${chalk.dim(`updated ${formatDateTime(item.quota.updatedAt)}`)}`);
    } else {
      lines.push(`  ${chalk.dim("未查询 quota（运行 bun cli quota 获取）")}`);
    }
    return lines.join("\n");
  });

  return cards.join("\n\n");
}

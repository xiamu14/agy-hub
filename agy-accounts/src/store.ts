import { mkdir } from "node:fs/promises";
import { pathExists, readJsonIfExists, removePath, writeJsonAtomic } from "./fs.ts";
import { secretFingerprint } from "./keychain.ts";
import {
  accountAuthPath,
  accountHome,
  accountMetaPath,
  accountQuotaPath,
  accountsRoot,
  accountsStatePath,
} from "./paths.ts";
import type {
  AccountMeta,
  AccountQuota,
  AccountsState,
  AccountSummary,
  KeychainSecret,
  QuotaBucket,
  QuotaGroup,
  StoredAuth,
} from "./types.ts";

const ALIAS_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._@-]{0,63}$/;

export function assertAlias(alias: string): string {
  const trimmed = alias.trim();
  if (!ALIAS_PATTERN.test(trimmed)) {
    throw new Error(
      `无效的账号别名 "${alias}"。仅允许字母、数字、点、下划线、@ 和连字符，长度 1-64。`,
    );
  }
  return trimmed;
}

export function emptyState(now: string = new Date().toISOString()): AccountsState {
  return {
    version: 1,
    accounts: [],
    activeAccount: null,
    updatedAt: now,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStoredAuth(value: unknown): value is StoredAuth {
  if (!isRecord(value)) return false;
  return (
    value.version === 1 &&
    typeof value.service === "string" &&
    typeof value.account === "string" &&
    (value.encoding === "utf8" || value.encoding === "hex") &&
    typeof value.value === "string" &&
    typeof value.fingerprint === "string" &&
    typeof value.savedAt === "string"
  );
}

function isAccountMeta(value: unknown): value is AccountMeta {
  if (!isRecord(value)) return false;
  return (
    typeof value.alias === "string" &&
    (typeof value.email === "string" || value.email === null) &&
    typeof value.fingerprint === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  );
}

function isQuotaBucket(value: unknown): value is QuotaBucket {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.window === "string" &&
    typeof value.remainingFraction === "number" &&
    typeof value.percentLeft === "number" &&
    (typeof value.resetTime === "string" || value.resetTime === null) &&
    (typeof value.description === "string" || value.description === null)
  );
}

function isQuotaGroup(value: unknown): value is QuotaGroup {
  if (!isRecord(value)) return false;
  return (
    typeof value.name === "string" &&
    (typeof value.description === "string" || value.description === null) &&
    Array.isArray(value.buckets) &&
    value.buckets.every(isQuotaBucket)
  );
}

function isAccountQuota(value: unknown): value is AccountQuota {
  if (!isRecord(value)) return false;
  return (
    value.version === 1 &&
    Array.isArray(value.groups) &&
    value.groups.every(isQuotaGroup) &&
    typeof value.updatedAt === "string"
  );
}

function isAccountsState(value: unknown): value is AccountsState {
  if (!isRecord(value)) return false;
  if (value.version !== 1) return false;
  if (!Array.isArray(value.accounts)) return false;
  if (value.activeAccount !== null && typeof value.activeAccount !== "string") return false;
  if (typeof value.updatedAt !== "string") return false;
  return value.accounts.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.alias === "string" &&
      typeof entry.createdAt === "string",
  );
}

export class AccountStore {
  constructor(private readonly appHome: string) {}

  async loadState(): Promise<AccountsState> {
    const raw = await readJsonIfExists(accountsStatePath(this.appHome));
    if (raw === null) return emptyState();
    if (!isAccountsState(raw)) {
      throw new Error(`账号状态文件损坏：${accountsStatePath(this.appHome)}`);
    }
    return raw;
  }

  async saveState(state: AccountsState): Promise<void> {
    await writeJsonAtomic(accountsStatePath(this.appHome), {
      ...state,
      updatedAt: new Date().toISOString(),
    });
  }

  async hasAccount(alias: string): Promise<boolean> {
    const state = await this.loadState();
    return state.accounts.some((record) => record.alias === alias);
  }

  async readAuth(alias: string): Promise<StoredAuth | null> {
    const raw = await readJsonIfExists(accountAuthPath(this.appHome, alias));
    if (raw === null) return null;
    if (!isStoredAuth(raw)) {
      throw new Error(`账号 ${alias} 的凭证文件格式无效。`);
    }
    return raw;
  }

  async readMeta(alias: string): Promise<AccountMeta | null> {
    const raw = await readJsonIfExists(accountMetaPath(this.appHome, alias));
    if (raw === null) return null;
    return isAccountMeta(raw) ? raw : null;
  }

  async readQuota(alias: string): Promise<AccountQuota | null> {
    const raw = await readJsonIfExists(accountQuotaPath(this.appHome, alias));
    if (raw === null) return null;
    return isAccountQuota(raw) ? raw : null;
  }

  async writeQuota(alias: string, quota: AccountQuota): Promise<void> {
    const normalized = assertAlias(alias);
    await writeJsonAtomic(accountQuotaPath(this.appHome, normalized), quota);
  }

  async saveAccountSecret(options: {
    alias: string;
    service: string;
    account: string;
    secret: KeychainSecret;
    email: string | null;
  }): Promise<{ created: boolean; meta: AccountMeta }> {
    const alias = assertAlias(options.alias);
    const now = new Date().toISOString();
    const fingerprint = secretFingerprint(options.secret);

    await mkdir(accountsRoot(this.appHome), { recursive: true });
    await mkdir(accountHome(this.appHome, alias), { recursive: true, mode: 0o700 });

    const storedAuth: StoredAuth = {
      version: 1,
      service: options.service,
      account: options.account,
      encoding: options.secret.encoding,
      value: options.secret.value,
      fingerprint,
      savedAt: now,
    };
    await writeJsonAtomic(accountAuthPath(this.appHome, alias), storedAuth, {
      mode: 0o600,
    });

    const existingMeta = await this.readMeta(alias);
    const meta: AccountMeta = {
      alias,
      email: options.email ?? existingMeta?.email ?? null,
      fingerprint,
      createdAt: existingMeta?.createdAt ?? now,
      updatedAt: now,
    };
    await writeJsonAtomic(accountMetaPath(this.appHome, alias), meta);

    const state = await this.loadState();
    const exists = state.accounts.some((record) => record.alias === alias);
    if (!exists) {
      state.accounts.push({ alias, createdAt: now });
      await this.saveState(state);
    }

    return { created: !exists, meta };
  }

  async setActive(alias: string | null): Promise<void> {
    const state = await this.loadState();
    if (alias !== null && !state.accounts.some((record) => record.alias === alias)) {
      throw new Error(`未找到账号 ${alias}。`);
    }
    state.activeAccount = alias;
    await this.saveState(state);
  }

  async deleteAccount(alias: string): Promise<void> {
    const state = await this.loadState();
    if (!state.accounts.some((record) => record.alias === alias)) {
      throw new Error(`未找到账号 ${alias}。`);
    }
    state.accounts = state.accounts.filter((record) => record.alias !== alias);
    if (state.activeAccount === alias) {
      state.activeAccount = null;
    }
    await removePath(accountHome(this.appHome, alias));
    await this.saveState(state);
  }

  async listSummaries(): Promise<AccountSummary[]> {
    const state = await this.loadState();
    const summaries: AccountSummary[] = [];
    for (const record of state.accounts) {
      const [hasAuth, meta, quota] = await Promise.all([
        pathExists(accountAuthPath(this.appHome, record.alias)),
        this.readMeta(record.alias),
        this.readQuota(record.alias),
      ]);
      summaries.push({
        alias: record.alias,
        isActive: state.activeAccount === record.alias,
        hasAuth,
        meta,
        quota,
      });
    }
    return summaries;
  }
}

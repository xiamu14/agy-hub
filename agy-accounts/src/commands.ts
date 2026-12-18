import chalk from "chalk";
import {
  renderAccountSummaries,
  renderQuotaCard,
} from "./format.ts";
import {
  extractEmailFromSecret,
  secretFingerprint,
} from "./keychain.ts";
import { withLock } from "./lock.ts";
import {
  createSpinner,
  inputText,
  selectAlias,
  selectAliases,
} from "./prompt.ts";
import { AccountStore, assertAlias } from "./store.ts";
import type {
  AccountQuota,
  AccountSummary,
  CommandContext,
  KeychainSecret,
} from "./types.ts";

function validateAlias(value: string | undefined): string | undefined {
  if (value === undefined || value.trim().length === 0) {
    return "请输入账号别名。";
  }
  try {
    assertAlias(value);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function findMatchingSavedAccount(
  summaries: AccountSummary[],
  fingerprint: string,
  email: string | null,
): AccountSummary | null {
  const byFingerprint = summaries.find(
    (item) => item.meta?.fingerprint === fingerprint,
  );
  if (byFingerprint !== undefined) return byFingerprint;

  if (email !== null) {
    const normalized = email.toLowerCase();
    const byEmail = summaries.find(
      (item) => item.meta?.email?.toLowerCase() === normalized,
    );
    if (byEmail !== undefined) return byEmail;
  }

  return null;
}

async function syncLiveSecretBackToActive(
  store: AccountStore,
  context: CommandContext,
  activeAlias: string,
): Promise<boolean> {
  const liveSecret = await context.keychain.readSecret();
  if (liveSecret === null) return false;

  const stored = await store.readAuth(activeAlias);
  const liveFingerprint = secretFingerprint(liveSecret);
  if (stored !== null && stored.fingerprint === liveFingerprint) {
    return false;
  }

  await store.saveAccountSecret({
    alias: activeAlias,
    service: context.keychain.service,
    account: context.keychain.account,
    secret: liveSecret,
    email: extractEmailFromSecret(liveSecret),
  });
  return true;
}

export async function saveCommand(
  context: CommandContext,
  alias?: string,
): Promise<void> {
  await withLock(context.appHome, async () => {
    const store = new AccountStore(context.appHome);
    const liveSecret = await context.keychain.readSecret();
    if (liveSecret === null) {
      throw new Error(
        `当前未检测到 agy 登录凭证（Keychain: ${context.keychain.service}/${context.keychain.account}）。请先登录 agy 后再保存。`,
      );
    }

    const email = extractEmailFromSecret(liveSecret);
    const fingerprint = secretFingerprint(liveSecret);
    const summaries = await store.listSummaries();

    let targetAlias: string;
    if (alias !== undefined) {
      targetAlias = assertAlias(alias);
    } else {
      const matched = findMatchingSavedAccount(summaries, fingerprint, email);
      if (matched !== null) {
        await store.saveAccountSecret({
          alias: matched.alias,
          service: context.keychain.service,
          account: context.keychain.account,
          secret: liveSecret,
          email,
        });
        await store.setActive(matched.alias);
        context.stdout.write(`已更新并激活账号 ${matched.alias}。\n`);
        return;
      }

      const placeholder = email ?? `account-${summaries.length + 1}`;
      targetAlias = assertAlias(
        await inputText("请输入账号别名", placeholder, validateAlias),
      );
    }

    const { created } = await store.saveAccountSecret({
      alias: targetAlias,
      service: context.keychain.service,
      account: context.keychain.account,
      secret: liveSecret,
      email,
    });
    await store.setActive(targetAlias);

    context.stdout.write(
      created
        ? `已保存并激活账号 ${targetAlias}。\n`
        : `已更新并激活账号 ${targetAlias}。\n`,
    );
  });
}

export async function listCommand(context: CommandContext): Promise<void> {
  const store = new AccountStore(context.appHome);
  const summaries = await store.listSummaries();

  let liveFingerprint: string | null = null;
  try {
    const liveSecret = await context.keychain.readSecret();
    liveFingerprint = liveSecret === null ? null : secretFingerprint(liveSecret);
  } catch {
    liveFingerprint = null;
  }

  context.stdout.write(
    `${renderAccountSummaries(summaries, { liveFingerprint })}\n`,
  );

  if (
    summaries.length > 0 &&
    liveFingerprint !== null &&
    !summaries.some((item) => item.meta?.fingerprint === liveFingerprint)
  ) {
    context.stdout.write(
      chalk.yellow(
        "\n提示：当前 Keychain 中的凭证尚未保存或已被更新，可运行 bun cli save 同步。\n",
      ),
    );
  }
}

async function resolveTargetAlias(
  store: AccountStore,
  alias: string | undefined,
  actionLabel: string,
): Promise<string> {
  const summaries = await store.listSummaries();
  if (summaries.length === 0) {
    throw new Error(`没有可${actionLabel}的账号。请先运行 bun cli save 保存当前账号。`);
  }

  if (alias !== undefined) {
    const normalized = assertAlias(alias);
    if (!summaries.some((item) => item.alias === normalized)) {
      throw new Error(`未找到账号 ${normalized}。`);
    }
    return normalized;
  }

  return await selectAlias(
    `请选择要${actionLabel}的账号`,
    summaries.map((item) => ({
      alias: item.alias,
      ...(item.isActive
        ? { hint: item.meta?.email ? `当前激活 · ${item.meta.email}` : "当前激活" }
        : item.meta?.email
          ? { hint: item.meta.email }
          : {}),
    })),
  );
}

export async function activeCommand(
  context: CommandContext,
  alias?: string,
): Promise<void> {
  await withLock(context.appHome, async () => {
    const store = new AccountStore(context.appHome);
    const state = await store.loadState();
    const target = await resolveTargetAlias(store, alias, "切换");

    const storedAuth = await store.readAuth(target);
    if (storedAuth === null) {
      throw new Error(`账号 ${target} 缺少凭证文件，无法切换。`);
    }

    let syncedPrevious: string | null = null;
    if (
      state.activeAccount !== null &&
      state.activeAccount !== target &&
      (await store.hasAccount(state.activeAccount))
    ) {
      const updated = await syncLiveSecretBackToActive(
        store,
        context,
        state.activeAccount,
      );
      if (updated) {
        syncedPrevious = state.activeAccount;
      }
    }

    const secret: KeychainSecret = {
      encoding: storedAuth.encoding,
      value: storedAuth.value,
    };
    await context.keychain.writeSecret(secret);
    await store.setActive(target);

    if (syncedPrevious !== null) {
      context.stdout.write(`已回写旧账号 ${syncedPrevious} 的最新凭证。\n`);
    }
    context.stdout.write(`已切换 agy CLI 账号为 ${target}。\n`);
  });
}

export async function deactiveCommand(context: CommandContext): Promise<void> {
  await withLock(context.appHome, async () => {
    const store = new AccountStore(context.appHome);
    const state = await store.loadState();

    if (
      state.activeAccount !== null &&
      (await store.hasAccount(state.activeAccount))
    ) {
      const updated = await syncLiveSecretBackToActive(
        store,
        context,
        state.activeAccount,
      );
      if (updated) {
        context.stdout.write(`已回写当前账号 ${state.activeAccount} 的最新凭证。\n`);
      }
    }

    await context.keychain.deleteSecret();
    await store.setActive(null);
    context.stdout.write("已退出当前 agy CLI 账号。\n");
  });
}

export async function deleteCommand(
  context: CommandContext,
  alias?: string,
): Promise<void> {
  await withLock(context.appHome, async () => {
    const store = new AccountStore(context.appHome);
    const target = await resolveTargetAlias(store, alias, "删除");
    await store.deleteAccount(target);
    context.stdout.write(`已删除账号 ${target}。\n`);
  });
}

export type QuotaCommandOptions = {
  alias?: string | undefined;
  select?: boolean | undefined;
  current?: boolean | undefined;
};

export async function quotaCommand(
  context: CommandContext,
  options: QuotaCommandOptions = {},
): Promise<void> {
  if (options.current) {
    await queryCurrentAccountQuota(context);
    return;
  }

  await withLock(context.appHome, async () => {
    const store = new AccountStore(context.appHome);
    const state = await store.loadState();
    const summaries = await store.listSummaries();
    if (summaries.length === 0) {
      throw new Error(
        "暂无已保存的账号。请先运行 bun cli save [alias] 保存账号，或使用 bun cli quota --current 查询当前登录账号。",
      );
    }

    let targets: string[];
    if (options.alias !== undefined) {
      targets = [await resolveTargetAlias(store, options.alias, "查询 quota")];
    } else if (options.select) {
      targets = await selectAliases(
        "请选择要查询 quota 的账号",
        summaries.map((item) => ({
          alias: item.alias,
          ...(item.isActive
            ? { hint: item.meta?.email ? `当前激活 · ${item.meta.email}` : "当前激活" }
            : item.meta?.email
              ? { hint: item.meta.email }
              : {}),
        })),
      );
    } else {
      targets = summaries.map((item) => item.alias);
    }

    let originalLiveSecret = await context.keychain.readSecret();
    let currentKeychainFp =
      originalLiveSecret === null ? null : secretFingerprint(originalLiveSecret);

    if (
      state.activeAccount !== null &&
      originalLiveSecret !== null &&
      (await store.hasAccount(state.activeAccount))
    ) {
      await syncLiveSecretBackToActive(store, context, state.activeAccount);
    }

    const originalAccountAlias =
      currentKeychainFp === null
        ? null
        : (summaries.find((item) => item.meta?.fingerprint === currentKeychainFp)?.alias ??
          state.activeAccount);

    const spin = createSpinner(Boolean(context.stdout.isTTY));
    const results: Array<{ alias: string; email: string | null; isActive: boolean; quota: AccountQuota }> = [];
    const failures: Array<{ alias: string; error: string }> = [];
    let keychainMutated = false;

    try {
      spin.start(`正在查询 ${targets[0] ?? ""} 的 quota...`);
      for (let i = 0; i < targets.length; i += 1) {
        const alias = targets[i]!;
        spin.message(`正在查询 (${i + 1}/${targets.length}) ${alias}...`);

        const storedAuth = await store.readAuth(alias);
        if (storedAuth === null) {
          failures.push({ alias, error: "缺少凭证文件" });
          continue;
        }

        const storedSecret: KeychainSecret = {
          encoding: storedAuth.encoding,
          value: storedAuth.value,
        };

        if (currentKeychainFp !== storedAuth.fingerprint) {
          await context.keychain.writeSecret(storedSecret);
          currentKeychainFp = storedAuth.fingerprint;
          keychainMutated = true;
        }

        try {
          const quota = await context.fetchQuota();
          await store.writeQuota(alias, quota);

          const afterSecret = await context.keychain.readSecret();
          if (afterSecret !== null) {
            const afterFp = secretFingerprint(afterSecret);
            currentKeychainFp = afterFp;
            if (afterFp !== storedAuth.fingerprint) {
              await store.saveAccountSecret({
                alias,
                service: context.keychain.service,
                account: context.keychain.account,
                secret: afterSecret,
                email: extractEmailFromSecret(afterSecret),
              });
              if (alias === originalAccountAlias) {
                originalLiveSecret = afterSecret;
              }
            }
          }

          const meta = await store.readMeta(alias);
          results.push({
            alias,
            email: meta?.email ?? null,
            isActive: state.activeAccount === alias,
            quota,
          });
        } catch (error) {
          failures.push({
            alias,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      spin.stop(
        failures.length === 0
          ? `已完成 ${results.length} 个账号的 quota 查询。`
          : `查询完成：成功 ${results.length} 个，失败 ${failures.length} 个。`,
      );
    } finally {
      if (keychainMutated) {
        if (originalLiveSecret === null) {
          await context.keychain.deleteSecret();
        } else {
          await context.keychain.writeSecret(originalLiveSecret);
        }
      }
    }

    if (results.length > 0) {
      const rendered = results
        .map((item) =>
          renderQuotaCard(item.alias, item.quota, {
            subtitle: item.email,
            isActive: item.isActive,
          }),
        )
        .join("\n\n");
      context.stdout.write(`${rendered}\n`);
    }

    if (failures.length > 0) {
      if (results.length > 0) {
        context.stdout.write("\n");
      }
      for (const failure of failures) {
        context.stderr.write(
          `${chalk.red("✗")} ${chalk.bold(failure.alias)}: ${failure.error}\n`,
        );
      }
      if (results.length === 0) {
        throw new Error(`quota 查询全部失败（${failures.length} 个）。`);
      }
    }
  });
}

async function queryCurrentAccountQuota(context: CommandContext): Promise<void> {
  const liveSecret = await context.keychain.readSecret();
  if (liveSecret === null) {
    throw new Error(
      `当前未检测到 agy 登录凭证（Keychain: ${context.keychain.service}/${context.keychain.account}）。请先登录 agy。`,
    );
  }

  const spin = createSpinner(Boolean(context.stdout.isTTY));
  spin.start("正在查询当前 agy 账号的 quota...");
  let quota: AccountQuota;
  try {
    quota = await context.fetchQuota();
    spin.stop("查询完成。");
  } catch (error) {
    spin.stop("查询失败。");
    throw error;
  }

  const store = new AccountStore(context.appHome);
  const state = await store.loadState();
  const summaries = await store.listSummaries();
  const liveFp = secretFingerprint(liveSecret);
  const email = extractEmailFromSecret(liveSecret);
  const matched =
    summaries.find((item) => item.meta?.fingerprint === liveFp) ??
    (state.activeAccount !== null
      ? summaries.find((item) => item.alias === state.activeAccount)
      : undefined) ??
    null;

  if (matched !== null) {
    await store.writeQuota(matched.alias, quota);
  }

  const title = matched?.alias ?? "current";
  const subtitle = matched?.meta?.email ?? email;
  context.stdout.write(
    `${renderQuotaCard(title, quota, {
      subtitle,
      isActive: true,
    })}\n`,
  );
}

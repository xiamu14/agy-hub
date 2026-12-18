import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import {
  activeCommand,
  deactiveCommand,
  deleteCommand,
  listCommand,
  quotaCommand,
  saveCommand,
} from "../src/commands.ts";
import { accountAuthPath } from "../src/paths.ts";
import { AccountStore } from "../src/store.ts";
import type {
  AccountQuota,
  CommandContext,
  FetchQuotaFn,
  KeychainSecret,
  KeychainStore,
} from "../src/types.ts";

class FakeKeychainStore implements KeychainStore {
  readonly service = "gemini";
  readonly account = "antigravity";
  current: KeychainSecret | null;

  constructor(initial: KeychainSecret | null = null) {
    this.current = initial;
  }

  async readSecret(): Promise<KeychainSecret | null> {
    return this.current === null ? null : { ...this.current };
  }

  async writeSecret(secret: KeychainSecret): Promise<void> {
    this.current = { ...secret };
  }

  async deleteSecret(): Promise<boolean> {
    if (this.current === null) return false;
    this.current = null;
    return true;
  }
}

function makeQuota(geminiPercent: number): AccountQuota {
  return {
    version: 1,
    updatedAt: "2026-12-10T01:00:00.000Z",
    groups: [
      {
        name: "Gemini Models",
        description: null,
        buckets: [
          {
            id: "gemini-5h",
            name: "Five Hour Limit Remaining",
            window: "5h",
            remainingFraction: geminiPercent / 100,
            percentLeft: geminiPercent,
            resetTime: "2026-12-10T05:18:57Z",
            description: null,
          },
        ],
      },
    ],
  };
}

function createContext(
  appHome: string,
  keychain: FakeKeychainStore,
  fetchQuota: FetchQuotaFn = async () => makeQuota(80),
): { context: CommandContext; readStdout: () => string; readStderr: () => string } {
  const chunks: string[] = [];
  const errChunks: string[] = [];
  const stdout = new PassThrough();
  stdout.on("data", (chunk: Buffer) => {
    chunks.push(chunk.toString("utf8"));
  });
  const stderr = new PassThrough();
  stderr.on("data", (chunk: Buffer) => {
    errChunks.push(chunk.toString("utf8"));
  });
  const stdin = new PassThrough();

  return {
    context: {
      appHome,
      keychain,
      fetchQuota,
      stdout: stdout as unknown as NodeJS.WriteStream,
      stderr: stderr as unknown as NodeJS.WriteStream,
      stdin: stdin as unknown as NodeJS.ReadStream,
    },
    readStdout: () => chunks.join(""),
    readStderr: () => errChunks.join(""),
  };
}

describe("agy-account CLI commands", () => {
  let appHome = "";

  beforeEach(async () => {
    appHome = await mkdtemp(path.join(tmpdir(), "agy-account-test-"));
  });

  afterEach(async () => {
    if (appHome !== "") {
      await rm(appHome, { recursive: true, force: true });
    }
  });

  test("save fails when keychain has no credential", async () => {
    const keychain = new FakeKeychainStore(null);
    const { context } = createContext(appHome, keychain);
    await expect(saveCommand(context, "work")).rejects.toThrow("当前未检测到 agy 登录凭证");
  });

  test("save stores secret with 0600 permissions and marks active", async () => {
    const secret: KeychainSecret = {
      encoding: "utf8",
      value: JSON.stringify({ email: "work@example.com", refresh_token: "1//work" }),
    };
    const keychain = new FakeKeychainStore(secret);
    const { context, readStdout } = createContext(appHome, keychain);

    await saveCommand(context, "work");

    expect(readStdout()).toContain("已保存并激活账号 work");
    const authFile = accountAuthPath(appHome, "work");
    const info = await stat(authFile);
    expect(info.mode & 0o777).toBe(0o600);

    const store = new AccountStore(appHome);
    const state = await store.loadState();
    expect(state.activeAccount).toBe("work");
    const meta = await store.readMeta("work");
    expect(meta?.email).toBe("work@example.com");
  });

  test("active switches keychain secret and persists rotated token of previous account", async () => {
    const workV1: KeychainSecret = {
      encoding: "utf8",
      value: JSON.stringify({ email: "work@example.com", refresh_token: "1//work-v1" }),
    };
    const personalBinary: KeychainSecret = {
      encoding: "hex",
      value: Buffer.from("binary\nsecret\x00personal", "utf8").toString("hex"),
    };

    const keychain = new FakeKeychainStore(workV1);
    const saveWork = createContext(appHome, keychain);
    await saveCommand(saveWork.context, "work");

    keychain.current = personalBinary;
    const savePersonal = createContext(appHome, keychain);
    await saveCommand(savePersonal.context, "personal");

    // Switch back to work
    const toWork = createContext(appHome, keychain);
    await activeCommand(toWork.context, "work");
    expect(keychain.current).toEqual(workV1);

    // Simulate agy rotating work's token in Keychain
    const workV2: KeychainSecret = {
      encoding: "utf8",
      value: JSON.stringify({ email: "work@example.com", refresh_token: "1//work-v2" }),
    };
    keychain.current = workV2;

    // Switch to personal -> should persist workV2 back to work's auth.json
    const toPersonal = createContext(appHome, keychain);
    await activeCommand(toPersonal.context, "personal");
    expect(toPersonal.readStdout()).toContain("已回写旧账号 work 的最新凭证");
    expect(keychain.current).toEqual(personalBinary);

    // Switch back to work -> should restore workV2, not stale workV1
    const backToWork = createContext(appHome, keychain);
    await activeCommand(backToWork.context, "work");
    expect(keychain.current).toEqual(workV2);
  });

  test("list displays active marker and keychain match status", async () => {
    const secret: KeychainSecret = {
      encoding: "utf8",
      value: JSON.stringify({ email: "alice@example.com", refresh_token: "1//alice" }),
    };
    const keychain = new FakeKeychainStore(secret);
    await saveCommand(createContext(appHome, keychain).context, "alice");

    const listed = createContext(appHome, keychain);
    await listCommand(listed.context);
    const out = listed.readStdout();
    expect(out).toContain("alice");
    expect(out).toContain("alice@example.com");
    expect(out).toContain("Keychain 已匹配");
  });

  test("deactive syncs current secret and clears keychain", async () => {
    const keychain = new FakeKeychainStore({
      encoding: "utf8",
      value: JSON.stringify({ refresh_token: "1//v1" }),
    });
    await saveCommand(createContext(appHome, keychain).context, "main");

    // Rotate before deactive
    keychain.current = {
      encoding: "utf8",
      value: JSON.stringify({ refresh_token: "1//v2" }),
    };
    const deactivated = createContext(appHome, keychain);
    await deactiveCommand(deactivated.context);

    expect(keychain.current).toBeNull();
    const store = new AccountStore(appHome);
    expect((await store.loadState()).activeAccount).toBeNull();
    const auth = await store.readAuth("main");
    expect(auth?.value).toContain("1//v2");
  });

  test("delete removes account directory and clears activeAccount", async () => {
    const keychain = new FakeKeychainStore({
      encoding: "utf8",
      value: JSON.stringify({ refresh_token: "1//del" }),
    });
    await saveCommand(createContext(appHome, keychain).context, "temp");

    const deleted = createContext(appHome, keychain);
    await deleteCommand(deleted.context, "temp");

    const store = new AccountStore(appHome);
    const state = await store.loadState();
    expect(state.accounts).toHaveLength(0);
    expect(state.activeAccount).toBeNull();
  });

  test("quota queries all accounts, visualizes output, caches quota, and restores original keychain", async () => {
    const workSecret: KeychainSecret = {
      encoding: "utf8",
      value: JSON.stringify({ email: "work@example.com", refresh_token: "1//work" }),
    };
    const personalSecret: KeychainSecret = {
      encoding: "utf8",
      value: JSON.stringify({ email: "personal@example.com", refresh_token: "1//personal" }),
    };

    const keychain = new FakeKeychainStore(workSecret);
    await saveCommand(createContext(appHome, keychain).context, "work");

    keychain.current = personalSecret;
    await saveCommand(createContext(appHome, keychain).context, "personal");

    // Current live keychain is personalSecret
    const fetchedTokens: string[] = [];
    const quotaRun = createContext(appHome, keychain, async () => {
      const current = keychain.current?.value ?? "";
      fetchedTokens.push(current);
      if (current.includes("work")) return makeQuota(12);
      return makeQuota(96);
    });

    await quotaCommand(quotaRun.context);

    // Restores original keychain after querying all accounts
    expect(keychain.current).toEqual(personalSecret);
    expect(fetchedTokens).toHaveLength(2);

    const out = quotaRun.readStdout();
    expect(out).toContain("work");
    expect(out).toContain("12%");
    expect(out).toContain("personal");
    expect(out).toContain("96%");

    // list should also render cached quota
    const listed = createContext(appHome, keychain);
    await listCommand(listed.context);
    expect(listed.readStdout()).toContain("Gemini Models");
    expect(listed.readStdout()).toContain("12%");
    expect(listed.readStdout()).toContain("96%");
  });

  test("quota --current queries without touching keychain and caches to matching account", async () => {
    const secret: KeychainSecret = {
      encoding: "utf8",
      value: JSON.stringify({ email: "me@example.com", refresh_token: "1//me" }),
    };
    const keychain = new FakeKeychainStore(secret);
    await saveCommand(createContext(appHome, keychain).context, "me");

    const run = createContext(appHome, keychain, async () => makeQuota(75));
    await quotaCommand(run.context, { current: true });

    expect(run.readStdout()).toContain("me");
    expect(run.readStdout()).toContain("75%");

    const store = new AccountStore(appHome);
    const cached = await store.readQuota("me");
    expect(cached?.groups[0]?.buckets[0]?.percentLeft).toBe(75);
  });
});

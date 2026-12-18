#!/usr/bin/env bun
import chalk from "chalk";
import { fetchAgyQuota } from "./agy.ts";
import {
  activeCommand,
  deactiveCommand,
  deleteCommand,
  listCommand,
  quotaCommand,
  saveCommand,
} from "./commands.ts";
import { MacosKeychainStore } from "./keychain.ts";
import { resolveAppHome } from "./paths.ts";
import type { CommandContext } from "./types.ts";

function usage(): string {
  const rows: Array<[command: string, description: string]> = [
    ["bun cli save [alias]", "保存当前 agy CLI 登录凭证"],
    ["bun cli list", "列出已保存的账号与缓存的 quota 可视化"],
    ["bun cli active [alias]", "切换 agy CLI 当前账号"],
    ["bun cli deactive", "退出当前 agy CLI 账号（清空 Keychain）"],
    ["bun cli delete [alias]", "删除已保存的账号"],
    ["bun cli quota [alias]", "查询并可视化展示全部或指定账号的 quota"],
    ["bun cli quota --current", "仅查询当前登录账号的 quota（不切换 Keychain）"],
    ["bun cli quota --select", "交互式选择要查询 quota 的账号"],
    ["bun cli --help", "查看帮助"],
  ];
  const width = Math.max(...rows.map(([command]) => command.length));
  const lines = [chalk.bold("用法:"), ""];
  for (const [command, description] of rows) {
    lines.push(
      `  ${chalk.cyan(command.padEnd(width))}  ${chalk.gray(description)}`,
    );
  }
  return lines.join("\n");
}

function buildContext(): CommandContext {
  if (process.platform !== "darwin") {
    throw new Error("当前版本仅支持 macOS Keychain。");
  }
  return {
    appHome: resolveAppHome(),
    keychain: new MacosKeychainStore(),
    fetchQuota: () => fetchAgyQuota(),
    stdout: process.stdout,
    stderr: process.stderr,
    stdin: process.stdin,
  };
}

async function run(argv: string[]): Promise<number> {
  const command = argv[0];
  if (command === undefined || command === "--help" || command === "-h") {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }

  const context = buildContext();
  switch (command) {
    case "save":
      if (argv[2] !== undefined) {
        throw new Error("save 最多接受 1 个参数：[alias]。");
      }
      await saveCommand(context, argv[1]);
      return 0;
    case "list":
      if (argv[1] !== undefined) {
        throw new Error("list 不需要参数。");
      }
      await listCommand(context);
      return 0;
    case "active":
      if (argv[2] !== undefined) {
        throw new Error("active 最多接受 1 个参数：[alias]。");
      }
      await activeCommand(context, argv[1]);
      return 0;
    case "deactive":
      if (argv[1] !== undefined) {
        throw new Error("deactive 不需要参数。");
      }
      await deactiveCommand(context);
      return 0;
    case "delete":
      if (argv[2] !== undefined) {
        throw new Error("delete 最多接受 1 个参数：[alias]。");
      }
      await deleteCommand(context, argv[1]);
      return 0;
    case "quota":
      await runQuotaArgs(context, argv.slice(1));
      return 0;
    default:
      throw new Error(`未知命令：${command}\n\n${usage()}`);
  }
}

async function runQuotaArgs(
  context: CommandContext,
  args: string[],
): Promise<void> {
  let alias: string | undefined;
  let select = false;
  let current = false;

  for (const arg of args) {
    if (arg === "--select" || arg === "-s") {
      select = true;
    } else if (arg === "--current" || arg === "-c") {
      current = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`quota 不支持参数：${arg}`);
    } else if (alias === undefined) {
      alias = arg;
    } else {
      throw new Error("quota 最多接受 1 个账号别名参数。");
    }
  }

  if (current && (select || alias !== undefined)) {
    throw new Error("--current 不能与 --select 或 [alias] 同时使用。");
  }
  if (select && alias !== undefined) {
    throw new Error("--select 不能与 [alias] 同时使用。");
  }

  await quotaCommand(context, { alias, select, current });
}

run(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${chalk.red("错误:")} ${message}\n`);
    process.exitCode = 1;
  });

import { isCancel, multiselect, select, spinner, text } from "@clack/prompts";

function assertInteractive(): void {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("当前不是交互式终端，请通过命令行参数显式指定账号别名。");
  }
}

export async function inputText(
  message: string,
  placeholder: string,
  validate?: (value: string | undefined) => string | undefined,
): Promise<string> {
  assertInteractive();
  const result = await text({
    message,
    placeholder,
    ...(validate !== undefined ? { validate } : {}),
  });
  if (isCancel(result)) {
    throw new Error("已取消操作。");
  }
  return result.trim();
}

export async function selectAlias(
  message: string,
  options: Array<{ alias: string; hint?: string }>,
): Promise<string> {
  assertInteractive();
  const result = await select({
    message,
    options: options.map((item) => ({
      value: item.alias,
      label: item.alias,
      ...(item.hint !== undefined ? { hint: item.hint } : {}),
    })),
  });
  if (isCancel(result)) {
    throw new Error("已取消操作。");
  }
  return result;
}

export async function selectAliases(
  message: string,
  options: Array<{ alias: string; hint?: string }>,
): Promise<string[]> {
  assertInteractive();
  const result = await multiselect({
    message,
    required: true,
    options: options.map((item) => ({
      value: item.alias,
      label: item.alias,
      ...(item.hint !== undefined ? { hint: item.hint } : {}),
    })),
  });
  if (isCancel(result)) {
    throw new Error("已取消操作。");
  }
  return result;
}

export function createSpinner(enabled: boolean): {
  start(message: string): void;
  message(text: string): void;
  stop(message?: string): void;
} {
  if (!enabled) {
    return {
      start: () => undefined,
      message: () => undefined,
      stop: () => undefined,
    };
  }
  const s = spinner();
  return {
    start: (message) => s.start(message),
    message: (text) => s.message(text),
    stop: (message) => s.stop(message),
  };
}

import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

export async function readTextIfExists(target: string): Promise<string | null> {
  try {
    return await readFile(target, "utf8");
  } catch {
    return null;
  }
}

export async function readJsonIfExists(target: string): Promise<unknown | null> {
  const text = await readTextIfExists(target);
  if (text === null || text.trim() === "") {
    return null;
  }
  return JSON.parse(text) as unknown;
}

export async function writeJsonAtomic(
  target: string,
  value: unknown,
  options: { mode?: number } = {},
): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${randomUUID()}.tmp`,
  );
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
    encoding: "utf8",
    ...(options.mode !== undefined ? { mode: options.mode } : {}),
  });
  if (options.mode !== undefined) {
    await chmod(temporary, options.mode);
  }
  await rename(temporary, target);
}

export async function removePath(target: string): Promise<void> {
  await rm(target, { recursive: true, force: true });
}

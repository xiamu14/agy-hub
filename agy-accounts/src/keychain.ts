import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import type { KeychainSecret, KeychainStore } from "./types.ts";

const execFileAsync = promisify(execFile);

export const DEFAULT_KEYCHAIN_SERVICE = "gemini";
export const DEFAULT_KEYCHAIN_ACCOUNT = "antigravity";

type ExecFileFn = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFile: ExecFileFn = async (file, args) => {
  const result = await execFileAsync(file, args, {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    stdout: result.stdout,
    stderr: result.stderr,
  };
};

export function secretToBytes(secret: KeychainSecret): Buffer {
  return secret.encoding === "hex"
    ? Buffer.from(secret.value, "hex")
    : Buffer.from(secret.value, "utf8");
}

export function secretToHex(secret: KeychainSecret): string {
  return secret.encoding === "hex"
    ? secret.value.toLowerCase()
    : Buffer.from(secret.value, "utf8").toString("hex");
}

export function secretFingerprint(secret: KeychainSecret): string {
  return createHash("sha256").update(secretToBytes(secret)).digest("hex");
}

export function secretsEqual(a: KeychainSecret, b: KeychainSecret): boolean {
  return secretToBytes(a).equals(secretToBytes(b));
}

/**
 * macOS `security find-generic-password -w` prints the raw UTF-8 string for
 * single-line printable passwords, or an even-length hex string when the stored
 * data contains newlines or non-printable / binary bytes.
 */
export function decodeSecurityPasswordOutput(stdout: string): KeychainSecret {
  const trimmed = stdout.endsWith("\r\n")
    ? stdout.slice(0, -2)
    : stdout.endsWith("\n")
      ? stdout.slice(0, -1)
      : stdout;

  if (isLikelySecurityHexOutput(trimmed)) {
    return { encoding: "hex", value: trimmed.toLowerCase() };
  }
  return { encoding: "utf8", value: trimmed };
}

function isLikelySecurityHexOutput(value: string): boolean {
  if (value.length < 2 || value.length % 2 !== 0) return false;
  if (!/^[0-9a-fA-F]+$/.test(value)) return false;

  const decoded = Buffer.from(value, "hex");
  let hasNonPrintableAscii = false;
  for (const byte of decoded) {
    if (byte < 0x20 || byte >= 0x7f) {
      hasNonPrintableAscii = true;
      break;
    }
  }
  if (hasNonPrintableAscii) return true;

  const text = decoded.toString("utf8");
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null;
  } catch {
    return false;
  }
}

export function extractEmailFromSecret(secret: KeychainSecret): string | null {
  const text = secretToBytes(secret).toString("utf8").trim();
  if (text.length === 0) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  const direct = pickEmailFromRecord(parsed);
  if (direct !== null) return direct;

  for (const key of ["token", "tokens", "user", "account", "oauth"]) {
    const nested = parsed[key];
    if (isRecord(nested)) {
      const email = pickEmailFromRecord(nested);
      if (email !== null) return email;
    }
  }

  return null;
}

function pickEmailFromRecord(record: Record<string, unknown>): string | null {
  for (const key of ["email", "user_email", "account_email"]) {
    const value = record[key];
    if (typeof value === "string" && value.includes("@")) {
      return value.trim();
    }
  }

  for (const key of ["id_token", "idToken"]) {
    const token = record[key];
    if (typeof token === "string") {
      const payload = decodeJwtPayload(token);
      if (payload !== null && typeof payload.email === "string" && payload.email.includes("@")) {
        return payload.email.trim();
      }
    }
  }

  return null;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  const payload = parts[1];
  if (payload === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type SecurityCommandError = Error & {
  code?: number | string;
  stderr?: string;
};

function isItemNotFoundError(error: unknown): boolean {
  const err = error as SecurityCommandError | null;
  if (err === null || typeof err !== "object") return false;
  const stderr = typeof err.stderr === "string" ? err.stderr : "";
  return err.code === 44 || stderr.includes("could not be found in the keychain");
}

function formatKeychainError(action: string, error: unknown): Error {
  const err = error as SecurityCommandError | null;
  const stderr = typeof err?.stderr === "string" ? err.stderr.trim() : "";
  if (err?.code === 36 || stderr.includes("User interaction is not allowed")) {
    return new Error(
      `macOS Keychain 已锁定，无法${action}。请先运行：security unlock-keychain ~/Library/Keychains/login.keychain-db`,
    );
  }
  if (err?.code === 128 || stderr.includes("User canceled")) {
    return new Error(`已取消 macOS Keychain 授权，无法${action}。`);
  }
  const detail = stderr || (err instanceof Error ? err.message : String(error));
  return new Error(`macOS Keychain ${action}失败：${detail}`);
}

export class MacosKeychainStore implements KeychainStore {
  readonly service: string;
  readonly account: string;
  private readonly exec: ExecFileFn;

  constructor(
    options: {
      service?: string;
      account?: string;
      exec?: ExecFileFn;
    } = {},
  ) {
    this.service = options.service ?? DEFAULT_KEYCHAIN_SERVICE;
    this.account = options.account ?? DEFAULT_KEYCHAIN_ACCOUNT;
    this.exec = options.exec ?? defaultExecFile;
  }

  async readSecret(): Promise<KeychainSecret | null> {
    try {
      const { stdout } = await this.exec("/usr/bin/security", [
        "find-generic-password",
        "-s",
        this.service,
        "-a",
        this.account,
        "-w",
      ]);
      const secret = decodeSecurityPasswordOutput(stdout);
      if (secret.value.length === 0) return null;
      return secret;
    } catch (error) {
      if (isItemNotFoundError(error)) {
        return null;
      }
      throw formatKeychainError("读取凭证", error);
    }
  }

  async writeSecret(secret: KeychainSecret): Promise<void> {
    const hex = secretToHex(secret);
    try {
      await this.exec("/usr/bin/security", [
        "add-generic-password",
        "-U",
        "-s",
        this.service,
        "-a",
        this.account,
        "-X",
        hex,
      ]);
    } catch (error) {
      throw formatKeychainError("写入凭证", error);
    }
  }

  async deleteSecret(): Promise<boolean> {
    try {
      await this.exec("/usr/bin/security", [
        "delete-generic-password",
        "-s",
        this.service,
        "-a",
        this.account,
      ]);
      return true;
    } catch (error) {
      if (isItemNotFoundError(error)) {
        return false;
      }
      throw formatKeychainError("删除凭证", error);
    }
  }
}

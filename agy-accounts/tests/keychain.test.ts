import { describe, expect, test } from "bun:test";
import {
  decodeSecurityPasswordOutput,
  extractEmailFromSecret,
  MacosKeychainStore,
  secretToBytes,
  secretToHex,
} from "../src/keychain.ts";

describe("keychain encoding helpers", () => {
  test("preserves single-line JSON as utf8", () => {
    const raw = '{"access_token":"ya29.abc","refresh_token":"1//xyz"}';
    const secret = decodeSecurityPasswordOutput(`${raw}\n`);
    expect(secret).toEqual({ encoding: "utf8", value: raw });
    expect(secretToBytes(secret).toString("utf8")).toBe(raw);
  });

  test("detects hex-encoded multiline JSON from security -w", () => {
    const multiline = '{\n  "access_token": "ya29.abc",\n  "refresh_token": "1//xyz"\n}\n';
    const hex = Buffer.from(multiline, "utf8").toString("hex");
    const secret = decodeSecurityPasswordOutput(`${hex}\n`);
    expect(secret).toEqual({ encoding: "hex", value: hex });
    expect(secretToBytes(secret).toString("utf8")).toBe(multiline);
    expect(secretToHex(secret)).toBe(hex);
  });

  test("detects hex-encoded binary payload", () => {
    const binary = Buffer.from([0x0a, 0x05, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x00, 0xff]);
    const hex = binary.toString("hex");
    const secret = decodeSecurityPasswordOutput(`${hex}\n`);
    expect(secret.encoding).toBe("hex");
    expect(secretToBytes(secret).equals(binary)).toBe(true);
  });

  test("extracts email from JSON or JWT id_token and returns null for binary", () => {
    expect(
      extractEmailFromSecret({
        encoding: "utf8",
        value: JSON.stringify({ email: "alice@example.com" }),
      }),
    ).toBe("alice@example.com");

    const jwtPayload = Buffer.from(
      JSON.stringify({ email: "bob@example.com" }),
      "utf8",
    ).toString("base64url");
    expect(
      extractEmailFromSecret({
        encoding: "utf8",
        value: JSON.stringify({ tokens: { id_token: `hdr.${jwtPayload}.sig` } }),
      }),
    ).toBe("bob@example.com");

    expect(
      extractEmailFromSecret({
        encoding: "hex",
        value: "0a0568656c6c6f00ff",
      }),
    ).toBeNull();
  });
});

describe("MacosKeychainStore", () => {
  test("reads, writes with -X hex, and deletes via security CLI", async () => {
    const calls: Array<{ file: string; args: string[] }> = [];
    const store = new MacosKeychainStore({
      exec: async (file, args) => {
        calls.push({ file, args });
        if (args[0] === "find-generic-password") {
          return { stdout: '{"refresh_token":"1//test"}\n', stderr: "" };
        }
        return { stdout: "", stderr: "" };
      },
    });

    const read = await store.readSecret();
    expect(read).toEqual({
      encoding: "utf8",
      value: '{"refresh_token":"1//test"}',
    });

    await store.writeSecret({ encoding: "utf8", value: "hello" });
    expect(calls[1]).toEqual({
      file: "/usr/bin/security",
      args: [
        "add-generic-password",
        "-U",
        "-s",
        "gemini",
        "-a",
        "antigravity",
        "-X",
        Buffer.from("hello", "utf8").toString("hex"),
      ],
    });

    const deleted = await store.deleteSecret();
    expect(deleted).toBe(true);
    expect(calls[2]?.args[0]).toBe("delete-generic-password");
  });

  test("returns null / false when item is not found (code 44)", async () => {
    const store = new MacosKeychainStore({
      exec: async () => {
        const error = Object.assign(new Error("not found"), {
          code: 44,
          stderr: "SecKeychainSearchCopyNext: The specified item could not be found in the keychain.",
        });
        throw error;
      },
    });

    expect(await store.readSecret()).toBeNull();
    expect(await store.deleteSecret()).toBe(false);
  });

  test("surfaces unlock hint when keychain is locked (code 36)", async () => {
    const store = new MacosKeychainStore({
      exec: async () => {
        const error = Object.assign(new Error("locked"), {
          code: 36,
          stderr: "User interaction is not allowed.",
        });
        throw error;
      },
    });

    await expect(store.readSecret()).rejects.toThrow("security unlock-keychain");
  });
});

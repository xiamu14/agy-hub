# AGY Account 使用说明

## 定位

这是一个只能从源码目录运行的 Bun/TypeScript 本机工具，用于保存与切换 `agy`（Antigravity CLI）的登录凭证（仅切换 `agy` CLI，不操作 Antigravity IDE / Desktop App）。

所有命令都在 `agy-account` 目录中执行：

```bash
bun cli <command>
```

## 常用命令

```bash
bun cli save [alias]
bun cli list
bun cli active [alias]
bun cli deactive
bun cli delete [alias]
bun cli quota [alias]
bun cli quota --current
bun cli quota --select
```

## 本地数据目录

默认目录：`~/.agy-account/`（可通过 `AGY_ACCOUNT_HOME` 覆盖）

- `accounts.json`：账号列表与当前激活账号
- `accounts/<alias>/auth.json`：导出的 Keychain 凭证快照（文件权限 `0600`）
- `accounts/<alias>/meta.json`：账号元信息
- `accounts/<alias>/quota.json`：最近一次查询缓存的 quota 数据

## 凭证存储

在 macOS 上，`agy` CLI 的登录凭证存储在系统钥匙串（Keychain）：

- `service`: `gemini`
- `account`: `antigravity`

切换或退出前，工具会自动将当前 Keychain 中的最新凭证回写到旧激活账号，避免丢失 `agy` 运行期间自动刷新的 token。

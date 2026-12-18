# agy-hub

集中管理 `agy --hub` 后台启停、浏览器 UI 样式扩展与账号工具：

- `agy-hub-extension/`：Chrome Manifest V3 扩展（自定义 CSS、favicon 与扩展 Logo）
- `agy-accounts/`：账号管理工具（Bun / TypeScript）
- `Makefile`：`gmake` 统一入口

## 常用命令

```bash
# 查看帮助（默认目标）
gmake
gmake help

# Hub 后台管理（nohup，默认端口 4400，不占用 tab）
gmake start
gmake stop
gmake restart
gmake status
gmake logs

# 账号管理（agy-accounts）
gmake list
gmake save [alias]
gmake active [alias]
gmake deactive
gmake delete [alias]
gmake quota                 # 前台常驻刷新当前账号额度（默认每 5min，可 INTERVAL=60 覆盖）
gmake quota -- --select     # 交互选择账号（也可简写 gmake quota select）
gmake quota all             # 查全部已保存账号
gmake quota <alias>         # 查指定账号
gmake check                 # 运行 typecheck + 单元测试
```

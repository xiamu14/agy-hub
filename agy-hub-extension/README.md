# Agy Hub UI Tweaks (Chrome Extension)

极简 Manifest V3 扩展，用于在浏览器访问本地 `agy --hub` 时覆盖自定义 CSS（零权限申请、`document_start` 无闪烁注入）。

## 安装步骤

1. 打开 Chrome（或 Edge / Brave / Arc），地址栏输入 `chrome://extensions/` 并回车。
2. 打开右上角 **开发者模式（Developer mode）**。
3. 点击 **加载已解压的扩展程序（Load unpacked）**，选择本目录：
   `/Users/ben/Workspace/project/agy-hub/agy-hub-extension`
4. 刷新 `agy --hub` 网页即可生效。

## 后续微调样式

直接编辑 `override.css` 后刷新 `agy --hub` 页面即可（无需重新加载扩展）。

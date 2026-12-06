# dsh-doubao-assistant

豆包助手:在 DSH 设置页扫码登录 doubao.com,提供对话、图片与视频生成能力。

## 功能

- **设置页登录**:设置 →「豆包助手」→ 扫码登录。Host 侧开一个无头 Chromium 打开豆包登录面板,捕获官方 `get_qrcode` 二维码回传;手机抖音/豆包 App 扫码确认后,浏览器自行完成换登录态,cookie 导出到 `data/cookies.json`,随后自动关闭浏览器。
- **工具 `doubao_chat`**:通用对话(写作、翻译、总结、问答、代码),可选 `deepThink`。
- **工具 `doubao_image`**:生成 2048×2048 图片(Seedream),中文长描述理解好,支持多轮微调。
- **工具 `doubao_video`**:生成视频(Seedance),异步约 5-15 分钟;工具内部先提交参数确认,再轮询会话页直到拿到 `download_url`。
- **退出登录**:清掉本地 cookie。

登录态只存在本机 `data/` 下,不入库。

## 安装

```bash
# 从 GitHub 装进某个 profile(Web 一般是 web)
dsh plugin --profile web add github:Morpho0610/dsh-doubao-assistant
```

建议锁定提交:

```bash
dsh plugin --profile web add github:Morpho0610/dsh-doubao-assistant#<commit-sha>
```

也可以放成本地目录(`/opt/dsh-plugins/dsh-doubao-assistant`),再在 **Plugins → Add plugin** 选该目录,或由 agent 调 `plugin_manager` 的 `install_bundle`。

装完**刷新页面**才能看到设置页的「豆包」;Host 侧工具重启后可用。

登录态走浏览器,依赖本机已安装的 Playwright Chromium(默认读 `/root/tools/browser/node_modules/playwright`,可用 `config.playwrightPath` 覆盖)。

## 兼容性

需要 DeepSeek Harness ≥ **0.2.2-rc.5**,已在 `package.json` 的 `engines.dsh` 声明。

## 说明与限制

- 豆包生成消耗账号每日免费额度,图片约 10-20 秒,视频 5-15 分钟。
- 官方出图/出片**带「豆包 AI 生成」水印**:图片 URL 的模板后缀与签名绑定,去掉即 403;视频的水印已烧录进画面,改参无效。需要干净无水印请走其他渠道。
- 纯 HTTP 轮询 `check_qrconnect` 在扫码后会返回 2156(服务繁忙),所以登录改用浏览器路径;生成走纯 HTTP,不带 `a_bogus` 也可用。
- 生成接口在真实浏览器里自动化反而容易触发风控限流,纯 HTTP 更稳。

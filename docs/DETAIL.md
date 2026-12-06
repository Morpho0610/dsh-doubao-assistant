# 豆包登录

在 DSH 的**设置**页扫码登录 doubao.com,把登录态保存在本机,并注册 `doubao_image` / `doubao_video` 两个生成工具。

## 用法

1. 打开 **设置** → 左侧「豆包」。
2. 点「扫码登录」,面板里出现二维码。
3. 用**抖音 App**或**豆包 App**扫码,并在手机上点「确认登录」。
4. 登录成功后显示账号名和头像,可随时「退出登录」。

之后在对话里直接用工具:

- 「用豆包画一张水彩橘猫」→ `doubao_image`
- 「用豆包生成 15 秒海浪视频」→ `doubao_video`

## 原理

登录:

- 二维码来自 `accounts.doubao.com/passport/web/get_qrcode/`(aid=497858),返回 base64 PNG 与 `token`
- 状态轮询 `check_qrconnect`:`new` → `scanned` → `confirmed`
- 扫码后浏览器页面自行完成登录,cookie 落在 `.doubao.com` 域,Host 检测到 `sessionid` 后导出

生成:

- `POST https://www.doubao.com/chat/completion?...` 返回 SSE,图片在 `block_type=2074` 的 `creation_block.creations[].image`
- 视频是两段式:先回参数确认,再在同一 `conversation_id` 回「确认」;结果出现在会话页 SSR 的 `creation_block.creations[].video.download_url`
- 生成请求不需要 `a_bogus` 签名

## 数据

- `data/cookies.json`:登录态(JSON)
- `data/cookies.txt`:同一份 cookie 的 Netscape 格式,可直接给 curl 用
- `data/profile/`:登录用的浏览器 profile
- `out/`:生成产物

`data/` 与 `out/` 已在 `.gitignore` 中排除。

## 限制

- 需要手机上有已登录的抖音或豆包 App
- 二维码约 60 秒过期,过期后重新点「扫码登录」
- 生成消耗每日免费额度;官方产物带「豆包 AI 生成」水印,无法通过接口参数去掉
- 登录态仅保存在本机,不会上传

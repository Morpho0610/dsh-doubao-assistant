/**
 * 豆包登录 —— Host 半侧。
 *
 * 路由(供设置页 Client 调用):
 *   GET /doubao-login/qr       打开无头浏览器拿到官方登录二维码
 *   GET /doubao-login/status   轮询:浏览器内扫码确认后导出 cookie
 *   GET /doubao-login/account  当前账号信息(纯 HTTP 读 cookie)
 *   GET /doubao-login/logout   退出登录
 *
 * 为什么用浏览器:纯 HTTP 轮询 check_qrconnect 在扫码后会返回 2156(服务繁忙),
 * 拿不到 confirmed;真实浏览器里页面自己能完成换登录态,导出 cookie 最可靠。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { defineTool } from '@deepseek-ai/dsh-tools'

const require = createRequire(import.meta.url)
const DIR = dirname(realpathSync(fileURLToPath(import.meta.url)))
const DATA_DIR = join(DIR, 'data')
const COOKIE_JSON = join(DATA_DIR, 'cookies.json')
const COOKIE_TXT = join(DATA_DIR, 'cookies.txt')
const PROFILE_DIR = join(DATA_DIR, 'profile')

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const ACCOUNTS = 'https://accounts.doubao.com'
const SITE = 'https://www.doubao.com'
const AID = '497858'
const PLAYWRIGHT = '/root/tools/browser/node_modules/playwright'

// ---------- cookie 文件读写给纯 HTTP 用 ----------
function readCookieFile() {
  if (!existsSync(COOKIE_JSON)) return []
  try { return JSON.parse(readFileSync(COOKIE_JSON, 'utf8')) } catch { return [] }
}

function writeCookieFile(cookies) {
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(COOKIE_JSON, JSON.stringify(cookies, null, 2))
  const lines = ['# Netscape HTTP Cookie File']
  for (const c of cookies) {
    const dom = c.domain || '.doubao.com'
    lines.push([
      dom, dom.startsWith('.') ? 'TRUE' : 'FALSE', c.path || '/',
      c.secure ? 'TRUE' : 'FALSE', Math.floor(c.expires || 0), c.name, c.value,
    ].join('\t'))
  }
  writeFileSync(COOKIE_TXT, lines.join('\n') + '\n')
}

function cookieHeader(cookies) {
  return cookies.map(c => `${c.name}=${c.value}`).join('; ')
}

async function accountInfo(debug = false) {
  const cookies = readCookieFile()
  if (!cookies.length) return { loggedIn: false, reason: '未登录', noCookieFile: true }
  const qs = new URLSearchParams({
    aid: AID, real_aid: AID, language: 'zh', device_platform: 'web',
    pkg_type: 'release_version', account_sdk_source: 'web', sdk_version: '2.2.10',
  }).toString()
  try {
    const res = await fetch(`${ACCOUNTS}/passport/account/info/v2/?${qs}`, {
      headers: { 'user-agent': UA, referer: `${SITE}/`, cookie: cookieHeader(cookies) },
    })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    const d = json?.data || {}
    // 成功响应没有 error_code 字段,只看 user_id
    if (d.user_id) {
      return {
        loggedIn: true,
        userId: String(d.user_id),
        name: d.screen_name || d.name || '',
        avatar: d.avatar_url || '',
      }
    }
    return { loggedIn: false, reason: d.description || '未登录', ...(debug ? { raw: text.slice(0, 300), code: d.error_code } : {}) }
  } catch (e) {
    return { loggedIn: false, reason: String(e?.message || e), thrown: true }
  }
}


// ---------- 生成:复用登录 cookie 调对话接口 ----------
const OUT_DIR = join(DIR, 'out')

const COMPLETION_QS = {
  aid: AID, device_id: '7715979220853835290', device_platform: 'web',
  doubao_device_platform: 'web', doubao_pc_version: '3.48.5', language: 'zh',
  os: 'windows', pc_version: '3.48.5', pkg_type: 'release_version', real_aid: AID,
  region: 'CN', samantha_web: '1', sys_region: 'CN', 'use-olympus-account': '1',
  version_code: '20800', web_platform: 'browser',
}
const BOT_ID = '7338286299411103781'

function parseSse(raw) {
  const out = { text: '', images: [], videos: [], convId: '', sectionId: '', error: null }
  let ev = null
  for (const ln of raw.split('\n')) {
    if (ln.startsWith('event: ')) { ev = ln.slice(7).trim(); continue }
    if (!ln.startsWith('data: ') || !ev) continue
    const payload = ln.slice(6)
    if (ev === 'STREAM_ERROR') {
      try { out.error = JSON.parse(payload) } catch { out.error = payload }
      ev = null; continue
    }
    if (ev !== 'STREAM_CHUNK') { ev = null; continue }
    let d
    try { d = JSON.parse(payload) } catch { ev = null; continue }
    for (const op of d.patch_op || []) {
      for (const cb of (op.patch_value || {}).content_block || []) {
        const bt = cb.block_type
        const content = cb.content || {}
        if (bt === 10000) {
          const t = (content.text_block || {}).text || ''
          if (t) out.text += t
        } else if (bt === 2074) {
          for (const c of (content.creation_block || {}).creations || []) {
            const img = c.image || {}
            const u = (img.image_ori || {}).url || (img.image_thumb || {}).url
            if (u && !out.images.includes(u)) out.images.push(u)
            const vid = c.video || {}
            const v = (vid.video_ori || {}).url || vid.download_url || vid.url
            if (v && !out.videos.includes(v)) out.videos.push(v)
          }
        }
      }
    }
    ev = null
  }
  const m = raw.match(/"conversation_id":"(\d+)"/)
  if (m) out.convId = m[1]
  const m2 = raw.match(/"section_id":"(\d+)"/)
  if (m2) out.sectionId = m2[1]
  return out
}

async function completion(text, conv = {}, messageIndex = 0, signal) {
  const cookies = readCookieFile()
  if (!cookies.length) throw new Error('豆包未登录:请先在设置 → 豆包 扫码登录')
  const msgId = crypto.randomUUID()
  const body = {
    client_meta: {
      local_conversation_id: `local_${Date.now()}`,
      conversation_id: conv.convId || '', bot_id: BOT_ID,
      last_section_id: conv.sectionId || '', last_message_index: messageIndex,
    },
    messages: [{
      local_message_id: msgId,
      content_block: [{
        block_type: 10000,
        content: { text_block: { text, icon_url: '', icon_url_dark: '', summary: '' }, pc_event_block: '' },
        block_id: crypto.randomUUID(), parent_id: '', meta_info: [], extra_info: {}, append_fields: [],
      }],
      message_status: 0,
    }],
    option: {
      send_message_scene: '', create_time_ms: Date.now(), collect_id: '', is_audio: false,
      answer_with_suggest: false, tts_switch: false, need_deep_think: 0, click_clear_context: false,
      from_suggest: false, is_regen: false, is_replace: false, is_from_click_option: false,
      is_from_click_softlink: false, disable_sse_cache: false, select_text_action: '', is_select_text: false,
      resend_for_regen: false, scene_type: 0, unique_key: msgId, start_seq: 0,
      need_create_conversation: !conv.convId,
      conversation_init_option: { need_ack_conversation: true },
      regen_query_id: [], edit_query_id: [], regen_instruction: '', no_replace_for_regen: false,
      message_from: 0, shared_app_name: '', shared_app_id: '',
    },
  }
  const url = `${SITE}/chat/completion?${new URLSearchParams(COMPLETION_QS)}`
  const res = await fetch(url, {
    method: 'POST', signal,
    headers: {
      'user-agent': UA, 'content-type': 'application/json',
      referer: `${SITE}/chat/`, origin: SITE, accept: 'text/event-stream',
      cookie: cookieHeader(cookies),
    },
    body: JSON.stringify(body),
  })
  return parseSse(await res.text())
}

async function download(url, file, signal) {
  mkdirSync(OUT_DIR, { recursive: true })
  const res = await fetch(url, { signal, headers: { 'user-agent': UA, referer: `${SITE}/` } })
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(file, buf)
  return buf.length
}

async function findVideoUrls(convId, signal) {
  const res = await fetch(`${SITE}/chat/${convId}`, { signal, headers: { 'user-agent': UA } })
  const html = (await res.text()).replaceAll('\\u002F', '/').replaceAll('\\"', '"')
  const urls = []
  for (const m of html.matchAll(/"download_url":"([^"]+)"/g)) {
    if (!urls.includes(m[1])) urls.push(m[1])
  }
  return urls
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

function isGenerating(text) {
  return ['预计等待', '生成好后', '主动发送', '正在生成', '已提交'].some(k => (text || '').includes(k))
}

// ---------- 浏览器登录会话 ----------
let browserCtx = null
let browserPage = null
let qrSession = null // { token, qr, indexUrl, expireAt }

async function closeBrowser() {
  const ctx = browserCtx
  browserCtx = null
  browserPage = null
  if (ctx) { try { await ctx.close() } catch {} }
}

async function ensureBrowser() {
  if (browserCtx) return browserPage
  const { chromium } = require(PLAYWRIGHT)
  mkdirSync(PROFILE_DIR, { recursive: true })
  browserCtx = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: true,
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    userAgent: UA,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
  })
  browserPage = browserCtx.pages()[0] || await browserCtx.newPage()
  return browserPage
}

async function startQrLogin() {
  await closeBrowser()
  const page = await ensureBrowser()
  let captured = null
  page.on('response', async (r) => {
    if (!/passport\/web\/get_qrcode/.test(r.url())) return
    try {
      const j = await r.json()
      const d = j?.data || {}
      if (d.qrcode) {
        qrSession = {
          token: d.token,
          qr: d.qrcode,
          indexUrl: d.qrcode_index_url || '',
          expireAt: d.expire_time || 0,
        }
        if (!captured) captured = qrSession
      }
    } catch { /* ignore */ }
  })
  await page.goto(`${SITE}/chat/`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForTimeout(2500)
  await page.locator('text=登录').first().click({ timeout: 12000 }).catch(() => {})
  for (let i = 0; i < 40 && !captured; i++) await page.waitForTimeout(500)
  if (!captured) {
    await closeBrowser()
    throw new Error('未能拿到登录二维码(页面结构可能变化)')
  }
  qrSession = captured
  return captured
}

const SESSION_COOKIE = /^(sessionid|sessionid_ss|sid_guard|sid_tt)$/

async function checkLoginState() {
  if (!browserCtx) return { browser: false }
  const cookies = await browserCtx.cookies()
  const hasSession = cookies.some(c => SESSION_COOKIE.test(c.name) && c.domain.includes('doubao'))
  return { browser: true, hasSession, cookies }
}

/** 把浏览器里的 cookie 导成文件(只保留 doubao 相关域) */
async function exportCookies() {
  const cookies = await browserCtx.cookies()
  const keep = cookies.filter(c => /doubao\.com|byteacctimg\.com|bytedance/.test(c.domain))
  writeCookieFile(keep)
  return keep
}

// ---------- HTTP ----------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function handler(fn) {
  return async (req, res) => {
    try { await fn(req, res) } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err?.message || err) })
    }
  }
}

export const inject = ['tools']

export function apply(ctx) {

  // ---------- 生成工具 ----------
  ctx.inject(['tools'], (tctx) => {
    tctx.effect(() => {
      const d1 = tctx.tools.register(defineTool({
        name: 'doubao_image',
        description: '用豆包(doubao.com,Seedream)生成图片,2048×2048 高清,中文长描述理解好。适合需要高分辨率、中文语义复杂、或多轮微调的场景;快速试构图可优先用 Cloudflare 的 ai_image。需要已登录豆包。',
        parameters: {
          prompt: { type: 'string', required: true, description: '画面描述,中文即可' },
        },
        output: {
          schema: {
            type: 'object', additionalProperties: false,
            properties: {
              path: { type: 'string', required: true, description: '本地图片路径' },
              text: { type: 'string', required: true, description: '豆包的文字回复摘要' },
            },
          },
          render: (_a, v) => [{ type: 'text', text: `豆包已出图:${v.path}\n${v.text.slice(0, 200)}` }],
        },
        presentCall: () => ({ card: 'generic', title: '豆包生成图片', kind: 'other', rawInput: {} }),
        async execute(args, exec) {
          const r = await completion('生成图片:' + args.prompt, {}, 0, exec.signal)
          if (r.error) throw new Error('豆包生成失败:' + JSON.stringify(r.error).slice(0, 300))
          if (!r.images.length) throw new Error('豆包没有返回图片:' + (r.text || '').slice(0, 200))
          mkdirSync(OUT_DIR, { recursive: true })
          const file = join(OUT_DIR, `image_${Date.now()}.png`)
          await download(r.images[0], file, exec.signal)
          return { path: file, text: r.text }
        },
      }))
      const d2 = tctx.tools.register(defineTool({
        name: 'doubao_video',
        description: '用豆包(doubao.com,Seedance)生成视频。异步任务,通常 5-15 分钟;会先自动确认参数再提交并轮询直到拿到成片。适合需要视频的场景;静态图请用 doubao_image 或 ai_image。需要已登录豆包。',
        parameters: {
          prompt: { type: 'string', required: true, description: '视频内容描述,中文即可' },
        },
        output: {
          schema: {
            type: 'object', additionalProperties: false,
            properties: {
              path: { type: 'string', required: true, description: '本地视频路径' },
              text: { type: 'string', required: true, description: '豆包的文字回复摘要' },
            },
          },
          render: (_a, v) => [{ type: 'text', text: `豆包视频已生成:${v.path}\n${v.text.slice(0, 200)}` }],
        },
        presentCall: () => ({ card: 'generic', title: '豆包生成视频', kind: 'other', rawInput: {} }),
        async execute(args, exec) {
          const first = await completion('生成视频:' + args.prompt, {}, 0, exec.signal)
          if (first.error) throw new Error('豆包生成失败:' + JSON.stringify(first.error).slice(0, 300))
          let conv = { convId: first.convId, sectionId: first.sectionId }
          let text = first.text
          if (first.videos.length) {
            const file = join(OUT_DIR, `video_${Date.now()}.mp4`)
            await download(first.videos[0], file, exec.signal)
            return { path: file, text }
          }
          if (!isGenerating(first.text)) {
            // 参数确认/追问:回一句确认
            const second = await completion('确认,直接开始生成视频,不需要再确认', conv, 1, exec.signal)
            if (second.error) throw new Error('豆包确认失败:' + JSON.stringify(second.error).slice(0, 300))
            conv = { convId: second.convId || conv.convId, sectionId: second.sectionId || conv.sectionId }
            text = second.text
            if (second.videos.length) {
              const file = join(OUT_DIR, `video_${Date.now()}.mp4`)
              await download(second.videos[0], file, exec.signal)
              return { path: file, text }
            }
          }
          if (!conv.convId) throw new Error('豆包没有创建会话:' + text.slice(0, 200))
          // 轮询会话页取异步结果
          const deadline = Date.now() + 15 * 60 * 1000
          while (Date.now() < deadline) {
            await sleep(15000)
            if (exec.signal?.aborted) throw new Error('已取消')
            const urls = await findVideoUrls(conv.convId, exec.signal)
            if (urls.length) {
              const file = join(OUT_DIR, `video_${Date.now()}.mp4`)
              await download(urls[0], file, exec.signal)
              return { path: file, text }
            }
          }
          throw new Error('视频生成超时(15 分钟),会话 id:' + conv.convId)
        },
      }))
      const d3 = tctx.tools.register(defineTool({
        name: 'doubao_chat',
        description: '用豆包(doubao.com)对话:写作、翻译、总结、问答、代码等通用文本任务。适合需要中文表达、长文写作或多轮润色的场景;纯文本任务也可以用当前模型,豆包的优势在中文语感和写作风格。需要已登录豆包。',
        parameters: {
          prompt: { type: 'string', required: true, description: '发给豆包的内容' },
          deepThink: { type: 'boolean', description: '是否要求豆包深度思考(默认否),适合推理类问题' },
        },
        output: {
          schema: {
            type: 'object', additionalProperties: false,
            properties: {
              text: { type: 'string', required: true, description: '豆包的回复文本' },
            },
          },
          render: (_a, v) => [{ type: 'text', text: v.text.slice(0, 4000) }],
        },
        presentCall: () => ({ card: 'generic', title: '豆包对话', kind: 'other', rawInput: {} }),
        async execute(args, exec) {
          const text = (args.deepThink ? '深度思考:' : '') + args.prompt
          const r = await completion(text, {}, 0, exec.signal)
          if (r.error) throw new Error('豆包对话失败:' + JSON.stringify(r.error).slice(0, 300))
          if (!r.text) throw new Error('豆包没有返回文本')
          return { text: r.text }
        },
      }))
      return () => { d1(); d2(); d3() }
    })
  })

  ctx.inject(['webServer'], (wctx) => {
    wctx.effect(() => {
      const disposers = [
        wctx.webServer.register({
          kind: 'exact',
          path: '/doubao-login/qr',
          handler: handler(async (req, res) => {
            const s = await startQrLogin()
            sendJson(res, 200, { ok: true, token: s.token, qr: s.qr, expireAt: s.expireAt, indexUrl: s.indexUrl })
          }),
        }),
        wctx.webServer.register({
          kind: 'exact',
          path: '/doubao-login/status',
          handler: handler(async (req, res) => {
            const st = await checkLoginState()
            if (!st.browser) {
              return sendJson(res, 200, { ok: true, status: 'none' })
            }
            if (st.hasSession) {
              const cookies = await exportCookies()
              await closeBrowser()
              const info = await accountInfo()
              qrSession = null
              return sendJson(res, 200, {
                ok: true, status: 'confirmed', loggedIn: Boolean(info.loggedIn),
                account: info.loggedIn ? info : null,
                error: info.loggedIn ? undefined : (info.reason || '登录态未落地'),
                cookieCount: cookies.length,
              })
            }
            return sendJson(res, 200, {
              ok: true, status: 'waiting',
              qr: qrSession?.qr || '',
              expireAt: qrSession?.expireAt || 0,
            })
          }),
        }),
        wctx.webServer.register({
          kind: 'exact',
          path: '/doubao-login/account',
          handler: handler(async (req, res) => {
            const info = await accountInfo()
            sendJson(res, 200, { ok: true, ...info })
          }),
        }),
        wctx.webServer.register({
          kind: 'exact',
          path: '/doubao-login/debug',
          handler: handler(async (req, res) => {
            const ck = readCookieFile()
            const info = await accountInfo(true)
            sendJson(res, 200, {
              dir: DIR, dataDir: DATA_DIR, cookieFile: COOKIE_JSON,
              exists: existsSync(COOKIE_JSON), count: ck.length,
              names: ck.map(c => c.name),
              info,
            })
          }),
        }),
        wctx.webServer.register({
          kind: 'exact',
          path: '/doubao-login/logout',
          handler: handler(async (req, res) => {
            await closeBrowser()
            qrSession = null
            try { rmSync(COOKIE_JSON, { force: true }) } catch {}
            try { rmSync(COOKIE_TXT, { force: true }) } catch {}
            sendJson(res, 200, { ok: true })
          }),
        }),
      ]
      // 插件卸载时关掉可能还开着的浏览器
      return () => { for (const d of disposers) d(); closeBrowser() }
    })
  })
}

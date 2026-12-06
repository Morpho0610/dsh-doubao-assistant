/** 豆包登录 —— Client 半侧:注册到「设置」页的独立 section。 */
window.__ModuleLoader__.load({
  id: '@local/dsh-doubao-assistant',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    const box = {
      display: 'flex', flexDirection: 'column', gap: 14, padding: '18px 20px',
      border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.08))',
      borderRadius: 12, background: 'var(--dsw-alias-bg-layer-2, transparent)',
      maxWidth: 560,
    }
    const title = { fontSize: 15, fontWeight: 600, color: 'var(--dsw-alias-label-primary, inherit)' }
    const desc = { fontSize: 13, lineHeight: 1.6, color: 'var(--dsw-alias-label-tertiary, #888)' }
    const btn = {
      alignSelf: 'flex-start', padding: '7px 16px', borderRadius: 8, cursor: 'pointer',
      border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12))',
      background: 'var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.04))',
      color: 'var(--dsw-alias-label-primary, inherit)', fontSize: 13,
    }
    const qrBox = {
      width: 220, height: 220, borderRadius: 10, background: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    }

    function DoubaoSection() {
      const [account, setAccount] = useState(null)   // null=加载中
      const [qr, setQr] = useState('')
      const [status, setStatus] = useState('')
      const [error, setError] = useState('')
      const timer = useRef(null)

      const refresh = async () => {
        try {
          const r = await fetch('/doubao-login/account', { cache: 'no-store' })
          const d = await r.json()
          setAccount(d.loggedIn ? d : null)
        } catch (e) {
          setError(String(e.message || e))
        }
      }

      useEffect(() => { refresh() }, [])

      const stopPoll = () => {
        if (timer.current) { clearInterval(timer.current); timer.current = null }
      }
      useEffect(() => stopPoll, [])

      const poll = (token) => {
        stopPoll()
        timer.current = setInterval(async () => {
          try {
            const r = await fetch('/doubao-login/status?token=' + encodeURIComponent(token), { cache: 'no-store' })
            const d = await r.json()
            if (d.status === 'waiting') {
              setStatus('new')
              if (d.qr) setQr(prev => (prev === d.qr ? prev : d.qr))
              return
            }
            setStatus(d.status || '')
            if (d.status === 'confirmed') {
              stopPoll()
              if (d.loggedIn) {
                setQr(''); setStatus('confirmed')
                setAccount(d.account)
              } else {
                setError(d.error || '登录态未落地,请重试')
                setQr('')
              }
            }
            if (d.status === 'expired' || d.status === 'cancel') {
              stopPoll(); setQr(''); setError('二维码已过期,请重新获取')
            }
          } catch (e) {
            stopPoll(); setError(String(e.message || e))
          }
        }, 2000)
      }

      const startLogin = async () => {
        setError(''); setStatus('new'); setQr('')
        try {
          const r = await fetch('/doubao-login/qr', { cache: 'no-store' })
          const d = await r.json()
          if (!d.ok) throw new Error(d.error || '获取二维码失败')
          setQr(d.qr)
          poll(d.token)
        } catch (e) {
          setError(String(e.message || e))
        }
      }

      const logout = async () => {
        await fetch('/doubao-login/logout')
        setAccount(null); setQr(''); setStatus('')
      }

      const statusText = {
        new: '等待扫码…',
        scanned: '已扫码,请在手机上点「确认登录」',
        confirmed: '登录成功',
      }[status] || ''

      if (account === null && !qr) {
        return h('div', { style: box },
          h('div', { style: title }, '豆包助手'),
          h('div', { style: desc }, '扫码登录后,本机即可复用 doubao.com 的登录态生成图片 / 视频。'),
          h('button', { style: btn, onClick: startLogin }, '扫码登录'),
          error ? h('div', { style: { ...desc, color: 'var(--dsw-alias-state-error-primary, #d33)' } }, error) : null)
      }

      if (qr) {
        return h('div', { style: box },
          h('div', { style: title }, '请用「抖音 App」或「豆包 App」扫码'),
          h('div', { style: { display: 'flex', gap: 18, alignItems: 'flex-start' } },
            h('div', { style: qrBox }, h('img', { src: qr, width: 210, height: 210, alt: '豆包登录二维码' })),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
              h('div', { style: desc }, statusText || '等待扫码…'),
              h('div', { style: desc }, '扫完记得在手机上点「确认登录」。'),
              h('button', { style: btn, onClick: startLogin }, '刷新二维码'))),
          error ? h('div', { style: { ...desc, color: 'var(--dsw-alias-state-error-primary, #d33)' } }, error) : null)
      }

      return h('div', { style: box },
        h('div', { style: title }, '豆包助手'),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } },
          account.avatar ? h('img', {
            src: account.avatar, width: 44, height: 44, alt: '',
            style: { borderRadius: 22, objectFit: 'cover' },
          }) : null,
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
            h('div', { style: title }, account.name || '已登录'),
            h('div', { style: desc }, '账号 ID: ' + (account.userId || '-')))),
        h('div', { style: { display: 'flex', gap: 10 } },
          h('button', { style: btn, onClick: startLogin }, '重新扫码'),
          h('button', { style: btn, onClick: logout }, '退出登录')))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'doubao',
          order: 50,
          label: () => '豆包助手',
        }, DoubaoSection))
      },
    }
  },
})

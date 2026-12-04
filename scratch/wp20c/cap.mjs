import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'

const OUT = 'L:/AI/AI-Asset-Studio/docs/qa/r20/WP-20C'
const PORT = 9333
mkdirSync(OUT, { recursive: true })
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=L:/AI/AI-Asset-Studio/scratch/wp20c/profile',
  '--window-size=1280,1000', '--no-first-run', 'about:blank'
], { stdio: 'ignore' })
console.log('edge pid', edge.pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let targets
for (let i = 0; i < 40; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.find((t) => t.type === 'page')) break } catch {}
  await sleep(300)
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pending = new Map()
const logs = []
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
  else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) logs.push(d.params.type + ': ' + d.params.args.map((a) => a.value ?? a.description).join(' '))
  else if (d.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text))
}
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}/${name}`, Buffer.from(r.result.data, 'base64'))
  console.log('saved', name)
}
const ready = async () => { for (let i = 0; i < 40 && !(await ev(`!!document.querySelector('section[aria-labelledby=sec-next] .list .row')`)); i++) await sleep(750); await sleep(1200) }
await send('Runtime.enable'); await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: 'http://127.0.0.1:5321/#/' })
for (let i = 0; i < 40 && !(await ev(`!!document.querySelector('#sec-next')`)); i++) await sleep(1000)
await sleep(1500)
console.log('body', (await ev('document.body.innerText')).slice(0, 200))
console.log('rows', await ev(`[...document.querySelectorAll('section[aria-labelledby=sec-next] .list .row .t, section[aria-labelledby=sec-next] .list .row .go')].map(e=>e.textContent.trim()).join(' | ')`))
console.log('sec', await ev(`document.querySelector('#sec-next')?.closest('section')?.innerText`))
await shot('01_dashboard_with_work.png')

await ev(`(async()=>{
  const sec = document.querySelector('#sec-next').closest('section')
  const row = [...sec.querySelectorAll('.row')].find(r => r.textContent.includes('Đóng gói'))
  row && row.querySelector('button').click()
})()`)
await sleep(1500)
await shot('02_pack_dialog.png')
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await sleep(600)

const nav = []
for (const label of ['Duyệt', 'Xem lỗi', 'Audit', 'Xem và chạy lại', 'Theo dõi']) {
  await send('Page.navigate', { url: 'http://127.0.0.1:5321/#/' })
  await send('Page.reload')
  await ready()
  const to = await ev(`(async()=>{
    const sec = document.querySelector('#sec-next').closest('section')
    const row = [...sec.querySelectorAll('.row')].find(r => r.querySelector('button').textContent.trim().startsWith(${JSON.stringify(label)}))
    if (!row) return 'NO ROW'
    row.querySelector('button').click()
    await new Promise(r => setTimeout(r, 1200))
    return location.hash
  })()`)
  nav.push(label + ' -> ' + to)
}
console.log(nav.join('\n'))

await send('Page.reload')
await ready()
await ev(`(async()=>{
  const app = document.querySelector('#app').__vue_app__
  const pinia = app.config.globalProperties.$pinia
  const st = (n) => pinia._s.get(n)
  const gates = st('gates')
  for (const g of [...gates.list]) await gates.resolve(g.stepId, g.kind === 'pick' ? { picked: g.candidates.slice(0, Math.max(1, g.k || 1)).map(b => b.hash) } : { approved: true })
  const comp = document.querySelector('#sec-next').closest('section').__vueParentComponent
  comp.setupState.clock = Date.now() / 1000 + 3 * 86400
  comp.setupState.remote = { generated_at: 0, unpacked: [], stale_audits: [] }
  comp.setupState.batches = []
})()`)
await sleep(1500)
console.log('empty sec', await ev(`document.querySelector('#sec-next').closest('section').innerText`))
await shot('03_dashboard_empty.png')
console.log('LOGS', JSON.stringify(logs, null, 1))
ws.close()
edge.kill()
process.exit(0)

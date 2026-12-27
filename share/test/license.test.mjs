// lib/license.js 시험: node --test share/test
// D1 은 Node 의 SQLite(schema.sql 그대로)로, Paddle·Lemon Squeezy·메일 창구는 가짜 fetch 로 대신합니다.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webhook, licenseApi, newKey, paddleSigned } from '../lib/license.js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const PRICE_JOCBO = 'pri_01m7ztfe2xx5kfn1p583cfzac9';
const PRICE_FIND = 'pri_findinside0000000000000000';
const TXN = 'txn_01h0000000000000000000000a';

/** D1 처럼 prepare().bind().first()/all()/run() 과 batch() 를 내놓는 SQLite. */
function d1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(schema);
  const prep = (text, args = []) => ({
    bind: (...a) => prep(text, a),
    first: async () => sql.prepare(text).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(text).all(...args) }),
    run: async () => { const r = sql.prepare(text).run(...args); return { meta: { changes: r.changes } }; },
  });
  return { sql, prepare: text => prep(text), batch: async list => Promise.all(list.map(s => s.run())) };
}

let env, mails, lemon, paddleTxn;
const SECRET = 'whsec_test';

beforeEach(() => {
  mails = [];
  paddleTxn = { id: TXN, status: 'completed', customer_id: 'ctm_1', items: [{ price: { id: PRICE_JOCBO }, quantity: 1 }] };
  lemon = { up: true, keys: { 'A1B2C3D4-1111-4222-8333-444455556666': { product: 1420186, used: ['ls-inst-1'], limit: 2 } } };
  env = {
    DB: d1(), PADDLE_ENV: 'sandbox', PADDLE_API_KEY: 'k', PADDLE_WEBHOOK_SECRET: SECRET,
    PADDLE_PRICES: JSON.stringify({ [PRICE_JOCBO]: 'jocbo', [PRICE_FIND]: 'findinside' }),
    LS_PRODUCTS: JSON.stringify({ 1420186: 'jocbo', 1420193: 'findinside' }),
    MAIL_URL: 'https://mail.test/send', MAIL_SECRET: 'm', SITE_URL: 'https://jocbo.pages.dev',
  };
  globalThis.fetch = async (url, init = {}) => {
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.startsWith('https://sandbox-api.paddle.com/transactions/')) {
      return url.endsWith(paddleTxn.id) ? reply({ data: paddleTxn }) : reply({ error: { code: 'not_found' } }, 404);
    }
    if (url === 'https://sandbox-api.paddle.com/customers/ctm_1') return reply({ data: { email: 'Buyer@Example.com', name: '홍길동' } });
    if (url === env.MAIL_URL) {
      const body = JSON.parse(init.body);
      assert.equal(body.secret, 'm');
      mails.push(body);
      return reply({ ok: true });
    }
    if (url.startsWith('https://api.lemonsqueezy.com/v1/licenses/')) {
      if (!lemon.up) throw new TypeError('fetch failed');
      const f = Object.fromEntries(new URLSearchParams(init.body));
      const k = lemon.keys[f.license_key];
      if (!k) return reply({ activated: false, error: 'license_key not found.' }, 404);
      if (url.endsWith('/validate')) {
        return reply({ valid: !k.disabled && k.used.includes(f.instance_id), license_key: { status: k.disabled ? 'disabled' : 'active' },
          meta: { product_id: k.product } });
      }
      if (url.endsWith('/activate')) {
        if (k.used.length >= k.limit) return reply({ activated: false, error: 'This license key has reached the activation limit.' }, 400);
        k.used.push(`ls-inst-${k.used.length + 1}`);
        return reply({ activated: true, instance: { id: k.used.at(-1) }, license_key: { activation_usage: k.used.length, activation_limit: k.limit },
          meta: { product_id: k.product, order_id: 4800001, customer_email: 'ls-buyer@example.com', customer_name: 'test buyer' } });
      }
      k.used = k.used.filter(i => i !== f.instance_id);
      return reply({ deactivated: true });
    }
    throw new Error('unexpected fetch ' + url);
  };
});

async function signed(body, ts = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}:${body}`)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return `ts=${ts};h1=${mac}`;
}
const hook = async (event, signature) => {
  const body = JSON.stringify(event);
  return webhook(new Request('https://x/api/paddle/webhook', { method: 'POST', body, headers: { 'paddle-signature': signature ?? await signed(body) } }), env);
};
const call = (path, body) => licenseApi(new Request('https://x/api/' + path, body ? { method: 'POST', body: JSON.stringify(body) } : {}), env, path.split('?')[0].split('/'));
const read = async response => ({ status: response.status, ...(await response.json()) });

test('키 모양: 상품 머리글 + 4자리 네 묶음, 헷갈리는 글자 없음', () => {
  const key = newKey('jocbo');
  assert.match(key, /^JOCBO-[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
  assert.match(newKey('findinside'), /^FIND-/);
});

test('결제 완료 알림 → 키 하나 발급, 메일 한 통', async () => {
  const r = await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  assert.equal(r.status, 200);
  const rows = env.DB.sql.prepare('SELECT * FROM licenses').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, 'buyer@example.com');
  assert.equal(rows[0].product, 'jocbo');
  assert.ok(rows[0].mailed > 0);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'buyer@example.com');
  assert.ok(mails[0].text.includes(rows[0].key));
  assert.ok(mails[0].text.includes('홍길동 님'));
  assert.ok(mails[0].text.includes('https://jocbo.pages.dev/license'));
});

test('같은 알림이 두 번 와도 키는 하나, 메일도 한 통', async () => {
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) n FROM licenses').get().n, 1);
  assert.equal(mails.length, 1);
});

test('결제 알림과 구매 완료 화면 조회가 동시에 와도 메일은 한 통, 보낸 이는 흥한소프트', async () => {
  await Promise.all([
    hook({ event_type: 'transaction.completed', data: { id: TXN } }),
    call(`license/order?txn=${TXN}`),
    call(`license/order?txn=${TXN}`),
  ]);
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) n FROM licenses').get().n, 1);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].name, '흥한소프트 (우리의 족보)');
  assert.ok(mails[0].text.includes('흥한소프트(K Software)'));
  assert.ok(mails[0].text.includes(`주문 번호: ${TXN}`));
});

test('서명이 틀리거나 오래된 알림은 거절', async () => {
  assert.equal((await hook({ event_type: 'transaction.completed', data: { id: TXN } }, 'ts=1;h1=00')).status, 401);
  const body = '{}';
  assert.equal(await paddleSigned(env, await signed(body, Math.floor(Date.now() / 1000) - 3600), body), false);
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) n FROM licenses').get().n, 0);
});

test('수량 2, 두 상품을 함께 사면 키 3개를 한 메일로', async () => {
  paddleTxn.items = [{ price: { id: PRICE_JOCBO }, quantity: 2 }, { price: { id: PRICE_FIND }, quantity: 1 }];
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const rows = env.DB.sql.prepare('SELECT product FROM licenses ORDER BY product').all().map(r => r.product);
  assert.deepEqual(rows, ['findinside', 'jocbo', 'jocbo']);
  assert.equal(mails.length, 1);
  assert.equal((mails[0].text.match(/(JOCBO|FIND)-/g) || []).length, 3);
});

test('모르는 가격만 있는 결제에는 키를 만들지 않음', async () => {
  paddleTxn.items = [{ price: { id: 'pri_other' }, quantity: 1 }];
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) n FROM licenses').get().n, 0);
  assert.equal(mails.length, 0);
});

test('구매 완료 화면: 알림보다 먼저 물어도 발급해 보여 주고, 아직 결제 전이면 기다림', async () => {
  paddleTxn.status = 'ready';
  assert.equal((await call(`license/order?txn=${TXN}`)).status, 202);
  paddleTxn.status = 'completed';
  const r = await read(await call(`license/order?txn=${TXN}`));
  assert.equal(r.status, 200);
  assert.equal(r.keys.length, 1);
  assert.equal(r.email, 'b****@example.com');
  assert.equal(r.mailed, true);
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  assert.equal(mails.length, 1);
  assert.equal((await call('license/order?txn=nope')).status, 400);
});

test('메일 창구가 없으면 키는 만들고 나중에 보냄', async () => {
  const url = env.MAIL_URL; delete env.MAIL_URL;
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  assert.equal(env.DB.sql.prepare('SELECT mailed FROM licenses').get().mailed, 0);
  env.MAIL_URL = url;
  const r = await read(await call(`license/order?txn=${TXN}`));
  assert.equal(r.mailed, true);
  assert.equal(mails.length, 1);
});

test('PC 2대까지 등록, 3대째 거절, 해제하면 다시 자리', async () => {
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const key = env.DB.sql.prepare('SELECT key FROM licenses').get().key;
  const a = await read(await call('license/activate', { key: key.toLowerCase(), name: 'PC-1', product: 'jocbo' }));
  assert.equal(a.activated, true);
  assert.equal(a.product, 'jocbo');
  assert.equal((await call('license/activate', { key, name: 'PC-2', product: 'jocbo' })).status, 200);
  const third = await read(await call('license/activate', { key, name: 'PC-3', product: 'jocbo' }));
  assert.equal(third.status, 409);
  assert.match(third.detail, /PC 2대/);
  assert.equal((await read(await call('license/deactivate', { key, instance: a.instance }))).deactivated, true);
  assert.equal((await call('license/activate', { key, name: 'PC-3', product: 'jocbo' })).status, 200);
});

test('다른 상품 키, 없는 키, 환불된 키는 거절', async () => {
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const key = env.DB.sql.prepare('SELECT key FROM licenses').get().key;
  assert.equal((await call('license/activate', { key, product: 'findinside' })).status, 400);
  assert.equal((await call('license/activate', { key: 'JOCBO-AAAA-BBBB-CCCC-DDDD', product: 'jocbo' })).status, 404);
  await hook({ event_type: 'adjustment.created', data: { action: 'refund', status: 'pending_approval', transaction_id: TXN } });
  assert.equal((await call('license/activate', { key, product: 'jocbo' })).status, 200);
  await hook({ event_type: 'adjustment.updated', data: { action: 'refund', status: 'approved', transaction_id: TXN } });
  const r = await read(await call('license/activate', { key, product: 'jocbo' }));
  assert.equal(r.status, 403);
  assert.match(r.detail, /환불/);
});

test('Lemon Squeezy 키: 처음 들어오면 이어받고, 이미 쓰던 PC 1대도 셈', async () => {
  const key = 'a1b2c3d4-1111-4222-8333-444455556666';
  const a = await read(await call('license/activate', { key, name: 'PC-2', product: 'jocbo' }));
  assert.equal(a.activated, true);
  const row = env.DB.sql.prepare('SELECT * FROM licenses').get();
  assert.equal(row.source, 'lemonsqueezy');
  assert.equal(row.email, 'ls-buyer@example.com');
  assert.equal(env.DB.sql.prepare('SELECT COUNT(*) n FROM activations').get().n, 2);
  // Lemon Squeezy 가 PC 수를 세는 동안: 3대째는 그쪽이 거절
  assert.equal((await call('license/activate', { key, product: 'jocbo' })).status, 409);
});

test('Lemon Squeezy 가 닫힌 뒤에도 이어받은 키는 여기서 셈, 옛 PC 해제도 됨', async () => {
  const key = 'A1B2C3D4-1111-4222-8333-444455556666';
  const first = await read(await call('license/activate', { key, name: 'PC-2', product: 'jocbo' }));
  lemon.up = false;
  assert.equal((await call('license/activate', { key, product: 'jocbo' })).status, 409);
  // 이 서버를 거치지 않고 등록했던 옛 PC(ls-inst-1)를 풀면 자리표 하나가 비워짐
  assert.equal((await read(await call('license/deactivate', { key, instance: 'ls-inst-1' }))).deactivated, true);
  assert.equal((await call('license/activate', { key, name: 'PC-3', product: 'jocbo' })).status, 200);
  assert.ok(first.instance);
});

test('Lemon Squeezy 가 닫힌 뒤 처음 보는 Lemon Squeezy 키는 거절', async () => {
  lemon.up = false;
  assert.equal((await call('license/activate', { key: 'A1B2C3D4-1111-4222-8333-444455556666', product: 'jocbo' })).status, 404);
});

test('미리 넣어 둔 Lemon Squeezy 키: 종료일 뒤 그쪽이 "없는 키"라고 답해도 여기서 등록·확인·해제', async () => {
  const key = 'A1B2C3D4-1111-4222-8333-444455556666';
  const check = body => call('license/validate', body);
  // 옛 판으로 등록한 손님의 키를 서버에 미리 넣은 모양(PC 1대 = 자리표 legacy-1)
  env.DB.sql.prepare("INSERT INTO licenses (key, product, email, name, txn, seq, source, status, max_pcs, created, mailed) "
    + "VALUES (?, 'jocbo', 'ls-buyer@example.com', '', 'ls:1', 1, 'lemonsqueezy', 'active', 2, 0, 1)").run(key);
  env.DB.sql.prepare("INSERT INTO activations (key, instance, name, created) VALUES (?, 'legacy-1', '이전 등록', 0)").run(key);
  env.LS_END = '2000-01-01T00:00:00Z';
  lemon.keys = {}; // 닫힌 뒤 그쪽은 모든 키를 "없음"이라고 답함
  const pc = await read(await call('license/activate', { key, name: 'PC-new', product: 'jocbo' }));
  assert.equal(pc.activated, true);
  assert.equal((await read(await check({ key, instance: pc.instance, product: 'jocbo' }))).valid, true);
  assert.equal((await call('license/activate', { key, product: 'jocbo' })).status, 409);
  assert.equal((await read(await call('license/deactivate', { key, instance: 'ls-inst-1' }))).deactivated, true);
  assert.equal((await call('license/activate', { key, name: 'PC-3', product: 'jocbo' })).status, 200);
  // 넣어 두지 않은 키는 등록 거절, 확인은 503(프로그램이 이전 상태를 지킴)
  assert.equal((await call('license/activate', { key: '11111111-2222-4333-8444-555566667777', product: 'jocbo' })).status, 404);
  assert.equal((await check({ key: '11111111-2222-4333-8444-555566667777', instance: 'x', product: 'jocbo' })).status, 503);
});

test('FindInside 의 Lemon Squeezy 키를 우리의 족보에 넣으면 거절하고 자리를 돌려줌', async () => {
  lemon.keys['11111111-2222-3333-4444-555555555555'] = { product: 1420193, used: [], limit: 2 };
  assert.equal((await call('license/activate', { key: '11111111-2222-3333-4444-555555555555', product: 'jocbo' })).status, 400);
  assert.equal(lemon.keys['11111111-2222-3333-4444-555555555555'].used.length, 0);
});

test('FindInside 결제: 가격 ID로 알아보고 FIND 키를 FindInside 이름의 메일로', async () => {
  paddleTxn.items = [{ price: { id: PRICE_FIND }, quantity: 1 }];
  paddleTxn.custom_data = { product: 'jocbo' };   // customData 는 보지 않음
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const row = env.DB.sql.prepare('SELECT * FROM licenses').get();
  assert.equal(row.product, 'findinside');
  assert.equal(row.max_pcs, 2);
  assert.match(row.key, /^FIND-[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].name, '흥한소프트 (FindInside)');
  assert.equal(mails[0].subject, '[FindInside] FindInside 라이선스 키 안내');
  assert.ok(mails[0].text.includes(row.key));
  // 메일 속 링크는 FindInside 사이트로, jocbo 주소는 없음
  const text = mails[0].text;
  assert.ok(text.includes('키를 잃어버리셨다면: https://findinside.netlify.app/license?test=1'));
  assert.ok(text.includes('사용 안내: https://findinside.netlify.app/#howto'));
  assert.ok(text.includes('hung6789@naver.com'));
  assert.ok(!text.includes('2026.11.10'));
  assert.ok(text.trim().endsWith('흥한소프트(K Software) · FindInside · https://findinside.netlify.app'));
  assert.ok(!text.includes('jocbo'));
});

test('족보 메일은 그대로 jocbo 주소, 실제 결제면 FindInside 주소에 ?test=1 이 없음', async () => {
  paddleTxn.items = [{ price: { id: PRICE_JOCBO }, quantity: 1 }, { price: { id: PRICE_FIND }, quantity: 1 }];
  env.PADDLE_ENV = 'live';
  env.PADDLE_API_BASE = 'https://sandbox-api.paddle.com';
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const text = mails[0].text;
  assert.ok(text.includes('키를 잃어버리셨다면: https://jocbo.pages.dev/license'));
  assert.ok(text.includes('키를 잃어버리셨다면: https://findinside.netlify.app/license\n'));
  assert.ok(text.includes('사용 안내: https://jocbo.pages.dev/guide/'));
  // 옛 판(2026.11.9 이하)은 새 키를 알아보지 못하므로, 우리의 족보 키에만 업데이트 안내를 한 번 적습니다.
  assert.equal(text.split('2026.11.10 이상').length, 2);
});

test('FindInside 사이트의 키 다시 받기: 미리 묻기(OPTIONS) 허용, FindInside 키만 보냄', async () => {
  paddleTxn.items = [{ price: { id: PRICE_JOCBO }, quantity: 1 }, { price: { id: PRICE_FIND }, quantity: 1 }];
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  mails = [];
  const origin = 'https://findinside.netlify.app';
  const pre = await licenseApi(new Request('https://x/api/license/resend', { method: 'OPTIONS', headers: { origin } }), env, ['license', 'resend']);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), origin);
  assert.match(pre.headers.get('access-control-allow-headers'), /Content-Type/);
  const r = await licenseApi(new Request('https://x/api/license/resend', { method: 'POST', headers: { origin },
    body: JSON.stringify({ email: 'buyer@example.com', product: 'findinside' }) }), env, ['license', 'resend']);
  assert.equal(r.headers.get('access-control-allow-origin'), origin);
  assert.equal(mails.length, 1);
  assert.ok(/FIND-/.test(mails[0].text) && !/JOCBO-/.test(mails[0].text));
  // 상품마다 5분을 따로 세므로, 족보 사이트의 다시 받기는 막히지 않음
  await call('license/resend', { email: 'buyer@example.com' });
  assert.equal(mails.length, 2);
  assert.ok(mails[0].text.includes('요청하신 라이선스 키를 다시 보내 드립니다.'));
  assert.ok(!mails[0].text.includes('구매해 주셔서'));
  // 다른 사이트의 미리 묻기는 허용하지 않음
  const evil = await licenseApi(new Request('https://x/api/license/resend', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }), env, ['license', 'resend']);
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
});

test('구매 완료 화면 주소는 FindInside 결제 사이트에만 열림', async () => {
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const ask = origin => licenseApi(new Request(`https://x/api/license/order?txn=${TXN}`, { headers: { origin } }), env, ['license', 'order']);
  for (const origin of ['https://findinside.netlify.app', 'https://findinside.pages.dev']) {
    const from = await ask(origin);
    assert.equal(from.headers.get('access-control-allow-origin'), origin);
    assert.equal((await from.json()).keys.length, 1);
  }
  assert.equal((await ask('https://x.findinside.pages.dev')).headers.get('access-control-allow-origin'), null);
  assert.equal((await ask('https://evil.example')).headers.get('access-control-allow-origin'), null);
});

test('확인: 등록한 PC는 valid, 해제·환불·다른 프로그램·없는 키는 valid:false', async () => {
  paddleTxn.items = [{ price: { id: PRICE_FIND }, quantity: 1 }];
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const key = env.DB.sql.prepare('SELECT key FROM licenses').get().key;
  const { instance } = await read(await call('license/activate', { key, name: 'PC-1', product: 'findinside' }));
  const check = async body => read(await call('license/validate', body));

  assert.deepEqual(await check({ key, instance, product: 'findinside' }), { status: 200, valid: true, product: 'findinside' });
  const other = await check({ key, instance, product: 'jocbo' });
  assert.equal(other.valid, false);
  assert.match(other.detail, /키가 아닙니다/);
  assert.equal((await check({ key: 'FIND-AAAA-BBBB-CCCC-DDDD', instance, product: 'findinside' })).valid, false);
  assert.equal((await check({ key, product: 'findinside' })).valid, false);

  await call('license/deactivate', { key, instance });
  const gone = await check({ key, instance, product: 'findinside' });
  assert.equal(gone.valid, false);
  assert.match(gone.detail, /해제/);

  const again = (await read(await call('license/activate', { key, name: 'PC-1', product: 'findinside' }))).instance;
  assert.equal((await check({ key, instance: again, product: 'findinside' })).valid, true);
  await hook({ event_type: 'adjustment.updated', data: { action: 'refund', status: 'approved', transaction_id: TXN } });
  const refunded = await check({ key, instance: again, product: 'findinside' });
  assert.equal(refunded.valid, false);
  assert.match(refunded.detail, /환불/);
});

test('확인: Lemon Squeezy 키는 그쪽 답을 따르고, 닿지 않으면 503(이전 상태 유지)', async () => {
  const key = '11111111-2222-3333-4444-555555555555';
  lemon.keys[key] = { product: 1420193, used: [], limit: 2 };
  const { instance } = await read(await call('license/activate', { key, name: 'PC-1', product: 'findinside' }));
  const check = async (body = { key, instance, product: 'findinside' }) => read(await call('license/validate', body));
  assert.equal((await check()).valid, true);
  assert.equal((await check({ key, instance, product: 'jocbo' })).valid, false);
  assert.equal((await check({ key, instance: 'ls-inst-9', product: 'findinside' })).valid, false);
  lemon.keys[key].disabled = true;
  assert.match((await check()).detail, /환불/);
  // Lemon Squeezy 에 닿지 않으면: 이어받은 키는 여기서 확인, 모르는 키는 503
  lemon.keys[key].disabled = false;
  lemon.up = false;
  assert.equal((await check()).valid, true);
  assert.equal((await check({ key: 'A1B2C3D4-1111-4222-8333-444455556666', instance: 'x', product: 'jocbo' })).status, 503);
});

test('두 번 산 키를 다시 받으면 주문 번호를 키마다 적고, 키는 굵게', async () => {
  paddleTxn.items = [{ price: { id: PRICE_FIND }, quantity: 1 }];
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const TXN2 = 'txn_01h0000000000000000000000b';
  paddleTxn = { ...paddleTxn, id: TXN2 };
  await hook({ event_type: 'transaction.completed', data: { id: TXN2 } });
  mails = [];
  await call('license/resend', { email: 'buyer@example.com', product: 'findinside' });
  const text = mails[0].text;
  assert.match(text, new RegExp(`FIND-[0-9A-Z-]+ \\(주문 번호 ${TXN}\\)`));
  assert.match(text, new RegExp(`FIND-[0-9A-Z-]+ \\(주문 번호 ${TXN2}\\)`));
  assert.ok(!text.includes('주문 번호: '));
  assert.equal((mails[0].html.match(/<b style/g) || []).length, 2);
});

test('키 다시 받기: 산 메일이면 보내고, 아니면 조용히, 5분 안에 또 누르면 보내지 않음', async () => {
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  mails = [];
  const r = await read(await call('license/resend', { email: ' BUYER@example.com ' }));
  assert.equal(r.ok, true);
  assert.equal(mails.length, 1);
  await call('license/resend', { email: 'buyer@example.com' });
  assert.equal(mails.length, 1);
  assert.equal((await read(await call('license/resend', { email: 'nobody@example.com' }))).ok, true);
  assert.equal(mails.length, 1);
  assert.equal((await call('license/resend', { email: 'not-an-email' })).status, 400);
});

test('운영자 알림: 결제 페이지에 적은 성함·메일·금액을 한 번만, 키는 적지 않음', async () => {
  env.OWNER_MAIL = 'owner@example.com'; env.PADDLE_ENV = 'sandbox';
  Object.assign(paddleTxn, { custom_data: { name: '  김\n<b>영희  ' }, currency_code: 'KRW', details: { totals: { grand_total: '32000' } } });
  await Promise.all([
    hook({ event_type: 'transaction.completed', data: { id: TXN } }),
    call(`license/order?txn=${TXN}`),
    call(`license/order?txn=${TXN}`),
  ]);
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const row = env.DB.sql.prepare('SELECT * FROM licenses').get();
  assert.equal(row.name, '김 b 영희');
  assert.equal(mails.length, 2);
  assert.ok(mails[0].text.includes('김 b 영희 님, 구매해 주셔서 감사합니다.'));
  const notice = mails[1];
  assert.equal(notice.to, 'owner@example.com');
  assert.equal(notice.subject, '[시험] [새 구매] 우리의 족보 · 김 b 영희 님');
  for (const part of ['buyer@example.com', '32,000원', TXN, '손님께 보냄']) assert.ok(notice.text.includes(part), part);
  assert.ok(notice.html.includes('href="mailto:buyer@example.com"'));
  assert.ok(!notice.text.includes(row.key) && !notice.html.includes(row.key));
});

test('운영자 알림: 성함이 없으면 Paddle 의 이름, 그것도 없으면 메일을 제목에', async () => {
  env.OWNER_MAIL = 'owner@example.com';
  paddleTxn.custom_data = { product: 'findinside' };
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  assert.ok(mails[1].subject.endsWith('홍길동 님'));
  const before = globalThis.fetch;
  globalThis.fetch = (url, init) => url.endsWith('/customers/ctm_1')
    ? Promise.resolve(new Response(JSON.stringify({ data: { email: 'b@example.com', name: null } }))) : before(url, init);
  paddleTxn.id = 'txn_01h0000000000000000000000b';
  await hook({ event_type: 'transaction.completed', data: { id: paddleTxn.id } });
  assert.ok(mails[3].subject.endsWith('· b@example.com'));
  assert.ok(mails[3].text.includes('성함: 적지 않음'));
  // 카드 결제창에 적은 카드 명의는 성함으로 씁니다(실패한 시도에는 없을 수 있음).
  paddleTxn.id = 'txn_01h0000000000000000000000c';
  paddleTxn.payments = [{ method_details: { type: 'card', card: null } }, { method_details: { type: 'card', card: { cardholder_name: '김카드' } } }];
  await hook({ event_type: 'transaction.completed', data: { id: paddleTxn.id } });
  assert.ok(mails[5].subject.endsWith('· 김카드 님'));
});

test('운영자 알림: 손님 메일이 실패하면 실패로 알리고, 알림이 실패해도 키와 손님 메일은 그대로', async () => {
  env.OWNER_MAIL = 'owner@example.com';
  const before = globalThis.fetch;
  let broken = 'buyer@example.com';
  globalThis.fetch = (url, init) => url === env.MAIL_URL && JSON.parse(init.body).to === broken
    ? Promise.resolve(new Response('{"ok":false}')) : before(url, init);
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  assert.equal(mails.length, 1);
  assert.ok(mails[0].subject.includes('키 메일 실패'));
  assert.equal(env.DB.sql.prepare('SELECT mailed FROM licenses').get().mailed, 0);
  broken = 'owner@example.com';
  const r = await read(await call(`license/order?txn=${TXN}`));
  assert.equal(r.status, 200);
  assert.equal(r.mailed, true);
  assert.equal(mails.at(-1).to, 'buyer@example.com');
});

test('운영자 알림: 환불은 처음 한 번만, 승인 전에는 알리지 않음', async () => {
  env.OWNER_MAIL = 'owner@example.com';
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  mails.length = 0;
  const data = { action: 'refund', transaction_id: TXN };
  await hook({ event_type: 'adjustment.created', data: { ...data, status: 'pending_approval' } });
  assert.equal(mails.length, 0);
  await hook({ event_type: 'adjustment.updated', data: { ...data, status: 'approved' } });
  await hook({ event_type: 'adjustment.updated', data: { ...data, status: 'approved' } });
  assert.equal(mails.length, 1);
  assert.ok(mails[0].subject.includes('[환불] 우리의 족보 · 홍길동 님'));
});

// 다른 PC 풀기: 확인 번호를 받아(구매 메일) 넣습니다.
async function releaseWith(key, instance) {
  const first = await read(await call('license/release', { key, instance, product: 'jocbo' }));
  if (!first.code_sent) return first;
  env.DB.sql.prepare('UPDATE release_codes SET sent = sent - 61000').run(); // 다음 시험에서 새 번호를 받을 수 있게
  const code = mails.at(-1).text.match(/확인 번호: (\d{6})/)[1];
  return read(await call('license/release', { key, instance, product: 'jocbo', code }));
}

test('자리가 다 차면 등록된 PC 목록을 주고, 구매 메일의 확인 번호로 하나를 풀면 바로 등록(30일에 2번까지)', async () => {
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const key = env.DB.sql.prepare('SELECT key FROM licenses').get().key;
  const a = await read(await call('license/activate', { key, name: 'PC-1', product: 'jocbo' }));
  await call('license/activate', { key, name: 'PC-2', product: 'jocbo' });
  const third = await read(await call('license/activate', { key, name: 'PC-3', product: 'jocbo' }));
  assert.equal(third.status, 409);
  assert.equal(third.full, true);
  assert.deepEqual(third.pcs.map(p => p.name), ['PC-1', 'PC-2']);
  // 다른 상품 키·없는 키·없는 자리는 풀지 않음
  assert.equal((await call('license/release', { key, instance: a.instance, product: 'findinside' })).status, 400);
  assert.equal((await call('license/release', { key: 'JOCBO-AAAA-BBBB-CCCC-DDDD', instance: a.instance, product: 'jocbo' })).status, 404);
  assert.equal((await call('license/release', { key, instance: 'ins_none', product: 'jocbo' })).status, 404);
  // 키만 알아서는 풀리지 않음: 번호는 구매 메일로만 가고, 틀린 번호는 거절
  const sent = await read(await call('license/release', { key, instance: a.instance, product: 'jocbo' }));
  assert.equal(sent.code_sent, true);
  assert.equal(sent.email, 'b****@example.com');
  assert.equal(mails.at(-1).to, 'buyer@example.com');
  const wrong = await read(await call('license/release', { key, instance: a.instance, product: 'jocbo', code: '000000' === mails.at(-1).text.match(/(\d{6})/)[1] ? '111111' : '000000' }));
  assert.equal(wrong.status, 400);
  assert.equal((await read(await call('license/validate', { key, instance: a.instance, product: 'jocbo' }))).valid, true);
  assert.equal((await releaseWith(key, a.instance)).released, true);
  // 풀린 PC는 확인에서 valid:false, 새 PC는 등록됨
  assert.equal((await read(await call('license/validate', { key, instance: a.instance, product: 'jocbo' }))).valid, false);
  const c = await read(await call('license/activate', { key, name: 'PC-3', product: 'jocbo' }));
  assert.equal(c.activated, true);
  // 두 번째 풀기까지 되고, 세 번째는 30일 기다림
  const pcs = (await read(await call('license/activate', { key, name: 'PC-4', product: 'jocbo' }))).pcs;
  assert.equal((await releaseWith(key, pcs[0].instance)).released, true);
  await call('license/activate', { key, name: 'PC-4', product: 'jocbo' });
  const more = (await read(await call('license/activate', { key, name: 'PC-5', product: 'jocbo' }))).pcs;
  const r = await read(await call('license/release', { key, instance: more[0].instance, product: 'jocbo' }));
  assert.equal(r.status, 429);
  assert.match(r.detail, /30일에 2번/);
});

test('확인 번호: 다섯 번 틀리면 막히고, 10분이 지나면 다시 받아야 함', async () => {
  await hook({ event_type: 'transaction.completed', data: { id: TXN } });
  const key = env.DB.sql.prepare('SELECT key FROM licenses').get().key;
  const a = await read(await call('license/activate', { key, name: 'PC-1', product: 'jocbo' }));
  await call('license/release', { key, instance: a.instance, product: 'jocbo' });
  const code = mails.at(-1).text.match(/확인 번호: (\d{6})/)[1];
  const bad = code === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) await call('license/release', { key, instance: a.instance, product: 'jocbo', code: bad });
  const locked = await read(await call('license/release', { key, instance: a.instance, product: 'jocbo', code }));
  assert.match(locked.detail, /여러 번 틀렸습니다/);
  env.DB.sql.prepare('UPDATE release_codes SET sent = sent - 700000, tries = 0').run();
  assert.match((await read(await call('license/release', { key, instance: a.instance, product: 'jocbo', code }))).detail, /지났습니다/);
});

test('Lemon Squeezy 키: 자리가 다 차면 목록(겹친 자리표는 빼고)을 주고, 풀면 그때부터 여기서 셈', async () => {
  const key = 'A1B2C3D4-1111-4222-8333-444455556666';
  await call('license/activate', { key, name: 'PC-2', product: 'jocbo' });
  // 자리표가 이름 있는 PC와 겹쳐 3건이 된 경우(실제 손님 두 분과 같은 모양)
  env.DB.sql.prepare("INSERT INTO activations (key, instance, name, created) VALUES (?, 'ins_named', 'PC-1', 1)").run(key);
  const full = await read(await call('license/activate', { key, name: 'PC-3', product: 'jocbo' }));
  assert.equal(full.status, 409);
  assert.equal(full.pcs.length, 2);
  assert.ok(full.pcs.every(p => !p.instance.startsWith('legacy-')));
  const target = full.pcs.find(p => p.name === 'PC-1').instance;
  assert.equal((await releaseWith(key, target)).released, true);
  assert.equal(mails.at(-2)?.to ?? mails.at(-1).to, 'ls-buyer@example.com');
  assert.equal(env.DB.sql.prepare('SELECT source FROM licenses').get().source, 'lemonsqueezy-here');
  const c = await read(await call('license/activate', { key, name: 'PC-3', product: 'jocbo' }));
  assert.equal(c.activated, true);
  assert.equal((await read(await call('license/validate', { key, instance: c.instance, product: 'jocbo' }))).valid, true);
});

test('Lemon Squeezy 에 직접 등록한 PC(자리표만 있음): 닫힌 뒤 확인해도 정식판, 자리표를 그 PC로 바꿔 한 번만 셈', async () => {
  const key = 'A1B2C3D4-1111-4222-8333-444455556666';
  env.DB.sql.prepare("INSERT INTO licenses (key, product, email, name, txn, seq, source, status, max_pcs, created, mailed) "
    + "VALUES (?, 'jocbo', 'ls-buyer@example.com', '', 'ls:1', 1, 'lemonsqueezy', 'active', 2, 0, 1)").run(key);
  env.DB.sql.prepare("INSERT INTO activations (key, instance, name, created) VALUES (?, 'legacy-1', '이전 등록', 0)").run(key);
  env.LS_END = '2000-01-01T00:00:00Z';
  lemon.keys = {};
  const check = async instance => read(await call('license/validate', { key, instance, product: 'jocbo' }));
  assert.equal((await check('ls-old-pc')).valid, true);
  assert.equal((await check('ls-old-pc')).valid, true);
  // 자리표는 그 PC가 가져갔으므로, 다른 모르는 등록 번호는 거절
  assert.equal((await check('ls-someone-else')).valid, false);
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM activations WHERE key = ?").get(key).n, 1);
  // 그 PC를 풀면 자리가 비고, 풀린 PC는 다음 확인에서 무료판
  assert.equal((await releaseWith(key, 'ls-old-pc')).released, true);
  assert.equal((await check('ls-old-pc')).valid, false);
});

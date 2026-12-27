// 우리의 족보·FindInside 라이선스 서버 (Cloudflare Pages Functions 에서 부릅니다).
//
// 결제는 Paddle 이 받고, 키는 여기서 만들어 D1 에 둡니다. 결제 회사가 바뀌어도 키는
// 그대로입니다. Lemon Squeezy 에서 산 키(2027-03-31 결제 종료)도 처음 들어올 때
// 이어받아, 그 뒤로는 여기서 확인합니다.
//
//   Paddle → 여기
//     POST /api/paddle/webhook          결제 완료(transaction.completed) → 키 발급·메일
//                                       환불(adjustment.*, refund·approved) → 키 막기
//   홈페이지
//     GET  /api/license/order?txn=...   구매 완료 화면에 보일 키 (알림이 늦으면 여기서 발급)
//     POST /api/license/resend          {email} → 그 메일로 산 키를 다시 보냄
//   PC 프로그램
//     POST /api/license/activate        {key, name, product} → {activated, instance, product}
//     POST /api/license/deactivate      {key, instance}
//     POST /api/license/validate        {key, instance, product} → {valid, product?, detail?}
//     POST /api/license/release         {key, instance, product} → {code_sent, email}  구매 메일로 확인 번호를 보냄
//                                       {key, instance, product, code} → {released}  자리가 다 찼을 때 다른 PC 등록 풀기
//                                       (activate 가 409 로 답할 때 등록된 PC 목록 pcs 를 함께 줍니다)
//   FindInside 결제 페이지(findinside.netlify.app, findinside.pages.dev)도 GET /api/license/order 를 부를 수 있습니다.
//   상품은 결제의 가격 ID(PADDLE_PRICES)로 알아봅니다. customData 에서는 성함(name)만 봅니다.
//
// 환경 값 (wrangler.toml [vars] 또는 비밀값):
//   PADDLE_ENV              'sandbox' | 'live'
//   PADDLE_PRICES           '{"pri_...":"jocbo","pri_...":"findinside"}'
//   PADDLE_API_KEY          (비밀) 읽기 권한 API 키
//   PADDLE_WEBHOOK_SECRET   (비밀) 알림 서명 키
//   LS_PRODUCTS             '{"1420186":"jocbo","1420193":"findinside"}'
//   MAIL_URL, MAIL_SECRET   (비밀) Gmail 발송 창구(Apps Script)
//   SITE_URL                'https://jocbo.pages.dev'
//   OWNER_MAIL              구매·환불 알림을 받을 운영자 메일(없으면 알리지 않음)

export const PRODUCTS = {
  jocbo: { name: '우리의 족보 정식판', brand: '우리의 족보', prefix: 'JOCBO', pcs: 2,
           how: '우리의 족보 프로그램에 로그인한 뒤 오른쪽 위 [정식판으로 전환]을 누르고, 위 키를 붙여 넣은 뒤 [키 등록]을 누르십시오.',
           note: '키가 등록되지 않으면 프로그램을 최신 판으로 업데이트한 뒤 다시 등록해 주십시오. 새 키는 2026.11.10 이상에서 등록됩니다.' },
  findinside: { name: 'FindInside 라이선스', brand: 'FindInside', prefix: 'FIND', pcs: 2,
                how: 'FindInside 프로그램의 라이선스 입력 칸에 위 키를 붙여 넣고 등록하십시오.',
                // 메일 속 링크는 FindInside 사이트로 (jocbo 상품은 SITE_URL 을 씁니다).
                site: 'https://findinside.netlify.app', guide: '/#howto', contact: 'hung6789@naver.com' },
};

/** 메일에 적을 그 상품의 주소들. 시험(Sandbox)이면 키 다시 받기 주소에 ?test=1 을 붙입니다. */
function linksOf(env, product) {
  const p = PRODUCTS[product] || PRODUCTS.jocbo;
  const base = p.site || site(env);
  const test = p.site && env.PADDLE_ENV === 'sandbox' ? '?test=1' : '';
  return { base, license: `${base}/license${test}`, guide: base + (p.guide || '/guide/'), contact: p.contact || '' };
}
// 판매자 상호. 메일 보낸 사람 이름과 서명에 씁니다.
export const SELLER = '흥한소프트';
export const SELLER_FULL = '흥한소프트(K Software)';
const LS_API = 'https://api.lemonsqueezy.com/v1/licenses';
const LS_KEY = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
// Lemon Squeezy 결제 종료(2027-03-31). 이 뒤에는 그쪽에 묻지 않고, 이어받아 둔 키를 여기서만 셉니다.
// 그쪽이 닫힌 뒤 "없는 키"라고 답하더라도 손님 키를 거절하지 않기 위해서입니다. 시험에서는 env.LS_END 로 바꿉니다.
const LS_END = '2027-04-01T00:00:00+09:00';
const lemonOpen = env => Date.now() < Date.parse(env.LS_END || LS_END);
const TXN = /^txn_[0-9a-z]{20,40}$/;
const RESEND_GAP = 5 * 60 * 1000;

const encoder = new TextEncoder();
const hex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
const fail = (status, detail) => json({ detail }, status);
const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const site = env => (env.SITE_URL || 'https://jocbo.pages.dev').replace(/\/$/, '');
const paddleBase = env => env.PADDLE_API_BASE || (env.PADDLE_ENV === 'live' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com');

/** JOCBO-7K2Q-M4XD-9PRT-H3VA: 헷갈리는 글자(I·L·O·U)를 뺀 32글자로 80비트. */
export function newKey(product) {
  const letters = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const body = [...bytes].map(b => letters[b % 32]).join('');
  return [PRODUCTS[product].prefix, body.slice(0, 4), body.slice(4, 8), body.slice(8, 12), body.slice(12, 16)].join('-');
}

const tidyKey = key => String(key || '').trim().toUpperCase();
const tidyEmail = email => String(email || '').trim().toLowerCase();
/** 구매하신 분 성함: 줄바꿈과 <>를 빼고 40자까지. */
const tidyName = name => (typeof name === 'string' ? name : '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Paddle-Signature: ts=...;h1=... — 서명 키로 `${ts}:${본문}` 을 HMAC-SHA256 한 값. */
export async function paddleSigned(env, header, body, now = Date.now()) {
  if (!env.PADDLE_WEBHOOK_SECRET || !header) return false;
  const parts = Object.fromEntries(header.split(';').map(p => p.split('=')).filter(p => p.length === 2));
  const ts = Number(parts.ts);
  if (!ts || Math.abs(now / 1000 - ts) > 300) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.PADDLE_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = hex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${parts.ts}:${body}`)));
  const given = header.split(';').filter(p => p.startsWith('h1=')).map(p => p.slice(3));
  return given.some(h1 => same(h1, mac));
}

async function paddle(env, path) {
  const response = await fetch(paddleBase(env) + path, { headers: { Authorization: `Bearer ${env.PADDLE_API_KEY}` } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Paddle ${path}: ${response.status} ${body?.error?.code || ''}`);
  return body.data;
}

// -- 메일 (사장님 Gmail 의 Apps Script 창구) ------------------------------------

function keyMail(env, rows, again = false) {
  const who = rows[0].name ? `${rows[0].name} 님, ` : '';
  // 주문이 여럿이면(다시 받기) 주문 번호를 키마다 적고, 하나면 아래에 한 번만 적습니다.
  const orders = [...new Set(rows.filter(r => TXN.test(r.txn || '')).map(r => r.txn))];
  const lines = rows.map(r => `${PRODUCTS[r.product]?.name || r.product}: ${r.key}`
    + (orders.length > 1 && TXN.test(r.txn || '') ? ` (주문 번호 ${r.txn})` : ''));
  const hows = [...new Set(rows.map(r => PRODUCTS[r.product]?.how).filter(Boolean))];
  // Paddle 로 산 키(JOCBO-…)는 옛 판이 알아보지 못합니다(2026.11.9 이하는 Lemon Squeezy 에 직접 물음).
  const notes = [...new Set(rows.filter(r => !LS_KEY.test(r.key)).map(r => PRODUCTS[r.product]?.note).filter(Boolean))];
  const brand = PRODUCTS[rows[0].product]?.brand || '우리의 족보';
  const paddle = orders.length > 0;
  // 상품마다 자기 사이트의 주소를 적습니다. 두 상품을 함께 샀으면 두 곳을 모두 적습니다.
  const links = [...new Set(rows.map(r => r.product))].map(product => linksOf(env, product));
  const base = links[0].base;
  const contacts = links.filter(l => l.contact).map(l => l.contact);
  const text = [
    again ? `${who}요청하신 라이선스 키를 다시 보내 드립니다.` : `${who}구매해 주셔서 감사합니다.`, '',
    '■ 라이선스 키', ...lines, '',
    '■ 등록 방법', ...hows, '등록할 때는 인터넷 연결이 필요합니다.', ...notes, '',
    '■ 이용 안내',
    '・키 하나로 PC 2대까지 사용할 수 있습니다. PC를 옮길 때는 쓰지 않을 PC에서 등록을 해제한 뒤 새 PC에 키를 입력하십시오.',
    '・구매 후 14일 안에 이 메일에 회신하시면 환불해 드립니다.',
    ...links.map(l => `・키를 잃어버리셨다면: ${l.license}`),
    ...links.map(l => `・사용 안내: ${l.guide}`), '',
    ...(paddle ? [
      ...(orders.length === 1 ? [`주문 번호: ${orders[0]} (환불·문의 때 알려 주십시오)`] : ['환불·문의 때 위 주문 번호를 알려 주십시오.']),
      '결제 금액과 영수증은 결제 대행사 Paddle이 보낸 메일에서 확인하실 수 있습니다.',
    ] : []),
    contacts.length ? `문의: 이 메일에 회신하시거나 ${contacts.join(', ')}로 보내 주십시오.` : '문의: 이 메일에 회신해 주십시오.', '',
    `${SELLER_FULL} · ${brand} · ${base}`,
  ].join('\n');
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const html = '<div style="font-family:\'Malgun Gothic\',sans-serif;font-size:15px;line-height:1.7;color:#1d2433">'
    + esc(text).replace(/^(.*: )([A-Z0-9-]{20,})( \(주문 번호 [^)]*\))?$/gm, '$1<b style="font-size:17px;letter-spacing:.04em">$2</b>$3')
      .replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>') + '</div>';
  const subject = rows.length === 1 ? `[${brand}] ${PRODUCTS[rows[0].product]?.name || '라이선스'} 키 안내` : `[${brand}] 라이선스 키 안내`;
  return { to: rows[0].email, subject, text, html, name: `${SELLER} (${brand})` };
}

/** 보냈으면 true. 창구가 아직 없거나 실패하면 false(다음 기회에 다시 보냅니다). */
export async function sendMail(env, mail) {
  if (!env.MAIL_URL || !env.MAIL_SECRET) return false;
  try {
    const response = await fetch(env.MAIL_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.MAIL_SECRET, name: `${SELLER} (우리의 족보)`, ...mail }),
    });
    const body = await response.json().catch(() => ({}));
    return response.ok && body.ok === true;
  } catch {
    return false;
  }
}

// -- 운영자에게 알림 ------------------------------------------------------------

const when = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

/** 결제 금액. 원화는 소수점이 없고, 다른 통화는 1/100 단위로 옵니다. */
function moneyOf(t) {
  const total = Number(t?.details?.totals?.grand_total);
  const code = t?.currency_code || t?.details?.totals?.currency_code || '';
  if (!Number.isFinite(total) || !code) return '확인하지 못함(Paddle 화면에서 확인)';
  return code === 'KRW' ? `${total.toLocaleString('en-US')}원` : `${(total / 100).toFixed(2)} ${code}`;
}

/**
 * 새 구매와 환불을 운영자 메일로 알립니다. 답장할 수 있게 성함과 메일을 적고, 라이선스 키는 적지 않습니다.
 * 알림이 실패해도 키 발급과 손님 메일에는 영향을 주지 않습니다.
 */
async function tellOwner(env, rows, title, state) {
  if (!env.OWNER_MAIL || !rows.length) return;
  try {
    const { txn, email, name } = rows[0];
    const t = await paddle(env, `/transactions/${txn}`).catch(() => null);
    const products = [...new Set(rows.map(r => r.product))].map(product => {
      const n = rows.filter(r => r.product === product).length;
      return (PRODUCTS[product]?.name || product) + (n > 1 ? ` ${n}개` : '');
    }).join(', ');
    const brands = [...new Set(rows.map(r => PRODUCTS[r.product]?.brand || r.product))].join(', ');
    const test = env.PADDLE_ENV === 'live' ? '' : '[시험] ';
    const lines = [
      ['성함', name || '적지 않음'], ['메일', email], ['상품', products], ['결제 금액', moneyOf(t)],
      ['주문 번호', txn], ['알린 시각', when()], ...state,
    ];
    const foot = '손님께 답장하실 때는 이 메일에 회신하지 마시고, 위의 메일 주소를 눌러 새로 쓰십시오.';
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const html = '<div style="font-family:\'Malgun Gothic\',sans-serif;font-size:15px;line-height:1.8;color:#1d2433">'
      + `<p><b style="font-size:17px">${esc(title)}</b></p><table style="border-collapse:collapse">`
      + lines.map(([k, v]) => `<tr><td style="padding:2px 18px 2px 0;color:#6b7280">${esc(k)}</td><td>`
        + (k === '메일' ? `<a href="mailto:${esc(encodeURIComponent(v).replace('%40', '@'))}">${esc(v)}</a>` : esc(v)) + '</td></tr>').join('')
      + `</table><p style="color:#6b7280">${foot}</p></div>`;
    await sendMail(env, {
      to: env.OWNER_MAIL, subject: `${test}[${title}] ${brands} · ${name ? `${name} 님` : email}`,
      text: [title, '', ...lines.map(([k, v]) => `${k}: ${v}`), '', foot].join('\n'), html, name: `${SELLER} 판매 알림`,
    });
  } catch { /* 알림은 놓쳐도 결제 처리는 이어 갑니다. */ }
}

async function mailKeys(env, rows) {
  const waiting = rows.filter(r => !r.mailed && r.status === 'active');
  if (!waiting.length) return true;
  // 결제 알림과 구매 완료 화면의 조회가 거의 같은 때 들어오므로, 보내기 전에 먼저
  // 표시해 두고 표시에 성공한 키만 보냅니다. 그러지 않으면 메일이 두 번 갑니다.
  const now = Date.now();
  const claims = await env.DB.batch(waiting.map(r =>
    env.DB.prepare('UPDATE licenses SET mailed = ? WHERE key = ? AND (mailed IS NULL OR mailed = 0)').bind(now, r.key)));
  const mine = waiting.filter((_, i) => claims[i]?.meta?.changes === 1);
  if (!mine.length) return true;
  if (await sendMail(env, keyMail(env, mine))) {
    await tellOwner(env, mine, '새 구매', [['키 메일', '손님께 보냄']]);
    return true;
  }
  // 보내지 못했으면 표시를 되돌려 다음 기회에 다시 보냅니다.
  await env.DB.batch(mine.map(r => env.DB.prepare('UPDATE licenses SET mailed = 0 WHERE key = ? AND mailed = ?').bind(r.key, now)));
  await tellOwner(env, mine, '새 구매 · 키 메일 실패', [['키 메일', '보내지 못함. 메일 주소가 맞는지 확인해 주십시오.']]);
  return false;
}

// -- 발급 ---------------------------------------------------------------------

const rowsOf = (env, txn) => env.DB.prepare('SELECT * FROM licenses WHERE txn = ? ORDER BY product, seq').bind(txn).all().then(r => r.results);

/**
 * 결제 하나에 키를 발급합니다. 알림이 두 번 와도, 구매 완료 화면이 먼저 물어도 한 번만
 * 만듭니다(txn·상품·순번이 겹치면 넣지 않음). 결제 내용은 알림 본문을 믿지 않고 Paddle 에 다시 묻습니다.
 */
export async function issue(env, txn) {
  if (!TXN.test(txn)) return { rows: [], state: 'bad' };
  const have = await rowsOf(env, txn);
  if (have.length) return { rows: have, state: 'done' };
  const t = await paddle(env, `/transactions/${txn}`);
  if (!['completed', 'paid'].includes(t.status)) return { rows: [], state: 'pending' };
  const prices = parse(env.PADDLE_PRICES || '{}', {});
  const customer = t.customer_id ? await paddle(env, `/customers/${t.customer_id}`) : {};
  const email = tidyEmail(customer.email);
  // 손님이 이름을 두 번 적지 않게 결제 페이지에서는 묻지 않습니다(2026-12-19 사장님). 카드 결제창에 적은 카드 명의를
  // 쓰고, 간편결제(삼성페이 등)는 Paddle 에 이름이 남지 않아 비워 둡니다. custom_data 는 성함 칸이 있던 때의 주문용입니다.
  const card = (t.payments || []).map(p => p.method_details?.card?.cardholder_name).find(Boolean);
  const name = tidyName(t.custom_data?.name) || tidyName(customer.name) || tidyName(card);
  const now = Date.now();
  const inserts = [];
  for (const item of t.items || []) {
    const product = prices[item.price?.id || item.price_id];
    if (!product || !PRODUCTS[product]) continue;
    for (let seq = 1; seq <= Math.max(1, Number(item.quantity) || 1); seq++) {
      inserts.push(env.DB.prepare('INSERT OR IGNORE INTO licenses (key, product, email, name, txn, seq, source, status, max_pcs, created, mailed) '
        + "VALUES (?, ?, ?, ?, ?, ?, 'paddle', 'active', ?, ?, 0)")
        .bind(newKey(product), product, email, name, txn, seq, PRODUCTS[product].pcs, now));
    }
  }
  if (inserts.length) await env.DB.batch(inserts);
  return { rows: await rowsOf(env, txn), state: 'done' };
}

async function refund(env, adjustment) {
  if (!['refund', 'chargeback', 'chargeback_warning'].includes(adjustment.action)) return;
  if (adjustment.action === 'refund' && adjustment.status !== 'approved') return;
  if (!TXN.test(adjustment.transaction_id || '')) return;
  const done = await env.DB.prepare("UPDATE licenses SET status = 'refunded' WHERE txn = ? AND status <> 'refunded'").bind(adjustment.transaction_id).run();
  // 같은 환불 알림이 여러 번 와도 처음 막을 때만 알립니다.
  if (!done.meta?.changes) return;
  await tellOwner(env, await rowsOf(env, adjustment.transaction_id), adjustment.action === 'refund' ? '환불' : '카드사 결제 취소 요청',
    [['라이선스 키', '더 쓸 수 없게 막음']]);
}

export async function webhook(request, env) {
  const body = await request.text();
  if (!(await paddleSigned(env, request.headers.get('paddle-signature'), body))) return fail(401, 'bad signature');
  const event = parse(body, {});
  const data = event.data || {};
  if (event.event_type === 'transaction.completed') {
    const { rows } = await issue(env, data.id);
    await mailKeys(env, rows);
  } else if (event.event_type?.startsWith('adjustment.')) {
    await refund(env, data);
  }
  return json({ ok: true });
}

// -- Lemon Squeezy 키 이어받기 ---------------------------------------------------

async function lemon(action, fields) {
  try {
    const response = await fetch(`${LS_API}/${action}`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields),
    });
    return { reached: true, status: response.status, body: await response.json().catch(() => ({})) };
  } catch {
    return { reached: false, status: 0, body: {} };
  }
}

function lemonError(error) {
  const text = String(error || '').toLowerCase();
  if (text.includes('activation limit')) return [409, '이 키는 이미 PC 2대에 등록되어 있습니다. 쓰지 않는 PC에서 먼저 등록을 풀어 주십시오.'];
  if (text.includes('expired') || text.includes('disabled')) return [403, '쓸 수 없는 키입니다(만료 또는 환불). 문의 메일로 알려 주십시오.'];
  return [404, '라이선스 키가 맞지 않습니다. 결제 확인 이메일의 키를 그대로 붙여 넣어 주십시오.'];
}

// -- 프로그램: 등록·해제 ----------------------------------------------------------

const used = (env, key) => env.DB.prepare('SELECT COUNT(*) AS n FROM activations WHERE key = ?').bind(key).first().then(r => r.n);
// 자리가 다 찼다는 답에 등록된 PC 목록을 붙입니다. 프로그램이 그 자리에서 하나를 풀 수 있게 합니다(2026-12-27 사장님).
const pcsOf = async (env, key) => (await env.DB.prepare('SELECT instance, name, created FROM activations WHERE key = ? ORDER BY created, rowid')
  .bind(key).all()).results.map(r => ({ instance: r.instance, name: r.name || 'PC', created: r.created }));
// Lemon Squeezy 에서 넘겨받을 때 넣은 자리표(legacy-*)는, 이름 있는 PC와 합쳐 최대 대수를 넘는 만큼은 같은 PC를
// 두 번 센 것입니다. 목록에 보이거나 풀기 전에 그만큼 지웁니다.
async function trimLegacy(env, key, max) {
  const pcs = await pcsOf(env, key);
  const named = pcs.filter(p => !p.instance.startsWith('legacy-')).length;
  const extra = pcs.filter(p => p.instance.startsWith('legacy-')).slice(Math.max(0, max - named));
  if (extra.length) await env.DB.batch(extra.map(p => env.DB.prepare('DELETE FROM activations WHERE key = ? AND instance = ?').bind(key, p.instance)));
}
async function full(env, key, max) {
  await trimLegacy(env, key, max);
  return json({ detail: `이 키는 이미 PC ${max}대에 등록되어 있습니다. 쓰지 않는 PC의 등록을 풀어 주십시오.`, full: true, pcs: await pcsOf(env, key) }, 409);
}
const newInstance = () => 'ins_' + hex(crypto.getRandomValues(new Uint8Array(10)));

async function activate(env, body) {
  const key = tidyKey(body.key);
  const name = String(body.name || 'PC').slice(0, 100);
  const want = body.product || 'jocbo';
  if (!key) return fail(400, '라이선스 키를 넣어 주십시오.');
  const row = await env.DB.prepare('SELECT * FROM licenses WHERE key = ?').bind(key).first();

  // Lemon Squeezy 키: 그쪽이 살아 있는 동안은 그쪽이 PC 수를 세고, 여기에도 적어 둡니다.
  if (LS_KEY.test(key) && (!row || row.source === 'lemonsqueezy') && lemonOpen(env)) {
    const ls = await lemon('activate', { license_key: key, instance_name: name });
    if (ls.reached && ls.status < 500) {
      if (!ls.body.activated) {
        const [status, detail] = lemonError(ls.body.error);
        if (status === 409 && row) return full(env, key, row.max_pcs);
        return fail(status, detail);
      }
      const products = parse(env.LS_PRODUCTS || '{}', {});
      const product = products[String(ls.body.meta?.product_id)];
      const instance = ls.body.instance?.id || newInstance();
      if (product !== want) {
        await lemon('deactivate', { license_key: key, instance_id: instance });
        return fail(400, `${PRODUCTS[want]?.name || '이 프로그램'} 키가 아닙니다.`);
      }
      const usage = Number(ls.body.license_key?.activation_usage) || 1;
      const now = Date.now();
      const writes = [env.DB.prepare("INSERT OR IGNORE INTO licenses (key, product, email, name, txn, seq, source, status, max_pcs, created, mailed) "
        + "VALUES (?, ?, ?, ?, ?, 1, 'lemonsqueezy', 'active', ?, ?, 1)")
        .bind(key, product, tidyEmail(ls.body.meta?.customer_email), String(ls.body.meta?.customer_name || ''),
          'ls:' + (ls.body.meta?.order_id || key), Number(ls.body.license_key?.activation_limit) || 2, now),
        env.DB.prepare('INSERT OR IGNORE INTO activations (key, instance, name, created) VALUES (?, ?, ?, ?)').bind(key, instance, name, now)];
      // 이 서버를 거치지 않고 Lemon Squeezy 에 직접 등록된 PC 는 자리표로 셉니다.
      for (let i = 1; i < usage; i++) writes.push(env.DB.prepare('INSERT OR IGNORE INTO activations (key, instance, name, created) VALUES (?, ?, ?, ?)').bind(key, `legacy-${i}`, '이전 등록', now));
      await env.DB.batch(writes);
      return json({ activated: true, instance, product });
    }
    if (!row) return fail(404, '라이선스 키가 맞지 않습니다. 결제 확인 이메일의 키를 그대로 붙여 넣어 주십시오.');
    // Lemon Squeezy 가 닫힌 뒤: 이어받아 둔 키는 여기서 셉니다(아래로 이어짐).
  }

  if (!row) return fail(404, '라이선스 키가 맞지 않습니다. 결제 확인 이메일의 키를 그대로 붙여 넣어 주십시오.');
  if (row.status !== 'active') return fail(403, '쓸 수 없는 키입니다(환불됨). 문의 메일로 알려 주십시오.');
  if (row.product !== want) return fail(400, `${PRODUCTS[want]?.name || '이 프로그램'} 키가 아닙니다.`);
  if ((await used(env, key)) >= row.max_pcs) return full(env, key, row.max_pcs);
  const instance = newInstance();
  await env.DB.prepare('INSERT INTO activations (key, instance, name, created) VALUES (?, ?, ?, ?)').bind(key, instance, name, Date.now()).run();
  return json({ activated: true, instance, product: row.product });
}

async function deactivate(env, body) {
  const key = tidyKey(body.key);
  const instance = String(body.instance || '');
  const row = await env.DB.prepare('SELECT * FROM licenses WHERE key = ?').bind(key).first();
  if (LS_KEY.test(key) && (!row || row.source === 'lemonsqueezy') && instance && lemonOpen(env)) {
    const ls = await lemon('deactivate', { license_key: key, instance_id: instance });
    if (!row) {
      if (ls.reached && ls.body.deactivated) return json({ deactivated: true });
      return fail(404, '등록을 풀지 못했습니다. 문의 메일로 알려 주십시오.');
    }
  }
  if (!row) return fail(404, '라이선스 키가 맞지 않습니다.');
  const gone = await env.DB.prepare('DELETE FROM activations WHERE key = ? AND instance = ?').bind(key, instance).run();
  if (!gone.meta?.changes) {
    // 이 서버가 모르는 자리(이전에 Lemon Squeezy 에서 직접 등록한 PC)면 자리표 하나를 비웁니다.
    await env.DB.prepare("DELETE FROM activations WHERE rowid = (SELECT rowid FROM activations WHERE key = ? AND instance LIKE 'legacy-%' LIMIT 1)").bind(key).run();
  }
  return json({ deactivated: true });
}

// -- 프로그램: 자리가 다 찼을 때 다른 PC 등록 풀기 ------------------------------------------
//
// 고장 난 PC, 다시 깐 윈도우처럼 그 PC에서 등록을 풀 수 없을 때, 새 PC에서 키를 넣고 옛 PC를 골라 풉니다.
// 키 하나를 여러 사람이 돌려 쓰지 못하게(2026-12-27 사장님): 구매한 메일로 보낸 6자리 확인 번호를 넣어야 풀리고,
// 30일에 2번까지만 풉니다. 풀린 PC는 하루 안에 무료판이 됩니다.
// Lemon Squeezy 키는 이때부터 이 서버가 PC를 셉니다(그쪽에는 다시 묻지 않음, 2027-04-01부터와 같음).
const RELEASE_LIMIT = 2;
const RELEASE_WINDOW = 30 * 24 * 3600 * 1000;
const CODE_LIFE = 10 * 60 * 1000;
const CODE_TRIES = 5;
const CODE_GAP = 60 * 1000;
const codeHash = async (key, code) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(`${key}:${code}`)));

function codeMail(row, code) {
  const brand = PRODUCTS[row.product]?.brand || '우리의 족보';
  const text = [`${brand} 다른 PC 등록 풀기 확인 번호: ${code}`, '',
    '이 번호를 프로그램의 정식판 창에 넣으면, 고른 PC의 등록이 풀리고 지금 PC가 등록됩니다.',
    '10분 안에 넣어 주십시오.',
    '직접 요청하지 않았다면 이 메일은 무시하십시오. 라이선스 키를 다른 사람이 알고 있을 수 있습니다.', '',
    `${SELLER_FULL} · ${brand}`].join('\n');
  const html = '<div style="font-family:\'Malgun Gothic\',sans-serif;font-size:15px;line-height:1.7;color:#1d2433">'
    + text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
      .replace(code, `<b style="font-size:22px;letter-spacing:.2em">${code}</b>`).replace(/\n/g, '<br>') + '</div>';
  return { to: row.email, subject: `[${brand}] 다른 PC 등록 풀기 확인 번호`, text, html, name: `${SELLER} (${brand})` };
}

async function release(env, body) {
  const key = tidyKey(body.key);
  const instance = String(body.instance || '');
  const want = body.product || 'jocbo';
  if (!key || !instance) return fail(400, '라이선스 키와 풀 PC를 골라 주십시오.');
  const row = await env.DB.prepare('SELECT * FROM licenses WHERE key = ?').bind(key).first();
  if (!row) return fail(404, '라이선스 키가 맞지 않습니다.');
  if (row.status !== 'active') return fail(403, '쓸 수 없는 키입니다(환불됨).');
  if (row.product !== want) return fail(400, `${PRODUCTS[want]?.name || '이 프로그램'} 키가 아닙니다.`);
  const now = Date.now();
  const { results } = await env.DB.prepare('SELECT at FROM releases WHERE key = ? AND at > ? ORDER BY at').bind(key, now - RELEASE_WINDOW).all();
  if (results.length >= RELEASE_LIMIT) {
    const next = new Date(results[0].at + RELEASE_WINDOW + 9 * 3600 * 1000).toISOString().slice(0, 10);
    return fail(429, `다른 PC 등록 풀기는 30일에 ${RELEASE_LIMIT}번까지입니다. ${next}부터 다시 풀 수 있습니다.`);
  }
  await trimLegacy(env, key, row.max_pcs);
  const here = await env.DB.prepare('SELECT 1 AS ok FROM activations WHERE key = ? AND instance = ?').bind(key, instance).first();
  if (!here) return fail(404, '이미 풀린 PC입니다. 키를 다시 등록해 주십시오.');

  const code = String(body.code || '').replace(/\D/g, '');
  const held = await env.DB.prepare('SELECT * FROM release_codes WHERE key = ?').bind(key).first();
  if (!code) {
    // 1단계: 구매한 메일로 확인 번호를 보냅니다. 키만 아는 사람은 이 번호를 받을 수 없습니다.
    if (!row.email) return fail(400, '이 키에는 구매 메일이 없어 확인 번호를 보낼 수 없습니다.');
    if (held && now - held.sent < CODE_GAP) return json({ code_sent: true, email: masked(row.email) });
    const fresh = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    await env.DB.prepare('INSERT INTO release_codes (key, hash, sent, tries) VALUES (?, ?, ?, 0) '
      + 'ON CONFLICT(key) DO UPDATE SET hash = excluded.hash, sent = excluded.sent, tries = 0').bind(key, await codeHash(key, fresh), now).run();
    if (!await sendMail(env, codeMail(row, fresh))) return fail(503, '확인 번호 메일을 보내지 못했습니다. 잠시 뒤 다시 시도해 주십시오.');
    return json({ code_sent: true, email: masked(row.email) });
  }
  // 2단계: 받은 번호가 맞으면 풉니다(10분 안, 5번까지).
  if (!held || now - held.sent > CODE_LIFE) return fail(400, '확인 번호가 지났습니다. 번호를 다시 받아 주십시오.');
  if (held.tries >= CODE_TRIES) return fail(400, '확인 번호를 여러 번 틀렸습니다. 번호를 다시 받아 주십시오.');
  if (await codeHash(key, code) !== held.hash) {
    await env.DB.prepare('UPDATE release_codes SET tries = tries + 1 WHERE key = ?').bind(key).run();
    return fail(400, '확인 번호가 맞지 않습니다.');
  }
  const writes = [
    env.DB.prepare('DELETE FROM activations WHERE key = ? AND instance = ?').bind(key, instance),
    env.DB.prepare('INSERT INTO releases (key, instance, at) VALUES (?, ?, ?)').bind(key, instance, now),
    env.DB.prepare('DELETE FROM release_codes WHERE key = ?').bind(key),
  ];
  if (row.source === 'lemonsqueezy') writes.push(env.DB.prepare("UPDATE licenses SET source = 'lemonsqueezy-here' WHERE key = ?").bind(key));
  await env.DB.batch(writes);
  return json({ released: true });
}

// -- 홈페이지: 구매 완료·다시 받기 -------------------------------------------------

const masked = email => email.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(Math.min(b.length, 6)) + c);

async function order(env, txn) {
  if (!TXN.test(txn || '')) return fail(400, '주문 번호가 맞지 않습니다.');
  let result;
  try {
    result = await issue(env, txn);
  } catch {
    return json({ pending: true }, 202);
  }
  if (result.state === 'pending' || !result.rows.length) return json({ pending: true }, 202);
  await mailKeys(env, result.rows);
  const rows = await rowsOf(env, txn);
  return json({
    email: masked(rows[0].email || ''),
    mailed: rows.every(r => r.mailed),
    keys: rows.map(r => ({ key: r.key, product: r.product, name: PRODUCTS[r.product]?.name || r.product, status: r.status })),
  });
}

async function resend(env, body) {
  const email = tidyEmail(body.email);
  const done = json({ ok: true, detail: '구매하신 메일 주소라면 키를 다시 보냈습니다. 몇 분 안에 오지 않으면 스팸함을 확인해 주십시오.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, '메일 주소를 확인해 주십시오.');
  // product 를 보내면(FindInside 사이트) 그 상품의 키만 보내고, 5분 기다림도 상품마다 따로 셉니다.
  const product = PRODUCTS[body.product] ? body.product : '';
  const slot = product ? `${email}|${product}` : email;
  const last = await env.DB.prepare('SELECT last FROM mail_log WHERE email = ?').bind(slot).first();
  if (last && Date.now() - last.last < RESEND_GAP) return done;
  await env.DB.prepare('INSERT INTO mail_log (email, last) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET last = excluded.last').bind(slot, Date.now()).run();
  const { results } = await env.DB.prepare("SELECT * FROM licenses WHERE email = ? AND status = 'active' ORDER BY created").bind(email).all();
  const mine = product ? results.filter(r => r.product === product) : results;
  if (mine.length) await sendMail(env, keyMail(env, mine, true));
  return done;
}

// -- 프로그램: 지금도 쓸 수 있는 키인지 확인 ------------------------------------------
//
// 답은 늘 200 {valid, product?, detail?} 입니다. valid:false 는 "이 PC 에서 이 키를 더는 쓸 수
// 없음"(환불, 등록 해제, 다른 프로그램 키, 없는 키)이라는 확정된 답입니다. 확인할 곳에 닿지
// 못했을 때만 503 {detail} 을 돌려주므로, 프로그램은 그때는 이전 상태를 그대로 둡니다.

async function validate(env, body) {
  const key = tidyKey(body.key);
  const instance = String(body.instance || '');
  const want = body.product || 'jocbo';
  const no = detail => json({ valid: false, detail });
  if (!key || !instance) return no('라이선스 키와 등록 번호가 없습니다. 다시 등록해 주십시오.');
  const row = await env.DB.prepare('SELECT * FROM licenses WHERE key = ?').bind(key).first();

  // Lemon Squeezy 키: 그쪽이 살아 있는 동안은 그쪽 답을 따릅니다.
  if (LS_KEY.test(key) && !row && !lemonOpen(env)) {
    // 닫힌 뒤 처음 보는 Lemon Squeezy 키: 확정해 거절하지 않고, 프로그램이 이전 상태를 지키게 합니다.
    return fail(503, '지금은 라이선스를 확인할 수 없습니다. 문의 메일로 알려 주십시오.');
  }
  if (LS_KEY.test(key) && (!row || row.source === 'lemonsqueezy') && lemonOpen(env)) {
    const ls = await lemon('validate', { license_key: key, instance_id: instance });
    if (ls.reached && ls.status < 500) {
      const product = parse(env.LS_PRODUCTS || '{}', {})[String(ls.body.meta?.product_id)];
      if (ls.body.valid && product && product !== want) return no(`${PRODUCTS[want]?.name || '이 프로그램'} 키가 아닙니다.`);
      const status = ls.body.license_key?.status;
      if (status === 'disabled' || status === 'expired') return no('쓸 수 없는 키입니다(만료 또는 환불). 문의 메일로 알려 주십시오.');
      if (ls.body.valid) return json({ valid: true, product: product || want });
      return no('이 PC의 등록이 해제되었거나 맞지 않는 키입니다. 키를 다시 등록해 주십시오.');
    }
    if (!row) return fail(503, '지금은 라이선스를 확인할 수 없습니다. 잠시 뒤 다시 확인합니다.');
    // Lemon Squeezy 가 닫힌 뒤: 이어받아 둔 키는 여기서 확인합니다(아래로 이어짐).
  }

  if (!row) return no('라이선스 키가 맞지 않습니다.');
  if (row.status !== 'active') return no('쓸 수 없는 키입니다(환불됨). 문의 메일로 알려 주십시오.');
  if (row.product !== want) return no(`${PRODUCTS[want]?.name || '이 프로그램'} 키가 아닙니다.`);
  const here = await env.DB.prepare('SELECT 1 AS ok FROM activations WHERE key = ? AND instance = ?').bind(key, instance).first();
  if (!here) {
    // Lemon Squeezy 에 직접 등록한 PC 는 여기서 자리표(legacy-*)로만 셉니다. 그 PC 가 처음 확인하러 오면
    // 자리표 하나를 그 PC 의 등록 번호로 바꿔 정식판을 지킵니다(2026-12-27: 닫힌 뒤·다른 PC 풀기 뒤에 무료판이 되던 것).
    if (String(row.source).startsWith('lemonsqueezy')) {
      const took = await env.DB.prepare("UPDATE activations SET instance = ?, name = 'PC' WHERE rowid = "
        + "(SELECT rowid FROM activations WHERE key = ? AND instance LIKE 'legacy-%' ORDER BY rowid LIMIT 1)").bind(instance, key).run();
      if (took.meta?.changes) return json({ valid: true, product: row.product });
    }
    return no('이 PC의 등록이 해제되었습니다. 키를 다시 등록해 주십시오.');
  }
  return json({ valid: true, product: row.product });
}

// FindInside 사이트가 구매 완료 화면에서 키를 묻고(order), 키 다시 받기(resend)를 부를 수
// 있게 엽니다. order 는 결제마다 무작위인 거래 번호를, resend 는 산 메일 주소로만 보내므로
// 다른 사람의 키가 드러나지 않습니다. 등록·해제·확인은 PC 프로그램이 부르므로 열지 않습니다.
export const CHECKOUT_ORIGINS = ['https://findinside.netlify.app', 'https://findinside.pages.dev'];

function opened(request, response) {
  const origin = request.headers.get('origin');
  if (!CHECKOUT_ORIGINS.includes(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Vary', 'Origin');
  return new Response(response.body, { status: response.status, headers });
}

/** /api/license/* */
export async function licenseApi(request, env, parts) {
  const method = request.method;
  const shared = parts[1] === 'order' || parts[1] === 'resend';
  if (method === 'OPTIONS' && shared) {
    const response = opened(request, new Response(null, { status: 204 }));
    if (response.headers.has('access-control-allow-origin')) {
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST');
      response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
      response.headers.set('Access-Control-Max-Age', '86400');
    }
    return response;
  }
  const body = method === 'POST' ? await request.json().catch(() => ({})) : {};
  if (method === 'GET' && parts[1] === 'order') return opened(request, await order(env, new URL(request.url).searchParams.get('txn')));
  if (method === 'POST' && parts[1] === 'validate') return validate(env, body);
  if (method === 'POST' && parts[1] === 'resend') return opened(request, await resend(env, body));
  if (method === 'POST' && parts[1] === 'activate') return activate(env, body);
  if (method === 'POST' && parts[1] === 'deactivate') return deactivate(env, body);
  if (method === 'POST' && parts[1] === 'release') return release(env, body);
  return fail(404, '없는 요청입니다.');
}

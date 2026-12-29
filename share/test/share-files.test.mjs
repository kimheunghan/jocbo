// 공유 사진 시험: node --test share/test
// PC 프로그램이 마지막 사진을 지우고 새로 올리면 같은 번호를 다시 씁니다. 새 사진을 다시 받아야 합니다(2026-12-29).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/api/[[path]].js';

const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

function d1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(schema);
  const prep = (text, args = []) => ({
    bind: (...a) => prep(text, a),
    first: async () => sql.prepare(text).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(text).all(...args) }),
    run: async () => { const r = sql.prepare(text).run(...args.map(a => a instanceof ArrayBuffer ? new Uint8Array(a) : a)); return { meta: { changes: r.changes } }; },
  });
  return { sql, prepare: text => prep(text), batch: async list => Promise.all(list.map(s => s.run())) };
}

const env = { DB: d1(), SHARE_SECRET: 'secret' };
const call = async (method, path, { token, body, type, cookie } = {}) => {
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (type) headers['content-type'] = type;
  if (cookie) headers.cookie = cookie;
  const request = new Request('https://jocbo.test/api/' + path, { method, headers, body });
  return onRequest({ request, env, params: { path: path.split('?')[0].split('/') } });
};
const book = files => ({ id: 7, title: '시험', persons: [{ id: 1 }], files });

test('번호를 다시 쓴 새 사진은 다시 받고, 공유 화면도 새 사진을 줌', async () => {
  const { id, token } = await (await call('POST', 'share')).json();
  // 1·2번 사진을 올림
  let up = await (await call('PUT', `share/${id}`, { token, body: JSON.stringify({ book: book([{ id: 1, v: 'aaaa1111' }, { id: 2, v: 'bbbb2222' }]) }) })).json();
  assert.deepEqual(up.files, []);
  for (const fid of [1, 2]) await call('PUT', `share/${id}/files/${fid}`, { token, body: new TextEncoder().encode('old' + fid), type: 'image/jpeg' });
  up = await (await call('PUT', `share/${id}`, { token, body: JSON.stringify({ book: book([{ id: 1, v: 'aaaa1111' }, { id: 2, v: 'bbbb2222' }]) }) })).json();
  assert.deepEqual(up.files.sort(), ['1', '2'], '바뀌지 않은 사진은 다시 올리지 않음');

  // 2번을 지우고 새 사진을 올려 다시 2번이 됨(표식이 다름)
  up = await (await call('PUT', `share/${id}`, { token, body: JSON.stringify({ book: book([{ id: 1, v: 'aaaa1111' }, { id: 2, v: 'cccc3333' }]) }) })).json();
  assert.deepEqual(up.files, ['1'], '번호를 다시 쓴 2번은 없다고 답해 다시 올리게 함');
  await call('PUT', `share/${id}/files/2`, { token, body: new TextEncoder().encode('new2'), type: 'image/jpeg' });
  up = await (await call('PUT', `share/${id}`, { token, body: JSON.stringify({ book: book([{ id: 1, v: 'aaaa1111' }, { id: 2, v: 'cccc3333' }]) }) })).json();
  assert.deepEqual(up.files.sort(), ['1', '2']);

  // 가족이 보는 사진은 새 사진
  const opened = await call('POST', `share/${id}/view`);
  const cookie = opened.headers.get('set-cookie').split(';')[0];
  const photo = await call('GET', 'files/2', { cookie });
  assert.equal(new TextDecoder().decode(await photo.arrayBuffer()), 'new2');
});

test('표식을 보내지 않는 옛 프로그램과 표식 칸이 생기기 전에 받은 사진', async () => {
  const { id, token } = await (await call('POST', 'share')).json();
  // 옛 프로그램: v 없음 → 예전처럼 번호로만 봄
  await call('PUT', `share/${id}`, { token, body: JSON.stringify({ book: book([{ id: 5 }]) }) });
  await call('PUT', `share/${id}/files/5`, { token, body: new TextEncoder().encode('x'), type: 'image/jpeg' });
  let up = await (await call('PUT', `share/${id}`, { token, body: JSON.stringify({ book: book([{ id: 5 }]) }) })).json();
  assert.deepEqual(up.files, ['5']);
  // 표식 칸이 생기기 전에 받은 사진(v 빈 글자)은 새 프로그램이 한 번 다시 올림
  up = await (await call('PUT', `share/${id}`, { token, body: JSON.stringify({ book: book([{ id: 5, v: 'dddd4444' }]) }) })).json();
  assert.deepEqual(up.files, []);
});

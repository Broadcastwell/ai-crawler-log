import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sqlite from 'node:sqlite';
import worker from '../src/worker.js';
import { beginningOf, bitsOf, NAMES, namedCrawler, startOver } from '../src/crawlers.js';

const list = { prefixes: [{ ipv4Prefix: '192.0.2.0/28' }, { ipv6Prefix: '2001:db8:10::/48' }] };
const d1 = (db) => ({ prepare: (sql) => ({ sql, args: [], bind(...args) { return { sql, args }; } }), batch: async (all) => all.map(({ sql, args }) => db.prepare(sql).run(...args)) });
async function visit({ agent = 'Mozilla/5.0 GPTBot/1.3', ip = '192.0.2.5', url = 'https://example.com/pricing?email=a@example.com', db, answer = () => Response.json(list), page = () => new Response('page', { status: 200 }), env } = {}) {
  const asked = [], waits = [], real = globalThis.fetch;
  globalThis.fetch = async (what, init) => { if (what instanceof Request) return page(what); asked.push([what, init]); return answer(what); };
  try {
    const request = new Request(url, { headers: { 'user-agent': agent, 'cf-connecting-ip': ip, cookie: 'visitor=1' } });
    const response = await worker.fetch(request, env ?? { DB: d1(db) }, { waitUntil: (p) => waits.push(p), passThroughOnException() {} });
    await Promise.all(waits);
    return { response, asked };
  } finally { globalThis.fetch = real; }
}
const rows = (db) => db.prepare('SELECT crawler, verdict, path, status, visits FROM ai_crawler_visits ORDER BY crawler, verdict, path').all().map((row) => Object.values(row));

test('a visit from an address on the company list is verified, with its page and without the query', async () => {
  startOver(); const db = new sqlite.DatabaseSync(':memory:');
  await visit({ db }); const { asked } = await visit({ db });
  assert.deepEqual(rows(db), [['GPTBot', 'verified', '/pricing', 200, 2]]);
  assert.equal(asked.length, 0, 'the list is kept');
  const text = JSON.stringify(db.prepare('SELECT * FROM ai_crawler_visits').all());
  for (const never of ['192.0.2.5', 'example.com', 'email', 'visitor', 'Mozilla']) assert.ok(!text.includes(never), never);
});

test('a borrowed name adds to one row a day, whatever pages it asks for', async () => {
  startOver(); const db = new sqlite.DatabaseSync(':memory:');
  for (let i = 0; i < 20; i++) await visit({ db, ip: '203.0.113.9', url: 'https://example.com/made-up-' + i });
  assert.deepEqual(rows(db), [['GPTBot', 'not_in_list', '', 200, 20]]);
});

test('without a readable list a visit is counted and never called verified', async () => {
  for (const answer of [() => new Response('no', { status: 503 }), () => new Response('<html>'), () => Response.json({ prefixes: [] }), () => Response.json({ prefixes: [{ ipv4Prefix: '0.0.0.0/0' }] }), () => Response.json({}), () => Response.json({ prefixes: [null] }), () => new Response(null, { status: 302, headers: { location: 'https://example.com/' } }), () => { throw new Error('down'); }]) {
    startOver(); const db = new sqlite.DatabaseSync(':memory:');
    await visit({ db, answer });
    assert.deepEqual(rows(db), [['GPTBot', 'no_list', '', 200, 1]]);
  }
});

test('the page is passed on as it is, and a broken or missing database never stops it', async () => {
  startOver(); const sent = new Response('the page', { status: 404, headers: { 'x-own': '1' } });
  const { response } = await visit({ env: { DB: { prepare() { throw new Error('down'); } } }, page: () => sent });
  assert.equal(response, sent);
  assert.equal((await visit({ env: {} })).response.status, 200);
});

test('a person is not counted, and nothing about them leaves', async () => {
  startOver(); const db = new sqlite.DatabaseSync(':memory:');
  const { asked } = await visit({ db, agent: 'Mozilla/5.0 (Macintosh) Safari/605.1.15' });
  assert.equal(asked.length, 0);
  assert.throws(() => rows(db), /no such table/);
});

test('the request for a list carries nothing about the visitor', async () => {
  startOver(); const db = new sqlite.DatabaseSync(':memory:');
  const { asked: [[url, init]] } = await visit({ db, agent: 'Claude-User' });
  assert.equal(new URL(url).pathname, '/crawling/bots.json');
  assert.ok(!JSON.stringify(init).includes('192.0.2.5') && !JSON.stringify(init).includes('example.com'));
});

test('a refusal is kept no longer than the wait before the next try, so that try is a fresh one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 22) });
  startOver(); const db = new sqlite.DatabaseSync(':memory:'), refuse = { db, answer: () => new Response('no', { status: 503 }) };
  const { asked: [[, init]] } = await visit(refuse);
  assert.equal(init.cf.cacheEverything, true);
  t.mock.timers.tick(init.cf.cacheTtl * 1000 - 1);
  assert.equal((await visit(refuse)).asked.length, 0, 'not asked again too early');
  t.mock.timers.tick(1);
  assert.equal((await visit(refuse)).asked.length, 1);
});

test('a crawler is found by its whole name only', () => {
  assert.equal(NAMES.length, 8);
  for (const name of NAMES) assert.equal(namedCrawler(`Mozilla/5.0; compatible; ${name}/1.4; +https://example.com/bot`), name);
  for (const none of ['MyGPTBot-Extra', 'GPTBot-like', '', null, undefined, 'Googlebot/2.1']) assert.equal(namedCrawler(none), null);
});

test('addresses and blocks, short and long, and nothing made of a broken one', () => {
  assert.equal(bitsOf('192.0.2.1'), ['11000000', '00000000', '00000010', '00000001'].join(''));
  assert.equal(bitsOf('2001:db8::1'), bitsOf('2001:0db8:0:0:0:0:0:1'));
  assert.equal(bitsOf('::').length, 128);
  for (const bad of ['999.1.1.1', '1.2.3', '1.2.3.4.5', '1::2::3', '1:::2', '1:2:3', '1:2:3:4:5:6:7:8:9', 'g::1', '::ffff:1.2.3.4', 'x', '']) assert.equal(bitsOf(bad), null, bad);
  assert.equal(beginningOf('192.0.2.0/24'), '32:110000000000000000000010');
  for (const bad of ['192.0.2.0', '192.0.2.0/33', '192.0.2.0/x', '192.0.2.0/', '10.0.0.0/8', '2000::/3', '']) assert.equal(beginningOf(bad), null, bad);
});

test('the edges of a block, and a long address, are told apart', async () => {
  startOver(); const db = new sqlite.DatabaseSync(':memory:');
  const cases = [['192.0.2.0', 1], ['192.0.2.15', 1], ['192.0.2.16', 0], ['192.0.1.255', 0], ['2001:db8:10::1', 1], ['2001:db8:11::1', 0], ['', 0]];
  for (const [ip] of cases) await visit({ db, ip });
  assert.deepEqual(rows(db).map((row) => [row[1], row[4]]), [['not_in_list', 4], ['verified', 3]]);
});

test('its own test address says what to do next', async () => {
  const { response } = await visit({ env: {}, url: 'https://ai-crawler-log.someone.workers.dev/' });
  assert.match(await response.text(), /add a route for your site/);
});

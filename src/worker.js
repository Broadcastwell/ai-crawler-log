// AI crawler log: which AI crawlers read your site, and which visits really came from the company they name.
// Every page is passed through unchanged. Counts go to your own D1 database and nowhere else.
import { checkVisit, namedCrawler } from './crawlers.js';

const TABLE = `CREATE TABLE IF NOT EXISTS ai_crawler_visits (
  day TEXT NOT NULL, crawler TEXT NOT NULL, verdict TEXT NOT NULL, path TEXT NOT NULL, status INTEGER NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, crawler, verdict, path, status))`;
const ADD = `INSERT INTO ai_crawler_visits (day, crawler, verdict, path, status, visits) VALUES (?, ?, ?, ?, ?, 1)
  ON CONFLICT (day, crawler, verdict, path, status) DO UPDATE SET visits = visits + 1`;

// The page a visit asked for is kept only when the visit is verified. Anyone can send a made-up name with made-up pages, and
// this way such visits add to one row a day and cannot fill the table.
export function rowOf(crawler, verdict, url, status, now) {
  return [new Date(now).toISOString().slice(0, 10), crawler, verdict, verdict === 'verified' ? new URL(url).pathname.slice(0, 300) : '', status];
}

async function count(request, env, status, now) {
  const crawler = namedCrawler(request.headers.get('user-agent'));
  if (!crawler || !env.DB) return;
  const verdict = await checkVisit(crawler, request.headers.get('cf-connecting-ip'), now);
  await env.DB.batch([env.DB.prepare(TABLE), env.DB.prepare(ADD).bind(...rowOf(crawler, verdict, request.url, status, now))]);
}

export default {
  async fetch(request, env, ctx) {
    ctx.passThroughOnException();
    // The Worker's own test address has no site behind it.
    if (new URL(request.url).hostname.endsWith('.workers.dev')) {
      return new Response('AI crawler log is installed. Next: add a route for your site, step 2 in the README.\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    const response = await fetch(request);
    // After the page is on its way. A fault here is never the visitor's.
    ctx.waitUntil(count(request, env, response.status, Date.now()).catch(() => {}));
    return response;
  }
};

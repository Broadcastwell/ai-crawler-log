// Who we count. Each company publishes the addresses its crawlers use, and these are the files (read on 22 December 2026).
const COMPANIES = [
  { crawlers: ['GPTBot'], file: 'https://openai.com/gptbot.json' },
  { crawlers: ['OAI-SearchBot'], file: 'https://openai.com/searchbot.json' },
  { crawlers: ['ChatGPT-User'], file: 'https://openai.com/chatgpt-user.json' },
  // Anthropic has one file for all three. It tells you the company, not which of the three came.
  { crawlers: ['ClaudeBot', 'Claude-SearchBot', 'Claude-User'], file: 'https://claude.com/crawling/bots.json' },
  { crawlers: ['PerplexityBot'], file: 'https://www.perplexity.ai/perplexitybot.json' },
  { crawlers: ['Perplexity-User'], file: 'https://www.perplexity.ai/perplexity-user.json' }
];
const FILE_OF = new Map(COMPANIES.flatMap(({ crawlers, file }) => crawlers.map((crawler) => [crawler, file])));
export const NAMES = [...FILE_OF.keys()];

// "Mozilla/5.0 (compatible; GPTBot/1.3)" is cut into words, and one of them has to be a crawler's name.
export function namedCrawler(browserName) {
  const words = new Set((browserName ?? '').toLowerCase().split(/[^a-z0-9-]+/));
  return NAMES.find((name) => words.has(name.toLowerCase())) ?? null;
}

// An address as a row of ones and zeros: 32 of them, or 128 for the longer kind. Anything else gives null.
export function bitsOf(address) {
  let parts, size;
  if (/::.*::|:::/.test(address)) return null;
  if (address.includes(':')) {
    const [start, end] = address.split('::').map((side) => side.split(':').filter(Boolean));
    parts = end ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end] : start;
    parts = parts.map((part) => (/^[0-9a-f]{1,4}$/i.test(part) ? parseInt(part, 16) : NaN));
    size = 16;
  } else {
    parts = address.split('.').map((part) => (/^\d{1,3}$/.test(part) && part < 256 ? Number(part) : NaN));
    size = 8;
  }
  if (parts.length !== (size === 16 ? 8 : 4) || parts.includes(NaN)) return null;
  return parts.map((part) => part.toString(2).padStart(size, '0')).join('');
}

// "192.0.2.0/28" means every address that begins with the same 28 bits. We keep those bits, with the length of a whole
// address in front, so that a short address never matches a long one. A block that covers a great part of the internet
// would call everybody a crawler, so we skip it.
export function beginningOf(block) {
  const [address, length] = block.split('/'), bits = bitsOf(address);
  if (!bits || !/^\d+$/.test(length ?? '') || length > bits.length || length < (bits.length === 32 ? 12 : 24)) return null;
  return bits.length + ':' + bits.slice(0, length);
}

const HOURS_6 = 6 * 60 * 60 * 1000, MINUTES_5 = 5 * 60 * 1000;
const remembered = new Map();
export const startOver = () => remembered.clear();

// A file is read again after six hours, or after five minutes when it could not be read. Cloudflare holds the answer for
// those five minutes as well, so many visits under a borrowed name do not become many requests to the company.
// The request says nothing about the visitor.
async function beginnings(file, now) {
  const last = remembered.get(file);
  if (last && now < last.readAgainAt) return last.found;
  let found = null;
  try {
    const answer = await fetch(file, { redirect: 'manual', headers: { 'user-agent': 'ai-crawler-log' }, signal: AbortSignal.timeout(4000), cf: { cacheEverything: true, cacheTtl: MINUTES_5 / 1000 } });
    if (answer.ok) {
      const { prefixes } = await answer.json();
      found = prefixes.map((row) => beginningOf(row.ipv4Prefix || row.ipv6Prefix || '')).filter(Boolean);
      if (!found.length) found = null;
    }
  } catch { found = null; }
  remembered.set(file, { found, readAgainAt: now + (found ? HOURS_6 : MINUTES_5) });
  return found;
}

// verified: the address is in the company's file. not_in_list: it is not. no_list: the file could not be read just then.
export async function checkVisit(crawler, address, now) {
  const known = await beginnings(FILE_OF.get(crawler), now);
  if (!known) return 'no_list';
  const bits = bitsOf(address ?? '');
  return bits && known.some((beginning) => `${bits.length}:${bits}`.startsWith(beginning)) ? 'verified' : 'not_in_list';
}

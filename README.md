# AI crawler log

See which AI crawlers read your website, and which of those visits really came from the company they name.

It counts eight crawlers: GPTBot, OAI-SearchBot and ChatGPT-User (OpenAI), ClaudeBot, Claude-SearchBot and Claude-User (Anthropic), PerplexityBot and Perplexity-User (Perplexity). Anyone can send a visit under one of these names. OpenAI, Anthropic and Perplexity publish the addresses their crawlers use, so this Worker compares each visit with those lists.

Your pages reach your visitors unchanged. The counts stay in your own Cloudflare account, and we never receive them. The Worker asks OpenAI, Anthropic and Perplexity for their public lists, and that request says nothing about your visitors.

Does AI name your company when buyers ask? [Check my company, free](https://app.broadcastwell.com/start?utm_source=github&utm_medium=social&utm_campaign=organic-dec26). We ask AI engines three questions your buyers might ask, and you can change each one. No card and no account needed.

## What you need

- A website whose domain is on Cloudflare, with its DNS record set to **Proxied**.
- No other Worker on the same route. Cloudflare runs one Worker for each route. A site on Cloudflare Pages, or a Worker on a custom domain, is fine.

## Install

**1. Deploy.** Press the button. Cloudflare copies this project to your account and creates the database.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Broadcastwell/ai-crawler-log)

**2. Add your site.** In the Cloudflare dashboard open **Workers & Pages**, choose `ai-crawler-log`, then **Settings**, **Domains & Routes**, **Add**, **Route**. Choose your domain and enter `www.example.com/*` with your own address.

**3. Set the route to fail open.** Then your site keeps working without this Worker if your account reaches its daily limit of requests. The Workers Free plan allows 100,000 requests a day, and each request for a page, picture or script on the route counts as one. Cloudflare answers with an error page when the limit is reached and the route is set to fail closed.

**4. Check it.** Open your site. It should look as it did before.

## Read the counts

In the dashboard open **Storage & databases**, **D1**, `ai-crawler-log`, **Console**, and run one of these.

Visits of the last 30 days, by crawler:

```sql
SELECT crawler, verdict, SUM(visits) AS visits
FROM ai_crawler_visits WHERE day >= date('now', '-30 days')
GROUP BY crawler, verdict ORDER BY visits DESC;
```

The pages they read most:

```sql
SELECT path, crawler, SUM(visits) AS visits
FROM ai_crawler_visits WHERE verdict = 'verified'
GROUP BY path, crawler ORDER BY visits DESC LIMIT 50;
```

Visits that your site refused or could not answer:

```sql
SELECT crawler, status, SUM(visits) AS visits
FROM ai_crawler_visits WHERE verdict = 'verified' AND status >= 400
GROUP BY crawler, status ORDER BY visits DESC;
```

The table appears after the first visit of a crawler.

## What the words mean

| Verdict | Meaning |
|---|---|
| `verified` | The visit came from an address on the list of the company it names. |
| `not_in_list` | It did not. Someone else may be using the name, or the list may be older than the address. |
| `no_list` | The company's list could not be read just then, so the visit was not checked. |

## What it cannot tell you

- Anthropic publishes one list for all its crawlers. `verified` then means that the visit came from Anthropic, not which of the three crawlers it was.
- A visit that a firewall rule or bot setting stops never reaches a Worker, so it is not counted here. No visits from a crawler can mean that it did not come or that it was stopped. Look at **Security**, **Events** in your dashboard to tell the two apart.
- A count says that a page was read. It does not say that an AI answer used it.

## What is stored

One row for each day, crawler, verdict, page and status, with a count. The page is stored only for verified visits, and without anything after the `?`. Addresses, browser names, cookies and people's visits are never stored.

## Remove it

Delete the route, then the Worker, then the database.

## Tests

```bash
npm test
```

## License

MIT. Made by [Broadcastwell](https://broadcastwell.com).

# messenger-ai-replybot

A small, self-hosted auto-reply bot for a Facebook Page's Messenger inbox. It answers customer questions (prices, menu, hours, branches) from a plain-text menu and a short business config, using Google's Gemini API. Built for small restaurants and shops, and works well in Arabic (including Egyptian dialect).

Status: early (v0.1). It started as the bot for a small Egyptian restaurant chain's Page and was cleaned up to be reusable. It has no public users yet.

## How it works

1. Meta sends each customer message to `POST /webhook`.
2. The bot adds the last few turns of that customer's chat (kept in memory for 5 hours, never written to disk).
3. It asks Gemini with a system prompt built from `business.json` and `menu.txt`.
4. It sends the answer back through the Messenger Send API.

## Setup

```bash
npm install
cp .env.example .env              # fill in the keys
cp business.example.json business.json
cp menu.example.txt menu.txt      # put your real menu here
npm start
```

Expose the server over HTTPS (a small VPS, or ngrok while testing) and set `https://YOUR-HOST/webhook` as the webhook URL in your Meta app, with the same `VERIFY_TOKEN` as in `.env`. Subscribe the app to the `messages` field.

Until your Meta app passes App Review (`pages_messaging`), the bot only replies to people with a role on the app.

## Customize

- `business.json`: name, hours, hotline, default branch, tone, extra rules.
- `menu.txt`: any plain text. Keep prices exact, the bot is told not to invent items or prices.

## Security notes

- Keep `.env`, `menu.txt` and `business.json` out of git (the `.gitignore` already does).
- Set `APP_SECRET` so webhook calls are checked against Meta's `X-Hub-Signature-256` header.
- Customer messages go to the Gemini API. Check Google's terms for the tier you use, free tiers may use content to improve products.

## Limits and ideas

- Memory is in RAM, so a restart clears chats.
- Text only. No attachments, menu PDFs or handoff to a human yet.
- No tests yet. Ideas: handoff to a human, rate limiting, other model providers, Docker image, tests.

## License

MIT

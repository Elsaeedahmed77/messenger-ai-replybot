require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
// keep raw body so the Meta signature can be verified
app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));

function readFirst(...names) {
  for (const n of names) {
    const p = path.join(__dirname, n);
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  throw new Error('Missing ' + names.join(' or '));
}

const BIZ = JSON.parse(readFirst('business.json', 'business.example.json'));
const MENU = readFirst('menu.txt', 'menu.example.txt');

const SYSTEM = [
  `You are the Messenger assistant for ${BIZ.name}.`,
  BIZ.language_instructions || '',
  `Default to the prices of: ${BIZ.default_branch || 'the main branch'}.`,
  BIZ.hours ? `Opening hours: ${BIZ.hours}.` : '',
  BIZ.hotline ? `Hotline: ${BIZ.hotline}.` : '',
  ...(BIZ.extra_rules || []),
  'You see the whole conversation, so remember what was said and continue from it.',
  'Do not repeat the greeting in every reply.',
  'Menu:',
  MENU,
].filter(Boolean).join('\n');

// conversation memory per customer, kept in RAM only
const HISTORY = new Map();
const MAX_TURNS = 16;
const TTL_MS = 5 * 60 * 60 * 1000;

function getHistory(id) {
  const h = HISTORY.get(id);
  if (!h || Date.now() - h.t > TTL_MS) return [];
  return h.msgs;
}
function saveHistory(id, msgs) {
  HISTORY.set(id, { t: Date.now(), msgs: msgs.slice(-MAX_TURNS) });
}
setInterval(() => {
  for (const [id, h] of HISTORY) if (Date.now() - h.t > TTL_MS) HISTORY.delete(id);
}, 30 * 60 * 1000).unref();

function validSignature(req) {
  if (!process.env.APP_SECRET) return true; // signature check is optional
  const sig = req.get('x-hub-signature-256') || '';
  const expected = 'sha256=' + crypto.createHmac('sha256', process.env.APP_SECRET).update(req.rawBody || '').digest('hex');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.get('/webhook', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === process.env.VERIFY_TOKEN) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  res.sendStatus(403);
});

app.post('/webhook', async (req, res) => {
  if (!validSignature(req)) return res.sendStatus(403);
  res.sendStatus(200);
  for (const entry of req.body.entry || []) {
    for (const ev of entry.messaging || []) {
      if (!ev.message || !ev.message.text || ev.message.is_echo) continue;
      try {
        const reply = await askGemini(ev.sender.id, ev.message.text);
        await send(ev.sender.id, reply);
      } catch (e) { console.error(e.message); }
    }
  }
});

async function askGemini(psid, text) {
  const past = getHistory(psid);
  const contents = [...past, { role: 'user', parts: [{ text }] }];
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL}:generateContent`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(JSON.stringify(data));
  const answer = data.candidates[0].content.parts[0].text;
  saveHistory(psid, [...contents, { role: 'model', parts: [{ text: answer }] }]);
  return answer;
}

async function send(psid, text) {
  const resp = await fetch('https://graph.facebook.com/v19.0/me/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.PAGE_ACCESS_TOKEN}` },
    body: JSON.stringify({ recipient: { id: psid }, message: { text } }),
  });
  if (!resp.ok) console.error(await resp.text());
}

app.listen(process.env.PORT || 3000, () => console.log('running'));

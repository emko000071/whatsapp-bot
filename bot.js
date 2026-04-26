// bot.js — WhatsApp ↔ Lovable bridge (v2.1, Baileys — no Chromium needed)
// Auto-generated. Do not edit.
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));

const path = require('path');
const fs = require('fs');
const http = require('http');

let makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers, Boom, qrcodeTerminal, QRCode, pino, fetch;
try {
  ({ default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = require('@whiskeysockets/baileys'));
  ({ Boom } = require('@hapi/boom'));
  qrcodeTerminal = require('qrcode-terminal');
  QRCode = require('qrcode');
  pino = require('pino');
  fetch = require('node-fetch');
} catch (e) {
  console.error('❌ Failed to load a dependency:', e.message);
  console.error('Run "npm install" again or redeploy.');
  process.exit(1);
}

const API_BASE = 'https://txfznemswmpaijlcxdoi.supabase.co/functions/v1';
const AUTH_DIR = path.join(__dirname, 'auth_info');
const logger = pino({ level: 'silent' });

let myJid = null;
let myNumber = null;
let latestQr = null;
let qrGeneratedAt = 0;
let connectionState = 'starting';
const SERVICE_URL = process.env.RENDER_EXTERNAL_URL || null;

function htmlPage(title, content) {
  return '<!doctype html><html><head><meta charset="utf-8" />' +
    '<meta name="viewport" content="width=device-width,initial-scale=1" />' +
    '<meta http-equiv="refresh" content="5" />' +
    '<title>' + title + '</title>' +
    '<style>body{margin:0;font-family:Arial,sans-serif;background:#f6f7f9;color:#111;display:grid;min-height:100vh;place-items:center}main{width:min(92vw,520px);background:white;border:1px solid #ddd;border-radius:14px;padding:28px;text-align:center;box-shadow:0 16px 50px #0001}img{width:min(78vw,380px);height:auto}h1{margin:0 0 10px;font-size:28px}p{line-height:1.45;color:#444}.ok{color:#137333;font-weight:700}.warn{color:#8a4b00;font-weight:700}</style>' +
    '</head><body><main>' + content + '</main></body></html>';
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('ok');
      return;
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');

    if (connectionState === 'online') {
      res.end(htmlPage('WhatsApp connected', '<h1 class="ok">WhatsApp connected ✅</h1><p>Your bot is linked as <strong>' + (myNumber || 'your number') + '</strong>.</p>'));
      return;
    }

    if (latestQr) {
      const dataUrl = await QRCode.toDataURL(latestQr, { width: 420, margin: 2 });
      const age = Math.floor((Date.now() - qrGeneratedAt) / 1000);
      res.end(htmlPage('Scan WhatsApp QR', '<h1>Scan this QR with WhatsApp</h1><p>Open WhatsApp → Settings → Linked Devices → Link a Device.</p><img src="' + dataUrl + '" alt="WhatsApp login QR code" /><p class="warn">QR age: ' + age + ' seconds. This page refreshes automatically.</p><p>If WhatsApp says it cannot link, wait for the page to refresh and scan the newest QR.</p>'));
      return;
    }

    res.end(htmlPage('Waiting for QR', '<h1>Waiting for QR...</h1><p>Keep this page open. It refreshes every 5 seconds until the QR is ready. State: ' + connectionState + '</p>'));
  } catch (e) {
    console.error('[http]', e.message);
    res.writeHead(500); res.end('error');
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log('🌐 HTTP server listening on port', PORT);
});

async function start() {
  try { fs.mkdirSync(AUTH_DIR, { recursive: true }); } catch {}
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

  const sock = makeWASocket({
    auth: state,
    logger,
    printQRInTerminal: false,
    browser: Browsers.macOS('Chrome'),
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      latestQr = qr;
      qrGeneratedAt = Date.now();
      connectionState = 'qr';
      console.log('');
      console.log('========================================');
      console.log('SCAN THE LIVE QR PAGE, NOT OLD LOGS');
      console.log('========================================');
      if (SERVICE_URL) {
        console.log('Open this page and scan the QR: ' + SERVICE_URL);
      } else {
        console.log('Open your Render service URL in a browser and scan the QR page.');
      }
      console.log('If WhatsApp says it cannot link, wait for the page to refresh and scan the newest QR.');
      console.log('========================================');
      console.log('');
      console.log('(ASCII fallback below — only works if your terminal is wide enough)');
      qrcodeTerminal.generate(qr, { small: true });
    }

    if (connection === 'open') {
      connectionState = 'online';
      latestQr = null;
      myJid = sock.user?.id;
      myNumber = myJid ? myJid.split(':')[0].split('@')[0] : null;
      console.log('✅ WhatsApp connected as', myNumber);
      await heartbeat('online', myNumber);
      setInterval(() => heartbeat('online', myNumber), 60_000);
    }

    if (connection === 'close') {
      connectionState = 'offline';
      const code = new Boom(lastDisconnect?.error)?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      console.log('❌ Disconnected. Reconnect:', shouldReconnect);
      await heartbeat('offline');
      if (shouldReconnect) setTimeout(start, 3000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        if (!msg.message || msg.key.fromMe) continue;

        const remoteJid = msg.key.remoteJid;
        const isGroup = remoteJid.endsWith('@g.us');
        const senderJid = isGroup ? msg.key.participant : remoteJid;
        const senderPhone = senderJid.split('@')[0].split(':')[0];

        // Extract text from various message types
        const m = msg.message;
        const text =
          m.conversation ||
          m.extendedTextMessage?.text ||
          m.imageMessage?.caption ||
          m.videoMessage?.caption ||
          '';
        if (!text) continue;

        const mentions = m.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const isMentioned = isGroup && myJid && mentions.some((j) => j.split('@')[0] === myNumber);

        let chatName = senderPhone;
        if (isGroup) {
          try {
            const meta = await sock.groupMetadata(remoteJid);
            chatName = meta.subject || remoteJid;
          } catch {}
        } else {
          chatName = msg.pushName || senderPhone;
        }

        const res = await fetch(API_BASE + '/incoming-message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender_phone: senderPhone,
            sender_name: msg.pushName || senderPhone,
            chat_id: remoteJid,
            chat_name: chatName,
            is_group: isGroup,
            is_mentioned: isMentioned,
            message_text: text,
          }),
        });
        const data = await res.json();

        if (data.should_reply && data.reply_text) {
          await sock.sendMessage(remoteJid, { text: data.reply_text }, { quoted: msg });
          await fetch(API_BASE + '/save-response-log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: remoteJid, status: 'sent' }),
          });
          console.log('→ Replied:', data.reply_text.slice(0, 60));
        }
      } catch (e) {
        console.error('Error handling message:', e.message);
      }
    }
  });
}

async function heartbeat(status, phone) {
  try {
    await fetch(API_BASE + '/update-bot-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, phone_number: phone, version: '2.0.0-baileys' }),
    });
  } catch {}
}

start().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});

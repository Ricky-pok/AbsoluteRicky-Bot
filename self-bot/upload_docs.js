// Sube graal_docs_master.md al canal destino + envía la lista de links
// como mensajes de chat (chunked a <2000 chars).
require('dotenv').config({ path: '/home/josenriquefelix/self-bot/.env' });
const fs = require('fs');
const path = require('path');

const TOKEN = process.env.TOKEN_DE_USUARIO;
if (!TOKEN) { console.error('Falta TOKEN_DE_USUARIO'); process.exit(1); }

const CHANNEL_DST = '1511922764335022110';
const API = 'https://discord.com/api/v10';
const DOC_PATH   = '/home/josenriquefelix/graal_context/graal_docs_master.md';
const LINKS_PATH = '/home/josenriquefelix/graal_context/graal_links_grouped.txt';

async function discordFetch(url, opts = {}) {
  opts.headers = { ...(opts.headers || {}), Authorization: TOKEN };
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(url, opts);
    if (res.status === 429) {
      const j = await res.json().catch(() => ({}));
      const wait = (j.retry_after || 1) * 1000 + 250;
      console.log(`  429 — esperando ${wait}ms`);
      await new Promise(r => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    return res;
  }
  throw new Error('rate limit exceeded');
}

async function uploadFile(filePath, content) {
  const buf = fs.readFileSync(filePath);
  const fd = new FormData();
  fd.append('payload_json', JSON.stringify({ content }));
  fd.append('files[0]', new Blob([buf]), path.basename(filePath));
  console.log(`Subiendo ${path.basename(filePath)} (${(buf.length / 1024).toFixed(1)} KB)...`);
  const res = await discordFetch(`${API}/channels/${CHANNEL_DST}/messages`, { method: 'POST', body: fd });
  return (await res.json()).id;
}

async function sendMessage(content) {
  const res = await discordFetch(`${API}/channels/${CHANNEL_DST}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  return (await res.json()).id;
}

// Divide texto por líneas manteniendo cada chunk bajo maxChars
function chunkByLines(text, maxChars = 1900) {
  const lines = text.split('\n');
  const chunks = [];
  let cur = '';
  for (const line of lines) {
    const next = cur ? cur + '\n' + line : line;
    if (next.length > maxChars && cur) {
      chunks.push(cur);
      cur = line;
    } else {
      cur = next;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

(async () => {
  // 1. Doc maestro como attachment
  await uploadFile(DOC_PATH, '📚 **Graal Era / Graal Online scripting — documentación consolidada**\n\n74 secciones de wikis oficiales + foros + community wikis. 582 KB de referencia verbatim (function signatures, code samples, syntax rules).');
  await new Promise(r => setTimeout(r, 800));

  // 2. Lista de links en chat, chunked
  const linksText = fs.readFileSync(LINKS_PATH, 'utf8');
  const chunks = chunkByLines(linksText, 1900);
  console.log(`Enviando ${chunks.length} mensajes con links...`);
  for (let i = 0; i < chunks.length; i++) {
    await sendMessage(chunks[i]);
    await new Promise(r => setTimeout(r, 700));
  }

  console.log('✅ Listo.');
})().catch(e => { console.error('FATAL:', e); process.exit(1); });

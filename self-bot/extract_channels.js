// Extractor de historial de canales via REST API de Discord.
// Usa el token del selfbot (.env) pero NO abre gateway — evita chocar
// con el proceso PM2 self-bot que corre en paralelo.
require('dotenv').config({ path: '/home/josenriquefelix/self-bot/.env' });
const fs = require('fs');
const path = require('path');

const TOKEN = process.env.TOKEN_DE_USUARIO;
if (!TOKEN) {
  console.error('Falta TOKEN_DE_USUARIO en .env');
  process.exit(1);
}

// Canales a extraer + canal destino donde subir el archivo final
const CHANNELS_SRC = ['821129834230055004', '515218573153796127'];
const CHANNEL_DST  = '1511922764335022110';
const API = 'https://discord.com/api/v10';
const OUT_DIR = '/home/josenriquefelix/graal_context';

// Rate limit helper — respeta 429 y Retry-After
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
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`HTTP ${res.status}: ${t}`);
    }
    return res;
  }
  throw new Error('rate limit exceeded');
}

async function getChannelInfo(id) {
  const res = await discordFetch(`${API}/channels/${id}`);
  return res.json();
}

async function fetchAllMessages(channelId) {
  const all = [];
  let before = null;
  let batch = 0;
  while (true) {
    const url = `${API}/channels/${channelId}/messages?limit=100${before ? `&before=${before}` : ''}`;
    const res = await discordFetch(url);
    const msgs = await res.json();
    if (!msgs.length) break;
    all.push(...msgs);
    before = msgs[msgs.length - 1].id;
    batch++;
    if (batch % 10 === 0) console.log(`  ${channelId}: ${all.length} mensajes...`);
    // pequeña pausa para ser gentil con rate limits
    await new Promise(r => setTimeout(r, 250));
    if (msgs.length < 100) break;
  }
  // ordenar cronológicamente (Discord devuelve nuevo → viejo)
  all.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
  return all;
}

function formatMessage(m) {
  const ts = new Date(m.timestamp).toISOString().replace('T', ' ').slice(0, 16);
  const author = m.author ? `${m.author.username}${m.author.discriminator && m.author.discriminator !== '0' ? '#' + m.author.discriminator : ''}` : 'unknown';
  let body = m.content || '';
  // attachments
  if (m.attachments?.length) {
    body += m.attachments.map(a => `\n  [attachment] ${a.filename}: ${a.url}`).join('');
  }
  // embeds — extraer texto plano
  if (m.embeds?.length) {
    for (const e of m.embeds) {
      const parts = [];
      if (e.title) parts.push(e.title);
      if (e.description) parts.push(e.description);
      if (e.fields?.length) parts.push(e.fields.map(f => `${f.name}: ${f.value}`).join('\n'));
      if (e.footer?.text) parts.push(`— ${e.footer.text}`);
      if (parts.length) body += `\n  [embed] ${parts.join(' | ')}`;
    }
  }
  // reply reference
  if (m.referenced_message) {
    const r = m.referenced_message;
    body = `↪ replying to ${r.author?.username || '?'}: "${(r.content || '').slice(0, 80)}"\n${body}`;
  }
  return `[${ts}] ${author}: ${body}`;
}

async function uploadFile(channelId, filePath, content) {
  const stat = fs.statSync(filePath);
  const buf = fs.readFileSync(filePath);
  const fd = new FormData();
  fd.append('payload_json', JSON.stringify({ content }));
  fd.append('files[0]', new Blob([buf]), path.basename(filePath));
  console.log(`  Subiendo ${path.basename(filePath)} (${(stat.size / 1024 / 1024).toFixed(2)} MB)...`);
  const res = await discordFetch(`${API}/channels/${channelId}/messages`, { method: 'POST', body: fd });
  const j = await res.json();
  return j.id;
}

// Divide un archivo grande en chunks bajo un tamaño máximo (bytes)
function splitFile(inputPath, maxBytes) {
  const content = fs.readFileSync(inputPath, 'utf8');
  const lines = content.split('\n');
  const chunks = [];
  let current = '';
  for (const line of lines) {
    const withLine = current + line + '\n';
    if (Buffer.byteLength(withLine, 'utf8') > maxBytes && current) {
      chunks.push(current);
      current = line + '\n';
    } else {
      current = withLine;
    }
  }
  if (current) chunks.push(current);
  const paths = [];
  for (let i = 0; i < chunks.length; i++) {
    const p = inputPath.replace(/\.txt$/, `.part${i + 1}.txt`);
    fs.writeFileSync(p, chunks[i]);
    paths.push(p);
  }
  return paths;
}

(async () => {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const outputs = [];
  for (const chId of CHANNELS_SRC) {
    console.log(`\n=== Canal ${chId} ===`);
    let info = null;
    try { info = await getChannelInfo(chId); } catch (e) { console.log(`  No pude leer info: ${e.message}`); }
    const chName = info?.name || 'unknown';
    console.log(`  Nombre: #${chName}`);
    const msgs = await fetchAllMessages(chId);
    console.log(`  Total: ${msgs.length} mensajes`);

    const header = `# Discord channel export\n# Channel ID: ${chId}\n# Channel name: #${chName}\n# Guild ID: ${info?.guild_id || 'unknown'}\n# Total messages: ${msgs.length}\n# Exported: ${new Date().toISOString()}\n\n`;
    const body = msgs.map(formatMessage).join('\n');
    const filePath = path.join(OUT_DIR, `channel_${chId}_${chName.replace(/[^a-z0-9_-]/gi, '_')}.txt`);
    fs.writeFileSync(filePath, header + body);
    console.log(`  Guardado: ${filePath} (${(fs.statSync(filePath).size / 1024 / 1024).toFixed(2)} MB)`);
    outputs.push({ chId, chName, filePath, count: msgs.length });
  }

  // Subir al canal destino via selfbot REST
  console.log(`\n=== Subiendo al canal ${CHANNEL_DST} ===`);
  const DISCORD_MAX_MB = 9.5; // seguro para cuentas sin nitro (10 MB - overhead)
  const MAX_BYTES = DISCORD_MAX_MB * 1024 * 1024;

  for (const o of outputs) {
    const size = fs.statSync(o.filePath).size;
    if (size <= MAX_BYTES) {
      await uploadFile(CHANNEL_DST, o.filePath, `Historial de #${o.chName} (${o.chId}) — ${o.count} mensajes`);
    } else {
      console.log(`  ${path.basename(o.filePath)} es ${(size / 1024 / 1024).toFixed(2)} MB → dividiendo...`);
      const parts = splitFile(o.filePath, MAX_BYTES);
      for (let i = 0; i < parts.length; i++) {
        await uploadFile(CHANNEL_DST, parts[i], `Historial de #${o.chName} (${o.chId}) — parte ${i + 1}/${parts.length}`);
        await new Promise(r => setTimeout(r, 500));
      }
    }
  }

  console.log('\n✅ Listo.');
})().catch(e => { console.error('FATAL:', e); process.exit(1); });

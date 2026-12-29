// Script one-shot para re-autenticar el selfbot via QR login (Remote Auth).
// Diseñado para correrse MANUALMENTE cuando el token muere, NO bajo pm2.
//
// Flujo:
//  1. pm2 stop self-bot      (para que no pelee por el .env)
//  2. node qr_login.js       (este script muestra la URL)
//  3. Abrir la URL en Chrome incógnito logueado como la cuenta del selfbot,
//     o escanear el QR ASCII desde Discord móvil
//  4. Click en "Authorize"
//  5. El script guarda el token nuevo en .env y sale
//  6. pm2 restart self-bot
//
// Ventaja clave: el token "nace" en esta VM con el fingerprint de esta
// librería. Como la VM es quien después lo usará, no hay mismatch →
// Discord no lo marca como robado.

const { DiscordAuthWebsocket } = require('discord.js-selfbot-v13');
const fs = require('fs');
const path = require('path');

const ENV_PATH = path.join(__dirname, '.env');

function updateEnvToken(token) {
  let content = '';
  if (fs.existsSync(ENV_PATH)) {
    content = fs.readFileSync(ENV_PATH, 'utf8');
  }
  if (/^TOKEN_DE_USUARIO=/m.test(content)) {
    content = content.replace(/^TOKEN_DE_USUARIO=.*$/m, `TOKEN_DE_USUARIO=${token}`);
  } else {
    content += (content.endsWith('\n') || content === '' ? '' : '\n') + `TOKEN_DE_USUARIO=${token}\n`;
  }
  fs.writeFileSync(ENV_PATH, content, { mode: 0o600 });
}

const ws = new DiscordAuthWebsocket();

ws.on('ready', () => {
  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('QR Remote Auth URL:');
  console.log('');
  console.log(`  ${ws.AuthURL}`);
  console.log('');
  console.log('Opciones para autorizar:');
  console.log('  A) Pega el URL arriba en Chrome incógnito logueado como la cuenta del selfbot');
  console.log('  B) O escanea el QR de abajo desde Discord móvil');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');
  ws.generateQR();
  console.log('');
  console.log('⏳ Esperando autorización...');
});

ws.on('pending', (user) => {
  console.log(`📲 Escaneado por ${user.username || user.global_name || user.id}. Falta click en "Authorize".`);
});

ws.on('cancel', () => {
  console.log('❌ Autorización cancelada.');
  process.exit(1);
});

ws.on('closed', () => {
  console.log('⚠️  WebSocket cerrado antes de completar.');
  process.exit(1);
});

ws.on('finish', (token) => {
  try {
    updateEnvToken(token);
    console.log('');
    console.log(`✅ Token guardado en .env para ${ws.user.username}`);
    console.log('👉 Ahora: sudo -u josenriquefelix pm2 restart self-bot');
  } catch (err) {
    console.error('❌ Error guardando el token:', err.message);
    console.error('   Token (cópialo manualmente):', token);
    process.exit(1);
  }
  try { ws.destroy(); } catch {}
  process.exit(0);
});

ws.connect().catch((err) => {
  console.error('❌ No se pudo abrir el WebSocket de Remote Auth:', err.message);
  process.exit(1);
});

// Config PM2 para los dos procesos del bot.
// Carga con: pm2 restart /home/josenriquefelix/bot-receptor-http/ecosystem.config.js --update-env
//
// Por qué max_restarts + min_uptime: si el proceso crashea
// rápido (ej. TOKEN_INVALID en el self-bot), PM2 lo relanza para siempre
// y quema CPU. Con estos límites, PM2 para después de 10 intentos
// fallidos y hay que investigar en vez de ignorar.
module.exports = {
  apps: [
    {
      name: 'bot-receptor-http',
      script: '/home/josenriquefelix/bot-receptor-http/index.js',
      cwd: '/home/josenriquefelix/bot-receptor-http',
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: 60000, // 60s — si vive menos, cuenta como crash
      restart_delay: 2000,
    },
    {
      name: 'self-bot',
      script: '/home/josenriquefelix/self-bot/index_selfbot.js',
      cwd: '/home/josenriquefelix/self-bot',
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: 60000,
      restart_delay: 2000,
    },
  ],
};

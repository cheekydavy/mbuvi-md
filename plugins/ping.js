const { cmd } = require('../command');
const { getConfig } = require('../lib/database');
const { formatUptime, memoryMb, speed } = require('../lib/runtime');

cmd({
  pattern: 'ping',
  alias: ['p'],
  desc: 'Check how fast the bot responds',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply, quoted, botId }) => {
  try {
    const started = Date.now();
    const sent = await conn.sendMessage(from, { text: '🏓 Pinging...' }, { quoted });
    const latency = Date.now() - started; // time for WhatsApp to accept our message

    const cfg = await getConfig(botId || conn.botId);
    const [dot, label] = speed(latency);
    const text = [
      '🏓 *Pong!*',
      '',
      `${dot} *Speed*    ${latency} ms  (${label})`,
      `⏱️ *Uptime*   ${formatUptime(Date.now() - global.startTime)}`,
      `💾 *Memory*   ${memoryMb()} MB`,
      `🔑 *Prefix*   ${cfg.PREFIX}`,
    ].join('\n');

    // turn the first message into the answer instead of sending a second one
    try {
      await conn.sendMessage(from, { text, edit: sent.key });
    } catch (_) {
      await reply(text);
    }
  } catch (e) {
    console.error(`[Ping Error] ${e.message}`);
    await reply(`❌ Ping failed: ${e.message}`);
  }
});

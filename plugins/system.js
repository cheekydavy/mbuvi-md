const { cmd } = require('../command');
const { formatUptime, hostName, memoryMb, speed, version } = require('../lib/runtime');

cmd({
  pattern: 'system',
  alias: ['sys'],
  desc: 'Show system information',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply, quoted }) => {
  try {
    const started = Date.now();
    const sent = await conn.sendMessage(from, { text: '🔍 Checking system...' }, { quoted });
    const latency = Date.now() - started;
    const [dot, label] = speed(latency);

    const text = [
      '🖥️ *System*',
      '',
      `🤖 *Bot*      Mbuvi MD v${version}`,
      `☁️ *Host*     ${hostName()}`,
      `⏱️ *Uptime*   ${formatUptime(Date.now() - global.startTime)}`,
      `${dot} *Speed*    ${latency} ms  (${label})`,
      `💾 *Memory*   ${memoryMb()} MB`,
      `🟩 *Node*     ${process.version}`,
    ].join('\n');

    try {
      await conn.sendMessage(from, { text, edit: sent.key });
    } catch (_) {
      await reply(text);
    }
  } catch (e) {
    console.error(`[System Error] ${e.message}`);
    await reply(`❌ System error: ${e.message}`);
  }
});

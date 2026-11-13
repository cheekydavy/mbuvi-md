const { cmd } = require('../command');
const { formatUptime } = require('../lib/runtime');

cmd({
  pattern: 'uptime',
  alias: ['up'],
  desc: 'Show how long the bot has been running',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { reply }) => {
  try {
    const since = global.deployTime || global.startTime;
    await reply([
      '⏱️ *Uptime*',
      '',
      `🚀 *Since first deploy*  ${formatUptime(Date.now() - since)}`,
      `🔄 *This session*        ${formatUptime(Date.now() - global.startTime)}`,
    ].join('\n'));
  } catch (e) {
    console.error(`[Uptime Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

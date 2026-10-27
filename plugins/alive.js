const { cmd } = require('../command');
const { getConfig } = require('../lib/database');

function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (mins > 0 || hours > 0 || days > 0) parts.push(`${mins}m`);
  parts.push(`${secs}s`);
  return parts.join(' ');
}

cmd({
  pattern: 'alive',
  alias: ['status'],
  desc: 'Confirm the bot is online and show a brief status summary.',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, quoted, reply, botId }) => {
  try {
    const cfg = await getConfig(botId || conn.botId);

    const deployUptime = formatUptime(Date.now() - (global.deployTime || global.startTime));
    const processUptime = formatUptime(Date.now() - global.startTime);

    const defaultMsg = [
      '*MBUVI MD is online.*',
      '',
      `Deployed   :  ${deployUptime} ago`,
      `Process    :  ${processUptime} (this session)`,
      `Prefix     :  ${cfg.PREFIX}`,
      '',
      'All systems running normally.',
      'Powered by Mbuvi Tech',
    ].join('\n');

    const aliveMsg = cfg.ALIVE_MSG && cfg.ALIVE_MSG !== 'MBUVI MD is online!\nPowered by Mbuvi Tech'
      ? cfg.ALIVE_MSG
      : defaultMsg;

    const aliveImg = cfg.ALIVE_IMG || 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg';

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Uptime', id: 'uptime_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Commands', id: 'menu_btn' }) }
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      image: { url: aliveImg },
      caption: aliveMsg,
      footer: 'Mbuvi Tech',
    }, { quoted: mek });

  } catch (e) {
    console.log(`[Alive Error] ${e.message}`);
    await reply(`System error: ${e.message}`);
  }
});

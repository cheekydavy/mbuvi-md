const { cmd } = require('../command');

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
  pattern: 'uptime',
  alias: ['up'],
  desc: 'Show how long the bot has been running since first deployment.',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply, quoted }) => {
  try {
    const deployUptime = formatUptime(Date.now() - (global.deployTime || global.startTime));
    const processUptime = formatUptime(Date.now() - global.startTime);

    const message = [
      '*MBUVI MD — System Status*',
      '',
      `Deployed  :  ${deployUptime} ago`,
      `Process   :  ${processUptime} (this dyno)`,
      '',
      'Powered by Mbuvi Tech',
    ].join('\n');

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Ping', id: 'ping_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'System Info', id: 'system_btn' }) }
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      image: { url: 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg' },
      caption: message,
      footer: 'Mbuvi Tech',
    }, { quoted });

  } catch (e) {
    console.log(`[Uptime Error] ${e.message}`);
    await reply(`System error: ${e.message}`);
  }
});

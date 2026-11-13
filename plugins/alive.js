const { cmd } = require('../command');
const { getConfig } = require('../lib/database');
const { formatUptime, hostName } = require('../lib/runtime');

const DEFAULT_IMAGE = 'https://i.ibb.co/QFVMnx5p/mbuvi-md.png';
const OLD_DEFAULT_MSG = 'MBUVI MD is online!\nPowered by Mbuvi Tech'; // what older versions stored for "default"

cmd({
  pattern: 'alive',
  alias: ['status'],
  desc: 'Confirm the bot is online and show a brief status summary',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply, botId }) => {
  try {
    const cfg = await getConfig(botId || conn.botId);

    const defaultMsg = [
      '*MBUVI MD is online* ✅',
      '',
      `⏱️ Running   ${formatUptime(Date.now() - global.startTime)}`,
      `☁️ Host      ${hostName()}`,
      `🔑 Prefix    ${cfg.PREFIX}`,
      `🌍 Mode      ${cfg.MODE}`,
      '',
      'All systems running normally.',
    ].join('\n');

    const text = cfg.ALIVE_MSG && cfg.ALIVE_MSG !== OLD_DEFAULT_MSG ? cfg.ALIVE_MSG : defaultMsg;
    const image = cfg.ALIVE_IMG === 'none' ? null : (cfg.ALIVE_IMG || DEFAULT_IMAGE);

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Uptime', id: 'uptime_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Commands', id: 'menu_btn' }) },
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      ...(image ? { image: { url: image }, caption: text } : { text }),
      footer: 'Mbuvi MD',
    }, { quoted: mek });
  } catch (e) {
    console.error(`[Alive Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

const { cmd } = require('../command');

cmd({
  pattern: 'menu2',
  alias: ['quickmenu', 'start'],
  desc: 'Interactive button menu for quick navigation',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, quoted, reply }) => {
  try {
    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📜 Command List', id: 'menu_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❓ Help & Descriptions', id: 'help_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⏰ Uptime', id: 'uptime_btn' }) }
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      image: { url: 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg' },
      caption: `╔════════════════════◇\n║ 🤖  MBUVI MD CORE\n║ ⚡  STATUS : ONLINE\n╚════════════════════╝\n\nChoose an option below to get started:`,
      footer: '☬ Mbuvi Tech | Root Access Granted ☬',
    }, { quoted: mek });

  } catch (e) {
    console.log(`[Menu2 Error] ${e.message}`);
    await reply(`❌ Menu error: ${e.message}`);
  }
});

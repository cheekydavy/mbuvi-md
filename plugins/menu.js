
const { cmd, commands } = require('../command');

cmd({
  pattern: 'menu',
  alias: ['cmdlist', 'commands'],
  desc: 'List all available commands grouped by category',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply }) => {
  try {
    const taglines = [
      'Cracking the Matrix Since 2025',
      'Base by Mbuvi Tech',
      'Root Access: Granted',
      'Uplink Established — Ready to Roll',
      'Decrypting Reality, One Command at a Time',
    ];
    const tagline = taglines[Math.floor(Math.random() * taglines.length)];

    const categoryIcons = {
      main:    '🏠',
      media:   '🎵',
      group:   '🏟️',
      utility: '🛠️',
      owner:   '👑',
      misc:    '📦',
    };

    const grouped = {};
    commands
      .filter(c => !c.dontAddCommandList)
      .forEach(c => {
        const cat = (c.category || 'misc').toLowerCase();
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(c.pattern);
      });

    const order = ['main', 'media', 'group', 'utility', 'owner', 'misc'];

    let menu = `╔════════════════════◇\n`;
    menu    += `║ 🤖  MBUVI MD CORE\n`;
    menu    += `║ ⚡  STATUS : ONLINE\n`;
    menu    += `║ 🔑  PREFIX : .\n`;
    menu    += `╚════════════════════╝\n\n`;

    for (const cat of order) {
      if (!grouped[cat] || grouped[cat].length === 0) continue;
      const icon  = categoryIcons[cat] || '📦';
      const label = cat.toUpperCase();
      menu += `┌─── ${icon} ${label} ${'─'.repeat(Math.max(1, 14 - label.length))}◇\n`;
      grouped[cat].sort().forEach(p => {
        menu += `│  ✦ .${p}\n`;
      });
      menu += `└${'─'.repeat(24)}◇\n\n`;
    }

    menu += `╔════════════════════◇\n`;
    menu += `║ 🧑‍💻  Dev  : Mbuvi Tech\n`;
    menu += `║ 📞  Owner: 254746440595\n`;
    menu += `╚════════════════════╝\n`;
    menu += `  ☬ ${tagline} ☬`;

    await conn.sendMessage(from, {
      image: { url: 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg' },
      caption: menu
    }, { quoted: mek });

  } catch (e) {
    console.log(`[Menu Error] ${e.message}`);
    await reply(`❌ Menu error: ${e.message}`);
  }
});


const { cmd, commands } = require('../command');
const { getConfig } = require('../lib/database');

cmd({
  pattern: 'help',
  alias: ['list'],
  desc: 'All commands with descriptions, grouped by category',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply, isOwner, botId }) => {
  try {
    const cfg = await getConfig(botId || conn.botId);
    const taglines = [
      'Debug Mode: Engaged',
      'Accessing Core Protocols',
      'System Dump Initiated',
      'Decrypting Commands',
      'Uplink to Mbuvi Tech',
    ];
    const tagline = taglines[Math.floor(Math.random() * taglines.length)];

    const categoryIcons = {
      main:    '🏠',
      media:   '🎵',
      ai:      '🧠',
      group:   '🏟️',
      utility: '🛠️',
      owner:   '👑',
      misc:    '📦',
    };

    const order = ['main', 'media', 'ai', 'group', 'utility', 'owner', 'misc'];

    const grouped = {};
    commands
      .filter(c => !c.dontAddCommandList)
      .filter(c => isOwner || (c.category || 'misc').toLowerCase() !== 'owner')
      .forEach(c => {
        const cat = (c.category || 'misc').toLowerCase();
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push({ pattern: c.pattern, desc: c.desc || '—' });
      });

    let help = `╔════════════════════◇\n`;
    help    += `║ 🤖  MBUVI MD — HELP\n`;
    help    += `║ ⚡  STATUS : ONLINE\n`;
    help    += `║ 🔑  PREFIX : ${cfg.PREFIX}\n`;
    help    += `╚════════════════════╝\n\n`;

    for (const cat of order) {
      if (!grouped[cat] || grouped[cat].length === 0) continue;
      const icon  = categoryIcons[cat] || '📦';
      const label = cat.toUpperCase();
      help += `┌─── ${icon} ${label} ${'─'.repeat(Math.max(1, 14 - label.length))}◇\n`;
      grouped[cat].sort((a, b) => a.pattern.localeCompare(b.pattern)).forEach(({ pattern, desc }) => {
        help += `│  ✦ ${cfg.PREFIX}${pattern}\n`;
        help += `│     ↳ ${desc}\n`;
      });
      help += `└${'─'.repeat(24)}◇\n\n`;
    }

    help += `╔════════════════════◇\n`;
    help += `║ 🔗  LINKS\n`;
    help += `║ 👤  wa.me/254746440595\n`;
    help += `║ 💻  rebrand.ly/githubmbuvi\n`;
    help += `║ 👥  rebrand.ly/groupmbuvi\n`;
    help += `║ 📢  rebrand.ly/channelbot\n`;
    help += `║ 📸  rebrand.ly/instagrambuvi\n`;
    help += `╚════════════════════╝\n`;
    help += `  ☬ ${tagline} ☬`;

    await conn.sendMessage(from, {
      image:   { url: 'https://i.ibb.co/QFVMnx5p/mbuvi-md.png' },
      caption: help
    }, { quoted: mek });

  } catch (e) {
    console.log(`[Help Error] ${e.message}`);
    await reply(`❌ Help error: ${e.message}`);
  }
});

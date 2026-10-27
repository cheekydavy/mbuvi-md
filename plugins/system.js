const { cmd } = require('../command');

cmd({
  pattern: 'system',
  desc: 'Show system information with navigation buttons',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply, quoted }) => {
  try {
    const uptimeMs = Date.now() - global.startTime;
    const seconds = Math.floor((uptimeMs / 1000) % 60);
    const minutes = Math.floor((uptimeMs / (1000 * 60)) % 60);
    const hours = Math.floor((uptimeMs / (1000 * 60 * 60)) % 24);
    const days = Math.floor(uptimeMs / (1000 * 60 * 60 * 24));
    let uptimeStr = '';
    if (days > 0) uptimeStr += `${days}d `;
    if (hours > 0 || days > 0) uptimeStr += `${hours}h `;
    if (minutes > 0 || hours > 0 || days > 0) uptimeStr += `${minutes}m `;
    uptimeStr += `${seconds}s`;

    const start = Date.now();
    await conn.sendMessage(from, { text: '🔍 Pinging system...' }, { quoted });
    const ping = Date.now() - start;

    const systemInfo = [
      '✨ *MBUVI MD SYSTEM INFO* ✨',
      `⭐ Host: Heroku`,
      `⭐ Uptime: ${uptimeStr}`,
      `⭐ Ping: ${ping}ms`,
      `⭐ Developer: Mbuvi Tech`,
      '',
      'Choose an action:'
    ].join('\n');

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⏰ Check Uptime', id: 'uptime_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⚡️ Ping Again', id: 'ping_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❓ Help', id: 'help_btn' }) }
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      image: { url: 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg' },
      caption: systemInfo,
      footer: '✨ Powered by Mbuvi Tech ☬',
    }, { quoted });

  } catch (e) {
    console.log(`[System Error] ${e.message}`);
    await reply(`❌ System error: ${e.message}`);
  }
});

const { cmd } = require('../command');

cmd({
  pattern: 'ping',
  desc: 'Check the bot\'s ping with hacker flair and interactive options',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply, quoted }) => {
  try {
    const start = Date.now();

    const initMessages = [
      '🔍 Scanning the matrix...',
      '💾 Pinging the void...',
      '🌐 Cracking the signal...',
      '🛠️ Probing the mainframe...'
    ];
    await conn.sendMessage(from, { text: initMessages[Math.floor(Math.random() * initMessages.length)] }, { quoted });

    await new Promise(resolve => setTimeout(resolve, 500));
    const ping = Date.now() - start;

    const responses = [
      `⚡️ Signal's back! *${ping}ms*.\nCPU load: ${Math.floor(Math.random() * 100)}%.`,
      `🖥️ Ping cracked! *${ping}ms*.\nDarknet latency: ${Math.random().toFixed(2)}s.`,
      `💉 Injected and returned in *${ping}ms*.\nFirewall status: Bypassed.`,
      `🌌 Quantum ping complete: *${ping}ms*.\nData routed through ${Math.floor(Math.random() * 10) + 1} nodes.`
    ];
    const emojiSets = ['🚀🔥', '💾🖱️', '🛡️💻', '🌩️⚡️'];

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Ping Again', id: 'ping_btn' }) },
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🖥️ System Info', id: 'system_btn' }) }
    ];

    const emojis = emojiSets[Math.floor(Math.random() * emojiSets.length)];
    const response = responses[Math.floor(Math.random() * responses.length)];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      image: { url: 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg' },
      caption: `${emojis} ${response} ${emojis}\n\nChoose an action:`,
      footer: '✨ Powered by Mbuvi Tech ☬',
    }, { quoted });

  } catch (e) {
    console.log(`[Ping Error] ${e.message}`);
    const errorMessages = [
      `💥 System glitch: ${e.message}. Reboot the server!`,
      `🛑 Error detected: ${e.message}. Try again.`,
      `🔍 Trace failed: ${e.message}. Matrix offline.`
    ];
    await reply(errorMessages[Math.floor(Math.random() * errorMessages.length)]);
  }
});

const { cmd, commands } = require('../command');

cmd({
  pattern: 'testowner',
  desc: 'Test if sender is bot owner with navigation buttons',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, reply, isOwner, senderNumber, botNumber, quoted }) => {
  try {
    console.log(`[TestOwner Debug] Sender: ${senderNumber}, Bot: ${botNumber}, isOwner: ${isOwner}`);
    if (!isOwner) {
      await reply('⚠️ This command is restricted to the bot owner only.');
      return;
    }

    const message = '✅ *Boss Mode Activated!*\nYou are the bot owner.\n\nChoose an action:';
    const buttons = [
      { buttonId: 'testowner_btn', buttonText: { displayText: '🔐 Test Again' }, type: 1 },
      { buttonId: 'system_btn', buttonText: { displayText: '🖥️ System Info' }, type: 1 }
    ];

    const buttonMessage = {
      text: message,
      footer: '✨ Powered by Mbuvi Tech ☬',
      buttons,
      headerType: 1,
      viewOnce: true
    };

    await conn.sendMessage(from, {
      image: { url: 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg' },
      caption: buttonMessage.text,
      footer: buttonMessage.footer,
      buttons: buttonMessage.buttons,
      headerType: buttonMessage.headerType,
      viewOnce: buttonMessage.viewOnce
    }, { quoted });

  } catch (e) {
    console.error(`[TestOwner Error] ${e.message}`);
    await reply(`❌ System error: ${e.message}`);
  }
});
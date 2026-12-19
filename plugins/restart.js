const { cmd } = require('../command');

cmd({
  pattern: 'restart',
  desc: 'Restart command (turned off)',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, reply, isOwner }) => {
  try {
    if (!isOwner) {
      await reply('⚠️ This command is restricted to the bot owner only.');
      return;
    }
    await reply('❌ The restart command is turned off. Restart the bot from your hosting dashboard instead.');
  } catch (e) {
    console.error(`[Restart Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

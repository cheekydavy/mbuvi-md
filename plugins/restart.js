const { cmd } = require('../command');

cmd({
  pattern: 'restart',
  desc: 'Restart command disabled',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, reply, isOwner }) => {
  try {
    if (!isOwner) {
      await reply('⚠️ This command is restricted to the bot owner only.');
      return;
    }
    await reply('❌ Restart command is disabled by owner. Please restart the bot manually via Heroku dashboard for now.');
  } catch (e) {
    console.error(`[Restart Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

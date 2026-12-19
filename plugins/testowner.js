const { cmd } = require('../command');

cmd({
  pattern: 'testowner',
  desc: 'Check whether you are recognised as the bot owner',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { reply, isOwner }) => {
  try {
    if (!isOwner) return await reply('⚠️ This command is restricted to the bot owner only.');
    await reply('✅ *Owner verified.* You have full access to this bot.');
  } catch (e) {
    console.error(`[TestOwner Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

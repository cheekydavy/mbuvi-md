const { cmd } = require('../command');

cmd({
  pattern: 'mbuvi',
  desc: 'Quick check that the bot is running',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { reply }) => {
  await reply('Mbuvimd running!');
});

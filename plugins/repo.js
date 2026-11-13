const { cmd, commands } = require('../command');

cmd({
  pattern: 'repo',
  desc: 'Show the repository info',
  category: 'main',
  filename: __filename
},
async (conn, mek, m, { from, reply }) => {
  try {
    const repoInfo = `
┏━━━━━  *MBUVI MD REPO*  ━━━━━┓
┃  🔥 REPOSITORY INFO 🔥  
┃━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┃
┃ ➡️ Name: MBUVI MD WhatsApp Bot
┃ ➡️ Repo: https://github.com/cheekydavy/mbuvi-md
┃ ➡️ Powered by: Mbuvi Tech
┃━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┃
┗━━━━━ ⚡ MBUVI TECH ⚡ ━━━━━━┛`;

    await conn.sendMessage(from, { image: { url: 'https://i.ibb.co/QFVMnx5p/mbuvi-md.png' }, caption: repoInfo }, { quoted: mek });
  } catch (e) {
    console.error(`[Repo Error] ${e.message}`);
    await reply(`❌ Could not show the repository info: ${e.message}`);
  }
});

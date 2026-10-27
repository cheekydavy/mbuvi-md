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

    await conn.sendMessage(from, { image: { url: 'https://i.ibb.co/rRS0Y9rP/d0fa360c97e1c383.jpg' }, caption: repoInfo }, { quoted: mek });
  } catch (e) {
    console.log(`[Repo Error] Shit broke: ${e.message}`);
    await reply(`❌ Something fucked up: ${e.message}`);
  }
});

const { cmd } = require('../command');
const { getConfig } = require('../lib/database');

cmd({
  pattern: 'checkvars',
  alias: ['vars', 'cv'],
  desc: 'List all config variables. Owner only.',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, quoted, reply, isOwner, botId }) => {
  try {
    if (!isOwner) {
      await reply('⚠️ This command is restricted to the bot owner only.');
      return;
    }
    const cfg = await getConfig(botId || conn.botId);
    const aliveMsg = (cfg.ALIVE_MSG || '').toString();
    const aliveImg = (cfg.ALIVE_IMG || '').toString();
    const text = [
      '*MBUVI MD - VARS*',
      '',
      'PREFIX: ' + cfg.PREFIX,
      'OWNER_NUMBER: ' + (cfg.OWNER_NUMBER || '(not set)'),
      'ALWAYS_ONLINE: ' + cfg.ALWAYS_ONLINE,
      'ALIVE_MSG: ' + (aliveMsg.length > 40 ? aliveMsg.slice(0, 40) + '...' : aliveMsg || '(default)'),
      'ALIVE_IMG: ' + (aliveImg.length > 50 ? aliveImg.slice(0, 50) + '...' : aliveImg || '(default)'),
      '',
      'Use .setvar or tap button to change.'
    ].join('\n');

    const buttons = [
      { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⚙️ Set variable', id: 'setvar_btn' }) }
    ];

    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      text,
      footer: '✨ Powered by Mbuvi Tech',
    }, { quoted });
  } catch (e) {
    console.error(`[Checkvars Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

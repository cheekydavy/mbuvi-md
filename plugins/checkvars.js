const { cmd } = require('../command');
const { getConfig } = require('../lib/database');

const onOff = (v) => (v ? 'ON ✅' : 'OFF ❌');

cmd({
  pattern: 'checkvars',
  alias: ['vars', 'cv'],
  desc: 'Show the current bot settings. Owner only.',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, quoted, reply, isOwner, botId }) => {
  try {
    if (!isOwner) return await reply('⚠️ This command is restricted to the bot owner only.');

    const cfg = await getConfig(botId || conn.botId);
    const alive = cfg.ALIVE_MSG ? (cfg.ALIVE_MSG.length > 30 ? cfg.ALIVE_MSG.slice(0, 30) + '…' : cfg.ALIVE_MSG) : 'default';
    const img = cfg.ALIVE_IMG === 'none' ? 'none (text only)' : (cfg.ALIVE_IMG ? 'custom link' : 'default');

    const text = [
      '🧾 *Mbuvi MD settings*',
      '',
      `▸ Prefix            ${cfg.PREFIX}`,
      `▸ Owner             ${cfg.OWNER_NUMBER ? '+' + cfg.OWNER_NUMBER : 'not set'}`,
      `▸ Mode              ${cfg.MODE === 'private' ? 'private 🔒' : 'public 🌍'}`,
      `▸ Always online     ${onOff(cfg.ALWAYS_ONLINE)}`,
      `▸ Auto view status  ${onOff(cfg.AUTO_VIEW_STATUS)}`,
      `▸ Auto read         ${onOff(cfg.AUTO_READ)}`,
      `▸ Auto typing       ${onOff(cfg.AUTO_TYPING)}`,
      `▸ Anti call         ${onOff(cfg.ANTI_CALL)}`,
      `▸ Anti-delete       ${onOff(cfg.ANTI_DELETE)}`,
      `▸ Alive message     ${alive}`,
      `▸ Alive image       ${img}`,
      '',
      `Change any setting with *${cfg.PREFIX}setvar NAME* and reply when asked`,
    ].join('\n');

    await conn.sendMessage(from, {
      interactiveButtons: [
        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⚙️ Change settings', id: 'setvar_btn' }) },
      ],
      text,
      footer: 'Mbuvi MD',
    }, { quoted });
  } catch (e) {
    console.error(`[Checkvars Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

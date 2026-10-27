const { cmd } = require('../command');
const { getConfig, setVar, KNOWN_KEYS, DEFAULTS } = require('../lib/database');

const VAR_LABELS = {
  PREFIX: 'Prefix',
  OWNER_NUMBER: 'Owner number',
  ALWAYS_ONLINE: 'Always online',
  ALIVE_MSG: 'Alive message',
  ALIVE_IMG: 'Alive image URL'
};

function parseSetVarBody(body) {
  const b = (body || '').trim();
  if (!b.startsWith('setvar_')) return { action: 'list' };
  if (b === 'setvar_btn') return { action: 'list' };
  const remainder = b.replace('setvar_', '');
  if (!remainder) return { action: 'list' };
  const keysByLength = [...KNOWN_KEYS].sort((a, b) => b.length - a.length);
  for (const key of keysByLength) {
    if (remainder === key) return { action: 'values', key };
    if (remainder.startsWith(key + '_')) {
      const value = remainder.slice(key.length + 1);
      return { action: 'set', key, value };
    }
  }
  return { action: 'list' };
}

cmd({
  pattern: 'setvar',
  alias: ['setvars', 'sv'],
  desc: 'Set a config variable. Owner only. Use buttons to pick var and value.',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, quoted, reply, body, isOwner, botId }) => {
  try {
    if (!isOwner) {
      await reply('⚠️ This command is restricted to the bot owner only.');
      return;
    }
    const currentBotId = botId || conn.botId;
    const cfg = await getConfig(currentBotId);
    const { action, key, value } = parseSetVarBody(body);

    if (action === 'set') {
      if (!KNOWN_KEYS.includes(key)) {
        await reply(`❌ Unknown variable: ${key}`);
        return;
      }
      if (key === 'SESSION_ID') {
        await reply('❌ SESSION_ID cannot be set via bot.');
        return;
      }
      const finalValue = (value === 'default' && (key === 'ALIVE_MSG' || key === 'ALIVE_IMG')) ? (DEFAULTS[key] || value) : value;
      await setVar(key, finalValue, currentBotId);
      const display = finalValue.length > 50 ? finalValue.slice(0, 50) + '…' : finalValue;
      await reply(`✅ Set *${key}* to \`${display}\`.`);
      return;
    }

    if (action === 'values') {
      if (!KNOWN_KEYS.includes(key) || key === 'SESSION_ID') {
        await reply(`❌ Unknown variable: ${key}`);
        return;
      }
      let buttons = [];
      if (key === 'PREFIX') {
        buttons = [
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '.', id: 'setvar_PREFIX_.' }) },
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '!', id: 'setvar_PREFIX_!' }) },
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '#', id: 'setvar_PREFIX_#' }) },
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '/', id: 'setvar_PREFIX_/' }) }
        ];
      } else if (key === 'ALWAYS_ONLINE') {
        buttons = [
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'True', id: 'setvar_ALWAYS_ONLINE_true' }) },
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'False', id: 'setvar_ALWAYS_ONLINE_false' }) }
        ];
      } else if (key === 'ALIVE_MSG' || key === 'ALIVE_IMG') {
        buttons = [
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Use default', id: `setvar_${key}_default` }) }
        ];
      } else if (key === 'OWNER_NUMBER') {
        await reply('❌ Set owner number via: .setowner 254746440595');
        return;
      } else {
        await reply(`❌ No options for ${key}.`);
        return;
      }
      const cur = (cfg[key] || '').toString();
      const curDisplay = cur.length > 35 ? cur.slice(0, 35) + '…' : cur;
      await conn.sendMessage(from, {
        interactiveButtons: buttons,
        text: `Choose value for *${VAR_LABELS[key] || key}* (current: \`${curDisplay}\`)`,
        footer: '✨ Mbuvi Tech',
      }, { quoted });
      return;
    }

    const varsForList = KNOWN_KEYS.filter(k => k !== 'SESSION_ID');
    const buttons = varsForList.map(k => ({
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({ display_text: VAR_LABELS[k] || k, id: `setvar_${k}` })
    }));
    await conn.sendMessage(from, {
      interactiveButtons: buttons,
      text: '⚙️ *Set variable*\nPick a variable to change:',
      footer: '✨ Mbuvi Tech',
    }, { quoted });
  } catch (e) {
    console.error(`[Setvar Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

cmd({
  pattern: 'setowner',
  desc: 'Set owner number. Usage: .setowner 254746440595',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, reply, q, isOwner, botId }) => {
  try {
    if (!isOwner) {
      await reply('⚠️ This command is restricted to the bot owner only.');
      return;
    }
    const num = (q || '').trim().replace(/\D/g, '');
    if (!num || num.length < 9) {
      await reply('❌ Usage: .setowner 254746440595 (digits only, with country code)');
      return;
    }
    await setVar('OWNER_NUMBER', num, botId || conn.botId);
    await reply(`✅ Owner number set to ${num}.`);
  } catch (e) {
    console.error(`[Setowner Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

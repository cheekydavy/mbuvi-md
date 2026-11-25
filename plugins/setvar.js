const { cmd } = require('../command');
const { getConfig, setVar } = require('../lib/database');

const pending = new Map();
const PROMPT_TTL_MS = 5 * 60 * 1000;

const boolValue = (raw) => {
  const v = String(raw).trim().toLowerCase();
  if (['on', 'true', 'yes', '1', 'enable', 'enabled'].includes(v)) return 'true';
  if (['off', 'false', 'no', '0', 'disable', 'disabled'].includes(v)) return 'false';
  throw new Error('Choose *on* or *off*.');
};

const toggle = (label, desc) => ({ label, desc, type: 'bool', options: ['on', 'off'], parse: boolValue });

const VARS = {
  PREFIX: {
    label: 'Prefix', desc: 'The character(s) a command starts with', type: 'text',
    options: ['.', '!', '#', '/'], example: '.setvar PREFIX !',
    parse: (raw) => {
      const v = String(raw).trim();
      if (!v || v.length > 3 || /\s/.test(v)) throw new Error('Use 1 to 3 characters with no spaces, such as `.`, `!`, `#`, or `/`.');
      return v;
    },
  },
  MODE: {
    label: 'Mode', desc: 'Public lets everyone use commands; private limits commands to you.', type: 'enum',
    options: ['public', 'private'],
    parse: (raw) => {
      const v = String(raw).trim().toLowerCase();
      if (!['public', 'private'].includes(v)) throw new Error('Choose *public* or *private*.');
      return v;
    },
  },
  ALWAYS_ONLINE: toggle('Always online', 'Keep the account showing as online'),
  AUTO_VIEW_STATUS: toggle('Auto view status', "View your contacts' statuses automatically"),
  AUTO_READ: toggle('Auto read', 'Mark incoming messages as read'),
  AUTO_TYPING: toggle('Auto typing', 'Show typing while a command runs'),
  ANTI_CALL: toggle('Anti call', 'Reject incoming calls automatically'),
  ANTI_DELETE: toggle('Anti-delete', 'Send deleted incoming messages to the owner'),
  ALIVE_MSG: {
    label: 'Alive message', desc: 'The text shown by .alive. Send `default` to restore the built-in message.', type: 'text',
    options: ['default'], example: '.setvar ALIVE_MSG I am online and ready!',
    parse: (raw) => {
      const v = String(raw).trim();
      if (!v) throw new Error('Send the message text, or choose `default`.');
      if (v.length > 600) throw new Error('Keep the message under 600 characters.');
      return v.toLowerCase() === 'default' ? '' : v;
    },
  },
  ALIVE_IMG: {
    label: 'Alive image', desc: 'Send an image URL, `none` for text only, or `default` for the built-in picture.', type: 'text',
    options: ['none', 'default'], example: '.setvar ALIVE_IMG https://example.com/photo.jpg',
    parse: (raw) => {
      const v = String(raw).trim();
      const lower = v.toLowerCase();
      if (lower === 'default') return '';
      if (lower === 'none') return 'none';
      if (!/^https?:\/\/\S+$/i.test(v)) throw new Error('Send an image link beginning with http:// or https://, or choose `none` or `default`.');
      return v;
    },
  },
};

const NAMES = Object.keys(VARS);
const NAMES_BY_LENGTH = [...NAMES].sort((a, b) => b.length - a.length);
const norm = (s) => String(s || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
const stateKey = (from, senderNumber) => `${from}\u0000${senderNumber}`;

function show(key, cfg) {
  const value = cfg[key];
  if (VARS[key].type === 'bool') return value ? 'ON ✅' : 'OFF ❌';
  if (key === 'MODE') return value === 'private' ? 'private 🔒' : 'public 🌍';
  if (key === 'ALIVE_MSG') return value ? `"${value.length > 30 ? value.slice(0, 30) + '…' : value}"` : 'default';
  if (key === 'ALIVE_IMG') return value === 'none' ? 'none (text only)' : (value ? 'custom link' : 'default');
  return `\`${value}\``;
}

function listText(cfg) {
  const lines = ['⚙️ *Bot settings*', ''];
  for (const key of NAMES) lines.push(`▸ *${key}*  ${show(key, cfg)}\n   ${VARS[key].desc}`);
  lines.push('', `Change one: *${cfg.PREFIX}setvar NAME*`, `Owner number: *${cfg.PREFIX}setowner*`);
  lines.push(`Examples: ${cfg.PREFIX}setvar AUTO_READ, ${cfg.PREFIX}setvar ALIVE_MSG`);
  return lines.join('\n');
}

function parseButton(body) {
  const rest = String(body || '').replace(/^setvar_/, '');
  for (const key of NAMES_BY_LENGTH) {
    if (rest === key) return { key };
    if (rest.startsWith(key + '_')) return { key, value: rest.slice(key.length + 1) };
  }
  return {};
}

function buttonsFor(key) {
  // Leave one slot for the cancel button added by promptFor.
  return VARS[key].options.slice(0, 2).map((opt) => ({
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({ display_text: opt, id: `setvar_${key}_${opt}` }),
  }));
}

async function saveSetting(conn, { from, reply, botId }, key, value) {
  if (key === 'OWNER_NUMBER') {
    const num = String(value || '').replace(/\D/g, '');
    if (num.length < 9 || num.length > 15) throw new Error('Send a phone number with country code, using 9 to 15 digits.');
    await setVar('OWNER_NUMBER', num, botId || conn.botId);
    await reply(`✅ Owner number set to +${num}. This change will remain after a restart.`);
    return;
  }

  const stored = VARS[key].parse(value);
  await setVar(key, stored, botId || conn.botId);
  if (key === 'ANTI_DELETE' && stored === 'false') global.clearAntiDeleteCache?.();
  const fresh = await getConfig(botId || conn.botId);
  let note = '';
  if (key === 'PREFIX') note = `\n\nCommands now start with *${stored}* (for example ${stored}menu).`;
  if (key === 'MODE' && stored === 'private') note = '\n\nOnly you can use the bot now.';
  await reply(`✅ *${VARS[key].label}* is now ${show(key, fresh)}${note}`);
}

async function promptFor(conn, { from, quoted, senderNumber }, key, currentValue) {
  pending.set(stateKey(from, senderNumber), { key, expiresAt: Date.now() + PROMPT_TTL_MS });
  const title = key === 'OWNER_NUMBER' ? 'Owner number' : VARS[key].label;
  const desc = key === 'OWNER_NUMBER'
    ? 'Send the new number with its country code.'
    : VARS[key].desc;
  const options = key === 'OWNER_NUMBER' ? [] : buttonsFor(key);
  options.push({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Cancel', id: 'setvar_cancel' }) });
  await conn.sendMessage(from, {
    interactiveButtons: options,
    text: `*${title}*${currentValue ? ` (now: ${currentValue})` : ''}\n${desc}\n\nReply here with your value. This prompt expires in 5 minutes.`,
    footer: 'Mbuvi MD',
  }, { quoted });
}

cmd({
  pattern: 'setvar', alias: ['setvars', 'sv'],
  desc: 'Change a bot setting. Owner only.', category: 'owner', filename: __filename,
}, async (conn, mek, m, { from, quoted, reply, body, q, isOwner, senderNumber, botId }) => {
  try {
    if (!isOwner) return await reply('⚠️ This command is restricted to the bot owner only.');
    const cfg = await getConfig(botId || conn.botId);
    const text = String(q || '').trim();

    if (text.toLowerCase() === 'cancel' || body === 'setvar_cancel') {
      pending.delete(stateKey(from, senderNumber));
      return await reply('Settings prompt cancelled.');
    }

    let key; let value;
    if (String(body || '').startsWith('setvar_')) {
      ({ key, value } = parseButton(body));
      if (body === 'setvar_btn') key = undefined;
    } else if (text) {
      const [first, ...rest] = text.split(/\s+/);
      key = norm(first);
      if (!VARS[key]) return await reply(`❌ Unknown setting *${first}*.\n\n${listText(cfg)}`);
      value = rest.join(' ') || undefined;
    }

    if (!key) {
      return await conn.sendMessage(from, {
        interactiveButtons: [
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Mode', id: 'setvar_MODE' }) },
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Anti-delete', id: 'setvar_ANTI_DELETE' }) },
          { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Alive image', id: 'setvar_ALIVE_IMG' }) },
        ],
        text: listText(cfg), footer: 'Mbuvi MD',
      }, { quoted });
    }

    if (!VARS[key]) return await reply('❌ I could not identify that setting. Send `.setvar` to see the list.');
    if (value === undefined) {
      const current = show(key, cfg);
      return await promptFor(conn, { from, quoted, senderNumber }, key, current);
    }

    pending.delete(stateKey(from, senderNumber));
    try {
      await saveSetting(conn, { from, reply, botId }, key, value);
    } catch (e) {
      await reply(`❌ ${e.message}`);
      if (VARS[key].type === 'text') await promptFor(conn, { from, quoted, senderNumber }, key);
    }
  } catch (e) {
    console.error(`[Setvar Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

cmd({
  pattern: 'setowner', desc: 'Change the owner number. Owner only.', category: 'owner', filename: __filename,
}, async (conn, mek, m, { from, quoted, reply, body, q, isOwner, senderNumber, botId }) => {
  try {
    if (!isOwner) return await reply('⚠️ This command is restricted to the bot owner only.');
    const value = body === 'setowner_btn' ? '' : String(q || '').trim();
    if (!value) return await promptFor(conn, { from, quoted, senderNumber }, 'OWNER_NUMBER');
    pending.delete(stateKey(from, senderNumber));
    await saveSetting(conn, { from, reply, botId }, 'OWNER_NUMBER', value);
  } catch (e) {
    console.error(`[Setowner Error] ${e.message}`);
    await reply(`❌ ${e.message}`);
  }
});

function hasPendingForChat(from) {
  const prefix = `${from}\u0000`;
  return [...pending.keys()].some((key) => key.startsWith(prefix));
}

async function handlePendingReply(conn, { from, senderNumber, reply, body, botId }) {
  const id = stateKey(from, senderNumber);
  const entry = pending.get(id);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    pending.delete(id);
    await reply('⌛ That settings prompt expired. Send `.setvar` or `.setowner` to start again.');
    return true;
  }
  const value = String(body || '').trim();
  if (!value) return false;
  if (value.toLowerCase() === 'cancel') {
    pending.delete(id);
    await reply('Settings prompt cancelled.');
    return true;
  }
  try {
    await saveSetting(conn, { from, reply, botId }, entry.key, value);
    pending.delete(id);
  } catch (e) {
    await reply(`❌ ${e.message}\nPlease reply with a valid value, or send *cancel*.`);
  }
  return true;
}

module.exports = { hasPendingForChat, handlePendingReply };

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

const toggle = (label, desc, group = 'Automation') => ({
  label, desc, group, type: 'bool', options: ['on', 'off'], parse: boolValue,
});

const VARS = {
  PREFIX: {
    label: 'Prefix', desc: 'Character(s) at the start of a command', group: 'General', type: 'text',
    options: ['.', '!', '#', '/'],
    parse: (raw) => {
      const v = String(raw).trim();
      if (!v || v.length > 3 || /\s/.test(v)) throw new Error('Use 1 to 3 characters with no spaces.');
      return v;
    },
  },
  MODE: {
    label: 'Bot mode', desc: 'Choose who can use commands', group: 'General', type: 'enum',
    options: ['public', 'private'],
    parse: (raw) => {
      const v = String(raw).trim().toLowerCase();
      if (!['public', 'private'].includes(v)) throw new Error('Choose *public* or *private*.');
      return v;
    },
  },
  ALWAYS_ONLINE: toggle('Always online', 'Keep the account showing as online'),
  AUTO_VIEW_STATUS: toggle('Auto view status', 'View contacts’ statuses automatically'),
  AUTO_READ: toggle('Auto read', 'Mark incoming messages as read'),
  AUTO_TYPING: toggle('Auto typing', 'Show typing while a command runs'),
  ANTI_CALL: toggle('Anti call', 'Reject incoming calls automatically'),
  ANTI_DELETE: toggle('Anti-delete', 'Send deleted messages to the owner'),
  ALIVE_MSG: {
    label: 'Alive message', desc: 'Text shown by .alive', group: 'Alive message', type: 'text',
    options: ['default'],
    parse: (raw) => {
      const v = String(raw).trim();
      if (!v) throw new Error('Send the message text, or choose `default`.');
      if (v.length > 600) throw new Error('Keep the message under 600 characters.');
      return v.toLowerCase() === 'default' ? '' : v;
    },
  },
  ALIVE_IMG: {
    label: 'Alive picture', desc: 'Picture shown by .alive', group: 'Alive message', type: 'text',
    options: ['none', 'default'],
    parse: (raw) => {
      const v = String(raw).trim();
      const lower = v.toLowerCase();
      if (lower === 'default') return '';
      if (lower === 'none') return 'none';
      if (!/^https?:\/\/\S+$/i.test(v)) throw new Error('Send an image URL beginning with http:// or https://, or choose `none` or `default`.');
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
  if (VARS[key].type === 'bool') return value ? 'On' : 'Off';
  if (key === 'MODE') return value === 'private' ? 'Private' : 'Public';
  if (key === 'ALIVE_MSG') return value ? (value.length > 24 ? value.slice(0, 24) + '…' : value) : 'Default';
  if (key === 'ALIVE_IMG') return value === 'none' ? 'Text only' : (value ? 'Custom picture' : 'Default picture');
  return String(value);
}

function parseButton(body) {
  const rest = String(body || '').replace(/^setvar_/, '');
  if (rest.startsWith('custom_')) return { custom: rest.slice('custom_'.length) };
  if (rest === 'cancel') return { cancel: true };
  for (const key of NAMES_BY_LENGTH) {
    if (rest === key) return { key };
    if (rest.startsWith(key + '_')) return { key, value: rest.slice(key.length + 1) };
  }
  return {};
}

function rowsForSettings(cfg) {
  const sections = new Map();
  for (const key of NAMES) {
    const spec = VARS[key];
    if (!sections.has(spec.group)) sections.set(spec.group, []);
    sections.get(spec.group).push({
      title: spec.label,
      description: `Current: ${show(key, cfg)}`,
      id: `setvar_${key}`,
    });
  }
  return [...sections].map(([title, rows]) => ({ title, rows }));
}

function rowsForChoices(key) {
  const spec = VARS[key];
  const choices = spec.options.map((value) => ({
    title: value === 'default' ? 'Use default' : value.charAt(0).toUpperCase() + value.slice(1),
    description: '',
    id: `setvar_${key}_${value}`,
  }));
  if (spec.type === 'text') {
    choices.push({
      title: key === 'ALIVE_IMG' ? 'Enter image URL' : key === 'PREFIX' ? 'Enter another prefix' : 'Enter message text',
      description: 'Reply with your value',
      id: `setvar_custom_${key}`,
    });
  }
  choices.push({ title: 'Cancel', description: '', id: 'setvar_cancel' });
  return [{ title: spec.label, rows: choices }];
}

async function sendList(conn, { from, quoted, text, title, sections }) {
  return conn.sendMessage(from, {
    text,
    footer: 'Mbuvi MD',
    interactiveButtons: [{
      name: 'single_select',
      buttonParamsJson: JSON.stringify({ title, sections }),
    }],
  }, { quoted });
}

async function showSettings(conn, from, quoted, cfg) {
  return sendList(conn, {
    from, quoted,
    text: '⚙️ *Bot settings*\nChoose one setting from the list. Use `.checkvars` to view all current values.',
    title: 'Choose a setting',
    sections: rowsForSettings(cfg),
  });
}

async function promptFor(conn, { from, quoted, senderNumber }, key, cfg) {
  const spec = VARS[key];
  if (spec.options.length) {
    return sendList(conn, {
      from, quoted,
      text: `*${spec.label}* · Current: ${show(key, cfg)}\n${spec.desc}`,
      title: 'Choose an option',
      sections: rowsForChoices(key),
    });
  }

  pending.set(stateKey(from, senderNumber), { key, expiresAt: Date.now() + PROMPT_TTL_MS });
  return conn.sendMessage(from, {
    text: `✏️ *${spec.label}* · Current: ${show(key, cfg)}\n${spec.desc}\n\nReply with your value. This prompt expires in 5 minutes.`,
    interactiveButtons: [{
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({ display_text: 'Cancel', id: 'setvar_cancel' }),
    }],
    footer: 'Mbuvi MD',
  }, { quoted });
}

async function saveSetting(conn, { reply, botId }, key, value) {
  if (key === 'OWNER_NUMBER') {
    const num = String(value || '').replace(/\D/g, '');
    if (num.length < 9 || num.length > 15) throw new Error('Send the phone number with country code, using 9 to 15 digits.');
    await setVar('OWNER_NUMBER', num, botId || conn.botId);
    await reply(`✅ Owner number set to +${num}. It will remain set after a restart.`);
    return;
  }

  const stored = VARS[key].parse(value);
  await setVar(key, stored, botId || conn.botId);
  if (key === 'ANTI_DELETE' && stored === 'false') global.clearAntiDeleteCache?.();
  const fresh = await getConfig(botId || conn.botId);
  let note = '';
  if (key === 'PREFIX') note = `\nCommands now start with *${stored}*.`;
  if (key === 'MODE' && stored === 'private') note = '\nOnly you can use the bot now.';
  await reply(`✅ *${VARS[key].label}* is now *${show(key, fresh)}*.${note}`);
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

    let selection = {};
    if (String(body || '').startsWith('setvar_')) selection = parseButton(body);
    else if (text) {
      const [first, ...rest] = text.split(/\s+/);
      const key = norm(first);
      if (!VARS[key]) return await reply('❌ Unknown setting. Send `.setvar` and choose from the list.');
      selection = { key, value: rest.join(' ') || undefined };
    }

    if (selection.cancel) {
      pending.delete(stateKey(from, senderNumber));
      return await reply('Settings prompt cancelled.');
    }
    if (selection.custom) return await promptFor(conn, { from, quoted, senderNumber }, selection.custom, cfg);
    if (!selection.key) return await showSettings(conn, from, quoted, cfg);
    if (!VARS[selection.key]) return await reply('❌ I could not identify that setting. Send `.setvar` to reopen the list.');
    if (selection.value === undefined) return await promptFor(conn, { from, quoted, senderNumber }, selection.key, cfg);

    pending.delete(stateKey(from, senderNumber));
    try {
      await saveSetting(conn, { reply, botId }, selection.key, selection.value);
    } catch (e) {
      await reply(`❌ ${e.message}`);
      if (VARS[selection.key].type === 'text' && !VARS[selection.key].options.length) {
        await promptFor(conn, { from, quoted, senderNumber }, selection.key, cfg);
      }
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
    if (!value) {
      pending.set(stateKey(from, senderNumber), { key: 'OWNER_NUMBER', expiresAt: Date.now() + PROMPT_TTL_MS });
      return await conn.sendMessage(from, {
        text: '📱 *Change owner number*\nReply with the new number including its country code. This prompt expires in 5 minutes.',
        interactiveButtons: [{ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Cancel', id: 'setvar_cancel' }) }],
        footer: 'Mbuvi MD',
      }, { quoted });
    }
    pending.delete(stateKey(from, senderNumber));
    await saveSetting(conn, { reply, botId }, 'OWNER_NUMBER', value);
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
    await saveSetting(conn, { reply, botId }, entry.key, value);
    pending.delete(id);
  } catch (e) {
    await reply(`❌ ${e.message}\nPlease reply with a valid value, or send *cancel*.`);
  }
  return true;
}

module.exports = { hasPendingForChat, handlePendingReply };

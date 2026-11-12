const { cmd } = require('../command');
const { getConfig, setVar } = require('../lib/database');

/**
 * Owner settings. Every variable here has a real effect on the bot (see index.js):
 *   PREFIX            commands start with it (menus and help show it too)
 *   MODE              public: anyone can use commands, private: only the owner
 *   ALWAYS_ONLINE     keep the account showing as online
 *   AUTO_VIEW_STATUS  view contacts' statuses automatically
 *   AUTO_READ         mark incoming messages as read
 *   AUTO_TYPING       show "typing..." while a command runs
 *   ANTI_CALL         reject incoming calls
 *   ALIVE_MSG/IMG     what .alive shows
 */

const boolValue = (raw) => {
  const v = String(raw).trim().toLowerCase();
  if (['on', 'true', 'yes', '1', 'enable', 'enabled'].includes(v)) return 'true';
  if (['off', 'false', 'no', '0', 'disable', 'disabled'].includes(v)) return 'false';
  throw new Error('Use *on* or *off*.');
};

const toggle = (label, desc) => ({
  label, desc, type: 'bool', options: ['on', 'off'], parse: boolValue,
});

const VARS = {
  PREFIX: {
    label: 'Prefix',
    desc: 'The character(s) a command starts with',
    type: 'text',
    options: ['.', '!', '#', '/'],
    example: '.setvar PREFIX !',
    parse: (raw) => {
      const v = String(raw).trim();
      if (!v || v.length > 3 || /\s/.test(v)) throw new Error('Use 1 to 3 characters with no spaces, e.g. `.` `!` `#` `/`.');
      return v;
    },
  },
  MODE: {
    label: 'Mode',
    desc: 'public = everyone can use the bot, private = only you',
    type: 'enum',
    options: ['public', 'private'],
    parse: (raw) => {
      const v = String(raw).trim().toLowerCase();
      if (v !== 'public' && v !== 'private') throw new Error('Use *public* or *private*.');
      return v;
    },
  },
  ALWAYS_ONLINE: toggle('Always online', 'Keep the account showing as online'),
  AUTO_VIEW_STATUS: toggle('Auto view status', "View your contacts' statuses automatically"),
  AUTO_READ: toggle('Auto read', 'Mark incoming messages as read'),
  AUTO_TYPING: toggle('Auto typing', 'Show "typing..." while a command runs'),
  ANTI_CALL: toggle('Anti call', 'Reject incoming calls automatically'),
  ALIVE_MSG: {
    label: 'Alive message',
    desc: 'The text .alive shows. Use `default` to go back to the built-in one',
    type: 'text',
    options: ['default'],
    example: '.setvar ALIVE_MSG I am online and ready!',
    parse: (raw) => {
      const v = String(raw).trim();
      if (!v) throw new Error('Type the message after the name.');
      if (v.length > 600) throw new Error('Keep it under 600 characters.');
      return v.toLowerCase() === 'default' ? '' : v;
    },
  },
  ALIVE_IMG: {
    label: 'Alive image',
    desc: 'Image for .alive: a link, `none` for text only, or `default`',
    type: 'text',
    options: ['none', 'default'],
    example: '.setvar ALIVE_IMG https://example.com/photo.jpg',
    parse: (raw) => {
      const v = String(raw).trim();
      const lower = v.toLowerCase();
      if (lower === 'default') return '';
      if (lower === 'none') return 'none';
      if (!/^https?:\/\/\S+$/i.test(v)) throw new Error('Send a link starting with http:// or https://, or `none`, or `default`.');
      return v;
    },
  },
};

const NAMES = Object.keys(VARS);
const NAMES_BY_LENGTH = [...NAMES].sort((a, b) => b.length - a.length);

const norm = (s) => String(s || '').trim().toUpperCase().replace(/[\s-]+/g, '_');

function show(key, cfg) {
  const v = cfg[key];
  const spec = VARS[key];
  if (spec.type === 'bool') return v ? 'ON ✅' : 'OFF ❌';
  if (key === 'MODE') return v === 'private' ? 'private 🔒' : 'public 🌍';
  if (key === 'ALIVE_MSG') return v ? `"${v.length > 30 ? v.slice(0, 30) + '…' : v}"` : 'default';
  if (key === 'ALIVE_IMG') return v === 'none' ? 'none (text only)' : (v ? 'custom link' : 'default');
  return `\`${v}\``;
}

function listText(cfg) {
  const lines = ['⚙️ *Bot settings*', ''];
  for (const key of NAMES) {
    lines.push(`▸ *${key}*  ${show(key, cfg)}`);
    lines.push(`   ${VARS[key].desc}`);
  }
  lines.push('');
  lines.push(`Change one:  *${cfg.PREFIX}setvar NAME value*`);
  lines.push(`Example:  ${cfg.PREFIX}setvar AUTO_READ on`);
  lines.push(`Pick from buttons:  ${cfg.PREFIX}setvar NAME`);
  lines.push(`Owner number:  ${cfg.PREFIX}setowner 2547XXXXXXXX`);
  return lines.join('\n');
}

// "setvar_AUTO_READ_on" -> { key: 'AUTO_READ', value: 'on' }
function parseButton(body) {
  const rest = String(body || '').replace(/^setvar_/, '');
  for (const key of NAMES_BY_LENGTH) {
    if (rest === key) return { key };
    if (rest.startsWith(key + '_')) return { key, value: rest.slice(key.length + 1) };
  }
  return {};
}

cmd({
  pattern: 'setvar',
  alias: ['setvars', 'sv'],
  desc: 'Change a bot setting. Owner only. Usage: .setvar NAME value',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, quoted, reply, body, q, isOwner, botId }) => {
  try {
    if (!isOwner) return await reply('⚠️ This command is restricted to the bot owner only.');

    const id = botId || conn.botId;
    const cfg = await getConfig(id);

    // 1. work out which variable (and value) was asked for, from a button tap or from typed text
    let key; let value;
    if (String(body || '').startsWith('setvar_')) {
      ({ key, value } = parseButton(body));
      if (body === 'setvar_btn') key = undefined;
    } else {
      const typed = String(q || '').trim();
      if (typed) {
        const [first, ...rest] = typed.split(/\s+/);
        const candidate = norm(first);
        if (!VARS[candidate]) return await reply(`❌ Unknown setting *${first}*.\n\n${listText(cfg)}`);
        key = candidate;
        value = rest.join(' ');
        if (!value) value = undefined;
      }
    }

    // 2. nothing chosen: show everything
    if (!key) return await reply(listText(cfg));

    const spec = VARS[key];

    // 3. a variable without a value: offer the choices
    if (value === undefined) {
      const current = show(key, cfg);
      if (spec.type === 'text' && !spec.options.length) {
        return await reply(`*${spec.label}* is ${current}\n\n${spec.desc}\n${spec.example ? 'Example: ' + spec.example : ''}`);
      }
      const buttons = spec.options.map((opt) => ({
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify({ display_text: opt, id: `setvar_${key}_${opt}` }),
      }));
      const hint = spec.example ? `\n\nOr type your own: ${spec.example}` : '';
      return await conn.sendMessage(from, {
        interactiveButtons: buttons,
        text: `*${spec.label}*  (now: ${current})\n${spec.desc}${hint}`,
        footer: 'Mbuvi MD',
      }, { quoted });
    }

    // 4. validate and save
    let stored;
    try {
      stored = spec.parse(value);
    } catch (e) {
      return await reply(`❌ ${e.message}`);
    }
    await setVar(key, stored, id);
    const fresh = await getConfig(id);
    let note = '';
    if (key === 'PREFIX') note = `\n\nCommands now start with *${stored}* (for example ${stored}menu).`;
    if (key === 'MODE' && stored === 'private') note = '\n\nOnly you can use the bot now.';
    await reply(`✅ *${spec.label}* is now ${show(key, fresh)}${note}`);
  } catch (e) {
    console.error(`[Setvar Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

cmd({
  pattern: 'setowner',
  desc: 'Set the owner number. Usage: .setowner 254712345678',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { reply, q, isOwner, botId }) => {
  try {
    if (!isOwner) return await reply('⚠️ This command is restricted to the bot owner only.');
    const num = (q || '').trim().replace(/\D/g, '');
    if (!num || num.length < 9) {
      return await reply('❌ Usage: .setowner 254712345678 (digits only, with country code)');
    }
    await setVar('OWNER_NUMBER', num, botId || conn.botId);
    await reply(`✅ Owner number set to ${num}.\n\nNote: if your host sets an OWNER_NUMBER variable, it is applied again on the next restart.`);
  } catch (e) {
    console.error(`[Setowner Error] ${e.message}`);
    await reply(`❌ Error: ${e.message}`);
  }
});

const { cmd } = require('../command');

function bareNum(jid = '') {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

async function resolveParticipantNum(p, conn) {
  const rawId = p.id || p.jid || '';
  if (rawId.endsWith('@lid')) {
    const resolved = await global.resolveLid(rawId, conn, conn._sessionPath || '');
    if (resolved && !resolved.endsWith('@lid')) return bareNum(resolved);
  }
  return bareNum(rawId);
}

cmd({
  pattern: 'delete',
  alias: ['del', 'unsend'],
  desc: 'Delete the replied-to message for everyone',
  category: 'utility',
  filename: __filename
},
async (conn, mek, m, { from, senderNumber, botNumber, isOwner, reply }) => {
  try {
    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    if (!ctx?.stanzaId) {
      return await reply('📌  *Reply* to the message you want to delete.');
    }

    const targetMsgId   = ctx.stanzaId;
    const targetSender  = ctx.participant || ctx.remoteJid || from;
    const targetBareNum = bareNum(targetSender);
    const botBareNum    = bareNum(botNumber || conn.user?.id || '');
    const isFromBot     = targetBareNum === botBareNum;

    if (!isOwner && !isFromBot) {
      return await reply(
        '⚠️  You can only delete *bot messages*.\n' +
        'The bot owner can delete any message.'
      );
    }

    const deleteKey = {
      remoteJid: from,
      id: targetMsgId,
      fromMe: isFromBot,
    };

    if (from.endsWith('@g.us') && !isFromBot) {
      deleteKey.participant = targetSender;
    }

    await conn.sendMessage(from, { delete: deleteKey });
  } catch (e) {
    console.error(`[Delete Error] ${e.message}`);
    await reply(`❌  Delete failed: ${e.message}`);
  }
});

cmd({
  pattern: 'vcard',
  alias: ['vcf', 'contacts', 'exportcontacts'],
  desc: 'Export group members as a VCF contacts file (group), or send a single contact card (DM)',
  category: 'utility',
  filename: __filename
},
async (conn, mek, m, { from, args, reply }) => {
  try {
    const isGroup = from.endsWith('@g.us');

    if (isGroup) {
      const meta = await conn.groupMetadata(from);
      const members = meta.participants;
      const groupName = meta.subject || 'Group';

      let vcf = '';
      for (const p of members) {
        const num = await resolveParticipantNum(p, conn);
        if (!num) continue;
        const name = p.name || p.pushName || `+${num}`;
        vcf +=
          `BEGIN:VCARD\n` +
          `VERSION:3.0\n` +
          `FN:${name}\n` +
          `TEL;type=CELL;type=VOICE;waid=${num}:+${num}\n` +
          `END:VCARD\n`;
      }

      const vcfBuffer = Buffer.from(vcf, 'utf-8');
      const fileName  = `${groupName.replace(/[^a-zA-Z0-9_]/g, '_')}_contacts.vcf`;

      await conn.sendMessage(from, {
        document: vcfBuffer,
        mimetype: 'text/vcard',
        fileName,
        caption:
          `📇  *${groupName}*\n` +
          `${members.length} contacts exported\n\n` +
          `Import this file into your phone's contacts app.\n\n` +
          `━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`
      }, { quoted: mek });

    } else {
      if (!args[0]) {
        return await reply(
          '📌  *Group:* just `.vcard` in any group to export all members.\n\n' +
          '*DM:* `.vcard <number> [name]`\n' +
          'Example: `.vcard 2547001234567 John Doe`'
        );
      }

      const num  = args[0].replace(/\D/g, '');
      const name = args.slice(1).join(' ') || `+${num}`;

      const vcard =
        `BEGIN:VCARD\n` +
        `VERSION:3.0\n` +
        `FN:${name}\n` +
        `TEL;type=CELL;type=VOICE;waid=${num}:+${num}\n` +
        `END:VCARD`;

      await conn.sendMessage(from, {
        contacts: { displayName: name, contacts: [{ vcard }] }
      }, { quoted: mek });

      await reply(`✅  Contact card for *${name}* sent!\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
    }
  } catch (e) {
    console.error(`[VCard Error] ${e.message}`);
    await reply(`❌  VCard failed: ${e.message}`);
  }
});

cmd({
  pattern: 'location',
  alias: ['loc', 'pin'],
  desc: 'Send a location pin',
  category: 'utility',
  filename: __filename
},
async (conn, mek, m, { from, args, reply }) => {
  try {
    if (!args[0] || !args[1]) {
      return await reply(
        '📌  Usage: `.location <latitude> <longitude> [place name]`\n\n' +
        'Example: `.location -1.2921 36.8219 Nairobi CBD`\n\n' +
        '💡 Get coordinates from Google Maps → Share → Copy coordinates.'
      );
    }

    const lat  = parseFloat(args[0]);
    const lng  = parseFloat(args[1]);
    const name = args.slice(2).join(' ') || 'Pinned Location';

    if (isNaN(lat) || isNaN(lng)) {
      return await reply('⚠️  Invalid coordinates. Use decimal format e.g. `-1.2921 36.8219`');
    }

    await conn.sendMessage(from, {
      location: { degreesLatitude: lat, degreesLongitude: lng, name }
    }, { quoted: mek });

    await reply(`📍  *${name}* pinned!\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Location Error] ${e.message}`);
    await reply(`❌  Location failed: ${e.message}`);
  }
});

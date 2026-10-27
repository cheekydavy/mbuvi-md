const { cmd } = require('../command');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

function bareNum(jid = '') {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

function extractTarget(mek, args) {
  const ctx =
    mek?.message?.extendedTextMessage?.contextInfo ||
    mek?.message?.imageMessage?.contextInfo ||
    mek?.message?.videoMessage?.contextInfo ||
    mek?.message?.audioMessage?.contextInfo ||
    null;

  if (ctx?.participant) return ctx.participant;
  if (ctx?.remoteJid && !ctx.remoteJid.endsWith('@g.us')) return ctx.remoteJid;

  if (args && args[0]) {
    const num = args[0].replace(/\D/g, '');
    if (num.length >= 7) return `${num}@s.whatsapp.net`;
  }

  return null;
}

async function ensureGroup(from, reply) {
  if (!from.endsWith('@g.us')) {
    await reply('⚠️  This command only works inside a *group*.');
    return false;
  }
  return true;
}

async function ensureAdmin(conn, from, senderJid, reply, isOwner = false) {
  if (isOwner) return true;

  const meta = await conn.groupMetadata(from);
  const sessionPath = conn._sessionPath || '';

  const adminNums = new Set();
  for (const p of meta.participants.filter(p => p.admin)) {
    let resolved = p.id;
    if (p.id.endsWith('@lid')) {
      resolved = await global.resolveLid(p.id, conn, sessionPath);
    }
    adminNums.add(bareNum(resolved));
  }

  let resolvedSender = senderJid;
  if (senderJid.endsWith('@lid')) {
    resolvedSender = await global.resolveLid(senderJid, conn, sessionPath);
  }

  const senderBare = bareNum(resolvedSender);
  const botBare    = bareNum(conn.user?.id || '');

  if (!adminNums.has(senderBare) && senderBare !== botBare) {
    await reply('🔒  Only *group admins* can use this command.');
    return false;
  }
  return true;
}

async function resolveTarget(rawTarget, conn) {
  if (!rawTarget) return null;
  if (rawTarget.endsWith('@lid')) {
    const resolved = await global.resolveLid(rawTarget, conn, conn._sessionPath || '');
    return `${bareNum(resolved)}@s.whatsapp.net`;
  }
  return `${bareNum(rawTarget)}@s.whatsapp.net`;
}

function isBotSelf(target, botJid) {
  return bareNum(target) === bareNum(botJid);
}

cmd({
  pattern: 'kick',
  alias: ['remove'],
  desc: 'Remove a member from the group (reply to their message)',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, args, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;

    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;

    const rawTarget = extractTarget(mek, args);
    if (!rawTarget) {
      return await reply('📌  *Reply to* the member\'s message you want to kick.\n\nOr: `.kick 2547XXXXXXXX`');
    }

    if (isBotSelf(rawTarget, conn.user?.id)) {
      return await reply('⚠️  I cannot kick myself.');
    }

    const targetJid = await resolveTarget(rawTarget, conn);
    const targetNum = bareNum(targetJid);

    await conn.groupParticipantsUpdate(from, [targetJid], 'remove');
    await reply(`✅  *@${targetNum}* has been removed.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Kick Error] ${e.message}`);
    await reply(`❌  Kick failed: ${e.message}`);
  }
});

cmd({
  pattern: 'add',
  desc: 'Add a member to the group',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, args, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;

    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;

    if (!args[0]) return await reply('📌  Usage: `.add 2547XXXXXXXX`');

    const num = args[0].replace(/\D/g, '');
    if (!num) return await reply('⚠️  Invalid number format.');
    const jid = `${num}@s.whatsapp.net`;

    const result = await conn.groupParticipantsUpdate(from, [jid], 'add');
    const status = String(result?.[0]?.status || '');

    if (status === '200') {
      await reply(`✅  *${num}* added!\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
    } else if (status === '403') {
      await reply(`⛔  *${num}* has privacy settings preventing being added.\nShare the invite link instead.`);
    } else if (status === '408') {
      await reply(`⚠️  *${num}* was not found on WhatsApp.`);
    } else {
      await reply(`⚠️  Add returned status *${status}* for *${num}*.`);
    }
  } catch (e) {
    console.error(`[Add Error] ${e.message}`);
    await reply(`❌  Add failed: ${e.message}`);
  }
});

cmd({
  pattern: 'promote',
  desc: 'Promote a member to group admin (reply to their message)',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, args, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;

    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;

    const rawTarget = extractTarget(mek, args);
    if (!rawTarget) return await reply('📌  Reply to the member\'s message or provide their number.\n\nExample: `.promote 2547XXXXXXXX`');

    const targetJid = await resolveTarget(rawTarget, conn);
    await conn.groupParticipantsUpdate(from, [targetJid], 'promote');
    await reply(`⭐  *@${bareNum(targetJid)}* is now a *group admin*.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Promote Error] ${e.message}`);
    await reply(`❌  Promote failed: ${e.message}`);
  }
});

cmd({
  pattern: 'demote',
  desc: 'Remove admin status from a member (reply to their message)',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, args, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;

    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;

    const rawTarget = extractTarget(mek, args);
    if (!rawTarget) return await reply('📌  Reply to the member\'s message or provide their number.\n\nExample: `.demote 2547XXXXXXXX`');

    const targetJid = await resolveTarget(rawTarget, conn);
    await conn.groupParticipantsUpdate(from, [targetJid], 'demote');
    await reply(`🔽  *@${bareNum(targetJid)}* has been *demoted* from admin.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Demote Error] ${e.message}`);
    await reply(`❌  Demote failed: ${e.message}`);
  }
});

cmd({
  pattern: 'groupname',
  alias: ['setgname', 'gname'],
  desc: 'Change the group name/subject',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, q, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;
    if (!q) return await reply('📌  Usage: `.groupname New Group Name`');
    await conn.groupUpdateSubject(from, q.trim());
    await reply(`✅  Group name updated to *"${q.trim()}"*\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[GroupName Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'groupdesc',
  alias: ['setgdesc', 'gdesc'],
  desc: 'Change the group description',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, q, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;
    if (!q) return await reply('📌  Usage: `.groupdesc Your new description here`');
    await conn.groupUpdateDescription(from, q.trim());
    await reply(`✅  Group description updated!\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[GroupDesc Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'groupicon',
  alias: ['setgicon', 'gicon'],
  desc: 'Set the group profile picture (reply to an image)',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;

    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    const imageMsg = mek.message?.imageMessage || ctx?.quotedMessage?.imageMessage || null;
    if (!imageMsg) return await reply('📌  Reply to an *image* to set it as the group icon.');

    const stream = await downloadContentFromMessage(imageMsg, 'image');
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

    await conn.updateProfilePicture(from, buffer);
    await reply(`✅  Group icon updated!\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[GroupIcon Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'mute',
  alias: ['closegroup', 'lockgroup'],
  desc: 'Close the group — only admins can send messages',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;
    await conn.groupSettingUpdate(from, 'announcement');
    await reply(`🔇  Group *muted*.\nOnly admins can send messages.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Mute Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'unmute',
  alias: ['opengroup', 'unlockgroup'],
  desc: 'Open the group — all members can send messages',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;
    await conn.groupSettingUpdate(from, 'not_announcement');
    await reply(`🔊  Group *opened*.\nAll members can send messages.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Unmute Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'invitelink',
  alias: ['link', 'grouplink'],
  desc: 'Get the group invite link',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;
    const code = await conn.groupInviteCode(from);
    await conn.sendMessage(from, {
      text: `🔗  *Group Invite Link*\n\nhttps://chat.whatsapp.com/${code}\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`,
    }, { quoted: mek });
  } catch (e) {
    console.error(`[InviteLink Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'revoke',
  alias: ['resetlink', 'revokelink'],
  desc: 'Revoke the current invite link and generate a new one',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;
    await conn.groupRevokeInvite(from);
    const newCode = await conn.groupInviteCode(from);
    await conn.sendMessage(from, {
      text: `🔄  *Invite link revoked!*\n\nNew link:\nhttps://chat.whatsapp.com/${newCode}\n\n⚠️  The old link no longer works.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`,
    }, { quoted: mek });
  } catch (e) {
    console.error(`[Revoke Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

cmd({
  pattern: 'tagall',
  alias: ['mentionall', 'everyone', 'all'],
  desc: 'Mention all members of the group',
  category: 'group',
  filename: __filename
},
async (conn, mek, m, { from, q, sender, senderNumber, isOwner, reply }) => {
  try {
    if (!await ensureGroup(from, reply)) return;
    const senderJid = sender || `${senderNumber}@s.whatsapp.net`;
    if (!await ensureAdmin(conn, from, senderJid, reply, isOwner)) return;

    const meta = await conn.groupMetadata(from);
    const members = meta.participants.map(p => p.id);
    const lines = members.map((jid, i) => `  ${i + 1}. @${bareNum(jid)}`).join('\n');
    const header = q ? `📢  *${q}*\n\n` : `📢  *Attention everyone!*\n\n`;

    await conn.sendMessage(from, {
      text: `${header}${lines}\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`,
      mentions: members,
    }, { quoted: mek });
  } catch (e) {
    console.error(`[TagAll Error] ${e.message}`);
    await reply(`❌  Failed: ${e.message}`);
  }
});

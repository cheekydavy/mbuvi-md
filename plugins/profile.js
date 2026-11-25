const { cmd } = require('../command');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

function bareNum(jid = '') {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

async function resolveToPN(jid, conn) {
  if (!jid) return jid;
  if (jid.endsWith('@lid')) {
    const resolved = await global.resolveLid(jid, conn, conn._sessionPath || '');
    return resolved;
  }
  return jid;
}

cmd({
  pattern: 'block',
  desc: 'Block a number (owner only)',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, args, isOwner, reply }) => {
  try {
    if (!isOwner) return await reply('⚠️  Only the bot owner can block numbers.');

    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    let rawTarget = ctx?.participant || null;
    if (!rawTarget && args[0]) rawTarget = `${args[0].replace(/\D/g, '')}@s.whatsapp.net`;
    if (!rawTarget) return await reply('📌  Reply to a message or provide a number.\nExample: `.block 2547XXXXXXXX`');

    const resolvedTarget = await resolveToPN(rawTarget, conn);
    const num = bareNum(resolvedTarget);
    const targetJid = `${num}@s.whatsapp.net`;

    await conn.updateBlockStatus(targetJid, 'block');
    await reply(`🚫  *+${num}* has been blocked.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Block Error] ${e.message}`);
    await reply(`❌  Block failed: ${e.message}`);
  }
});

cmd({
  pattern: 'unblock',
  desc: 'Unblock a number (owner only)',
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, args, isOwner, reply }) => {
  try {
    if (!isOwner) return await reply('⚠️  Only the bot owner can unblock numbers.');

    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    let rawTarget = ctx?.participant || null;
    if (!rawTarget && args[0]) rawTarget = `${args[0].replace(/\D/g, '')}@s.whatsapp.net`;
    if (!rawTarget) return await reply('📌  Reply to a message or provide a number.\nExample: `.unblock 2547XXXXXXXX`');

    const resolvedTarget = await resolveToPN(rawTarget, conn);
    const num = bareNum(resolvedTarget);
    const targetJid = `${num}@s.whatsapp.net`;

    await conn.updateBlockStatus(targetJid, 'unblock');
    await reply(`✅  *+${num}* has been unblocked.\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[Unblock Error] ${e.message}`);
    await reply(`❌  Unblock failed: ${e.message}`);
  }
});

cmd({
  pattern: 'getpp',
  alias: ['profilepic', 'pfp', 'dp'],
  desc: 'Fetch a profile picture',
  category: 'utility',
  filename: __filename
},
async (conn, mek, m, { from, args, reply }) => {
  try {
    const isGroup = from.endsWith('@g.us');
    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    let rawTarget = null;

    if (isGroup) {
      if (ctx?.participant) rawTarget = ctx.participant;
      else if (args[0]) rawTarget = `${args[0].replace(/\D/g, '')}@s.whatsapp.net`;
      else return await reply('📌  In a group, reply to someone\'s message or use `.getpp 2547XXXXXXXX`');
    } else {
      rawTarget = args[0] ? `${args[0].replace(/\D/g, '')}@s.whatsapp.net` : from;
    }

    const target = await resolveToPN(rawTarget, conn);

    let ppUrl;
    try {
      ppUrl = await conn.profilePictureUrl(target, 'image');
    } catch {
      return await reply(`⚠️  Could not fetch picture for *+${bareNum(target)}*.\nTheir privacy settings may be blocking it.`);
    }

    await conn.sendMessage(from, {
      image: { url: ppUrl },
      caption: `🖼️  *Profile Picture*\n\n👤  +${bareNum(target)}\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`
    }, { quoted: mek });
  } catch (e) {
    console.error(`[GetPP Error] ${e.message}`);
    await reply(`❌  getpp failed: ${e.message}`);
  }
});

cmd({
  pattern: 'setpp',
  alias: ['setpfp', 'setdp'],
  desc: "Set the bot's profile picture (send/reply to an image)",
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, isOwner, reply }) => {
  try {
    if (!isOwner) return await reply('⚠️  Only the bot owner can set the profile picture.');

    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    const imageMsg =
      mek.message?.imageMessage ||
      ctx?.quotedMessage?.imageMessage ||
      null;

    if (!imageMsg) return await reply('📌  Send an image with caption `.setpp` or reply to an image.');

    const stream = await downloadContentFromMessage(imageMsg, 'image');
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

    await conn.updateProfilePicture(conn.user.id, buffer);
    await reply(`✅  Bot profile picture updated!\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[SetPP Error] ${e.message}`);
    await reply(`❌  setpp failed: ${e.message}`);
  }
});

cmd({
  pattern: 'fullpp',
  desc: "Set the bot's profile picture without cropping (owner only)",
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { isOwner, reply }) => {
  try {
    if (!isOwner) return await reply('⚠️ Only the bot owner can set the profile picture.');

    const ctx = mek?.message?.extendedTextMessage?.contextInfo;
    const imageMsg = mek.message?.imageMessage || ctx?.quotedMessage?.imageMessage || null;
    if (!imageMsg) return await reply('📌 Send an image with caption `.fullpp` or reply to an image with `.fullpp`.');

    const stream = await downloadContentFromMessage(imageMsg, 'image');
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);
    if (!buffer.length) return await reply('❌ I could not read that image. Please send it again.');

    await conn.updateProfilePicture(conn.user.id, buffer, { full: true });
    await reply('✅ Full profile picture updated without cropping. WhatsApp may scale it proportionally to fit its 640-pixel limit.');
  } catch (e) {
    console.error(`[FullPP Error] ${e.message}`);
    await reply(`❌ fullpp failed: ${e.message}`);
  }
});

cmd({
  pattern: 'setname',
  alias: ['botname', 'changename'],
  desc: "Change the bot's display name (owner only)",
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, q, isOwner, reply }) => {
  try {
    if (!isOwner) return await reply('⚠️  Only the bot owner can change the bot name.');
    if (!q) return await reply('📌  Usage: `.setname New Bot Name`');
    await conn.updateProfileName(q.trim());
    await reply(`✅  Bot name updated to *"${q.trim()}"*\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[SetName Error] ${e.message}`);
    await reply(`❌  setname failed: ${e.message}`);
  }
});

cmd({
  pattern: 'setstatus',
  alias: ['setabout', 'botstatus'],
  desc: "Change the bot's About/status text (owner only)",
  category: 'owner',
  filename: __filename
},
async (conn, mek, m, { from, q, isOwner, reply }) => {
  try {
    if (!isOwner) return await reply('⚠️  Only the bot owner can change the bot status.');
    if (!q) return await reply('📌  Usage: `.setstatus Your new about text here`');
    await conn.updateProfileStatus(q.trim());
    await reply(`✅  Bot status updated to:\n\n_"${q.trim()}"_\n\n━━━━━━━━━━━━━━━\n🤖 MBUVI MD | Mbuvi Tech`);
  } catch (e) {
    console.error(`[SetStatus Error] ${e.message}`);
    await reply(`❌  setstatus failed: ${e.message}`);
  }
});

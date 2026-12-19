
const { cmd } = require('../command');

cmd({
  pattern: 'poll',
  desc: 'Create a native WhatsApp poll',
  category: 'utility',
  filename: __filename
},
async (conn, mek, m, { from, q, reply }) => {
  try {
    if (!q) {
      return await reply(
        '📌  Usage: `.poll <question> | <option1> | <option2> | ...`\n\n' +
        'Example:\n`.poll Best city? | Nairobi | Mombasa | Kisumu | Eldoret`\n\n' +
        '• Minimum *2 options*, maximum *12 options*.'
      );
    }

    const parts = q.split('|').map(s => s.trim()).filter(Boolean);
    if (parts.length < 3) {
      return await reply(
        '⚠️  You need at least a *question* and *2 options*.\n\n' +
        'Format: `.poll Question | Option A | Option B`'
      );
    }

    const question = parts[0];
    const options  = parts.slice(1);

    if (options.length > 12) {
      return await reply('⚠️  Maximum *12 options* allowed in a WhatsApp poll.');
    }

    await conn.sendMessage(from, {
      poll: {
        name: question,
        values: options,
        selectableCount: 1 
      }
    }, { quoted: mek });

  } catch (e) {
    await reply(`❌  Poll failed: ${e.message}`);
  }
});

const { cmd, commands } = require('../command');
const axios = require('axios');

cmd({
  pattern: 'gpt',
  desc: 'Answer your questions using Gemini AI',
  category: 'ai',
  filename: __filename
},
async (conn, mek, m, { from, q, reply, quoted }) => {
  try {
    if (!q) return await reply('Please provide a question, e.g., .gpt What’s the weather?');
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return await reply('GPT is not configured: set GEMINI_API_KEY on the app.');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const prompt = `Respond in plain text without any Markdown formatting such as asterisks (*) for emphasis, bold, or italics. For clarity space the lines maybe by enter or such. For lists, use - for bullet points and numbers for numbered lists, without any additional formatting. ${q}`;
    const response = await axios.post(
      url,
      {
        contents: [{ parts: [{ text: prompt }] }]
      },
      {
        headers: {
          'Content-Type': 'application/json',
        }
      }
    );
    const candidates = response.data.candidates;
    let answer = 'No response';
    if (candidates && candidates.length > 0) {
      const content = candidates[0].content;
      answer = content.parts.map(part => part.text).join(' ').trim();
    }
    await reply(`${answer}\n\nMbuvi MD\nPowered by Mbuvi Tech`);
  } catch (e) {
    console.log(`[GPT Error] An error occured: ${e.message}`);
    await reply(`Oops! An error occurred: ${e.message}\n\nMbuvi MD\nPowered by Mbuvi Tech`);
  }
});

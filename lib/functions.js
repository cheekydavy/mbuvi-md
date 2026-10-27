const axios = require('axios');
const fs = require('fs');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const fetchJson = async (url) => {
  try {
    const { data } = await axios.get(url);
    return data;
  } catch (e) {
    throw new Error(`Fetch failed: ${e.message}`);
  }
};

const getBuffer = async (url) => {
  try {
    const { data } = await axios.get(url, { responseType: 'arraybuffer' });
    return Buffer.from(data);
  } catch (e) {
    throw new Error(`Buffer fetch failed: ${e.message}`);
  }
};

module.exports = { sleep, fetchJson, getBuffer };

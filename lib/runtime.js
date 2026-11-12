const pkg = require('../package.json');

function formatUptime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (mins > 0 || hours > 0 || days > 0) parts.push(`${mins}m`);
  parts.push(`${secs}s`);
  return parts.join(' ');
}

// Best-effort name of the platform the bot runs on, from variables the hosts set themselves.
function hostName() {
  const env = process.env;
  if (env.DYNO) return 'Heroku';
  if (env.RENDER) return 'Render';
  if (env.KOYEB_APP_NAME || env.KOYEB_SERVICE_NAME) return 'Koyeb';
  if (env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID) return 'Railway';
  if (env.FLY_APP_NAME) return 'Fly.io';
  return 'Server';
}

const memoryMb = () => Math.round(process.memoryUsage().rss / 1048576);

// [icon, label] for a round-trip time in milliseconds
function speed(ms) {
  if (ms < 300) return ['🟢', 'Fast'];
  if (ms < 800) return ['🟡', 'Good'];
  return ['🔴', 'Slow'];
}

module.exports = { formatUptime, hostName, memoryMb, speed, version: pkg.version };

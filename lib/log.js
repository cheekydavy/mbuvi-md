/**
 * Console control. This file must be loaded FIRST (index.js does that).
 *
 * By default the bot prints only short, readable lines (written with `say`) plus real errors (console.error).
 * Everything else sent to console.log / info / debug / warn is muted: plugin chatter, and library dumps such as
 * libsignal's "Closing session: SessionEntry {...}" which prints private key material into the logs.
 *
 *   VERBOSE=1       show everything again (debugging)
 *   LOG_MESSAGES=1  also shows every incoming message and what the bot did with it
 */
const say = console.log.bind(console);

const on = (v) => ['1', 'true', 'yes'].includes(String(v || '').toLowerCase());
const verbose = on(process.env.VERBOSE) || on(process.env.LOG_MESSAGES);

if (!verbose) {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
  console.warn = noop;

  // never let a session/key dump through, even via console.error
  const originalError = console.error.bind(console);
  const isKeyDump = (arg) =>
    (arg && typeof arg === 'object' && arg.constructor && arg.constructor.name === 'SessionEntry') ||
    (typeof arg === 'string' && /SessionEntry|privKey|_chains/.test(arg));
  console.error = (...args) => {
    if (args.some(isKeyDump)) return;
    originalError(...args);
  };
}

module.exports = { say, verbose };


const say = console.log.bind(console);

const on = (v) => ['1', 'true', 'yes'].includes(String(v || '').toLowerCase());
const verbose = on(process.env.VERBOSE) || on(process.env.LOG_MESSAGES);

if (!verbose) {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
  console.warn = noop;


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

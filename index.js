import { createRequire } from 'node:module';
import path from 'node:path';
import Application from 'thinkjs';

const require = createRequire(import.meta.url);

const ROOT_PATH = path.resolve(require.resolve('@waline/vercel'), '..');

const instance = new Application({
  ROOT_PATH,
  APP_PATH: path.resolve(ROOT_PATH, 'src'),
  proxy: true, // use proxy
  env: 'production',
});

let config = {};

try {
  const { default: conf } = await import('./config.js');
  config = conf;
} catch (e) {
  if (process.env.POW_ENABLED === 'true') throw e;
  console.error(e);
}

// Finish loading plugins before workers can accept anonymous submissions.
instance.run();
for (const k in config) {
  think.config(k, config[k]);
}

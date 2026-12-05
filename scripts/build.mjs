import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { build } from 'esbuild';

const local = await readFile('.env.local', 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
});
const env = { ...parseEnv(local), ...process.env };
const url = (env.SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
const key = (env.SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
let config = null;
if (url || key) {
  const endpoint = URL.parse(url);
  if (!endpoint || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw new Error('Set SUPABASE_URL to the HTTPS project origin.');
  if (!/^sb_publishable_[a-z0-9_-]+$/i.test(key)) throw new Error('Set SUPABASE_PUBLISHABLE_KEY to a Supabase publishable key.');
  config = { url: endpoint.origin, key };
} else if (env.VERCEL) {
  throw new Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in the Vercel project settings.');
}

// Copy the current static sources only. Local data and environment files live outside dist.
const isStatic = path => !path.split('/').some(part => part.startsWith('.')) &&
  !/\.(?:pdf|csv|xlsx?|db|sqlite|pem|key|env|json)$/i.test(path);
const files = (await readdir('dist')).filter(isStatic);
for (const name of files) await cp(`dist/${name}`, `build/${name}`, { recursive: true, filter: isStatic });
await writeFile('build/supabase-config.js', `export default ${JSON.stringify(config)};\n`);
await build({
  stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: process.cwd() },
  bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2022',
  outfile: 'build/assets/supabase-client.js',
});
console.log(config ? 'Built OUTFLOW with Supabase enabled.' : 'Built OUTFLOW in local mode.');

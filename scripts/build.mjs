import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseEnv } from 'node:util';
import { build, transform } from 'esbuild';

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
const browserBuild = { bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2022' };
const html = await readFile('dist/index.html', 'utf8');
const stylesheetLinks = /[ \t]*<link rel="stylesheet" href="\.\/([^"?]+)(?:\?[^"]*)?">\r?\n/g;
const stylesheets = [...html.matchAll(stylesheetLinks)].map(([, name]) => name);
// All source stylesheets and the generated stylesheet share the same base URL.
const stylesheet = Promise.all(stylesheets.map(name => readFile(`dist/${name}`, 'utf8')))
  .then(sources => transform(sources.join('\n'), { loader: 'css', minify: true }));
const [app, , css] = await Promise.all([
  build({
    ...browserBuild,
    entryPoints: ['dist/app.js'],
    external: ['./assets/supabase-client.js', './vendor/pdfjs/pdf.min.mjs'],
    outfile: 'build/app.js',
    write: false,
    plugins: [{
      name: 'outflow-config',
      setup(bundle) {
        bundle.onResolve({ filter: /^\.\/supabase-config\.js(?:\?|$)/ }, () => ({
          path: 'supabase-config',
          namespace: 'outflow',
        }));
        bundle.onLoad({ filter: /^supabase-config$/, namespace: 'outflow' }, () => ({
          contents: `export default ${JSON.stringify(config)};`,
        }));
      },
    }],
  }),
  build({
    ...browserBuild,
    stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: process.cwd() },
    outfile: 'build/assets/supabase-client.js',
  }),
  stylesheet,
]);
const appCode = app.outputFiles[0].contents;
const fingerprint = createHash('sha256').update(appCode).update(css.code).digest('hex').slice(0, 12);
const appHeader = [
  `<link rel="stylesheet" href="./app.css?v=${fingerprint}">`,
  config && '<link rel="modulepreload" href="./assets/supabase-client.js">',
  `<script type="module" src="./app.js?v=${fingerprint}"></script>`,
].filter(Boolean).join('\n  ');
const builtHtml = html.replace(stylesheetLinks, '')
  .replace(/<script type="module" src="\.\/app\.js\?[^"]+"><\/script>/, appHeader);
await Promise.all([
  writeFile('build/app.js', appCode),
  writeFile('build/app.css', css.code),
  writeFile('build/index.html', builtHtml),
]);
console.log(config ? 'Built OUTFLOW with Supabase enabled.' : 'Built OUTFLOW in local mode.');

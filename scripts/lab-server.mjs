/* Serves site/ and, for whoever has the private key, records swipes from the prompt box lab.
 *
 *   node scripts/lab-server.mjs [port]
 *
 * Recordings hold what someone typed. They stay in a folder outside the repository, readable
 * only by this user, and the server never hands them back. Set LAB_DATA to move the folder.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFile, chmod, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.argv[2] ?? 8871);
const site = fileURLToPath(new URL('../site', import.meta.url));
const data = process.env.LAB_DATA ?? join(homedir(), '.local/share/sushi-keyboard');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const mostBody = 2_000_000, mostLog = 100_000_000;

await mkdir(data, { recursive: true, mode: 0o700 });
await chmod(data, 0o700);
const keyFile = join(data, 'key'), log = join(data, 'swipes.jsonl'), profile = join(data, 'profile.json');
const key = await readFile(keyFile, 'utf8').catch(async () => {
  const made = randomBytes(18).toString('base64url');
  await writeFile(keyFile, made, { mode: 0o600 });
  return made;
});
const allowed = given => {
  const a = Buffer.from(String(given ?? '')), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
};
async function body(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    if ((size += part.length) > mostBody) throw Object.assign(new Error('Too large'), { status: 413 });
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString());
}

createServer(async (request, response) => {
  const reply = (status, content = '', type = 'text/plain') => response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(content);
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://lab').pathname);
    if (path === '/swipes' || path === '/profile') {
      if (!allowed(request.headers['x-lab-key'])) return reply(403);
      if (path === '/swipes' && request.method === 'POST') {
        const events = await body(request);
        if (!Array.isArray(events)) return reply(400);
        if ((await stat(log).catch(() => ({ size: 0 }))).size > mostLog) return reply(507);
        await appendFile(log, events.map(event => JSON.stringify(event) + '\n').join(''), { mode: 0o600 });
        return reply(204);
      }
      if (path === '/profile' && request.method === 'PUT') {
        await writeFile(profile + '.new', JSON.stringify(await body(request)), { mode: 0o600 });
        await rename(profile + '.new', profile);
        return reply(204);
      }
      if (path === '/profile' && request.method === 'GET') return reply(200, await readFile(profile).catch(() => 'null'), 'application/json');
      return reply(405);
    }
    if (path === '/') return response.writeHead(302, { location: '/lab/prompt-box.html' + new URL(request.url, 'http://lab').search }).end();
    const file = normalize(join(site, path.endsWith('/') ? path + 'index.html' : path));
    if (!file.startsWith(site + sep) || path.includes('/.')) return reply(404);
    reply(200, await readFile(file), types[extname(file)] ?? 'application/octet-stream');
  } catch (error) {
    reply(error.status ?? (error instanceof SyntaxError ? 400 : 404));
  }
}).listen(port, '127.0.0.1', () => console.log(`Lab on http://127.0.0.1:${port}/\nRecordings in ${data}`));

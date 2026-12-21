import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = path.dirname(fileURLToPath(import.meta.url)),
  port = Number(process.env.PORT || 8891),
  url = `http://127.0.0.1:${port}/api/health`;
async function status() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    const data = await response.json();
    if (data.app !== 'yorimichi') throw new Error('PORT_IN_USE_BY_ANOTHER_APP');
    return data;
  } catch (e) {
    if (e.message === 'PORT_IN_USE_BY_ANOTHER_APP') throw e;
    if (e.cause?.code === 'ECONNREFUSED') return null;
    throw new Error('PORT_STATUS_UNCONFIRMED');
  }
}
if (await status()) {
  console.log(`YORIMICHI already running: http://127.0.0.1:${port}/`);
} else {
  const dir = path.join(root, 'data');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const log = await fs.open(path.join(dir, 'runtime.log'), 'a', 0o600);
  const child = spawn(process.execPath, [path.join(root, 'server.mjs')], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    detached: true,
    stdio: ['ignore', log.fd, log.fd],
  });
  child.unref();
  await log.close();
  await fs.writeFile(
    path.join(dir, 'runtime.json'),
    JSON.stringify(
      { app: 'yorimichi', pid: child.pid, port, root, startedAt: new Date().toISOString() },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  );
  let ready = false;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (await status()) {
      ready = true;
      break;
    }
  }
  if (!ready) throw new Error('START_NOT_CONFIRMED_CHECK_DATA_RUNTIME_LOG');
  console.log(`YORIMICHI started: http://127.0.0.1:${port}/`);
}

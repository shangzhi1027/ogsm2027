import path from 'node:path';
import { createApiServer } from './http';

const port = Number(process.env.PORT || 3001);
const host = process.env.OGSMT_HOST || undefined;
const dbPath = process.env.OGSMT_DB_PATH || path.resolve(process.cwd(), 'data', 'ogsmt.sqlite');
const staticDir = process.env.OGSMT_STATIC_DIR || undefined;

const handle = createApiServer({ dbPath, staticDir });
handle.server.listen(port, host, () => {
  console.log(
    `[@ogsmt/api] listening on http://${host || 'localhost'}:${port} (db: ${dbPath}${staticDir ? `, static: ${staticDir}` : ''})`,
  );
});

const shutdown = async () => {
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

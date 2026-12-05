import path from 'node:path';
import { parseArgs as parseNodeArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth';
import { openDatabase } from './db';

interface ProvisionOptions {
  dbPath?: string;
  email?: string;
  name?: string;
  department?: string;
  help?: boolean;
}

interface ProvisionInput {
  email: string;
  name: string;
  department: string;
  password: string;
}

const USAGE = `Usage: pnpm --filter @ogsmt/api provision:admin -- [options]

Options:
  --email <email>       Initial admin email (or OGSMT_INITIAL_ADMIN_EMAIL)
  --name <name>         Initial admin name (or OGSMT_INITIAL_ADMIN_NAME)
  --department <name>   Optional department (or OGSMT_INITIAL_ADMIN_DEPARTMENT)
  --db <path>           SQLite path (or OGSMT_DB_PATH)
  --help                Show this help

The password is read from stdin and is never accepted as a command-line argument.
This command requires NODE_ENV=production and refuses to run when any user exists.
`;

function parseArgs(args: string[]): ProvisionOptions {
  try {
    const result = parseNodeArgs({
      args,
      options: {
        email: { type: 'string' },
        name: { type: 'string' },
        department: { type: 'string' },
        db: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: false,
      strict: true,
    });
    return {
      email: result.values.email,
      name: result.values.name,
      department: result.values.department,
      dbPath: result.values.db,
      help: result.values.help,
    };
  } catch {
    // Do not echo parser errors: a rejected --password=... argument must not
    // make the secret visible in terminal output or CI logs.
    throw new Error('Invalid provisioning options. Passwords must be provided via stdin.');
  }
}

function resolveOption(value: string | undefined, envName: string): string | undefined {
  return value ?? process.env[envName];
}

function validateInput(input: ProvisionInput): ProvisionInput {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!email || !email.includes('@')) throw new Error('A valid admin email is required.');
  if (!name) throw new Error('An admin name is required.');
  if (!input.password || input.password.length < 6) {
    throw new Error('The admin password must be at least 6 characters.');
  }
  return { ...input, email, name };
}

function userCount(db: DatabaseSync): number {
  return Number((db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c);
}

/**
 * Atomically create the sole initial admin without creating a session.
 * Callers should open the database through openDatabase first.
 */
export function provisionAdmin(db: DatabaseSync, rawInput: ProvisionInput): void {
  const input = validateInput(rawInput);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (userCount(db) > 0) {
      throw new Error('Provisioning refused: users already exist; no changes were made.');
    }

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, email, name, role, department, password_hash, created_at)
       VALUES (?, ?, ?, 'admin', ?, ?, ?)`,
    ).run('user-admin', input.email, input.name, input.department.trim(), hashPassword(input.password), now);
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Preserve the original provisioning error.
    }
    throw error;
  }
}

async function readPasswordFromStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new Error('Password input must be piped via stdin; it is never accepted as an argument.');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  // Strip only line endings so intentional spaces in a password are preserved.
  return Buffer.concat(chunks).toString('utf8').replace(/(?:\r\n|\n|\r)+$/, '');
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (process.env.NODE_ENV !== 'production') {
    throw new Error('Provisioning requires NODE_ENV=production.');
  }

  const email = resolveOption(options.email, 'OGSMT_INITIAL_ADMIN_EMAIL');
  const name = resolveOption(options.name, 'OGSMT_INITIAL_ADMIN_NAME');
  if (!email || !name) {
    throw new Error('Admin email and name are required via --email/--name or OGSMT_INITIAL_ADMIN_EMAIL/OGSMT_INITIAL_ADMIN_NAME.');
  }

  const database = openDatabase(
    options.dbPath || process.env.OGSMT_DB_PATH || path.resolve(process.cwd(), 'data', 'ogsmt.sqlite'),
  );
  try {
    // Refuse a re-run before asking for a password, so an already-initialized
    // deployment cannot block waiting for operator input.
    if (userCount(database.db) > 0) {
      throw new Error('Provisioning refused: users already exist; no changes were made.');
    }
    const password = await readPasswordFromStdin();
    provisionAdmin(database.db, {
      email,
      name,
      department: resolveOption(options.department, 'OGSMT_INITIAL_ADMIN_DEPARTMENT') || '',
      password,
    });
    process.stdout.write(`Initial admin provisioned for ${email.trim().toLowerCase()}.\n`);
  } finally {
    database.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Provisioning failed.'}\n`);
    process.exitCode = 1;
  });
}


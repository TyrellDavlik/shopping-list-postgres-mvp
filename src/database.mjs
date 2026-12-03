import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

const migrations = new URL('../migrations/', import.meta.url);
const columns = 'id, name, quantity, purchased';

export function openPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('Укажите строку подключения PostgreSQL.');
  return new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
}

export async function migrate(pool) {
  const files = (await readdir(migrations)).filter((file) => /^\d+_.+\.sql$/.test(file)).sort();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(482790256)');
    await client.query('CREATE TABLE IF NOT EXISTS public.shopping_migrations (filename text PRIMARY KEY)');
    const applied = await client.query('SELECT filename FROM public.shopping_migrations');
    const filenames = new Set(applied.rows.map(({ filename }) => filename));
    for (const filename of files) {
      if (filenames.has(filename)) continue;
      await client.query(await readFile(new URL(filename, migrations), 'utf8'));
      await client.query('INSERT INTO public.shopping_migrations (filename) VALUES ($1)', [filename]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function createRepository(pool) {
  return {
    async list() {
      return (await pool.query(`SELECT ${columns} FROM public.shopping_items ORDER BY id DESC`)).rows;
    },
    async get(id) {
      const { rows } = await pool.query(`SELECT ${columns} FROM public.shopping_items WHERE id = $1`, [id]);
      return rows[0] ?? null;
    },
    async create({ name, quantity }) {
      const { rows } = await pool.query(
        `INSERT INTO public.shopping_items (name, quantity) VALUES ($1, $2) RETURNING ${columns}`,
        [name, quantity],
      );
      return rows[0];
    },
    async update(id, { name, quantity, purchased }) {
      const { rows } = await pool.query(
        `UPDATE public.shopping_items SET name = $2, quantity = $3, purchased = $4
         WHERE id = $1 RETURNING ${columns}`,
        [id, name, quantity, purchased],
      );
      return rows[0] ?? null;
    },
  };
}

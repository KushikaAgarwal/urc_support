import pg from 'pg';
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const q = (text, params) => pool.query(text, params).then(r => r.rows);
export const one = async (text, params) => (await q(text, params))[0];

require('dotenv').config();

const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is missing in backend/.env');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

pool
  .connect()
  .then((client) => {
    console.log('✓ Connected to Supabase PostgreSQL database');
    client.release();
  })
  .catch((err) => {
    console.error('✗ Supabase PostgreSQL connection error:', err.message);
  });

module.exports = pool;
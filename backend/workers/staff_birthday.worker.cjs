#!/usr/bin/env node
'use strict';

/**
 * Worker diario de notificaciones de cumpleaños de colaboradores (Etereas)
 * Envía un correo electrónico al administrador de la sucursal (con respaldo al
 * propietario/admin del tenant) cuando un colaborador activo cumple años.
 */

const path = require('path');
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
}

const { pool } = require('../db');
const { processStaffBirthdays } = require('../services/staff_birthday.service');

const dryRun = process.argv.includes('--dry-run');

async function main() {
  const result = await processStaffBirthdays(pool, { dryRun });
  console.log(JSON.stringify(result, null, 2));
  await pool.end();
  process.exit(0);
}

main().catch(async (err) => {
  console.error('[STAFF BIRTHDAY WORKER ERROR]:', err);
  try {
    await pool.end();
  } catch {}
  process.exit(1);
});

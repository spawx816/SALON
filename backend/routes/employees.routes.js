const express = require('express');
const { handleEmployeeStatusChangeForLoans } = require('../services/prestale/payrollIntegration');

/**
 * Employees and RRHH Staff Router
 * 
 * @param {import('mysql2/promise').Pool} pool 
 */
function createEmployeesRouter(pool) {
  const router = express.Router();

  const STAFF_BASE_COLUMNS = [
    'id', 'nombre', 'cedula', 'contacto', 'posicion', 'direccion', 'localidad',
    'fecha_entrada', 'fecha_salida', 'motivo_salida', 'status', 'created_at',
    'hora_entrada', 'hora_salida', 'dias_laborables', 'tolerancia_minutos',
    'salon_id', 'email', 'commission_scheme_id', 'scheme_effective_date',
    'salario_base', 'tipo_salario'
  ].join(', ');

  const attachPhotoUrl = (row) => {
    const photoSize = Number(row.photo_size || 0);
    const hasPhoto = photoSize > 0;
    const { photo_size, ...rest } = row;
    return {
      ...rest,
      has_photo: hasPhoto,
      profile_photo: hasPhoto ? `/api/rrhh/staff/${row.id}/photo?v=${photoSize}` : null
    };
  };

  // GET employees
  const handleGetEmployees = async (req, res) => {
    try {
      const { light, include_photos } = req.query;
      if (light === 'true') {
        const [rows] = await pool.query(`
          SELECT id, nombre, posicion as rol, status, salon_id, email
          FROM staff_records 
          WHERE status = 'Activo' OR status = 'Active'
          ORDER BY nombre ASC
        `);
        return res.json(rows);
      }
      if (include_photos === 'true') {
        const [rows] = await pool.query(`
          SELECT 
            id, nombre, posicion as rol, status, profile_photo,
            hora_entrada, hora_salida, dias_laborables, tolerancia_minutos,
            salon_id, email
          FROM staff_records 
          WHERE status = 'Activo' OR status = 'Active'
          ORDER BY nombre ASC
        `);
        return res.json(rows);
      }
      const [rows] = await pool.query(`
        SELECT 
          id, 
          nombre, 
          posicion as rol, 
          status,
          OCTET_LENGTH(COALESCE(profile_photo, '')) as photo_size,
          hora_entrada,
          hora_salida,
          dias_laborables,
          tolerancia_minutos,
          salon_id,
          email
        FROM staff_records 
        WHERE status = 'Activo' OR status = 'Active'
        ORDER BY nombre ASC
      `);
      res.json(rows.map(attachPhotoUrl));
    } catch (err) {
      console.error('[EMPLOYEES FETCH ERROR]', err.message);
      res.status(500).json({ error: err.message });
    }
  };

  const handlePostEmployees = async (req, res) => {
    try {
      const id = Date.now().toString();
      const { nombre, rol } = req.body;
      await pool.query(
        'INSERT INTO employees (id, nombre, rol) VALUES (?, ?, ?)',
        [id, nombre, rol]
      );
      res.json({ id, nombre, rol });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  };

  const handleDeleteEmployees = async (req, res) => {
    try {
      await pool.query('DELETE FROM employees WHERE id = ?', [req.params.id]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  };

  // Staff Records (RRHH)
  const handleGetStaff = async (req, res) => {
    try {
      const { light, include_photos } = req.query;
      if (light === 'true') {
        const [rows] = await pool.query('SELECT id, nombre, cedula, contacto, posicion, email, localidad, salon_id, status FROM staff_records ORDER BY nombre ASC');
        return res.json(rows);
      }
      if (include_photos === 'true') {
        const [rows] = await pool.query('SELECT * FROM staff_records ORDER BY nombre ASC');
        return res.json(rows);
      }
      const [rows] = await pool.query(`
        SELECT ${STAFF_BASE_COLUMNS}, OCTET_LENGTH(COALESCE(profile_photo, '')) as photo_size
        FROM staff_records
        ORDER BY nombre ASC
      `);
      res.json(rows.map(attachPhotoUrl));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  };

  const handleGetStaffById = async (req, res) => {
    try {
      const { id } = req.params;
      const [rows] = await pool.query(
        `SELECT ${STAFF_BASE_COLUMNS}, OCTET_LENGTH(COALESCE(profile_photo, '')) as photo_size FROM staff_records WHERE id = ? LIMIT 1`,
        [id]
      );
      if (rows.length === 0) return res.status(404).json({ error: 'Colaborador no encontrado' });
      res.json(attachPhotoUrl(rows[0]));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  };

  const handleGetStaffPhoto = async (req, res) => {
    try {
      const { id } = req.params;
      const [rows] = await pool.query('SELECT profile_photo FROM staff_records WHERE id = ? LIMIT 1', [id]);
      if (rows.length === 0 || !rows[0].profile_photo) {
        return res.status(404).end();
      }
      const raw = String(rows[0].profile_photo).trim();
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        return res.redirect(302, raw);
      }
      let mime = 'image/jpeg';
      let b64 = raw;
      const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
      if (match) {
        mime = match[1];
        b64 = match[2];
      }
      const buf = Buffer.from(b64, 'base64');
      if (!buf || buf.length === 0) {
        return res.status(404).end();
      }
      const etag = `"staff-${id}-${buf.length}"`;
      res.set('ETag', etag);
      res.set('Cache-Control', 'public, max-age=86400');
      if (req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }
      res.set('Content-Type', mime);
      res.send(buf);
    } catch (err) {
      console.error('[STAFF PHOTO ERROR]', err.message);
      res.status(500).end();
    }
  };

  // Desacoplado al 100%: Los empleados y los usuarios son independientes.
  // Solo si un usuario está vinculado explícitamente mediante staff_id y el empleado es desvinculado, se revocan sus sesiones.
  async function syncStaffToUser(staffData, oldStaffRecord = null) {
    try {
      const staffId = staffData.id || oldStaffRecord?.id;
      if (!staffId) return;

      const { status } = staffData;

      // Buscar usuario ÚNICAMENTE por enlace de clave foránea staff_id (NUNCA por nombre ni por correo)
      const [linkedUsers] = await pool.query('SELECT id FROM users WHERE staff_id = ?', [staffId]);
      if (linkedUsers.length === 0) return;

      // Si el estado del personal pasa a Inactivo / Cancelado / Desvinculado, revocar sesiones activas por seguridad
      if (status && (status.toLowerCase().includes('inactiv') || status.toLowerCase().includes('cancel') || status.toLowerCase().includes('desvincul'))) {
        for (const u of linkedUsers) {
          await pool.query('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?', [u.id]);
          console.log(`[RRHH -> USERS SYNC] Sesiones cerradas de forma forzosa para usuario ID: ${u.id} vinculado al empleado ID: ${staffId}`);
        }
      }
    } catch (syncErr) {
      console.warn('[RRHH -> USERS SYNC WARN]:', syncErr.message);
    }
  }

  const handlePostStaff = async (req, res) => {
    try {
      const { 
        nombre, cedula, contacto, posicion, email, direccion, localidad, 
        fecha_entrada, profile_photo, hora_entrada, hora_salida, dias_laborables, 
        tolerancia_minutos, salon_id, commission_scheme_id, tipo_salario, salario_base 
      } = req.body;

      const cleanNombre = (nombre || '').trim();
      const cleanCedula = (cedula || '').trim();
      const cleanContacto = (contacto || '').trim();
      const cleanPosicion = (posicion || '').trim();
      const cleanEmail = (email && String(email).trim()) ? String(email).trim() : null;
      const cleanDireccion = (direccion && String(direccion).trim()) ? String(direccion).trim() : null;
      const cleanLocalidad = (localidad && String(localidad).trim()) ? String(localidad).trim() : null;
      const schemeIdVal = (commission_scheme_id && !isNaN(parseInt(commission_scheme_id, 10))) ? parseInt(commission_scheme_id, 10) : null;
      const cleanTipoSalario = tipo_salario || 'fijo_mas_comision';
      const parsedSalario = !isNaN(parseFloat(salario_base)) ? parseFloat(salario_base) : 0.00;
      const cleanSalarioBase = cleanTipoSalario === 'comision_pura' ? 0.00 : parsedSalario;
      const cleanPhoto = (profile_photo && typeof profile_photo === 'string' && !profile_photo.startsWith('/api/rrhh/staff/')) ? profile_photo : null;

      if (cleanCedula) {
        const [dup] = await pool.query('SELECT id FROM staff_records WHERE TRIM(cedula) = ? LIMIT 1', [cleanCedula]);
        if (dup.length > 0) {
          return res.status(400).json({ error: 'Ya existe un colaborador registrado con esa cédula.' });
        }
      }

      const [result] = await pool.query(
        'INSERT INTO staff_records (nombre, cedula, contacto, posicion, email, direccion, localidad, fecha_entrada, profile_photo, hora_entrada, hora_salida, dias_laborables, tolerancia_minutos, salon_id, commission_scheme_id, scheme_effective_date, tipo_salario, salario_base) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?)',
        [
          cleanNombre, 
          cleanCedula, 
          cleanContacto, 
          cleanPosicion, 
          cleanEmail,
          cleanDireccion, 
          cleanLocalidad, 
          fecha_entrada || new Date().toISOString().split('T')[0],
          cleanPhoto,
          hora_entrada || null,
          hora_salida || null,
          dias_laborables || null,
          tolerancia_minutos !== undefined && tolerancia_minutos !== null ? tolerancia_minutos : 15,
          salon_id || null,
          schemeIdVal,
          cleanTipoSalario,
          cleanSalarioBase
        ]
      );

      await syncStaffToUser(req.body);
      res.json({ id: result.insertId, success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  };

  const handlePutStaff = async (req, res) => {
    try {
      const { id } = req.params;
      const { 
        nombre, cedula, contacto, posicion, email, direccion, localidad, 
        fecha_entrada, fecha_salida, motivo_salida, status, profile_photo, hora_entrada, 
        hora_salida, dias_laborables, tolerancia_minutos, salon_id, commission_scheme_id,
        tipo_salario, salario_base
      } = req.body;

      const [current] = await pool.query('SELECT * FROM staff_records WHERE id = ?', [id]);
      const oldRecord = current && current[0] ? current[0] : null;
      if (!oldRecord) {
        return res.status(404).json({ error: 'Colaborador no encontrado' });
      }

      const cleanNombre = (nombre || '').trim();
      const cleanCedula = (cedula || '').trim();
      const cleanContacto = (contacto || '').trim();
      const cleanPosicion = (posicion || '').trim();
      const cleanEmail = (email && String(email).trim()) ? String(email).trim() : null;
      const cleanDireccion = (direccion && String(direccion).trim()) ? String(direccion).trim() : null;
      const cleanLocalidad = (localidad && String(localidad).trim()) ? String(localidad).trim() : null;

      const validStatuses = ['Activo', 'Inactivo', 'Vacaciones', 'Licencia'];
      let cleanStatus = status || oldRecord.status || 'Activo';
      if (cleanStatus === 'Baja/Renuncia' || cleanStatus === 'Baja / Renuncia') cleanStatus = 'Inactivo';
      if (!validStatuses.includes(cleanStatus)) cleanStatus = 'Activo';

      const cleanTipoSalario = tipo_salario || 'fijo_mas_comision';
      const parsedSalario = !isNaN(parseFloat(salario_base)) ? parseFloat(salario_base) : 0.00;
      const cleanSalarioBase = cleanTipoSalario === 'comision_pura' ? 0.00 : parsedSalario;

      let cleanFechaEntrada = null;
      if (fecha_entrada && String(fecha_entrada).trim()) {
        cleanFechaEntrada = String(fecha_entrada).split('T')[0];
      } else if (oldRecord.fecha_entrada) {
        cleanFechaEntrada = oldRecord.fecha_entrada instanceof Date
          ? oldRecord.fecha_entrada.toISOString().split('T')[0]
          : String(oldRecord.fecha_entrada).split('T')[0];
      } else {
        cleanFechaEntrada = new Date().toISOString().split('T')[0];
      }

      let cleanFechaSalida = null;
      if (fecha_salida && String(fecha_salida).trim()) {
        cleanFechaSalida = String(fecha_salida).split('T')[0];
      }
      const cleanMotivoSalida = (motivo_salida && String(motivo_salida).trim()) ? String(motivo_salida).trim() : null;

      // Preservar la foto existente si no se envió una nueva ni se eliminó explícitamente
      let finalPhoto = oldRecord.profile_photo;
      if (profile_photo === null || profile_photo === '') {
        finalPhoto = null;
      } else if (typeof profile_photo === 'string' && !profile_photo.startsWith('/api/rrhh/staff/')) {
        finalPhoto = profile_photo;
      }

      const cleanTolerancia = !isNaN(parseInt(tolerancia_minutos, 10)) ? parseInt(tolerancia_minutos, 10) : 15;
      const cleanSalonId = (salon_id && !isNaN(parseInt(salon_id, 10))) ? parseInt(salon_id, 10) : null;
      const schemeIdVal = (commission_scheme_id && !isNaN(parseInt(commission_scheme_id, 10))) ? parseInt(commission_scheme_id, 10) : null;

      const schemeChanged = oldRecord.commission_scheme_id !== schemeIdVal;

      if (schemeChanged) {
        await pool.query(
          'UPDATE staff_records SET nombre=?, cedula=?, contacto=?, posicion=?, email=?, direccion=?, localidad=?, fecha_entrada=?, fecha_salida=?, motivo_salida=?, status=?, profile_photo=?, hora_entrada=?, hora_salida=?, dias_laborables=?, tolerancia_minutos=?, salon_id=?, commission_scheme_id=?, scheme_effective_date=NOW(), tipo_salario=?, salario_base=? WHERE id=?',
          [
            cleanNombre, cleanCedula, cleanContacto, cleanPosicion, cleanEmail, cleanDireccion, cleanLocalidad, 
            cleanFechaEntrada, cleanFechaSalida, cleanMotivoSalida, cleanStatus, finalPhoto, hora_entrada || null, 
            hora_salida || null, dias_laborables || null, cleanTolerancia, cleanSalonId, schemeIdVal, cleanTipoSalario, cleanSalarioBase, id
          ]
        );
      } else {
        await pool.query(
          'UPDATE staff_records SET nombre=?, cedula=?, contacto=?, posicion=?, email=?, direccion=?, localidad=?, fecha_entrada=?, fecha_salida=?, motivo_salida=?, status=?, profile_photo=?, hora_entrada=?, hora_salida=?, dias_laborables=?, tolerancia_minutos=?, salon_id=?, commission_scheme_id=?, tipo_salario=?, salario_base=? WHERE id=?',
          [
            cleanNombre, cleanCedula, cleanContacto, cleanPosicion, cleanEmail, cleanDireccion, cleanLocalidad, 
            cleanFechaEntrada, cleanFechaSalida, cleanMotivoSalida, cleanStatus, finalPhoto, hora_entrada || null, 
            hora_salida || null, dias_laborables || null, cleanTolerancia, cleanSalonId, schemeIdVal, cleanTipoSalario, cleanSalarioBase, id
          ]
        );
      }

      // Sincronizar automáticamente hacia sesiones vinculadas por staff_id
      await syncStaffToUser({ ...req.body, id, status: cleanStatus }, oldRecord);

      // Suspensión / reactivación automática de cuotas de Préstale según estado laboral
      try {
        await handleEmployeeStatusChangeForLoans(pool, {
          employeeId: parseInt(id, 10),
          oldStatus: oldRecord.status,
          newStatus: cleanStatus,
          actorName: req.authUser?.nombre || 'RRHH'
        });
      } catch (loanStatusErr) {
        console.warn('[PRESTALE STATUS SYNC WARN]:', loanStatusErr.message);
      }

      res.json({ success: true, message: 'Ficha actualizada correctamente' });
    } catch (err) {
      console.error('Error updating staff record:', err);
      res.status(500).json({ error: err.message });
    }
  };

  const handleDeleteStaff = async (req, res) => {
    try {
      const { id } = req.params;
      const force = req.query.force === 'true';

      const [staffRows] = await pool.query('SELECT id, nombre FROM staff_records WHERE id = ?', [id]);
      if (staffRows.length === 0) {
        return res.status(404).json({ error: 'Colaborador no encontrado' });
      }

      if (!force) {
        const checks = [
          { table: 'employee_commissions_log', col: 'employee_id', label: 'comisiones' },
          { table: 'attendance_logs', col: 'employee_id', label: 'asistencia' },
          { table: 'payroll_items', col: 'employee_id', label: 'nómina' }
        ];
        const refs = [];
        for (const ch of checks) {
          try {
            const [cntRows] = await pool.query(`SELECT COUNT(*) as cnt FROM ${ch.table} WHERE ${ch.col} = ?`, [id]);
            if (cntRows[0]?.cnt > 0) refs.push(`${cntRows[0].cnt} registro(s) de ${ch.label}`);
          } catch (e) {}
        }
        if (refs.length > 0) {
          return res.status(400).json({
            error: `No se recomienda eliminar porque tiene historial (${refs.join(', ')}). Cambie su estado a "Baja / Renuncia" (Inactivo).`,
            has_history: true
          });
        }
      }

      // Cerrar sesiones únicamente para usuarios enlazados explícitamente mediante staff_id
      await pool.query(
        'UPDATE user_sessions s JOIN users u ON s.user_id = u.id SET s.is_active = 0 WHERE u.staff_id = ?',
        [id]
      );

      await pool.query('DELETE FROM staff_records WHERE id = ?', [id]);
      res.json({ success: true, message: 'Colaborador eliminado y sesiones vinculadas revocadas' });
    } catch (err) {
      console.error('Error deleting staff record:', err);
      res.status(500).json({ error: err.message });
    }
  };

  // Staff Positions (Cargos & Funciones)
  let isPositionsInitialized = false;
  const ensurePositionsTable = async () => {
    if (isPositionsInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS staff_positions (
          id INT AUTO_INCREMENT PRIMARY KEY,
          name VARCHAR(100) NOT NULL UNIQUE,
          description VARCHAR(255) NULL,
          base_salary DECIMAL(10,2) DEFAULT 0.00,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Seed standard positions ONLY if the table is completely empty (first time run)
      const [existing] = await pool.query('SELECT COUNT(*) as count FROM staff_positions');
      if (existing && existing[0] && existing[0].count === 0) {
        const standardPositions = [
          ['Peluquera', 'Estilista / Especialista en cabello y secado', 18000.00],
          ['Lava pelo', 'Lavado, tratamientos capilares y asistencia', 18421.00],
          ['Manicurista', 'Cuidado y diseño de uñas', 15351.00],
          ['Encargada', 'Supervisión de operaciones y caja', 20000.00],
          ['Recepcionista', 'Atención al cliente, cobro y agendamiento', 18000.00],
          ['Cajera', 'Facturación y arqueo de caja', 18000.00]
        ];
        for (const [name, desc, sal] of standardPositions) {
          await pool.query(
            `INSERT IGNORE INTO staff_positions (name, description, base_salary) VALUES (?, ?, ?)`,
            [name, desc, sal]
          );
        }
      }

      isPositionsInitialized = true;
    } catch (err) {
      console.warn('[RRHH POSITIONS INIT]', err.message);
    }
  };

  const handleGetPositions = async (req, res) => {
    try {
      await ensurePositionsTable();
      const [rows] = await pool.query(`
        SELECT 
          sp.id,
          sp.name,
          sp.description,
          sp.base_salary,
          sp.created_at,
          COALESCE(st.staff_count, 0) as staff_count
        FROM staff_positions sp
        LEFT JOIN (
          SELECT TRIM(LOWER(posicion)) as pos_clean, COUNT(*) as staff_count
          FROM staff_records
          WHERE status IS NULL OR status = '' OR status = 'Activo' OR status = 'Active' OR status = 'En Licencia' OR status = 'Licencia' OR status = 'Vacaciones'
          GROUP BY TRIM(LOWER(posicion))
        ) st ON TRIM(LOWER(sp.name)) = st.pos_clean
        ORDER BY 
          CASE 
            WHEN sp.name LIKE '%Peluquer%' THEN 1
            WHEN sp.name LIKE '%Lava%' THEN 2
            WHEN sp.name LIKE '%Manicur%' THEN 3
            WHEN sp.name LIKE '%Encargad%' THEN 4
            WHEN sp.name LIKE '%Recep%' THEN 5
            WHEN sp.name LIKE '%Cajer%' THEN 6
            ELSE 7
          END,
          sp.name ASC
      `);
      res.json(rows);
    } catch (err) {
      console.error('[GET POSITIONS ERROR]', err);
      res.status(500).json({ error: err.message });
    }
  };

  const handlePostPosition = async (req, res) => {
    try {
      await ensurePositionsTable();
      const { name, description, base_salary } = req.body;
      if (!name || !name.trim()) {
        return res.status(400).json({ error: 'El nombre del cargo o posición es requerido' });
      }
      const cleanName = name.trim();
      const cleanDesc = (description || '').trim();
      const cleanSalary = !isNaN(parseFloat(base_salary)) ? parseFloat(base_salary) : 0.00;

      const [result] = await pool.query(
        'INSERT INTO staff_positions (name, description, base_salary) VALUES (?, ?, ?)',
        [cleanName, cleanDesc, cleanSalary]
      );
      res.json({ id: result.insertId, name: cleanName, description: cleanDesc, base_salary: cleanSalary, success: true });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(400).json({ error: 'Ya existe un cargo o posición con ese nombre' });
      }
      console.error('[POST POSITION ERROR]', err);
      res.status(500).json({ error: err.message });
    }
  };

  const handlePutPosition = async (req, res) => {
    try {
      await ensurePositionsTable();
      const { id } = req.params;
      const { name, description, base_salary, old_name, sync_salaries } = req.body;
      if (!name || !name.trim()) {
        return res.status(400).json({ error: 'El nombre del cargo es requerido' });
      }
      const cleanName = name.trim();
      const cleanDesc = (description || '').trim();
      const cleanSalary = !isNaN(parseFloat(base_salary)) ? parseFloat(base_salary) : 0.00;

      let previousName = old_name;
      if (!previousName) {
        const [curr] = await pool.query('SELECT name FROM staff_positions WHERE id = ?', [id]);
        if (curr.length > 0) previousName = curr[0].name;
      }

      await pool.query(
        'UPDATE staff_positions SET name = ?, description = ?, base_salary = ? WHERE id = ?',
        [cleanName, cleanDesc, cleanSalary, id]
      );

      // If name changed, propagate to staff_records
      if (previousName && previousName !== cleanName) {
        await pool.query(
          'UPDATE staff_records SET posicion = ? WHERE posicion = ?',
          [cleanName, previousName]
        );
      }

      // Propagar salario base SOLO a colaboradores activos que NO sean de comisión pura
      if (sync_salaries === true || sync_salaries === 'true' || sync_salaries === undefined) {
        await pool.query(
          `UPDATE staff_records
           SET salario_base = ?
           WHERE (posicion = ? OR posicion = ?)
             AND COALESCE(tipo_salario, 'fijo_mas_comision') != 'comision_pura'
             AND COALESCE(status, 'Activo') != 'Inactivo'`,
          [cleanSalary, cleanName, previousName]
        );
      }

      res.json({ success: true, message: 'Cargo y fichas de colaboradores actualizados correctamente' });
    } catch (err) {
      console.error('[PUT POSITION ERROR]', err);
      res.status(500).json({ error: err.message });
    }
  };

  const handleDeletePosition = async (req, res) => {
    try {
      const { id } = req.params;
      const nameQuery = req.query.name ? String(req.query.name).trim() : null;
      const isNumeric = !isNaN(parseInt(id, 10)) && /^\d+$/.test(String(id).trim());
      
      let posName = nameQuery || null;
      let posId = null;

      if (isNumeric) {
        posId = parseInt(id, 10);
        const [rows] = await pool.query('SELECT id, name FROM staff_positions WHERE id = ?', [posId]);
        if (rows.length > 0) {
          posName = rows[0].name;
        }
      } else {
        const decoded = decodeURIComponent(id).trim();
        if (!posName) posName = decoded;
        const [rows] = await pool.query('SELECT id, name FROM staff_positions WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))', [posName]);
        if (rows.length > 0) {
          posId = rows[0].id;
        }
      }

      if (!posName && nameQuery) {
        posName = nameQuery;
      }

      if (posName && req.query.force !== 'true') {
        const [staffCount] = await pool.query('SELECT COUNT(*) as cnt FROM staff_records WHERE LOWER(TRIM(posicion)) = LOWER(TRIM(?))', [posName]);
        if (staffCount[0] && staffCount[0].cnt > 0) {
          return res.status(400).json({ 
            error: `No se puede eliminar porque hay ${staffCount[0].cnt} colaborador(es) asignados a este cargo.`,
            staff_count: staffCount[0].cnt
          });
        }
      }

      if (posId) {
        await pool.query('DELETE FROM staff_positions WHERE id = ?', [posId]);
      }
      if (posName) {
        await pool.query('DELETE FROM staff_positions WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))', [posName]);
      }

      // If force delete, clear position in staff_records so no orphan positions or reactivation loops exist
      if (posName && req.query.force === 'true') {
        await pool.query('UPDATE staff_records SET posicion = "" WHERE LOWER(TRIM(posicion)) = LOWER(TRIM(?))', [posName]);
      }

      res.json({ success: true, message: 'Cargo eliminado correctamente' });
    } catch (err) {
      console.error('[DELETE POSITION ERROR]', err);
      res.status(500).json({ error: err.message });
    }
  };

  // Route handlers for direct /api mounting
  router.get('/employees', handleGetEmployees);
  router.post('/employees', handlePostEmployees);
  router.delete('/employees/:id', handleDeleteEmployees);

  router.get('/rrhh/staff', handleGetStaff);
  router.get('/rrhh/staff/:id/photo', handleGetStaffPhoto);
  router.get('/rrhh/staff/:id', handleGetStaffById);
  router.post('/rrhh/staff', handlePostStaff);
  router.put('/rrhh/staff/:id', handlePutStaff);
  router.delete('/rrhh/staff/:id', handleDeleteStaff);

  // Staff Positions endpoints
  router.get('/staff-positions', handleGetPositions);
  router.post('/staff-positions', handlePostPosition);
  router.put('/staff-positions/:id', handlePutPosition);
  router.delete('/staff-positions/:id', handleDeletePosition);

  // Aliases for /rrhh/positions
  router.get('/rrhh/positions', handleGetPositions);
  router.post('/rrhh/positions', handlePostPosition);
  router.put('/rrhh/positions/:id', handlePutPosition);
  router.delete('/rrhh/positions/:id', handleDeletePosition);

  return router;
}

module.exports = { createEmployeesRouter };


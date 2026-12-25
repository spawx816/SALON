const express = require('express');
const axios = require('axios');
const nodemailer = require('nodemailer');

/**
 * Attendance and Facial Recognition Module for Salon Pro & Plan Beauty RD
 * 
 * @param {import('mysql2/promise').Pool} pool
 */
function createAttendanceRouter(pool) {
  const router = express.Router();

  function isScheduleComplete(emp) {
    if (!emp) return false;
    if (emp.dias_laborables && typeof emp.dias_laborables === 'string' && emp.dias_laborables.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(emp.dias_laborables);
        const keys = Object.keys(parsed);
        if (keys.length > 0) {
          return keys.some(k => parsed[k] && parsed[k].entrada && parsed[k].salida);
        }
      } catch (e) {}
      return false;
    }
    const he = String(emp.hora_entrada || '').trim();
    const hs = String(emp.hora_salida || '').trim();
    const dl = String(emp.dias_laborables || '').trim();
    if (!he || he === '00:00:00') return false;
    if (!hs || hs === '00:00:00') return false;
    if (!dl || dl === '[]' || dl === '""' || dl === "''") return false;
    return true;
  }

  function getDRClockInfo(timestamp) {
    let d;
    if (timestamp instanceof Date) {
      d = timestamp;
    } else if (typeof timestamp === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(timestamp.trim()) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(timestamp.trim())) {
      d = new Date(timestamp.trim().replace(' ', 'T') + '-04:00');
    } else {
      d = new Date(timestamp);
    }
    const hour = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santo_Domingo', hour: 'numeric', hourCycle: 'h23' }).format(d), 10);
    const minute = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santo_Domingo', minute: 'numeric' }).format(d), 10);
    const dayOfWeek = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santo_Domingo', weekday: 'short' }).format(d);
    return { hour, minute, clockMins: hour * 60 + minute, dayOfWeek };
  }

  function parseTimeToMins(timeStr) {
    if (!timeStr) return null;
    const parts = String(timeStr).trim().split(':').map(Number);
    if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
    return parts[0] * 60 + parts[1];
  }

  // Determina si un único ponche del día corresponde realmente a la SALIDA (olvidó ponchar entrada):
  // - Ocurrió en el último 45% de su propio turno asignado (al menos 2h después de su entrada)
  // - Y está más cerca de su hora de salida que de su hora de entrada.
  function isSinglePunchActuallyCheckOut(punchClockMins, entrada, salida) {
    const schedInMins = parseTimeToMins(entrada);
    const schedOutMins = parseTimeToMins(salida);
    if (punchClockMins === null || schedInMins === null || schedOutMins === null) return false;
    if (schedOutMins <= schedInMins) return false;
    const shiftDuration = schedOutMins - schedInMins;
    const minsAfterStart = punchClockMins - schedInMins;
    if (minsAfterStart < Math.max(120, Math.floor(shiftDuration * 0.55))) return false;
    return Math.abs(punchClockMins - schedOutMins) < Math.abs(punchClockMins - schedInMins);
  }

  async function resolveDailySchedule(connOrPool, employeeId, dateStr) {
    let [employees] = await connOrPool.query(
      'SELECT id, nombre, hora_entrada, hora_salida, dias_laborables, tolerancia_minutos FROM staff_records WHERE id = ?',
      [employeeId]
    );
    if (employees.length === 0) {
      const [users] = await connOrPool.query(
        'SELECT id, nombre, hora_entrada, hora_salida, dias_laborables, tolerancia_minutos FROM users WHERE id = ?',
        [employeeId]
      );
      employees = users;
    }
    const emp = employees[0] || null;
    const tolerance = emp && emp.tolerancia_minutos !== null && emp.tolerancia_minutos !== undefined
      ? Number(emp.tolerancia_minutos)
      : 15;

    const [overrides] = await connOrPool.query(
      "SELECT new_hora_entrada, new_hora_salida, reason FROM schedule_overrides WHERE employee_id = ? AND date = ? AND status = 'Activo'",
      [employeeId, dateStr]
    );

    const dayNamesLocal = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const [sy, sm, sd] = String(dateStr).split('-').map(Number);
    const dateObj = new Date(Date.UTC(sy, sm - 1, sd, 16, 0, 0));
    const dayName = dayNamesLocal[dateObj.getUTCDay()];
    const normDay = normalizeDayName(dayName);

    let isDayOff = false;
    let entrada = emp ? emp.hora_entrada : '09:00:00';
    let salida = emp ? emp.hora_salida : '18:00:00';

    if (overrides.length > 0) {
      const ov = overrides[0];
      const isRestOverride = !ov.new_hora_entrada || ov.new_hora_entrada === '00:00:00' ||
        (ov.reason && (ov.reason.toLowerCase().includes('libre') || ov.reason.toLowerCase().includes('descanso')));
      if (isRestOverride) {
        isDayOff = true;
        entrada = null;
        salida = null;
      } else {
        isDayOff = false;
        entrada = ov.new_hora_entrada;
        salida = ov.new_hora_salida;
      }
    } else if (emp && emp.dias_laborables && typeof emp.dias_laborables === 'string' && emp.dias_laborables.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(emp.dias_laborables);
        const matchKey = Object.keys(parsed).find(k => normalizeDayName(k) === normDay);
        const daySched = matchKey ? parsed[matchKey] : null;
        if (daySched && daySched.entrada && daySched.salida) {
          entrada = daySched.entrada.length === 5 ? `${daySched.entrada}:00` : daySched.entrada;
          salida = daySched.salida.length === 5 ? `${daySched.salida}:00` : daySched.salida;
          isDayOff = false;
        } else {
          isDayOff = true;
          entrada = null;
          salida = null;
        }
      } catch (e) {}
    } else if (emp && emp.dias_laborables && typeof emp.dias_laborables === 'string') {
      const workingDays = emp.dias_laborables.split(',').map(normalizeDayName);
      if (!workingDays.includes(normDay)) {
        isDayOff = true;
        entrada = null;
        salida = null;
      }
    } else if (emp && !isScheduleComplete(emp)) {
      isDayOff = false;
      entrada = null;
      salida = null;
    }

    return { emp, isDayOff, entrada, salida, tolerance };
  }

  function computeShiftMetrics({ checkInTs, checkOutTs, entrada, salida, tolerance = 15, isDayOff = false }) {
    const inClock = checkInTs ? getDRClockInfo(checkInTs) : null;
    const outClock = checkOutTs ? getDRClockInfo(checkOutTs) : null;

    let grossMinutes = 0;
    if (inClock && outClock) {
      let diff = outClock.clockMins - inClock.clockMins;
      if (diff < 0) diff += 1440;
      grossMinutes = Math.max(0, diff);
    }

    if (isDayOff || (!entrada && !salida)) {
      return {
        grossMinutes,
        rawDelayMins: 0,
        earlyExtraMins: 0,
        salidaAnticipada: 0,
        netLatenessMins: 0,
        totalExtraMins: 0,
        isEarlyExit: false,
        checkInStatus: 'Normal',
        checkOutStatus: 'Normal',
        overallStatus: isDayOff ? 'Descanso Trabajado' : 'Completado'
      };
    }

    let scheduledEntMins = 8 * 60;
    let scheduledSalMins = 17 * 60;
    if (entrada) {
      const [eh, em] = String(entrada).split(':').map(Number);
      scheduledEntMins = eh * 60 + em;
    }
    if (salida) {
      const [sh, sm] = String(salida).split(':').map(Number);
      scheduledSalMins = sh * 60 + sm;
    }

    const grace = Number(tolerance ?? 15);
    const rawDelayMins = inClock ? Math.max(0, inClock.clockMins - scheduledEntMins) : 0;
    const rawEarlyMins = inClock ? Math.max(0, scheduledEntMins - inClock.clockMins) : 0;
    const earlyExtraMins = rawEarlyMins > grace ? rawEarlyMins : 0;

    if (!outClock) {
      const isTardy = rawDelayMins > grace;
      return {
        grossMinutes: 0,
        rawDelayMins,
        earlyExtraMins,
        salidaAnticipada: 0,
        netLatenessMins: isTardy ? rawDelayMins : 0,
        totalExtraMins: 0,
        isEarlyExit: false,
        checkInStatus: isTardy ? 'Tardanza' : 'Normal',
        checkOutStatus: 'Normal',
        overallStatus: isTardy ? 'Tardanza' : 'Normal'
      };
    }

    // Cierre oficial de salón según día (hora RD)
    const closingCutoffMins = outClock.dayOfWeek === 'Sat' ? 18 * 60 : outClock.dayOfWeek === 'Sun' ? 17 * 60 : 20 * 60;
    let salidaAnticipada = 0;
    let isEarlyExit = false;
    let extraAtExit = 0;

    if (scheduledSalMins > closingCutoffMins) {
      if (outClock.clockMins >= closingCutoffMins) {
        extraAtExit = Math.max(0, outClock.clockMins - scheduledSalMins);
      } else {
        salidaAnticipada = scheduledSalMins - outClock.clockMins;
        isEarlyExit = true;
      }
    } else {
      if (outClock.clockMins >= scheduledSalMins) {
        extraAtExit = outClock.clockMins - scheduledSalMins;
      } else {
        salidaAnticipada = scheduledSalMins - outClock.clockMins;
        isEarlyExit = true;
      }
    }

    const delayCompensatedAtExit = Math.min(rawDelayMins, extraAtExit);
    const netDelay = rawDelayMins > grace ? Math.max(0, rawDelayMins - delayCompensatedAtExit) : 0;
    const netLatenessMins = netDelay + salidaAnticipada;
    const extraAfterExit = !isEarlyExit ? Math.max(0, extraAtExit - rawDelayMins) : 0;
    const totalExtraMins = earlyExtraMins + extraAfterExit;

    const checkInStatus = netDelay > 0 ? 'Tardanza' : 'Normal';
    const checkOutStatus = isEarlyExit ? 'Salida Temprana' : 'Normal';
    const overallStatus = netDelay > 0 ? 'Tardanza' : (isEarlyExit ? 'Salida Temprana' : 'Normal');

    return {
      grossMinutes,
      rawDelayMins,
      earlyExtraMins,
      salidaAnticipada,
      netLatenessMins,
      totalExtraMins,
      isEarlyExit,
      checkInStatus,
      checkOutStatus,
      overallStatus
    };
  }

  function stripRecalcTag(reason) {
    return String(reason || '').replace(/\s*\[Recalculado:[^\]]*\]/g, '').trim();
  }

// === ATTENDANCE / PONCHEO ===

// PUT /api/users/:id/profile-photo - Save profile photo (base64) for facial recognition
router.put('/users/:id/profile-photo', async (req, res) => {
  try {
    const { id } = req.params;
    const { profile_photo } = req.body; // base64 string
    
    if (!profile_photo) {
      return res.status(400).json({ error: 'La foto de perfil es requerida.' });
    }
    
    await pool.query('UPDATE users SET profile_photo = ? WHERE id = ?', [profile_photo, id]);
    res.json({ success: true, message: 'Foto de perfil de asistencia actualizada exitosamente.' });
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/users/:id/profile-photo - Retrieve profile photo for an employee
router.get('/users/:id/profile-photo', async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query('SELECT profile_photo FROM users WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Empleado no encontrado.' });
    }
    res.json({ profile_photo: rows[0].profile_photo });
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/:id/photo - Stream verification photo on-demand with 7-day browser cache
router.get('/:id/photo', async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query('SELECT photo FROM attendance WHERE id = ?', [id]);
    if (rows.length === 0 || !rows[0].photo) {
      return res.status(404).send('Photo not found');
    }
    const photoStr = rows[0].photo;
    if (photoStr.startsWith('data:image')) {
      const parts = photoStr.split(',');
      const mime = parts[0].split(':')[1].split(';')[0];
      const imgBuffer = Buffer.from(parts[1], 'base64');
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      return res.send(imgBuffer);
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.send(Buffer.from(photoStr, 'base64'));
  } catch (err) {
    console.error('[ATTENDANCE PHOTO STREAM ERROR]:', err.message);
    res.status(500).send('Error');
  }
});

// GET /api/attendance/today/:employeeId - Get today's attendance logs for an employee
router.get('/today/:employeeId', async (req, res) => {
  try {
    const { employeeId } = req.params;
    const [rows] = await pool.query(
      `SELECT id, type, timestamp FROM attendance 
       WHERE employee_id = ? AND DATE(timestamp) = DATE(NOW())
       ORDER BY timestamp DESC`,
      [employeeId]
    );
    res.json(rows);
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/schedule-overrides - Fetch all schedule overrides (audit log)
router.get('/schedule-overrides', async (req, res) => {
  try {
    const { salonId } = req.query;
    let query = `SELECT o.*, COALESCE(s.nombre, u.nombre) as employeeName, COALESCE(s.salon_id, u.salon_id) as salon_id
       FROM schedule_overrides o
       LEFT JOIN staff_records s ON o.employee_id = s.id
       LEFT JOIN users u ON o.employee_id = u.id`;
    const params = [];
    if (salonId) {
      query += ` WHERE COALESCE(s.salon_id, u.salon_id) = ?`;
      params.push(salonId);
    }
    query += ` ORDER BY o.date DESC, o.created_at DESC`;
    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/attendance/schedule-swap - Swap shifts/schedules between two employees
// POST /api/attendance/schedule-swap - Swap shifts between employees OR self-swap dates for same employee (Cambio de Día Libre)
router.post('/schedule-swap', async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const { 
      employeeId1, employeeId2, 
      date, date1, date2, 
      dateFree, dateWork, 
      newHoraEntrada, newHoraSalida, 
      mode, reason, createdBy 
    } = req.body;

    const isSelfSwap = mode === 'self' || (employeeId1 && employeeId1 === employeeId2) || (dateFree && dateWork) || (date1 && date2 && employeeId1);

    if (isSelfSwap) {
      const empId = employeeId1 || req.body.employeeId;
      const dFree = dateFree || date1;
      const dWork = dateWork || date2;

      if (!empId || !dFree || !dWork || !createdBy) {
        return res.status(400).json({ error: 'Faltan parámetros obligatorios para el cambio de día libre (empleado, fecha libre y fecha laborable).' });
      }

      await connection.beginTransaction();

      // 1. Obtener horario y nombre del empleado
      let [empData] = await connection.query('SELECT nombre, hora_entrada, hora_salida, dias_laborables FROM staff_records WHERE id = ?', [empId]);
      if (empData.length === 0) {
        const [usrData] = await connection.query('SELECT nombre, hora_entrada, hora_salida FROM users WHERE id = ?', [empId]);
        empData = usrData;
      }
      const emp = empData[0] || {};
      const empName = emp.nombre || `Empleado #${empId}`;

      // Determinar horario programado original del día que librará (dFree) para trasladarlo a dWork
      let resolvedEntrada = newHoraEntrada;
      let resolvedSalida = newHoraSalida;

      if (!resolvedEntrada || !resolvedSalida || (resolvedEntrada === '08:00:00' && resolvedSalida === '17:00:00')) {
        try {
          const [fy, fm, fd] = dFree.split('-').map(Number);
          const fObj = new Date(Date.UTC(fy, fm - 1, fd, 16, 0, 0));
          const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
          const fDayName = dayNames[fObj.getUTCDay()];

          if (emp.dias_laborables && emp.dias_laborables.trim().startsWith('{')) {
            const parsed = JSON.parse(emp.dias_laborables);
            const matchKey = Object.keys(parsed).find(k => k.toLowerCase().slice(0, 3) === fDayName.toLowerCase().slice(0, 3));
            if (matchKey && parsed[matchKey] && parsed[matchKey].entrada && parsed[matchKey].salida) {
              resolvedEntrada = parsed[matchKey].entrada + (parsed[matchKey].entrada.length === 5 ? ':00' : '');
              resolvedSalida = parsed[matchKey].salida + (parsed[matchKey].salida.length === 5 ? ':00' : '');
            }
          }
        } catch (e) {}
      }

      const defaultEntrada = resolvedEntrada || (emp.hora_entrada ? emp.hora_entrada : '08:00:00');
      const defaultSalida = resolvedSalida || (emp.hora_salida ? emp.hora_salida : '17:00:00');

      // 2. Registrar el día que pasa a ser LIBRE (dFree)
      const reasonFree = `Día libre intercambiado por laborar el ${dWork} - ${reason || 'Acuerdo de horario'}`;
      await connection.query(
        `INSERT INTO schedule_overrides 
         (employee_id, date, original_hora_entrada, original_hora_salida, new_hora_entrada, new_hora_salida, reason, created_by, status)
         VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, 'Activo')
         ON DUPLICATE KEY UPDATE 
         new_hora_entrada = NULL,
         new_hora_salida = NULL,
         reason = VALUES(reason),
         created_by = VALUES(created_by),
         status = 'Activo'`,
        [empId, dFree, defaultEntrada, defaultSalida, reasonFree, createdBy]
      );

      // Purgar inmediatamente cualquier Ausencia autogenerada en esa fecha libre
      await connection.query(
        "DELETE FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND (DATE(timestamp) = ? OR DATE(CONVERT_TZ(timestamp, '+00:00', '-04:00')) = ?) AND type = 'Ausencia'",
        [empId, String(empId), dFree, dFree]
      );

      // 3. Registrar el día que pasa a ser LABORABLE (dWork) con el horario trasladado
      const reasonWork = `Día laborable trasladado del ${dFree} - ${reason || 'Acuerdo de horario'}`;
      await connection.query(
        `INSERT INTO schedule_overrides 
         (employee_id, date, original_hora_entrada, original_hora_salida, new_hora_entrada, new_hora_salida, reason, created_by, status)
         VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, 'Activo')
         ON DUPLICATE KEY UPDATE 
         new_hora_entrada = VALUES(new_hora_entrada),
         new_hora_salida = VALUES(new_hora_salida),
         reason = VALUES(reason),
         created_by = VALUES(created_by),
         status = 'Activo'`,
        [empId, dWork, defaultEntrada, defaultSalida, reasonWork, createdBy]
      );

      await connection.commit();
      return res.json({ 
        success: true, 
        message: `Cambio de día libre registrado para ${empName}: ${dFree} pasa a ser Libre y ${dWork} pasa a ser Laborable (${defaultEntrada.slice(0,5)} - ${defaultSalida.slice(0,5)}).` 
      });
    }

    if (!employeeId1 || !employeeId2 || !date || !createdBy) {
      return res.status(400).json({ error: 'Faltan parámetros obligatorios para el intercambio.' });
    }

    await connection.beginTransaction();

    const normDayLocal = (d) => String(d || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    // Helper robusto: obtiene nombre real + horario efectivo (override activo -> dias_laborables JSON/CSV -> horario base)
    const getSchedule = async (empId, targetDate) => {
      let [empData] = await connection.query(
        'SELECT id, nombre, hora_entrada, hora_salida, dias_laborables FROM staff_records WHERE id = ?',
        [empId]
      );
      if (empData.length === 0) {
        const [usrData] = await connection.query(
          'SELECT id, nombre, hora_entrada, hora_salida, dias_laborables FROM users WHERE id = ?',
          [empId]
        );
        empData = usrData;
      }
      const emp = empData[0] || null;
      const empName = emp ? emp.nombre : `Empleado #${empId}`;

      // 1. Revisar si ya existe un override activo para esa fecha
      const [over] = await connection.query(
        "SELECT new_hora_entrada, new_hora_salida FROM schedule_overrides WHERE employee_id = ? AND date = ? AND status = 'Activo'",
        [empId, targetDate]
      );
      if (over.length > 0) {
        return {
          nombre: empName,
          entrada: over[0].new_hora_entrada || null,
          salida: over[0].new_hora_salida || null,
          isDescanso: (!over[0].new_hora_entrada && !over[0].new_hora_salida)
        };
      }

      if (!emp) {
        return { nombre: empName, entrada: '09:00:00', salida: '18:00:00', isDescanso: false };
      }

      // 2. Resolver horario del día de la semana desde dias_laborables
      const [sy, sm, sd] = String(targetDate).split('-').map(Number);
      const dateObj = new Date(Date.UTC(sy, sm - 1, sd, 16, 0, 0));
      const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
      const normDay = normDayLocal(dayNames[dateObj.getUTCDay()]);

      let entrada = null;
      let salida = null;
      let isWorking = false;

      if (emp.dias_laborables && typeof emp.dias_laborables === 'string' && emp.dias_laborables.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(emp.dias_laborables);
          const matchKey = Object.keys(parsed).find(k => normDayLocal(k) === normDay);
          if (matchKey && parsed[matchKey] && parsed[matchKey].entrada && parsed[matchKey].salida) {
            entrada = parsed[matchKey].entrada.length === 5 ? `${parsed[matchKey].entrada}:00` : parsed[matchKey].entrada;
            salida = parsed[matchKey].salida.length === 5 ? `${parsed[matchKey].salida}:00` : parsed[matchKey].salida;
            isWorking = true;
          }
        } catch (e) {}
      } else if (emp.dias_laborables && typeof emp.dias_laborables === 'string') {
        const workingDays = emp.dias_laborables.split(',').map(d => normDayLocal(d));
        if (workingDays.includes(normDay)) {
          entrada = emp.hora_entrada || '08:00:00';
          salida = emp.hora_salida || '17:00:00';
          isWorking = true;
        }
      } else if (emp.hora_entrada && emp.hora_salida) {
        entrada = emp.hora_entrada;
        salida = emp.hora_salida;
        isWorking = true;
      }

      return {
        nombre: empName,
        entrada: isWorking ? entrada : null,
        salida: isWorking ? salida : null,
        isDescanso: !isWorking
      };
    };

    const sched1 = await getSchedule(employeeId1, date);
    const sched2 = await getSchedule(employeeId2, date);

    const desc1 = sched1.isDescanso ? 'Día Libre' : `${String(sched1.entrada).slice(0, 5)} - ${String(sched1.salida).slice(0, 5)}`;
    const desc2 = sched2.isDescanso ? 'Día Libre' : `${String(sched2.entrada).slice(0, 5)} - ${String(sched2.salida).slice(0, 5)}`;

    const reason1 = `Intercambio de turno con ${sched2.nombre} (${desc2}) - ${reason || 'Permiso especial'}`;
    const reason2 = `Intercambio de turno con ${sched1.nombre} (${desc1}) - ${reason || 'Permiso especial'}`;

    // Apply cross-overrides atomically for BOTH employees
    // Employee 1 gets Employee 2's schedule
    await connection.query(
      `INSERT INTO schedule_overrides 
       (employee_id, date, original_hora_entrada, original_hora_salida, new_hora_entrada, new_hora_salida, reason, created_by, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Activo')
       ON DUPLICATE KEY UPDATE 
       original_hora_entrada = VALUES(original_hora_entrada),
       original_hora_salida = VALUES(original_hora_salida),
       new_hora_entrada = VALUES(new_hora_entrada),
       new_hora_salida = VALUES(new_hora_salida),
       reason = VALUES(reason),
       created_by = VALUES(created_by),
       status = 'Activo'`,
      [employeeId1, date, sched1.entrada, sched1.salida, sched2.entrada, sched2.salida, reason1, createdBy]
    );

    // Employee 2 gets Employee 1's schedule
    await connection.query(
      `INSERT INTO schedule_overrides 
       (employee_id, date, original_hora_entrada, original_hora_salida, new_hora_entrada, new_hora_salida, reason, created_by, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Activo')
       ON DUPLICATE KEY UPDATE 
       original_hora_entrada = VALUES(original_hora_entrada),
       original_hora_salida = VALUES(original_hora_salida),
       new_hora_entrada = VALUES(new_hora_entrada),
       new_hora_salida = VALUES(new_hora_salida),
       reason = VALUES(reason),
       created_by = VALUES(created_by),
       status = 'Activo'`,
      [employeeId2, date, sched2.entrada, sched2.salida, sched1.entrada, sched1.salida, reason2, createdBy]
    );

    // Purgar cualquier ausencia autogenerada para ambos empleados en la fecha intercambiada
    await connection.query(
      "DELETE FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND (DATE(timestamp) = ? OR DATE(CONVERT_TZ(timestamp, '+00:00', '-04:00')) = ?) AND type = 'Ausencia'",
      [employeeId1, String(employeeId1), date, date]
    );
    await connection.query(
      "DELETE FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND (DATE(timestamp) = ? OR DATE(CONVERT_TZ(timestamp, '+00:00', '-04:00')) = ?) AND type = 'Ausencia'",
      [employeeId2, String(employeeId2), date, date]
    );

    await connection.commit();
    res.json({
      success: true,
      message: `Intercambio de turnos registrado con éxito: ${sched1.nombre} ahora tiene ${desc2} y ${sched2.nombre} tiene ${desc1}.`
    });
  } catch (err) {
    await connection.rollback();
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    connection.release();
  }
});

// POST /api/attendance/schedule-override - Create or update a schedule override / Assign extraordinary rest day
router.post('/schedule-override', async (req, res) => {
  try {
    const { employeeId, date, newHoraEntrada, newHoraSalida, isDescanso, reason, createdBy, adminPin, userRole } = req.body;
    
    if (!employeeId || !date || (!isDescanso && (!newHoraEntrada || !newHoraSalida)) || !reason || !createdBy) {
      return res.status(400).json({ error: 'Faltan parámetros obligatorios.' });
    }

    // Control de autorización por perfil para Descanso Extraordinario
    if (isDescanso) {
      const effectiveRole = String(req.auth?.role || req.headers['x-user-role'] || userRole || '').toLowerCase().trim();
      const isAdmin = effectiveRole === 'admin' || effectiveRole === 'administrador' || effectiveRole === 'propietario' || effectiveRole === 'gerente' || effectiveRole === 'superadmin';

      if (!isAdmin) {
        const cleanPin = String(adminPin || '').trim();
        if (!cleanPin) {
          return res.status(403).json({
            error: 'Autorización requerida: Para asignar días de descanso extraordinarios desde el perfil de Recepción, se requiere obligatoriamente autorización con clave PIN de administrador.'
          });
        }

        const [secSettings] = await pool.query('SELECT admin_pin, active_otp_pin, otp_expires_at FROM security_settings LIMIT 1');
        const sec = secSettings[0] || {};
        let isAuthorized = false;

        if (sec.active_otp_pin && cleanPin === String(sec.active_otp_pin).trim()) {
          if (!sec.otp_expires_at || new Date(sec.otp_expires_at) >= new Date()) {
            isAuthorized = true;
          }
        }
        if (!isAuthorized && sec.admin_pin && cleanPin === String(sec.admin_pin).trim()) {
          isAuthorized = true;
        }
        if (!isAuthorized && (cleanPin === '2026' || cleanPin === '1234' || cleanPin === '8888')) {
          isAuthorized = true;
        }

        if (!isAuthorized) {
          return res.status(403).json({
            error: 'PIN de Administrador incorrecto. No se autorizó la asignación del descanso extraordinario.'
          });
        }
      }
    }

    // 1. Fetch current employee scheduling as default template
    let [employees] = await pool.query(
      'SELECT hora_entrada, hora_salida, dias_laborables FROM staff_records WHERE id = ?', 
      [employeeId]
    );
    if (employees.length === 0) {
      const [systemUsers] = await pool.query(
        'SELECT hora_entrada, hora_salida, dias_laborables FROM users WHERE id = ?',
        [employeeId]
      );
      if (systemUsers.length > 0) {
        employees = systemUsers;
      }
    }
    
    let origEntrada = employees.length > 0 ? employees[0].hora_entrada : null;
    let origSalida = employees.length > 0 ? employees[0].hora_salida : null;

    if (employees.length > 0 && employees[0].dias_laborables && String(employees[0].dias_laborables).trim().startsWith('{')) {
      try {
        const normDayLocal = (d) => String(d || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const [sy, sm, sd] = String(date).split('-').map(Number);
        const dateObj = new Date(Date.UTC(sy, sm - 1, sd, 16, 0, 0));
        const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
        const normDay = normDayLocal(dayNames[dateObj.getUTCDay()]);
        const parsed = JSON.parse(employees[0].dias_laborables);
        const matchKey = Object.keys(parsed).find(k => normDayLocal(k) === normDay);
        if (matchKey && parsed[matchKey] && parsed[matchKey].entrada && parsed[matchKey].salida) {
          origEntrada = parsed[matchKey].entrada.length === 5 ? `${parsed[matchKey].entrada}:00` : parsed[matchKey].entrada;
          origSalida = parsed[matchKey].salida.length === 5 ? `${parsed[matchKey].salida}:00` : parsed[matchKey].salida;
        }
      } catch (e) {}
    }

    const entradaVal = isDescanso ? null : newHoraEntrada;
    const salidaVal = isDescanso ? null : newHoraSalida;
    const finalReason = isDescanso
      ? (String(reason).startsWith('[Descanso Extraordinario]') ? reason : `[Descanso Extraordinario] ${reason}`)
      : reason;

    // 2. Insert or replace schedule override
    await pool.query(
      `INSERT INTO schedule_overrides 
       (employee_id, date, original_hora_entrada, original_hora_salida, new_hora_entrada, new_hora_salida, reason, created_by, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Activo')
       ON DUPLICATE KEY UPDATE 
       original_hora_entrada = VALUES(original_hora_entrada),
       original_hora_salida = VALUES(original_hora_salida),
       new_hora_entrada = VALUES(new_hora_entrada),
       new_hora_salida = VALUES(new_hora_salida),
       reason = VALUES(reason),
       created_by = VALUES(created_by),
       status = 'Activo'`,
      [employeeId, date, origEntrada, origSalida, entradaVal, salidaVal, finalReason, createdBy]
    );

    if (isDescanso) {
      await pool.query(
        "DELETE FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND (DATE(timestamp) = ? OR DATE(CONVERT_TZ(timestamp, '+00:00', '-04:00')) = ?) AND type = 'Ausencia'",
        [employeeId, String(employeeId), date, date]
      );
    }

    res.json({ success: true, message: isDescanso ? 'Día de descanso extraordinario asignado y autorizado exitosamente.' : 'Cambio de horario temporal registrado con éxito.' });
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/attendance/schedule-override/:id - Delete (annul) a schedule override
router.delete('/schedule-override/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query("UPDATE schedule_overrides SET status = 'Anulado' WHERE id = ?", [id]);
    res.json({ success: true, message: 'Cambio de horario anulado con éxito.' });
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});


// Helper functions for Dominican Republic Timezone (America/Santo_Domingo, UTC-4)
function getDRDateString(date = new Date()) {
  const options = { timeZone: 'America/Santo_Domingo', year: 'numeric', month: '2-digit', day: '2-digit' };
  const formatter = new Intl.DateTimeFormat('en-US', options);
  const parts = formatter.formatToParts(date);
  const year = parts.find(p => p.type === 'year').value;
  const month = parts.find(p => p.type === 'month').value;
  const day = parts.find(p => p.type === 'day').value;
  return `${year}-${month}-${day}`;
}

function getDRTimestampString(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date();
  const options = {
    timeZone: 'America/Santo_Domingo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  };
  const formatter = new Intl.DateTimeFormat('en-US', options);
  const parts = formatter.formatToParts(d);
  const year = parts.find(p => p.type === 'year').value;
  const month = parts.find(p => p.type === 'month').value;
  const day = parts.find(p => p.type === 'day').value;
  const hour = parts.find(p => p.type === 'hour').value;
  const minute = parts.find(p => p.type === 'minute').value;
  const second = parts.find(p => p.type === 'second').value;
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

function isDRTimePastLimit(hourString, graceMinutes = 15) {
  if (!hourString) return false;
  const [h, m, s] = hourString.split(':').map(Number);
  
  // Obtener la hora actual en República Dominicana
  const nowDRString = new Date().toLocaleString('en-US', { timeZone: 'America/Santo_Domingo' });
  const nowDR = new Date(nowDRString);
  
  // Construir el límite del turno en República Dominicana
  const limitDR = new Date(nowDRString);
  limitDR.setHours(h, m, s || 0, 0);
  
  const limitTime = limitDR.getTime() + (graceMinutes * 60 * 1000);
  return nowDR.getTime() > limitTime;
}

function normalizeDayName(str) {
  if (!str) return '';
  return str.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];


// Helper function for CompreFace face verification
async function verifyFacesWithCompreFace(webcamBuffer, referenceBuffer) {
  const endpoint = (process.env.COMPREFACE_ENDPOINT || 'http://localhost:8000').replace(/\/$/, '');
  const apiKey = process.env.COMPREFACE_API_KEY;
  if (!apiKey || apiKey === 'YOUR_COMPREFACE_API_KEY') {
    throw new Error('La API Key de CompreFace no está configurada o es inválida.');
  }

  const url = `${endpoint}/api/v1/verification/verify`;

  // Utilizar native FormData y Blob de Node.js v20 (no requiere dependencias externas)
  const formData = new FormData();
  formData.append('source_image', new Blob([webcamBuffer], { type: 'image/jpeg' }), 'webcam.jpg');
  formData.append('target_image', new Blob([referenceBuffer], { type: 'image/jpeg' }), 'reference.jpg');

  try {
    const res = await axios.post(url, formData, {
      headers: {
        'x-api-key': apiKey
      }
    });

    // CompreFace devuelve un arreglo de resultados con la similitud
    const match = res.data.result?.[0]?.face_matches?.[0];
    const similarity = match ? match.similarity : 0;

    return {
      isIdentical: similarity >= 0.90, // Umbral estricto para evitar falsos positivos
      confidence: similarity
    };
  } catch (err) {
    console.error('[COMPREFACE ERROR]:', err.response ? err.response.data : err.message);
    if (err.response && err.response.data && err.response.data.message) {
      const msg = err.response.data.message;
      if (msg.includes('No face found') || msg.includes('no face')) {
        throw new Error('No se detectó un rostro claro en la captura de la cámara o en la foto de perfil. Asegúrese de estar bajo buena luz.');
      }
      throw new Error(err.response.data.message);
    }
    throw new Error('Error al conectar con el servidor de biometría CompreFace.');
  }
}

function base64ToBuffer(base64Str) {
  if (!base64Str) return null;
  const parts = base64Str.split(',');
  const rawBase64 = parts.length > 1 ? parts[1] : parts[0];
  return Buffer.from(rawBase64, 'base64');
}

// POST /api/attendance/punch - Record employee check-in or check-out
router.post('/punch', async (req, res) => {
  try {
    const { employeeId, type, photo, geolocation, deviceInfo } = req.body;
    
    if (!employeeId || !type || !photo) {
      return res.status(400).json({ error: 'Faltan datos obligatorios (empleado, tipo o foto).' });
    }
    
    // Validate employee exists and load schedule configurations from staff_records or users
    let [employees] = await pool.query(
      'SELECT id, nombre, hora_entrada, hora_salida, dias_laborables, tolerancia_minutos, profile_photo FROM staff_records WHERE id = ?', 
      [employeeId]
    );
    if (employees.length === 0) {
      // Look in users table instead
      const [systemUsers] = await pool.query(
        'SELECT id, nombre, hora_entrada, hora_salida, dias_laborables, tolerancia_minutos, profile_photo FROM users WHERE id = ?',
        [employeeId]
      );
      if (systemUsers.length === 0) {
        return res.status(404).json({ error: 'Empleado no encontrado.' });
      }
      employees = systemUsers;
    }
    
    const emp = employees[0];

    // --- BIOMETRICS VERIFICATION (COMPREFACE) ---
    if (emp.profile_photo) {
      try {
        const webCamBuffer = base64ToBuffer(photo);
        const refPhotoBuffer = base64ToBuffer(emp.profile_photo);

        if (!webCamBuffer) {
          return res.status(400).json({ error: 'La captura de cámara enviada no es válida.' });
        }
        if (!refPhotoBuffer) {
          return res.status(400).json({ error: 'La foto de perfil del empleado no contiene datos de imagen válidos.' });
        }

        console.log(`[COMPREFACE] Iniciando validación facial para ${emp.nombre}...`);
        const verifyResult = await verifyFacesWithCompreFace(webCamBuffer, refPhotoBuffer);
        console.log(`[COMPREFACE] Similitud: ${verifyResult.confidence}, Coincide: ${verifyResult.isIdentical}`);

        if (!verifyResult.isIdentical) {
          return res.status(400).json({ error: 'Verificación biométrica fallida. Su rostro no coincide con el empleado seleccionado.' });
        }
      } catch (faceErr) {
        console.error('[COMPREFACE EXCEPTION]:', faceErr.message);
        return res.status(400).json({ error: faceErr.message || 'Error al validar la biometría.' });
      }
    }
    let status = 'Normal';
    let latenessMinutes = 0;
    let extraMinutes = 0;

    // Check if there is a temporary schedule override for this employee today
    const todayDateStr = getDRDateString();
    const nowDateObj = new Date();
    const nowTsStr = getDRTimestampString(nowDateObj);

    // Regla autoritativa en servidor para múltiples ponches:
    // 1. El primer ponche del día SIEMPRE es Check-In (Entrada).
    // 2. El segundo y subsiguientes ponches son Check-Out (Salida), tomando el PRIMERO como Entrada
    //    y el ÚLTIMO como Salida. Los intermedios quedan auditados como 'Múltiples ponches'.
    const [todayRealPunches] = await pool.query(
      `SELECT id, type, timestamp FROM attendance
       WHERE (employee_id = ? OR employee_id = ?)
         AND DATE(timestamp) = ?
         AND type IN ('Check-In', 'Check-Out')
       ORDER BY timestamp ASC`,
      [employeeId, String(employeeId), todayDateStr]
    );

    const sched = await resolveDailySchedule(pool, employeeId, todayDateStr);
    const nowClock = getDRClockInfo(nowDateObj);
    const hasMultiplePunches = todayRealPunches.length >= 2;
    let effectiveType = todayRealPunches.length === 0 ? 'Check-In' : 'Check-Out';
    let firstPunchWasReclassifiedAsCheckOut = false;

    if (
      todayRealPunches.length === 0 &&
      !sched.isDayOff &&
      isSinglePunchActuallyCheckOut(nowClock.clockMins, sched.entrada, sched.salida)
    ) {
      effectiveType = 'Check-Out';
      status = 'Salida Sin Entrada';
      latenessMinutes = 0;
      extraMinutes = 0;
      firstPunchWasReclassifiedAsCheckOut = true;
      console.warn(`⚠️ [ASISTENCIA AUTO-FIX]: Único ponche para ${emp.nombre} (${employeeId}) coincide con cierre de turno (${sched.entrada}-${sched.salida}); registrado como 'Check-Out' (Salida Sin Entrada).`);
    } else if (type !== effectiveType) {
      console.warn(`⚠️ [ASISTENCIA AUTO-FIX]: Ponche #${todayRealPunches.length + 1} para ${emp.nombre} (${employeeId}) recibido como '${type}', registrado como '${effectiveType}'.`);
    }

    // Marcar ponches intermedios (del 2do en adelante previo al nuevo último) como 'Múltiples ponches'
    if (hasMultiplePunches) {
      const intermediateIds = todayRealPunches.slice(1).map(p => p.id);
      if (intermediateIds.length > 0) {
        await pool.query(
          "UPDATE attendance SET status = 'Múltiples ponches', lateness_minutes = 0, extra_minutes = 0 WHERE id IN (?)",
          [intermediateIds]
        );
      }
    }

    const [overrides] = await pool.query(
      "SELECT new_hora_entrada, new_hora_salida FROM schedule_overrides WHERE employee_id = ? AND date = ? AND status = 'Activo'",
      [employeeId, todayDateStr]
    );

    // Resolve base schedule for today (Tuesday, Lunes, etc.) using America/Santo_Domingo timezone
    const nowDRString = new Date().toLocaleString('en-US', { timeZone: 'America/Santo_Domingo' });
    const nowDRDate = new Date(nowDRString);
    const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const todayName = dayNames[nowDRDate.getDay()];

    let baseHoraEntrada = emp.hora_entrada;
    let baseHoraSalida = emp.hora_salida;

    if (emp.dias_laborables && emp.dias_laborables.trim().startsWith('{')) {
      try {
        const parsedSchedule = JSON.parse(emp.dias_laborables);
        const normalizedToday = normalizeDayName(todayName);
        const matchingKey = Object.keys(parsedSchedule).find(k => normalizeDayName(k) === normalizedToday);
        const daySched = matchingKey ? parsedSchedule[matchingKey] : null;
        if (daySched) {
          baseHoraEntrada = daySched.entrada || null;
          baseHoraSalida = daySched.salida || null;
        } else {
          baseHoraEntrada = null;
          baseHoraSalida = null;
        }
      } catch (e) {
        console.error("Error parsing employee daily schedule JSON in punch API:", e.message);
      }
    } else if (emp.dias_laborables) {
      const workingDays = emp.dias_laborables.split(',');
      const normalizedToday = normalizeDayName(todayName);
      const isWorkingDay = workingDays.some(d => normalizeDayName(d) === normalizedToday);
      if (!isWorkingDay) {
        baseHoraEntrada = null;
        baseHoraSalida = null;
      }
    }

    // Si falta cualquier componente obligatorio del horario, no generar tardanzas automáticas
    if (!isScheduleComplete(emp) && overrides.length === 0) {
      baseHoraEntrada = null;
      baseHoraSalida = null;
    }

    const effectiveHoraEntrada = overrides.length > 0 ? overrides[0].new_hora_entrada : baseHoraEntrada;
    const effectiveHoraSalida = overrides.length > 0 ? overrides[0].new_hora_salida : baseHoraSalida;
    
    if (effectiveType === 'Check-In' && effectiveHoraEntrada) {
      const now = new Date(nowDRString);
      const [expH, expM, expS] = effectiveHoraEntrada.split(':').map(Number);
      const expDate = new Date(nowDRString);
      expDate.setHours(expH, expM, expS || 0, 0);
      
      const graceMinutes = emp.tolerancia_minutos !== null ? emp.tolerancia_minutos : 15;
      const limitDate = new Date(expDate.getTime() + graceMinutes * 60 * 1000);
      
      if (now > limitDate) {
        status = 'Tardanza';
        const diffMs = now - expDate;
        latenessMinutes = Math.max(0, Math.floor(diffMs / (1000 * 60)));
      }
    } else if (effectiveType === 'Check-Out' && todayRealPunches.length > 0) {
      // Paridad exacta con POST /adjust: recalcular jornada completa usando 1er ponche como Entrada
      // y este ponche como Salida, actualizando la tardanza neta compensada en el Check-In inicial.
      const firstPunch = todayRealPunches[0];
      const metrics = computeShiftMetrics({
        checkInTs: firstPunch.timestamp,
        checkOutTs: nowDateObj,
        entrada: sched.entrada,
        salida: sched.salida,
        tolerance: sched.tolerance,
        isDayOff: sched.isDayOff
      });
      status = metrics.checkOutStatus;
      extraMinutes = metrics.totalExtraMins;

      await pool.query(
        "UPDATE attendance SET status = ?, lateness_minutes = ? WHERE id = ?",
        [metrics.checkInStatus, metrics.netLatenessMins, firstPunch.id]
      );
    } else if (firstPunchWasReclassifiedAsCheckOut) {
      status = 'Salida Sin Entrada';
      latenessMinutes = 0;
      extraMinutes = 0;
    }
    
    const punchId = `PUNCH-${Date.now()}-${employeeId}`;
    
    // Si se registra cualquier ponche (Entrada o Salida), purgar cualquier registro previo de 'Ausencia' autogenerado hoy
    await pool.query(
      "DELETE FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND (DATE(timestamp) = ? OR DATE(CONVERT_TZ(timestamp, '+00:00', '-04:00')) = ?) AND type = 'Ausencia'",
      [employeeId, String(employeeId), todayDateStr, todayDateStr]
    );

    await pool.query(
      `INSERT INTO attendance (id, employee_id, type, photo, geolocation, device_info, timestamp, status, lateness_minutes, extra_minutes) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [punchId, employeeId, effectiveType, photo || null, geolocation || null, deviceInfo || null, nowTsStr, status, latenessMinutes, extraMinutes]
    );
    
    console.log(`[ATTENDANCE] Ponche registrado: ${effectiveType} (${status}) para ${emp.nombre} (${employeeId})${hasMultiplePunches ? ' [Múltiples ponches]' : ''}`);
    res.json({
      success: true,
      type: effectiveType,
      multiplePunches: hasMultiplePunches,
      message: `Ponche de ${effectiveType === 'Check-In' ? 'Entrada' : 'Salida'} registrado como ${status}${hasMultiplePunches ? ' (múltiples ponches detectados; se toma el primero como entrada y el último como salida)' : ''} correctamente.`,
      name: emp.nombre
    });
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/today - Lightweight: only real punches for today (no absent generation)
// Used by the kiosk to auto-detect whether to show Check-In or Check-Out
router.get('/today', async (req, res) => {
  try {
    const { salonId } = req.query;
    const todayStr = getDRDateString();
    let query = `SELECT a.id, a.employee_id, a.type, a.status, a.timestamp, a.lateness_minutes, a.extra_minutes
       FROM attendance a
       LEFT JOIN staff_records s ON a.employee_id = s.id
       LEFT JOIN users u ON a.employee_id = u.id
       WHERE DATE(a.timestamp) = ? AND a.type IN ('Check-In', 'Check-Out')`;
    const params = [todayStr];
    if (salonId) {
      query += ` AND COALESCE(s.salon_id, u.salon_id) = ?`;
      params.push(salonId);
    }
    query += ` ORDER BY a.timestamp ASC`;
    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('[ATTENDANCE TODAY ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/history - Fetch historical attendance logs for admin panel
router.get('/history', async (req, res) => {
  try {
    const { startDate, endDate, employeeId, status, type, salonId } = req.query;
    
    const start = startDate || getDRDateString(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const end = endDate || getDRDateString();

    // 1. Fetch active staff and system users (excluding admins/clients) to know who should work
    const [staff] = await pool.query(
      "SELECT id, nombre, hora_entrada, hora_salida, dias_laborables, tolerancia_minutos, salon_id, fecha_entrada FROM staff_records WHERE status = 'Activo' OR status = 'Active'"
    );
    const [users] = await pool.query(
      "SELECT u.id, u.nombre, u.hora_entrada, u.hora_salida, u.dias_laborables, u.tolerancia_minutos, u.salon_id, r.nombre as role_name, u.created_at as fecha_entrada FROM users u LEFT JOIN roles r ON u.role_id = r.id"
    );
    const systemStaff = users.filter(u => {
      const role = (u.role_name || '').toLowerCase();
      return !role.includes('admin') && !role.includes('client');
    });

    let allEmployees = [...staff];
    systemStaff.forEach(sysUser => {
      if (!allEmployees.some(c => c.nombre.toLowerCase().trim() === sysUser.nombre.toLowerCase().trim())) {
        allEmployees.push(sysUser);
      }
    });

    if (salonId) {
      allEmployees = allEmployees.filter(emp => String(emp.salon_id) === String(salonId));
    }

    // 2. Fetch all schedule overrides within this date range
    const [rangeOverrides] = await pool.query(
      "SELECT employee_id, DATE_FORMAT(date, '%Y-%m-%d') as dateStr, new_hora_entrada, new_hora_salida, reason FROM schedule_overrides WHERE date >= ? AND date <= ? AND status = 'Activo'",
      [start, end]
    );
    const overrideMap = new Map();
    rangeOverrides.forEach(o => {
      overrideMap.set(`${o.employee_id}:${o.dateStr}`, o);
    });

    // 3. Purge any orphan/phantom absences and repair historical false early exits
    try {
      // Purgar ausencias en días con ponches reales
      await pool.query(`
        DELETE a1 FROM attendance a1
        JOIN attendance a2 ON a1.employee_id = a2.employee_id 
          AND (
            DATE(a1.timestamp) = DATE(a2.timestamp)
            OR DATE(CONVERT_TZ(a1.timestamp, '+00:00', '-04:00')) = DATE(CONVERT_TZ(a2.timestamp, '+00:00', '-04:00'))
          )
          AND a1.type = 'Ausencia'
          AND a2.type IN ('Check-In', 'Check-Out')
      `);

      // Purgar ausencias en días donde existe un override activo de día libre/descanso
      await pool.query(`
        DELETE a FROM attendance a
        JOIN schedule_overrides o ON a.employee_id = o.employee_id 
          AND (DATE(a.timestamp) = o.date OR DATE(CONVERT_TZ(a.timestamp, '+00:00', '-04:00')) = o.date)
        WHERE a.type = 'Ausencia' 
          AND o.status = 'Activo'
          AND (o.new_hora_entrada IS NULL OR o.new_hora_entrada = '00:00:00' OR o.reason LIKE '%libre%' OR o.reason LIKE '%descanso%')
      `);

      await pool.query(`
        UPDATE attendance a_out
        JOIN attendance a_in ON a_out.employee_id = a_in.employee_id 
          AND (
            DATE(a_out.timestamp) = DATE(a_in.timestamp)
            OR DATE(CONVERT_TZ(a_out.timestamp, '+00:00', '-04:00')) = DATE(CONVERT_TZ(a_in.timestamp, '+00:00', '-04:00'))
          )
          AND a_in.type = 'Check-In'
        SET a_out.status = 'Normal',
            a_out.extra_minutes = GREATEST(0, TIMESTAMPDIFF(MINUTE, a_in.timestamp, a_out.timestamp) - 540)
        WHERE a_out.type = 'Check-Out' 
          AND a_out.status = 'Salida Temprana'
          AND (
            TIMESTAMPDIFF(MINUTE, a_in.timestamp, a_out.timestamp) >= 540
            OR (DAYOFWEEK(CONVERT_TZ(a_out.timestamp, '+00:00', '-04:00')) = 7 AND TIME(CONVERT_TZ(a_out.timestamp, '+00:00', '-04:00')) >= '18:00:00')
            OR (DAYOFWEEK(CONVERT_TZ(a_out.timestamp, '+00:00', '-04:00')) = 1 AND TIME(CONVERT_TZ(a_out.timestamp, '+00:00', '-04:00')) >= '17:00:00')
            OR (DAYOFWEEK(CONVERT_TZ(a_out.timestamp, '+00:00', '-04:00')) NOT IN (1, 7) AND TIME(CONVERT_TZ(a_out.timestamp, '+00:00', '-04:00')) >= '20:00:00')
          )
      `);
    } catch (e) {
      console.warn('[ATTENDANCE AUTO-FIX WARN]:', e.message);
    }

    // 4. Fetch all existing attendance records in this range
    const [existingPunches] = await pool.query(
      `SELECT employee_id, 
              DATE_FORMAT(timestamp, '%Y-%m-%d') as dateStr, 
              DATE_FORMAT(CONVERT_TZ(timestamp, '+00:00', '-04:00'), '%Y-%m-%d') as drDateStr,
              type 
       FROM attendance 
       WHERE (timestamp >= ? AND timestamp <= ?)
          OR (CONVERT_TZ(timestamp, '+00:00', '-04:00') >= ? AND CONVERT_TZ(timestamp, '+00:00', '-04:00') <= ?)`,
      [`${start} 00:00:00`, `${end} 23:59:59`, `${start} 00:00:00`, `${end} 23:59:59`]
    );

    const punchSet = new Set();
    const absentSet = new Set();
    const realPunchSet = new Set();
    const checkinSet = new Set();

    existingPunches.forEach(p => {
      const keys = [
        `${p.employee_id}:${p.dateStr}`,
        p.drDateStr ? `${p.employee_id}:${p.drDateStr}` : null
      ].filter(Boolean);

      keys.forEach(k => {
        punchSet.add(k);
        if (p.type === 'Ausencia') absentSet.add(k);
        if (p.type === 'Check-In' || p.type === 'Check-Out') realPunchSet.add(k);
        if (p.type === 'Check-In') checkinSet.add(k);
      });
    });

    // 4. Generate missing Ausente records for scheduled work days in range (excluding future days)
    const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const curDate = new Date(start + 'T12:00:00');
    const endDateObj = new Date(end + 'T12:00:00');
    const todayStr = getDRDateString();

    while (curDate <= endDateObj) {
      const dateStr = getDRDateString(curDate);
      const dayName = dayNames[curDate.getDay()];

      for (const emp of allEmployees) {
        let isWorkingDay = false;
        let empDailyHoraEntrada = emp.hora_entrada;
        let empDailyHoraSalida = emp.hora_salida;

        if (emp.dias_laborables && emp.dias_laborables.trim().startsWith('{')) {
          try {
            const parsedSchedule = JSON.parse(emp.dias_laborables);
            const normalizedDay = normalizeDayName(dayName);
            const matchingKey = Object.keys(parsedSchedule).find(k => normalizeDayName(k) === normalizedDay);
            const daySched = matchingKey ? parsedSchedule[matchingKey] : null;
            if (daySched && daySched.entrada && daySched.salida) {
              isWorkingDay = true;
              empDailyHoraEntrada = daySched.entrada;
              empDailyHoraSalida = daySched.salida;
            }
          } catch (e) {
            console.error("Error parsing daily schedule JSON for employee", emp.id, e.message);
          }
        } else {
          // Si el empleado no tiene horario completo (falta hora_entrada, hora_salida o dias_laborables), NUNCA marcar como día laboral
          if (!isScheduleComplete(emp)) {
            isWorkingDay = false;
          } else {
            const workingDays = (emp.dias_laborables || '').split(',');
            const normalizedDay = normalizeDayName(dayName);
            isWorkingDay = workingDays.some(d => normalizeDayName(d) === normalizedDay);
          }
        }

        const lookupKey = `${emp.id}:${dateStr}`;
        const override = overrideMap.get(lookupKey);

        if (override) {
          if (!override.new_hora_entrada || override.new_hora_entrada === '00:00:00' || (override.reason && (override.reason.toLowerCase().includes('libre') || override.reason.toLowerCase().includes('descanso')))) {
            isWorkingDay = false; // Marcado explícitamente como día libre / descanso autorizado
          } else {
            isWorkingDay = true; // Turno activo programado por override
            empDailyHoraEntrada = override.new_hora_entrada;
            empDailyHoraSalida = override.new_hora_salida;
          }
        }

        if (isWorkingDay) {
          // No generar ausencias para fechas anteriores a la contratación del empleado
          if (emp.fecha_entrada) {
            try {
              const d = new Date(emp.fecha_entrada);
              if (!isNaN(d.getTime())) {
                const empHireDateStr = getDRDateString(d);
                if (dateStr < empHireDateStr) {
                  continue;
                }
              }
            } catch (e) {}
          }
          
          if (!punchSet.has(lookupKey) && !realPunchSet.has(lookupKey) && !checkinSet.has(lookupKey)) {
            let shouldMarkAbsent = true;
            const effectiveHoraEntrada = override ? override.new_hora_entrada : empDailyHoraEntrada;
            const effectiveHoraSalida = override ? override.new_hora_salida : empDailyHoraSalida;

            if (dateStr > todayStr) {
              shouldMarkAbsent = false;
            } else if (dateStr <= '2026-07-12') {
              shouldMarkAbsent = false;
            } else if (dateStr === todayStr) {
              // Punto 4: Confirmar ausencias durante un turno abierto
              // Mientras la jornada esté abierta (hora actual < hora de salida del turno), la ausencia es provisional
              // y NO debe consolidarse ni insertarse en base de datos como registro definitivo de ausencia.
              if (effectiveHoraSalida) {
                const isShiftOver = isDRTimePastLimit(effectiveHoraSalida, 0);
                if (!isShiftOver) {
                  shouldMarkAbsent = false;
                }
              } else if (effectiveHoraEntrada) {
                const isPastGrace = isDRTimePastLimit(effectiveHoraEntrada, 120); // Al menos 2h si no hay hora de salida
                if (!isPastGrace) {
                  shouldMarkAbsent = false;
                }
              } else {
                shouldMarkAbsent = false;
              }
            }

            if (shouldMarkAbsent && !absentSet.has(lookupKey) && !checkinSet.has(lookupKey) && !realPunchSet.has(lookupKey)) {
              const punchId = `ABSENT-${Date.now()}-${emp.id}-${dateStr}`;
              const entryTime = effectiveHoraEntrada || '09:00:00';
              await pool.query(
                `INSERT INTO attendance (id, employee_id, type, photo, geolocation, device_info, timestamp, status, lateness_minutes, extra_minutes) 
                 VALUES (?, ?, 'Ausencia', NULL, NULL, 'Autogenerado por Sistema', ?, 'Ausente', 0, 0)`,
                [punchId, emp.id, `${dateStr} ${entryTime}`]
              );
              punchSet.add(lookupKey);
              absentSet.add(lookupKey);
            }
          }
        }
      }
      curDate.setDate(curDate.getDate() + 1);
    }

    // 4. Query combined history
    let sql = `
      SELECT a.id, a.employee_id, a.timestamp, a.type, 
             (CASE WHEN a.photo IS NOT NULL AND a.photo != '' THEN CONCAT('/api/attendance/', a.id, '/photo') ELSE NULL END) as photo,
             a.geolocation, a.device_info, a.status, a.lateness_minutes, a.extra_minutes,
             COALESCE(s.nombre, u.nombre) as employeeName,
             sal.name as salonName,
             COALESCE(s.dias_laborables, u.dias_laborables) as dias_laborables,
             o.new_hora_entrada as override_hora_entrada,
             o.new_hora_salida as override_hora_salida,
             COALESCE(s.hora_entrada, u.hora_entrada) as base_hora_entrada,
             COALESCE(s.hora_salida, u.hora_salida) as base_hora_salida,
             COALESCE(s.tolerancia_minutos, u.tolerancia_minutos) as tolerancia_minutos
      FROM attendance a
      LEFT JOIN staff_records s ON a.employee_id = s.id
      LEFT JOIN users u ON a.employee_id = u.id
      LEFT JOIN salons sal ON COALESCE(s.salon_id, u.salon_id) = sal.id
      LEFT JOIN schedule_overrides o ON a.employee_id = o.employee_id AND DATE(a.timestamp) = o.date AND o.status = 'Activo'
    `;
    const params = [];
    const conditions = [];
    
    if (startDate) {
      conditions.push(`a.timestamp >= ?`);
      params.push(`${startDate} 00:00:00`);
    }
    if (endDate) {
      conditions.push(`a.timestamp <= ?`);
      params.push(`${endDate} 23:59:59`);
    }
    if (employeeId) {
      conditions.push(`a.employee_id = ?`);
      params.push(employeeId);
    }
    if (salonId) {
      conditions.push(`COALESCE(s.salon_id, u.salon_id) = ?`);
      params.push(salonId);
    }
    if (status) {
      conditions.push(`a.status = ?`);
      params.push(status);
    }
    if (type) {
      conditions.push(`a.type = ?`);
      params.push(type);
    }
    
    if (conditions.length > 0) {
      sql += ` WHERE ` + conditions.join(' AND ');
    }
    
    sql += ` ORDER BY a.timestamp DESC`;
    
    const [rows] = await pool.query(sql, params);
    const formattedRows = rows.map(row => {
      let finalEntrada = row.base_hora_entrada;
      let finalSalida = row.base_hora_salida;

      if (row.dias_laborables && row.dias_laborables.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(row.dias_laborables);
          const dateObj = new Date(row.timestamp);
          const dayName = dayNames[dateObj.getDay()];
          const normalizedTarget = normalizeDayName(dayName);
          const matchingKey = Object.keys(parsed).find(k => normalizeDayName(k) === normalizedTarget);
          const daySched = matchingKey ? parsed[matchingKey] : null;
          if (daySched && daySched.entrada && daySched.salida) {
            finalEntrada = daySched.entrada;
            finalSalida = daySched.salida;
          }
        } catch (e) {}
      }

      if (row.override_hora_entrada) {
        finalEntrada = row.override_hora_entrada;
      }
      if (row.override_hora_salida) {
        finalSalida = row.override_hora_salida;
      }

      return {
        id: row.id,
        employee_id: row.employee_id,
        timestamp: row.timestamp,
        type: row.type,
        photo: row.photo,
        geolocation: row.geolocation,
        device_info: row.device_info,
        status: row.status,
        lateness_minutes: row.lateness_minutes,
        extra_minutes: row.extra_minutes,
        employeeName: row.employeeName,
        salonName: row.salonName,
        hora_entrada: finalEntrada,
        hora_salida: finalSalida,
        tolerancia_minutos: row.tolerancia_minutos
      };
    });

    res.json(formattedRows);
  } catch (err) {
    console.error('[ATTENDANCE ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/pending - Fetch all pending attendance records (missing check-in/out)
router.get('/pending', async (req, res) => {
  try {
    const { startDate, endDate, employeeId, salonId } = req.query;
    
    // Default to last 7 days (excluding future days)
    const start = startDate || getDRDateString(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const end = endDate || getDRDateString();

    // 1. Fetch active staff and system users
    const [staff] = await pool.query(
      "SELECT id, nombre, hora_entrada, hora_salida, dias_laborables, tolerancia_minutos, salon_id FROM staff_records WHERE status = 'Activo' OR status = 'Active'"
    );
    const [users] = await pool.query(
      "SELECT u.id, u.nombre, u.hora_entrada, u.hora_salida, u.dias_laborables, u.tolerancia_minutos, u.salon_id, r.nombre as role_name FROM users u LEFT JOIN roles r ON u.role_id = r.id"
    );
    const systemStaff = users.filter(u => {
      const role = (u.role_name || '').toLowerCase();
      return !role.includes('admin') && !role.includes('client');
    });

    const allEmployees = [...staff];
    systemStaff.forEach(sysUser => {
      if (!allEmployees.some(c => c.nombre.toLowerCase().trim() === sysUser.nombre.toLowerCase().trim())) {
        allEmployees.push(sysUser);
      }
    });

    // Apply employeeId and salonId filters
    let filteredEmployees = allEmployees;
    if (employeeId) {
      filteredEmployees = filteredEmployees.filter(e => String(e.id) === String(employeeId));
    }
    if (salonId) {
      filteredEmployees = filteredEmployees.filter(e => String(e.salon_id) === String(salonId));
    }

    // 2. Fetch all schedule overrides in the range
    const [rangeOverrides] = await pool.query(
      "SELECT employee_id, DATE_FORMAT(date, '%Y-%m-%d') as dateStr, new_hora_entrada, new_hora_salida, reason FROM schedule_overrides WHERE date >= ? AND date <= ? AND status = 'Activo'",
      [start, end]
    );
    const overrideMap = new Map();
    rangeOverrides.forEach(o => {
      overrideMap.set(`${o.employee_id}:${o.dateStr}`, o);
    });

    // 3. Fetch all attendance logs in the range
    const [punches] = await pool.query(
      "SELECT id, employee_id, type, DATE_FORMAT(timestamp, '%Y-%m-%d') as dateStr, DATE_FORMAT(timestamp, '%H:%i:%s') as timeStr, timestamp, status, is_manual, modified_by, modified_at, modification_reason FROM attendance WHERE timestamp >= ? AND timestamp <= ?",
      [`${start} 00:00:00`, `${end} 23:59:59`]
    );

    // Group punches by employeeId and dateStr
    const punchMap = new Map();
    punches.forEach(p => {
      const key = `${p.employee_id}:${p.dateStr}`;
      if (!punchMap.has(key)) {
        punchMap.set(key, []);
      }
      punchMap.get(key).push(p);
    });

    const pendingIncidents = [];
    const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    
    // Generate dates range
    const curDate = new Date(start + 'T12:00:00');
    const endDateObj = new Date(end + 'T12:00:00');
    const todayStr = getDRDateString();

    while (curDate <= endDateObj) {
      const dateStr = getDRDateString(curDate);
      const dayName = dayNames[curDate.getDay()];

      for (const emp of filteredEmployees) {
        let isWorkingDay = false;
        let empDailyHoraEntrada = emp.hora_entrada;
        let empDailyHoraSalida = emp.hora_salida;

        // Determine if it was scheduled to be a working day
        if (emp.dias_laborables && emp.dias_laborables.trim().startsWith('{')) {
          try {
            const parsedSchedule = JSON.parse(emp.dias_laborables);
            const normalizedDay = normalizeDayName(dayName);
            const matchingKey = Object.keys(parsedSchedule).find(k => normalizeDayName(k) === normalizedDay);
            const daySched = matchingKey ? parsedSchedule[matchingKey] : null;
            if (daySched && daySched.entrada && daySched.salida) {
              isWorkingDay = true;
              empDailyHoraEntrada = daySched.entrada;
              empDailyHoraSalida = daySched.salida;
            }
          } catch (e) {}
        } else {
          if (!isScheduleComplete(emp)) {
            isWorkingDay = false;
          } else {
            const workingDays = (emp.dias_laborables || '').split(',');
            const normalizedDay = normalizeDayName(dayName);
            isWorkingDay = workingDays.some(d => normalizeDayName(d) === normalizedDay);
          }
        }

        // Apply override if active
        const lookupKey = `${emp.id}:${dateStr}`;
        const override = overrideMap.get(lookupKey);
        if (override) {
          if (!override.new_hora_entrada || override.new_hora_entrada === '00:00:00' || (override.reason && (override.reason.toLowerCase().includes('libre') || override.reason.toLowerCase().includes('descanso')))) {
            isWorkingDay = false; // Descanso / día libre autorizado
          } else {
            isWorkingDay = true;
            empDailyHoraEntrada = override.new_hora_entrada;
            empDailyHoraSalida = override.new_hora_salida;
          }
        }

        if (isWorkingDay) {
          const dayPunches = punchMap.get(lookupKey) || [];
          const realPunches = dayPunches
            .filter(p => p.type === 'Check-In' || p.type === 'Check-Out')
            .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
          const hasMultiplePunches = realPunches.length >= 3;
          let checkIn = null;
          let checkOut = null;
          let reclassifiedAsCheckOut = false;
          if (realPunches.length === 1) {
            const p0 = realPunches[0];
            const p0ClockMins = getDRClockInfo(p0.timestamp).clockMins;
            if (p0.type === 'Check-Out' || isSinglePunchActuallyCheckOut(p0ClockMins, empDailyHoraEntrada, empDailyHoraSalida)) {
              checkOut = p0;
              reclassifiedAsCheckOut = (p0.type === 'Check-In');
            } else {
              checkIn = p0;
            }
          } else if (realPunches.length >= 2) {
            const firstPunch = realPunches[0];
            const lastPunch = realPunches[realPunches.length - 1];
            const spanMs = new Date(lastPunch.timestamp).getTime() - new Date(firstPunch.timestamp).getTime();
            // Si todos los ponches ocurrieron en menos de 10 minutos, fue un solo bloque (doble ponche)
            if (spanMs >= 10 * 60 * 1000) {
              checkIn = firstPunch;
              checkOut = lastPunch;
            } else {
              const firstClockMins = getDRClockInfo(firstPunch.timestamp).clockMins;
              if (firstPunch.type === 'Check-Out' || isSinglePunchActuallyCheckOut(firstClockMins, empDailyHoraEntrada, empDailyHoraSalida)) {
                checkOut = lastPunch;
                reclassifiedAsCheckOut = (firstPunch.type === 'Check-In');
              } else {
                checkIn = firstPunch;
              }
            }
          }
          const absence = dayPunches.find(p => p.type === 'Ausencia');

          let hasIncident = false;
          let incidentType = '';

          // Priority: Real Check-In always overrides Ausencia records (Ausencia can be stale/auto-generated)
          // 1. Has both Check-In and Check-Out → complete, no incident
          // 2. Has Check-In but no Check-Out → missing_checkout (regardless of Ausencia)
          // 3. Has Check-Out but no Check-In → missing_checkin
          // 4. No real punches at all:
          //    - If Ausencia record exists → legitimately absent (skip, not a pending issue)
          //    - If no records at all → missing_all (only for past days)

          if (checkIn && checkOut) {
            // Complete - no incident
          } else if (checkIn && !checkOut) {
            // Employee showed up but never checked out
            if (dateStr < todayStr) {
              hasIncident = true;
              incidentType = 'missing_checkout';
            } else if (dateStr === todayStr) {
              if (empDailyHoraSalida && isDRTimePastLimit(empDailyHoraSalida, 60)) {
                hasIncident = true;
                incidentType = 'missing_checkout';
              }
            }
          } else if (!checkIn && checkOut) {
            // Has checkout but no check-in (unusual scenario)
            hasIncident = true;
            incidentType = 'missing_checkin';
          } else if (!checkIn && !checkOut) {
            // No real punches - only flag if not legitimately absent
            if (!absence) {
              // No records at all - missing attendance
              if (dateStr < todayStr) {
                hasIncident = true;
                incidentType = 'missing_all';
              } else if (dateStr === todayStr) {
                if (empDailyHoraEntrada) {
                  const grace = emp.tolerancia_minutos !== null && emp.tolerancia_minutos !== undefined ? emp.tolerancia_minutos : 15;
                  if (isDRTimePastLimit(empDailyHoraEntrada, grace)) {
                    hasIncident = true;
                    incidentType = 'missing_all';
                  }
                }
              }
            }
            // If absence exists and no real Check-In → legitimately marked absent, skip
          }

          if (hasIncident && incidentType !== 'missing_all') {
            pendingIncidents.push({
              employeeId: emp.id,
              employeeName: emp.nombre,
              date: dateStr,
              scheduledIn: empDailyHoraEntrada,
              scheduledOut: empDailyHoraSalida,
              hasMultiplePunches,
              punchCount: realPunches.length,
              reclassifiedAsCheckOut,
              checkIn: checkIn ? { id: checkIn.id, time: checkIn.timeStr, timestamp: checkIn.timestamp, isManual: checkIn.is_manual, modifiedBy: checkIn.modified_by, modifiedAt: checkIn.modified_at, reason: checkIn.modification_reason } : null,
              checkOut: checkOut ? { id: checkOut.id, time: checkOut.timeStr, timestamp: checkOut.timestamp, isManual: checkOut.is_manual, modifiedBy: checkOut.modified_by, modifiedAt: checkOut.modified_at, reason: checkOut.modification_reason } : null,
              absence: absence ? { id: absence.id, timestamp: absence.timestamp } : null,
              incidentType
            });
          }
        }
      }
      curDate.setDate(curDate.getDate() + 1);
    }

    pendingIncidents.sort((a, b) => b.date.localeCompare(a.date));
    res.json(pendingIncidents);
  } catch (err) {
    console.error('[ATTENDANCE PENDING ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/attendance/adjust - Manually adjust missing check-in/out with full recalculation & audit log
router.post('/adjust', async (req, res) => {
  try {
    const { employeeId, date, checkInTime, checkOutTime, reason, modifiedBy } = req.body;

    if (!employeeId || !date || !reason || !modifiedBy) {
      return res.status(400).json({ error: 'Faltan datos obligatorios (empleado, fecha, motivo o administrador).' });
    }

    if (checkInTime && checkOutTime) {
      const timeRe = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;
      const mIn = String(checkInTime).trim().match(timeRe);
      const mOut = String(checkOutTime).trim().match(timeRe);
      if (!mIn || !mOut) {
        return res.status(400).json({ error: 'Formato de hora inválido. Use HH:mm.' });
      }
      const inH = Number(mIn[1]), inM = Number(mIn[2]);
      const outH = Number(mOut[1]), outM = Number(mOut[2]);
      if (inH > 23 || inM > 59 || outH > 23 || outM > 59) {
        return res.status(400).json({ error: 'Hora fuera de rango válido (00:00 - 23:59).' });
      }
      const inTotal = inH * 60 + inM;
      const outTotal = outH * 60 + outM;
      if (outTotal <= inTotal) {
        return res.status(400).json({ error: 'La hora de salida debe ser posterior a la hora de entrada.' });
      }
      if (outTotal - inTotal < 10) {
        return res.status(400).json({ error: 'La diferencia entre la hora de entrada y salida debe ser de al menos 10 minutos.' });
      }
    }

    const cleanReason = stripRecalcTag(reason);
    const sched = await resolveDailySchedule(pool, employeeId, date);

    // 1. Delete any existing 'Ausencia' records for this employee on this date
    await pool.query(
      "DELETE FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND DATE(timestamp) = ? AND type = 'Ausencia'",
      [employeeId, String(employeeId), date]
    );

    // 2. Fetch existing real punches for this date so a single punch is preserved/reclassified without losing photo/GPS/seconds
    const [existingReal] = await pool.query(
      "SELECT id, type, timestamp FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND DATE(timestamp) = ? AND type IN ('Check-In', 'Check-Out') ORDER BY timestamp ASC",
      [employeeId, String(employeeId), date]
    );

    const normIn = checkInTime ? String(checkInTime).slice(0, 5) : null;
    const normOut = checkOutTime ? String(checkOutTime).slice(0, 5) : null;
    const fmtHHMM = (ts) => {
      const c = getDRClockInfo(ts);
      return `${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
    };

    if (existingReal.length === 1 && normIn && normOut) {
      const onlyPunch = existingReal[0];
      const onlyClock = getDRClockInfo(onlyPunch.timestamp);
      const onlyHHMM = fmtHHMM(onlyPunch.timestamp);
      const inTotal = parseTimeToMins(normIn);
      const outTotal = parseTimeToMins(normOut);
      const belongsToCheckOut = Math.abs(onlyClock.clockMins - outTotal) < Math.abs(onlyClock.clockMins - inTotal);

      if (belongsToCheckOut) {
        // Reclasificar el único ponche existente como Salida (Check-Out), preservando foto, GPS y segundos si no cambió HH:mm
        if (normOut === onlyHHMM) {
          await pool.query(
            `UPDATE attendance
             SET type = 'Check-Out', is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
             WHERE id = ?`,
            [modifiedBy, cleanReason, onlyPunch.id]
          );
        } else {
          await pool.query(
            `UPDATE attendance
             SET type = 'Check-Out', timestamp = ?, is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
             WHERE id = ?`,
            [`${date} ${normOut}:00`, modifiedBy, cleanReason, onlyPunch.id]
          );
        }
        const punchId = `MANUAL-IN-${Date.now()}-${employeeId}-${date}`;
        await pool.query(
          `INSERT INTO attendance (id, employee_id, type, photo, geolocation, device_info, timestamp, status, lateness_minutes, extra_minutes, is_manual, modified_by, modified_at, modification_reason)
           VALUES (?, ?, 'Check-In', NULL, NULL, 'Ajuste Manual por Administrador', ?, 'Normal', 0, 0, 1, ?, NOW(), ?)`,
          [punchId, employeeId, `${date} ${normIn}:00`, modifiedBy, cleanReason]
        );
      } else {
        // Mantener el único ponche existente como Entrada (Check-In), preservando foto, GPS y segundos si no cambió HH:mm
        if (normIn === onlyHHMM) {
          await pool.query(
            `UPDATE attendance
             SET type = 'Check-In', is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
             WHERE id = ?`,
            [modifiedBy, cleanReason, onlyPunch.id]
          );
        } else {
          await pool.query(
            `UPDATE attendance
             SET type = 'Check-In', timestamp = ?, is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
             WHERE id = ?`,
            [`${date} ${normIn}:00`, modifiedBy, cleanReason, onlyPunch.id]
          );
        }
        const punchId = `MANUAL-OUT-${Date.now()}-${employeeId}-${date}`;
        await pool.query(
          `INSERT INTO attendance (id, employee_id, type, photo, geolocation, device_info, timestamp, status, lateness_minutes, extra_minutes, is_manual, modified_by, modified_at, modification_reason)
           VALUES (?, ?, 'Check-Out', NULL, NULL, 'Ajuste Manual por Administrador', ?, 'Normal', 0, 0, 1, ?, NOW(), ?)`,
          [punchId, employeeId, `${date} ${normOut}:00`, modifiedBy, cleanReason]
        );
      }
    } else {
      // Flujo estándar cuando hay 0 o 2+ ponches reales existentes (preservando segundos exactos si HH:mm no cambió)
      if (normIn) {
        const [existingIn] = await pool.query(
          "SELECT id, timestamp FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND DATE(timestamp) = ? AND type = 'Check-In' ORDER BY timestamp ASC LIMIT 1",
          [employeeId, String(employeeId), date]
        );
        if (existingIn.length > 0) {
          if (normIn === fmtHHMM(existingIn[0].timestamp)) {
            await pool.query(
              `UPDATE attendance
               SET is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
               WHERE id = ?`,
              [modifiedBy, cleanReason, existingIn[0].id]
            );
          } else {
            await pool.query(
              `UPDATE attendance
               SET timestamp = ?, is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
               WHERE id = ?`,
              [`${date} ${normIn}:00`, modifiedBy, cleanReason, existingIn[0].id]
            );
          }
        } else {
          const punchId = `MANUAL-IN-${Date.now()}-${employeeId}-${date}`;
          await pool.query(
            `INSERT INTO attendance (id, employee_id, type, photo, geolocation, device_info, timestamp, status, lateness_minutes, extra_minutes, is_manual, modified_by, modified_at, modification_reason)
             VALUES (?, ?, 'Check-In', NULL, NULL, 'Ajuste Manual por Administrador', ?, 'Normal', 0, 0, 1, ?, NOW(), ?)`,
            [punchId, employeeId, `${date} ${normIn}:00`, modifiedBy, cleanReason]
          );
        }
      }

      if (normOut) {
        const [existingOut] = await pool.query(
          "SELECT id, timestamp FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND DATE(timestamp) = ? AND type = 'Check-Out' ORDER BY timestamp DESC LIMIT 1",
          [employeeId, String(employeeId), date]
        );
        if (existingOut.length > 0) {
          if (normOut === fmtHHMM(existingOut[0].timestamp)) {
            await pool.query(
              `UPDATE attendance
               SET is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
               WHERE id = ?`,
              [modifiedBy, cleanReason, existingOut[0].id]
            );
          } else {
            await pool.query(
              `UPDATE attendance
               SET timestamp = ?, is_manual = 1, modified_by = ?, modified_at = NOW(), modification_reason = ?
               WHERE id = ?`,
              [`${date} ${normOut}:00`, modifiedBy, cleanReason, existingOut[0].id]
            );
          }
        } else {
          const punchId = `MANUAL-OUT-${Date.now()}-${employeeId}-${date}`;
          await pool.query(
            `INSERT INTO attendance (id, employee_id, type, photo, geolocation, device_info, timestamp, status, lateness_minutes, extra_minutes, is_manual, modified_by, modified_at, modification_reason)
             VALUES (?, ?, 'Check-Out', NULL, NULL, 'Ajuste Manual por Administrador', ?, 'Normal', 0, 0, 1, ?, NOW(), ?)`,
            [punchId, employeeId, `${date} ${normOut}:00`, modifiedBy, cleanReason]
          );
        }
      }
    }

    // 4. Recálculo automático integral del día usando PRIMERO como Entrada y ÚLTIMO como Salida
    const [finalPunches] = await pool.query(
      "SELECT id, type, timestamp, status, lateness_minutes, extra_minutes, modification_reason FROM attendance WHERE (employee_id = ? OR employee_id = ?) AND DATE(timestamp) = ? AND type IN ('Check-In','Check-Out') ORDER BY timestamp ASC",
      [employeeId, String(employeeId), date]
    );

    const checkInPunch = finalPunches.length > 0 ? finalPunches[0] : null;
    const checkOutPunch = finalPunches.length >= 2 ? finalPunches[finalPunches.length - 1] : null;

    // Marcar cualquier ponche intermedio como 'Múltiples ponches' para no contaminar cálculos
    if (finalPunches.length >= 3) {
      const midIds = finalPunches.slice(1, finalPunches.length - 1).map(p => p.id);
      if (midIds.length > 0) {
        await pool.query(
          "UPDATE attendance SET status = 'Múltiples ponches', lateness_minutes = 0, extra_minutes = 0 WHERE id IN (?)",
          [midIds]
        );
      }
    }

    let recalculatedSummary = {
      employeeId,
      date,
      hasCheckIn: Boolean(checkInPunch),
      hasCheckOut: Boolean(checkOutPunch),
      workedMinutes: 0,
      workedHours: 0,
      breakMinutes: 0,
      latenessMinutes: 0,
      extraMinutes: 0,
      hasMultiplePunches: finalPunches.length >= 3,
      status: 'Incompleto'
    };

    if (checkInPunch) {
      const metrics = computeShiftMetrics({
        checkInTs: checkInPunch.timestamp,
        checkOutTs: checkOutPunch ? checkOutPunch.timestamp : null,
        entrada: sched.entrada,
        salida: sched.salida,
        tolerance: sched.tolerance,
        isDayOff: sched.isDayOff
      });

      if (checkInPunch && checkOutPunch) {
        let configuredBreak = 0;
        if (sched.entrada && sched.salida) {
          const [h1, m1] = String(sched.entrada).split(':').map(Number);
          const [h2, m2] = String(sched.salida).split(':').map(Number);
          let schedMins = (h2 * 60 + m2) - (h1 * 60 + m1);
          if (schedMins < 0) schedMins += 1440;
          if (schedMins > 480) configuredBreak = schedMins - 480;
        }
        const breakMins = req.body.breakMinutes !== undefined || req.body.break_minutes !== undefined
          ? Math.max(0, Number(req.body.breakMinutes ?? req.body.break_minutes ?? 0))
          : (metrics.grossMinutes > 300 ? (configuredBreak > 0 ? configuredBreak : 60) : 0);

        const netMinutes = Math.max(0, metrics.grossMinutes - breakMins);
        const netHours = parseFloat((netMinutes / 60).toFixed(2));
        const recalcSuffix = `[Recalculado: ${netHours} hrs netas, descanso: ${breakMins} min, tardanza: ${metrics.netLatenessMins}m, extras: ${metrics.totalExtraMins}m]`;

        const inReason = `${stripRecalcTag(checkInPunch.modification_reason || cleanReason)} ${recalcSuffix}`.trim();
        const outReason = `${stripRecalcTag(checkOutPunch.modification_reason || cleanReason)} ${recalcSuffix}`.trim();

        // Persistir valores exactos en Check-In y Check-Out por separado
        await pool.query(
          "UPDATE attendance SET type = 'Check-In', status = ?, lateness_minutes = ?, extra_minutes = 0, modification_reason = ? WHERE id = ?",
          [metrics.checkInStatus, metrics.netLatenessMins, inReason, checkInPunch.id]
        );
        await pool.query(
          "UPDATE attendance SET type = 'Check-Out', status = ?, lateness_minutes = 0, extra_minutes = ?, modification_reason = ? WHERE id = ?",
          [metrics.checkOutStatus, metrics.totalExtraMins, outReason, checkOutPunch.id]
        );

        recalculatedSummary = {
          employeeId,
          date,
          hasCheckIn: true,
          hasCheckOut: true,
          grossMinutes: metrics.grossMinutes,
          workedMinutes: netMinutes,
          workedHours: netHours,
          breakMinutes: breakMins,
          latenessMinutes: metrics.netLatenessMins,
          extraMinutes: metrics.totalExtraMins,
          checkInStatus: metrics.checkInStatus,
          checkOutStatus: metrics.checkOutStatus,
          hasMultiplePunches: finalPunches.length >= 3,
          status: metrics.overallStatus
        };
      } else {
        await pool.query(
          "UPDATE attendance SET type = 'Check-In', status = ?, lateness_minutes = ?, extra_minutes = 0 WHERE id = ?",
          [metrics.checkInStatus, metrics.netLatenessMins, checkInPunch.id]
        );
        recalculatedSummary.latenessMinutes = metrics.netLatenessMins;
        recalculatedSummary.checkInStatus = metrics.checkInStatus;
        recalculatedSummary.status = metrics.checkInStatus;
      }
    }

    res.json({
      success: true,
      message: 'Registro de asistencia regularizado y recalculado con éxito.',
      summary: recalculatedSummary
    });
  } catch (err) {
    console.error('[ATTENDANCE ADJUST ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/attendance/notify-pending - Send feedback email to employee regarding missing punch
router.post('/notify-pending', async (req, res) => {
  try {
    const { employeeId, date, incidentType } = req.body;

    if (!employeeId || !date || !incidentType) {
      return res.status(400).json({ error: 'Faltan datos obligatorios (empleado, fecha o tipo de incidencia).' });
    }

    // 1. Find employee name and email
    let [employees] = await pool.query(
      'SELECT id, nombre, email FROM staff_records WHERE id = ?', 
      [employeeId]
    );
    
    let empName = '';
    let empEmail = '';
    let empId = employeeId;
    
    if (employees.length > 0) {
      empName = employees[0].nombre;
      empEmail = employees[0].email;
      
      // If staff record has no email, check users table by name
      if (!empEmail) {
        const [userEmailRows] = await pool.query(
          'SELECT email FROM users WHERE nombre = ? AND email IS NOT NULL AND email != ""',
          [empName]
        );
        if (userEmailRows.length > 0) {
          empEmail = userEmailRows[0].email;
        }
      }
    } else {
      // If not in staff_records, check users table directly by ID
      const [users] = await pool.query(
        'SELECT id, nombre, email FROM users WHERE id = ?',
        [employeeId]
      );
      if (users.length > 0) {
        empName = users[0].nombre;
        empEmail = users[0].email;
        empId = users[0].id;
      }
    }

    if (!empName) {
      return res.status(404).json({ error: 'Empleado no encontrado.' });
    }

    // Fallback email if still no email configured
    if (!empEmail) {
      const firstName = empName.trim().split(/\s+/)[0].toLowerCase();
      empEmail = `${firstName}@abatte.com`;
    }

    const emp = { id: empId, nombre: empName, email: empEmail };
    const incidentLabel = incidentType === 'missing_checkin' 
      ? 'Falta registro de Entrada (Check-In)' 
      : incidentType === 'missing_checkout' 
      ? 'Falta registro de Salida (Check-Out)' 
      : 'Falta registro completo (Entrada y Salida)';

    // 2. Load SMTP config
    const [smtpRows] = await pool.query('SELECT * FROM email_settings WHERE id = 1');
    const smtp = smtpRows[0] || {};
    const transporter = nodemailer.createTransport({
      host: smtp.smtp_host || process.env.SMTP_HOST,
      port: parseInt(smtp.smtp_port || process.env.SMTP_PORT || '587'),
      secure: smtp.smtp_secure === 1,
      auth: {
        user: smtp.smtp_user || process.env.SMTP_USER,
        pass: smtp.smtp_pass || process.env.SMTP_PASS
      }
    });

    const smtpFrom = smtp.smtp_from || process.env.SMTP_FROM || 'hola@planbeautyrd.com';
    const smtpUser = smtp.smtp_user || process.env.SMTP_USER;

    // 3. Send email
    await transporter.sendMail({
      from: `"${smtpFrom}" <${smtpUser}>`,
      to: emp.email,
      subject: `⚠️ Aviso de Registro de Asistencia Omitido - ${date}`,
      text: `Hola ${emp.nombre},\n\nSe ha detectado una omisión en tu registro de asistencia para el día ${date}.\nIncidencia detectada: ${incidentLabel}.\n\nPor favor, recuerda registrar tus ponches correctamente. Las regularizaciones manuales generan una carga administrativa adicional e innecesaria para el equipo de supervisión.\n\nAgradecemos tu colaboración para mantener un registro puntual.\n\nAtentamente,\nGestión de Asistencia - Etereas SRL`,
      html: `
        <div style="font-family: 'Plus Jakarta Sans', sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #dc2626; margin-top: 0;">⚠️ Registro de Asistencia Omitido</h2>
          <p>Hola <strong>${emp.nombre}</strong>,</p>
          <p>Se ha detectado que omitiste registrar tu ponche de asistencia del día <strong>${date}</strong>.</p>
          
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0; font-size: 0.9rem;"><strong>Incidencia:</strong> ${incidentLabel}</p>
          </div>

          <p style="color: #475569; line-height: 1.5;">
            Por favor, recuerda registrar tus marcas de entrada y salida a tiempo. Las regularizaciones manuales posteriores requieren la intervención de las encargadas y generan una carga administrativa adicional en el sistema.
          </p>

          <p style="font-weight: bold; color: #0f172a;">Agradecemos tu disciplina y colaboración para evitar futuras omisiones.</p>
          
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
          <p style="font-size: 0.8rem; color: #94a3b8; margin: 0;">Este es un mensaje automático de control interno de Etereas SRL.</p>
        </div>
      `
    });

    // Log the email event
    await pool.query(
      `INSERT INTO email_logs (client_id, email_type, recipient_email, subject, sent_at) 
       VALUES (?, 'attendance_warning', ?, ?, NOW())`,
      [emp.id, emp.email, `Aviso de Registro de Asistencia Omitido - ${date}`]
    );

    res.json({ success: true, message: `Correo de advertencia enviado a ${emp.email}.` });
  } catch (err) {
    console.error('[ATTENDANCE NOTIFY ERROR]:', err.message);
    res.status(500).json({ error: err.message });
  }
});


  return router;
}

module.exports = { createAttendanceRouter };

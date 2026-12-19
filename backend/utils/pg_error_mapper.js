'use strict';

/**
 * Central PostgreSQL error mapper for Salon Pro SaaS API.
 * Converts known DB constraint / syntax errors into clean 4xx responses
 * instead of leaking raw SQL errors or triggering false HTTP 500 alerts.
 */

const UNIQUE_CONSTRAINT_MESSAGES = {
  uq_commission_categories_tenant_nombre: 'Ya existe una categoría de comisión con ese nombre en esta empresa.',
  uq_holidays_tenant_date: 'Ya existe un día feriado registrado en esa fecha para esta empresa.',
  uq_company_ncf_counters_tenant_tipo: 'Ya existe un contador NCF para ese tipo de comprobante en esta empresa.',
  uq_payroll_concepts_tenant_code: 'Ya existe un concepto de nómina con ese código en esta empresa.',
  uq_commission_payouts_tenant_number: 'Ya existe una liquidación de comisiones con ese número en esta empresa.',
  uq_gift_cards_tenant_code: 'Ya existe una tarjeta de regalo con ese código en esta empresa.',
  uq_employee_commission_rules_tenant_emp_service: 'Ya existe una regla de comisión para ese colaborador y servicio.',
};

function mapPgError(err) {
  if (!err || typeof err !== 'object') return null;
  const code = err.code;
  const constraint = err.constraint || '';

  if (code === '23505') {
    const friendly =
      UNIQUE_CONSTRAINT_MESSAGES[constraint] ||
      'Ya existe un registro con esos datos en esta empresa.';
    return {
      status: 409,
      body: {
        error: friendly,
        code: 'DUPLICATE_RECORD',
      },
    };
  }

  if (code === '23503') {
    return {
      status: 409,
      body: {
        error: 'No se puede completar la operación porque el registro está vinculado a otros datos o hace referencia a un elemento inexistente.',
        code: 'FOREIGN_KEY_VIOLATION',
      },
    };
  }

  if (code === '22P02') {
    return {
      status: 400,
      body: {
        error: 'Formato de identificador o dato inválido.',
        code: 'INVALID_INPUT_SYNTAX',
      },
    };
  }

  if (code === '23502') {
    return {
      status: 400,
      body: {
        error: 'Faltan campos obligatorios para completar la solicitud.',
        code: 'MISSING_REQUIRED_FIELD',
      },
    };
  }

  if (code === '22001') {
    return {
      status: 400,
      body: {
        error: 'Uno de los textos enviados excede la longitud máxima permitida.',
        code: 'VALUE_TOO_LONG',
      },
    };
  }

  return null;
}

function sendRouteError(res, err, fallbackMessage) {
  const mapped = mapPgError(err);
  if (mapped) {
    return res.status(mapped.status).json(mapped.body);
  }
  return res.status(500).json({
    error: fallbackMessage || err?.message || 'Error interno del servidor.',
  });
}

module.exports = {
  mapPgError,
  sendRouteError,
  UNIQUE_CONSTRAINT_MESSAGES,
};

/**
 * Catálogo Canónico Oficial de Etereas SaaS B2B
 * Modelo vigente: Un único Plan Principal + Add-on independiente de Suscripciones/Membresías B2C.
 * Precios configurables por entorno; cuando no están definidos permanecen pendientes de aprobación comercial.
 */

const SAAS_PLANS = Object.freeze({
  PRINCIPAL: 'PRINCIPAL',
});

const LEGACY_PLAN_CODES = Object.freeze({
  BASE: 'BASE',
  PRO: 'PRO',
});

const SAAS_ADDONS = Object.freeze({
  MEMBERSHIPS: 'memberships',
});

const SUBSCRIPTION_STATUSES = Object.freeze({
  ACTIVE: 'active',
  PAST_DUE: 'past_due',
  SUSPENDED: 'suspended',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
});

const SAAS_FEATURES = Object.freeze({
  // Funcionalidades incluidas en el Plan Principal
  POS: 'pos',
  CASH_REGISTERS: 'cash_registers',
  SERVICES_CATALOG: 'services_catalog',
  INVENTORY: 'inventory',
  INVENTORY_ADVANCED: 'inventory_advanced',
  COMMISSIONS: 'commissions',
  PAYROLL: 'payroll',
  ATTENDANCE: 'attendance',
  EXPENSES: 'expenses',
  DGII_ECF: 'dgii_ecf',
  REPORTS: 'reports',
  SECURITY: 'security',
  CLIENTS: 'clients',
  MARKETING: 'marketing',

  // Add-on independiente: Suscripciones y Membresías B2C (incluye contratos y cobros recurrentes B2C)
  MEMBERSHIPS: 'memberships',
});

const CANONICAL_PLAN_FEATURES = Object.freeze({
  [SAAS_PLANS.PRINCIPAL]: Object.freeze({
    [SAAS_FEATURES.POS]: true,
    [SAAS_FEATURES.CASH_REGISTERS]: true,
    [SAAS_FEATURES.SERVICES_CATALOG]: true,
    [SAAS_FEATURES.INVENTORY]: true,
    [SAAS_FEATURES.INVENTORY_ADVANCED]: true,
    [SAAS_FEATURES.COMMISSIONS]: true,
    [SAAS_FEATURES.PAYROLL]: true,
    [SAAS_FEATURES.ATTENDANCE]: true,
    [SAAS_FEATURES.EXPENSES]: true,
    [SAAS_FEATURES.DGII_ECF]: true,
    [SAAS_FEATURES.REPORTS]: true,
    [SAAS_FEATURES.SECURITY]: true,
    [SAAS_FEATURES.CLIENTS]: true,
    [SAAS_FEATURES.MARKETING]: true,
    [SAAS_FEATURES.MEMBERSHIPS]: false,
  }),
});

const DEFAULT_PLAN_LIMITS = Object.freeze({
  [SAAS_PLANS.PRINCIPAL]: Object.freeze({
    users: 3,
    branches: 1,
  }),
});

function readConfiguredPrice(envKey) {
  const raw = process.env[envKey];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

const PRINCIPAL_PLAN_DEFAULT_USD = 99;
const PRINCIPAL_PLAN_REFERENCE_USD = 149;
const PRINCIPAL_BRANCHES_INCLUDED_DEFAULT = 1;
const EXTRA_BRANCH_DEFAULT_USD = 99;
const USERS_PER_BRANCH_DEFAULT = 3;
const EXTRA_USER_DEFAULT_USD = 30;
const MEMBERSHIPS_ADDON_DEFAULT_USD = 99;
const MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK = 1;

let runtimePricingOverrides = null;

function setRuntimePricingOverrides(overrides) {
  if (!overrides || typeof overrides !== 'object') {
    runtimePricingOverrides = null;
    return;
  }
  runtimePricingOverrides = { ...overrides };
}

function getRuntimePricingOverrides() {
  return runtimePricingOverrides ? { ...runtimePricingOverrides } : null;
}

function formatMembershipsAddonPricingDisplay(priceUsd = MEMBERSHIPS_ADDON_DEFAULT_USD, branchesPerBlock = MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK) {
  const safePrice = Number.isFinite(Number(priceUsd)) ? Number(priceUsd) : MEMBERSHIPS_ADDON_DEFAULT_USD;
  const safeBranches = Math.max(1, parseInt(branchesPerBlock, 10) || MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK);
  if (safeBranches === 1) {
    return `US$${safePrice}/mes por sucursal habilitada + implementación e integración con pasarela de pago`;
  }
  return `US$${safePrice}/mes por bloque de capacidad de hasta ${safeBranches} sucursales habilitadas + implementación e integración con pasarela de pago`;
}

const MEMBERSHIPS_ADDON_PRICING_DISPLAY = formatMembershipsAddonPricingDisplay(
  MEMBERSHIPS_ADDON_DEFAULT_USD,
  MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK
);

function calculateBranchesMonthlyUsd(branchesCount = 1, pricing = null) {
  const safeCount = Math.max(1, parseInt(branchesCount, 10) || 1);
  const resolved = pricing || getConfiguredPricing();
  const baseUsd = Number(resolved?.principal?.usd ?? PRINCIPAL_PLAN_DEFAULT_USD);
  const includedBranches = Math.max(1, parseInt(resolved?.principal?.branchesIncluded, 10) || PRINCIPAL_BRANCHES_INCLUDED_DEFAULT);
  const extraBranchUsd = Number(resolved?.principal?.extraBranchUsd ?? baseUsd);
  const extraBranchesCount = Math.max(0, safeCount - includedBranches);
  const totalUsd = Number((baseUsd + extraBranchesCount * extraBranchUsd).toFixed(2));
  return {
    branchesCount: safeCount,
    includedBranches,
    extraBranchesCount,
    baseUsd,
    extraBranchUsd,
    totalUsd,
  };
}

function calculateMembershipsAddonBlocks(enabledBranchesCount = 0, pricing = null) {
  const count = Math.max(0, parseInt(enabledBranchesCount, 10) || 0);
  const resolved = pricing || getConfiguredPricing();
  const branchesPerBlock = Math.max(
    1,
    parseInt(resolved?.addons?.memberships?.branchesPerBlock, 10) || MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK
  );
  const unitPrice = Number(resolved?.addons?.memberships?.usd ?? MEMBERSHIPS_ADDON_DEFAULT_USD);
  if (count <= 0) {
    return {
      enabledBranchesCount: 0,
      blocksRequired: 0,
      branchesPerBlock,
      maxBranchesCapacity: 0,
      availableBranchSlots: 0,
      unitBlockPriceUsd: unitPrice,
      monthlyTotalUsd: 0,
    };
  }
  const blocksRequired = Math.ceil(count / branchesPerBlock);
  const maxBranchesCapacity = blocksRequired * branchesPerBlock;
  const availableBranchSlots = Math.max(0, maxBranchesCapacity - count);
  return {
    enabledBranchesCount: count,
    blocksRequired,
    branchesPerBlock,
    maxBranchesCapacity,
    availableBranchSlots,
    unitBlockPriceUsd: unitPrice,
    monthlyTotalUsd: blocksRequired * unitPrice,
  };
}

function getConfiguredPricing() {
  const ov = runtimePricingOverrides;
  const principalUsd =
    (ov?.principal_price_usd !== undefined && ov?.principal_price_usd !== null ? Number(ov.principal_price_usd) : null) ??
    readConfiguredPrice('SAAS_PRINCIPAL_PLAN_PRICE_USD') ??
    PRINCIPAL_PLAN_DEFAULT_USD;
  const principalDop = readConfiguredPrice('SAAS_PRINCIPAL_PLAN_PRICE_DOP');
  const principalReferenceUsd =
    (ov?.principal_reference_price_usd !== undefined && ov?.principal_reference_price_usd !== null ? Number(ov.principal_reference_price_usd) : null) ??
    PRINCIPAL_PLAN_REFERENCE_USD;
  const branchesIncluded = Math.max(
    1,
    parseInt(ov?.principal_branches_included, 10) || PRINCIPAL_BRANCHES_INCLUDED_DEFAULT
  );
  const extraBranchUsd =
    (ov?.extra_branch_price_usd !== undefined && ov?.extra_branch_price_usd !== null ? Number(ov.extra_branch_price_usd) : null) ??
    readConfiguredPrice('SAAS_EXTRA_BRANCH_PRICE_USD') ??
    EXTRA_BRANCH_DEFAULT_USD;
  const usersPerBranch = Math.max(
    1,
    parseInt(ov?.users_per_branch, 10) || USERS_PER_BRANCH_DEFAULT
  );
  const extraUserUsd =
    (ov?.extra_user_price_usd !== undefined && ov?.extra_user_price_usd !== null ? Number(ov.extra_user_price_usd) : null) ??
    readConfiguredPrice('SAAS_EXTRA_USER_PRICE_USD') ??
    EXTRA_USER_DEFAULT_USD;
  const extraUserDop = readConfiguredPrice('SAAS_EXTRA_USER_PRICE_DOP');
  const membershipsAddonUsd =
    (ov?.memberships_addon_price_usd !== undefined && ov?.memberships_addon_price_usd !== null ? Number(ov.memberships_addon_price_usd) : null) ??
    readConfiguredPrice('SAAS_MEMBERSHIPS_ADDON_PRICE_USD') ??
    MEMBERSHIPS_ADDON_DEFAULT_USD;
  const membershipsAddonDop = readConfiguredPrice('SAAS_MEMBERSHIPS_ADDON_PRICE_DOP');
  const membershipsAddonBranchesPerBlock = Math.max(
    1,
    parseInt(ov?.memberships_addon_branches_per_block, 10) ||
    readConfiguredPrice('SAAS_MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK') ||
    MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK
  );

  return {
    principal: {
      usd: principalUsd,
      dop: principalDop,
      referenceUsd: principalReferenceUsd,
      branchesIncluded,
      extraBranchUsd,
      usersPerBranch,
      extraUserUsd,
      extraUserDop,
      isConfigured: principalUsd !== null || principalDop !== null,
    },
    addons: {
      memberships: {
        usd: membershipsAddonUsd,
        usdPerBlock: membershipsAddonUsd,
        branchesPerBlock: membershipsAddonBranchesPerBlock,
        dop: membershipsAddonDop,
        billingUnit:
          membershipsAddonBranchesPerBlock === 1
            ? 'per_branch'
            : `per_block_up_to_${membershipsAddonBranchesPerBlock}_branches`,
        setupFeeQuotedSeparately: true,
        pricingDisplay: formatMembershipsAddonPricingDisplay(
          membershipsAddonUsd,
          membershipsAddonBranchesPerBlock
        ),
        isConfigured: true,
      },
    },
  };
}

const CANONICAL_PLANS_CATALOG = Object.freeze([
  {
    code: SAAS_PLANS.PRINCIPAL,
    name: 'Plan Principal',
    price_monthly: readConfiguredPrice('SAAS_PRINCIPAL_PLAN_PRICE_USD') ?? PRINCIPAL_PLAN_DEFAULT_USD,
    price_monthly_dop: readConfiguredPrice('SAAS_PRINCIPAL_PLAN_PRICE_DOP'),
    price_per_branch: readConfiguredPrice('SAAS_PRINCIPAL_PLAN_PRICE_USD') ?? PRINCIPAL_PLAN_DEFAULT_USD,
    reference_price_monthly: PRINCIPAL_PLAN_REFERENCE_USD,
    users_included: 3,
    extra_user_price: readConfiguredPrice('SAAS_EXTRA_USER_PRICE_USD') ?? EXTRA_USER_DEFAULT_USD,
    branches_included: 1,
    description:
      'Operación integral de la empresa: POS, cajas, facturación y gestión de comprobantes, Clientes/CRM, inventario avanzado multisucursal, compras y proveedores, control de asistencia facial, nómina, comisiones, marketing y reportes. Integración de facturación electrónica DGII: contratación y habilitación por separado.',
    features: CANONICAL_PLAN_FEATURES[SAAS_PLANS.PRINCIPAL],
    limits: DEFAULT_PLAN_LIMITS[SAAS_PLANS.PRINCIPAL],
  },
]);

const ADDONS_CATALOG = Object.freeze([
  {
    code: SAAS_ADDONS.MEMBERSHIPS,
    feature_key: SAAS_FEATURES.MEMBERSHIPS,
    name: 'Suscripciones y Membresías B2C',
    price_monthly: readConfiguredPrice('SAAS_MEMBERSHIPS_ADDON_PRICE_USD') ?? MEMBERSHIPS_ADDON_DEFAULT_USD,
    price_monthly_dop: readConfiguredPrice('SAAS_MEMBERSHIPS_ADDON_PRICE_DOP'),
    billing_unit: MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK === 1 ? 'per_branch' : `per_block_up_to_${MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK}_branches`,
    branches_per_block: MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK,
    setup_fee_quoted_separately: true,
    pricing_display: MEMBERSHIPS_ADDON_PRICING_DISPLAY,
    description:
      'Módulo independiente por sucursal habilitada para crear planes de membresía, gestionar contratos digitales y procesar cobros recurrentes B2C.',
  },
]);

function normalizePlanCode(rawCode) {
  if (rawCode === null || rawCode === undefined) return null;
  if (rawCode === 1 || rawCode === '1' || rawCode === 2 || rawCode === '2') {
    return SAAS_PLANS.PRINCIPAL;
  }
  if (typeof rawCode !== 'string') return null;
  const upper = rawCode.trim().toUpperCase();
  if (
    upper === SAAS_PLANS.PRINCIPAL ||
    upper === LEGACY_PLAN_CODES.BASE ||
    upper === LEGACY_PLAN_CODES.PRO
  ) {
    return SAAS_PLANS.PRINCIPAL;
  }
  return null;
}

function isValidPlanCode(rawCode) {
  return normalizePlanCode(rawCode) !== null;
}

function isValidStatus(rawStatus) {
  if (!rawStatus || typeof rawStatus !== 'string') return false;
  const lower = rawStatus.trim().toLowerCase();
  return Object.values(SUBSCRIPTION_STATUSES).includes(lower);
}

function resolveTenantEffectivePricing(assignedPlanRow = null, basePricing = null) {
  const base = basePricing || getConfiguredPricing();
  const basePrincipal = base?.principal || {};
  const rawCode = String(
    assignedPlanRow?.assigned_plan_code ||
    assignedPlanRow?.sp_code ||
    assignedPlanRow?.raw_plan_code ||
    assignedPlanRow?.code ||
    SAAS_PLANS.PRINCIPAL
  ).trim().toUpperCase();
  const isCustomPlan = Boolean(
    assignedPlanRow &&
    rawCode &&
    rawCode !== SAAS_PLANS.PRINCIPAL &&
    rawCode !== LEGACY_PLAN_CODES.BASE &&
    rawCode !== LEGACY_PLAN_CODES.PRO
  );

  if (isCustomPlan) {
    const rawBranchCandidate =
      assignedPlanRow.plan_price_per_branch ??
      assignedPlanRow.price_per_branch ??
      assignedPlanRow.plan_price_monthly ??
      assignedPlanRow.price_monthly ??
      assignedPlanRow.price;
    const rawBranchPrice = rawBranchCandidate !== null && rawBranchCandidate !== undefined && String(rawBranchCandidate).trim() !== ''
      ? Number(rawBranchCandidate)
      : NaN;
    const effectiveBranchUsd = Number.isFinite(rawBranchPrice) && rawBranchPrice >= 0
      ? Number(rawBranchPrice.toFixed(2))
      : Number(basePrincipal.usd ?? PRINCIPAL_PLAN_DEFAULT_USD);

    const rawExtraUser = assignedPlanRow.plan_extra_user_price ?? assignedPlanRow.extra_user_price;
    const effectiveExtraUserUsd = (
      rawExtraUser !== null &&
      rawExtraUser !== undefined &&
      String(rawExtraUser).trim() !== '' &&
      Number.isFinite(Number(rawExtraUser)) &&
      Number(rawExtraUser) >= 0
    )
      ? Number(Number(rawExtraUser).toFixed(2))
      : Number(basePrincipal.extraUserUsd ?? EXTRA_USER_DEFAULT_USD);

    const effectiveUsersPerBranch = Math.max(
      1,
      parseInt(assignedPlanRow.plan_users_per_branch ?? assignedPlanRow.users_per_branch, 10) ||
        Number(basePrincipal.usersPerBranch ?? USERS_PER_BRANCH_DEFAULT)
    );

    const assignedPlan = {
      id: assignedPlanRow.resolved_plan_id ?? assignedPlanRow.saas_plan_id ?? assignedPlanRow.id ?? null,
      code: rawCode,
      name: assignedPlanRow.plan_name || assignedPlanRow.sp_name || assignedPlanRow.name || rawCode,
      description: assignedPlanRow.plan_description || assignedPlanRow.description || '',
      isCustom: true,
      isPublic: Boolean(assignedPlanRow.plan_is_public ?? assignedPlanRow.is_public ?? false),
      pricePerBranchUsd: effectiveBranchUsd,
      extraBranchUsd: effectiveBranchUsd,
      extraUserUsd: effectiveExtraUserUsd,
      usersPerBranch: effectiveUsersPerBranch,
    };

    return {
      ...base,
      principal: {
        ...basePrincipal,
        usd: effectiveBranchUsd,
        extraBranchUsd: effectiveBranchUsd,
        branchesIncluded: 1,
        usersPerBranch: effectiveUsersPerBranch,
        extraUserUsd: effectiveExtraUserUsd,
      },
      assignedPlan,
    };
  }

  return {
    ...base,
    principal: { ...basePrincipal },
    assignedPlan: {
      id: assignedPlanRow?.resolved_plan_id ?? assignedPlanRow?.saas_plan_id ?? assignedPlanRow?.id ?? null,
      code: SAAS_PLANS.PRINCIPAL,
      name: assignedPlanRow?.plan_name || assignedPlanRow?.sp_name || assignedPlanRow?.name || 'Plan Principal',
      description: assignedPlanRow?.plan_description || assignedPlanRow?.description || '',
      isCustom: false,
      isPublic: true,
      pricePerBranchUsd: Number(basePrincipal.usd ?? PRINCIPAL_PLAN_DEFAULT_USD),
      extraBranchUsd: Number(basePrincipal.extraBranchUsd ?? basePrincipal.usd ?? EXTRA_BRANCH_DEFAULT_USD),
      extraUserUsd: Number(basePrincipal.extraUserUsd ?? EXTRA_USER_DEFAULT_USD),
      usersPerBranch: Number(basePrincipal.usersPerBranch ?? USERS_PER_BRANCH_DEFAULT),
    },
  };
}

function isTransitionAllowed(fromPlan, toPlan) {
  const normFrom = normalizePlanCode(fromPlan);
  const normTo = normalizePlanCode(toPlan);
  return Boolean(normFrom && normTo && normFrom === normTo);
}

module.exports = {
  SAAS_PLANS,
  LEGACY_PLAN_CODES,
  SAAS_ADDONS,
  SUBSCRIPTION_STATUSES,
  SAAS_FEATURES,
  CANONICAL_PLAN_FEATURES,
  DEFAULT_PLAN_LIMITS,
  CANONICAL_PLANS_CATALOG,
  ADDONS_CATALOG,
  PRINCIPAL_PLAN_DEFAULT_USD,
  PRINCIPAL_PLAN_REFERENCE_USD,
  PRINCIPAL_BRANCHES_INCLUDED_DEFAULT,
  EXTRA_BRANCH_DEFAULT_USD,
  USERS_PER_BRANCH_DEFAULT,
  EXTRA_USER_DEFAULT_USD,
  MEMBERSHIPS_ADDON_DEFAULT_USD,
  MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK,
  MEMBERSHIPS_ADDON_PRICING_DISPLAY,
  formatMembershipsAddonPricingDisplay,
  calculateBranchesMonthlyUsd,
  calculateMembershipsAddonBlocks,
  setRuntimePricingOverrides,
  getRuntimePricingOverrides,
  getConfiguredPricing,
  resolveTenantEffectivePricing,
  normalizePlanCode,
  isValidPlanCode,
  isValidStatus,
  isTransitionAllowed,
};

/**
 * Agua y Territorios — Motor de Costos Agrícolas Asociados a Contaminantes
 * Referencias y supuestos:
 *  - Umbrales de salinidad (ec_threshold, ec_slope_pct): FAO Irrigation and Drainage Paper 29
 *    (Ayers & Westcot, 1985; Maas & Hoffman, 1977) para palto, vid, hortalizas y frutales.
 *  - Márgenes brutos, daño a goteros por SST, riesgo de rechazo y remediación: supuestos
 *    referenciales de escenario (±35% incertidumbre) — no sustituyen peritaje agronómico.
 */
(function () {
  const CLP_PER_USD = 950;

  const CROPS = {
    palto: {
      name: 'Palto (Persea americana)',
      gross_margin_usd_ha: 14500,
      ec_threshold: 1.3,
      ec_slope_pct: 12.0,
      tss_sensitivity: 1.25,
      export_rejection_risk: 1.35,
    },
    vid: {
      name: 'Vid de Mesa / Vinífera',
      gross_margin_usd_ha: 11200,
      ec_threshold: 1.5,
      ec_slope_pct: 9.6,
      tss_sensitivity: 1.0,
      export_rejection_risk: 1.2,
    },
    hortalizas: {
      name: 'Hortalizas de Hoja / Frescas',
      gross_margin_usd_ha: 8400,
      ec_threshold: 1.3,
      ec_slope_pct: 13.0,
      tss_sensitivity: 0.9,
      export_rejection_risk: 1.6,
    },
    frutales: {
      name: 'Frutales de Carozo (Cerezos / Durazneros)',
      gross_margin_usd_ha: 16000,
      ec_threshold: 1.5,
      ec_slope_pct: 18.0,
      tss_sensitivity: 1.15,
      export_rejection_risk: 1.4,
    },
  };

  function computeAgriCosts({ spillProfile, concentrationFactor, frequency, cropKey, hectares }) {
    const crop = CROPS[cropKey] || CROPS.palto;
    const ha = Math.max(1, Number(hectares) || 50);

    // Multiplicador por frecuencia de exposición
    const freqMult =
      frequency === 'cronico' ? 1.85 : frequency === 'intermitente' ? 1.25 : 0.75;

    // 1. Pérdida de rendimiento (Maas-Hoffman aproximado)
    const effectiveEc = 0.6 + spillProfile.ec_delta_ds_m * concentrationFactor;
    const ecExcess = Math.max(0, effectiveEc - crop.ec_threshold);
    const yieldLossPct = Math.min(
      65,
      (ecExcess * crop.ec_slope_pct + spillProfile.phytotoxicity_pct * concentrationFactor) * freqMult
    );
    const yieldLossUsdHa = (crop.gross_margin_usd_ha * yieldLossPct) / 100;

    // 2. Daño / mantención de infraestructura de riego (SST / aceites)
    const effectiveTss = spillProfile.tss_mg_l * concentrationFactor;
    const cloggingUsdHa =
      (effectiveTss > 50 ? Math.min(1800, (effectiveTss - 50) * 1.4) : 0) *
      crop.tss_sensitivity *
      freqMult;

    // 3. Riesgo comercial / inocuidad (metales pesados, coliformes, hidrocarburos)
    const safetyRiskPct = Math.min(
      50,
      spillProfile.food_safety_risk_pct * concentrationFactor * crop.export_rejection_risk * freqMult
    );
    const safetyRiskUsdHa = (crop.gross_margin_usd_ha * safetyRiskPct) / 100 * 0.45;

    // 4. Costo de remediación / lavado de suelos / agua alternativa
    const remediationUsdHa = spillProfile.remediation_base_usd_ha * concentrationFactor * freqMult;

    const totalUsdHa = yieldLossUsdHa + cloggingUsdHa + safetyRiskUsdHa + remediationUsdHa;
    const totalUsd = totalUsdHa * ha;
    const totalClp = totalUsd * CLP_PER_USD;

    return {
      crop_name: crop.name,
      hectares: ha,
      yield_loss_pct: Number(yieldLossPct.toFixed(1)),
      yield_loss_usd_ha: Math.round(yieldLossUsdHa),
      clogging_usd_ha: Math.round(cloggingUsdHa),
      safety_risk_usd_ha: Math.round(safetyRiskUsdHa),
      remediation_usd_ha: Math.round(remediationUsdHa),
      total_usd_ha: Math.round(totalUsdHa),
      total_usd: Math.round(totalUsd),
      total_clp: Math.round(totalClp),
      epistemology: '🧮 Simulación Económica Referencial (±35% incertidumbre; no reemplaza peritaje agronómico).',
    };
  }

  window.AgriCostEngine = {
    CROPS,
    computeAgriCosts,
  };
})();

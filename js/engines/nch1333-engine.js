/**
 * Agua y Territorios — Evaluador Referencial Norma Chilena NCh 1333 (Agua para Riego)
 * Clasifica la aptitud de riego en 3 niveles claros:
 *  - apto (🟢)
 *  - restriccion (🟡)
 *  - no_apto (🔴)
 */
(function () {
  function evaluateNch1333({ spillProfile, concentrationFactor }) {
    const ecDsM = Number((0.6 + spillProfile.ec_delta_ds_m * concentrationFactor).toFixed(2));
    const tssMgL = Math.round(spillProfile.tss_mg_l * concentrationFactor);
    const safetyRisk = spillProfile.food_safety_risk_pct * concentrationFactor;

    const reasons = [];
    let level = 'apto';

    // NCh 1333: CE < 0.75 sin restricción; 0.75–3.0 restricción moderada; > 3.0 severa
    if (ecDsM >= 3.0) {
      level = 'no_apto';
      reasons.push(`CE estimada ${ecDsM} dS/m (>3.0 dS/m)`);
    } else if (ecDsM >= 1.5) {
      if (level !== 'no_apto') level = 'restriccion';
      reasons.push(`CE elevada ${ecDsM} dS/m`);
    }

    // Sólidos suspendidos (taponamiento de riego presurizado / sedimentación)
    if (tssMgL >= 400) {
      level = 'no_apto';
      reasons.push(`SST alto (${tssMgL} mg/L)`);
    } else if (tssMgL >= 100) {
      if (level !== 'no_apto') level = 'restriccion';
      reasons.push(`SST moderado (${tssMgL} mg/L)`);
    }

    // Riesgo toxicológico / metales / coliformes
    if (safetyRisk >= 22) {
      level = 'no_apto';
      reasons.push('Riesgo de metales/inocuidad sobre umbral');
    } else if (safetyRisk >= 10) {
      if (level !== 'no_apto') level = 'restriccion';
      reasons.push('Requiere análisis de laboratorio previo a riego');
    }

    const meta = {
      apto: {
        badge: '🟢 Apto Riego (Referencial NCh 1333)',
        border: '#22c55e',
        bg: 'rgba(34, 197, 94, 0.12)',
        color: '#bbf7d0',
      },
      restriccion: {
        badge: '🟡 Restricción Moderada (NCh 1333)',
        border: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.12)',
        color: '#fde68a',
      },
      no_apto: {
        badge: '🔴 No Apto Riego (Alerta NCh 1333)',
        border: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.14)',
        color: '#fecaca',
      },
    }[level];

    return {
      level,
      ec_ds_m: ecDsM,
      tss_mg_l: tssMgL,
      reasons: reasons.length ? reasons.join(' · ') : 'Parámetros simulados dentro de rango habitual.',
      ...meta,
    };
  }

  window.Nch1333Engine = {
    evaluateNch1333,
  };
})();

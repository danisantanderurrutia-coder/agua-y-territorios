/**
 * Agua y Territorios — Motor de Regeneración y Soluciones Basadas en la Naturaleza (NbS)
 * Modelo cinético de primer orden k-C* (Kadlec & Wallace) para:
 *  - Humedales Construidos de Depuración (Biofiltros)
 *  - Franjas Ribereñas Vegetadas (Buffer Ripario)
 *
 * Honestidad epistemológica: Simulación física referencial (±30%).
 * Nota técnica: Los humedales remueven muy bien SST, DBO, nutrientes y retienen metales
 * particulados, pero tienen baja remoción de sales disueltas (salmueras).
 */
(function () {
  // Tasas efectivas de remoción máxima (R_max) y constante areal k (m/año equivalente normalizado)
  const REMOVAL_PARAMS = {
    relave_minero: { r_max: 0.78, k_ha: 0.28, note: 'Alta sedimentación de SST y retención de metales particulados en rizósfera.' },
    drenaje_acido: { r_max: 0.62, k_ha: 0.22, note: 'Humedal anaeróbico/caliza neutraliza acidez y precipita Fe/Cu.' },
    aguas_servidas: { r_max: 0.85, k_ha: 0.35, note: 'Alta remoción de DBO₅, coliformes y sólidos suspendidos.' },
    purines_nitratos: { r_max: 0.75, k_ha: 0.30, note: 'Desnitrificación microbiana y absorción vegetal de N y P.' },
    hidrocarburos: { r_max: 0.55, k_ha: 0.20, note: 'Requiere trampa de aceites previa + biodegradación en sustrato.' },
    salmueras: { r_max: 0.14, k_ha: 0.08, note: 'Limitación física: los humedales NO desalinizan salmueras concentradas.' },
  };

  function computeRegeneration({ spillTypeKey, wetlandHa, riparianKm, baseConcentrationFactor }) {
    const p = REMOVAL_PARAMS[spillTypeKey] || REMOVAL_PARAMS.relave_minero;
    const ha = Math.max(0, Number(wetlandHa) || 0);
    const km = Math.max(0, Number(riparianKm) || 0);

    // Modelo k-C* simplificado: R = R_max * (1 - exp(-k * Area_ha))
    const wetlandRemoval = p.r_max * (1 - Math.exp(-p.k_ha * ha));
    // Aporte adicional de franja ribereña vegetada (máx +10% en escorrentía/sedimentos)
    const riparianBonus = Math.min(0.10, km * 0.012);
    const totalRemoval = Math.min(0.88, wetlandRemoval + riparianBonus);

    const postConcentrationFactor = Math.max(0.08, baseConcentrationFactor * (1 - totalRemoval));

    return {
      wetland_ha: ha,
      riparian_km: km,
      removal_pct: Number((totalRemoval * 100).toFixed(1)),
      post_concentration_factor: postConcentrationFactor,
      technical_note: p.note,
      epistemology: '🧮 Simulación NbS (Modelo k-C* Kadlec & Wallace, ±30% incertidumbre).',
    };
  }

  window.NbsRegenerationEngine = {
    computeRegeneration,
  };
})();

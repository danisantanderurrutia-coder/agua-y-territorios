/**
 * Agua y Territorios — Modal de Reporte Ciudadano (30 segundos)
 */
(function () {
  const modal = document.getElementById('report-modal');
  const form = document.getElementById('report-form');
  const latInput = document.getElementById('rep-lat');
  const lonInput = document.getElementById('rep-lon');

  document.getElementById('btn-open-report').addEventListener('click', () => {
    modal.classList.remove('hidden');
  });

  document.getElementById('btn-close-modal').addEventListener('click', () => {
    modal.classList.add('hidden');
  });

  // Permite fijar coordenadas haciendo clic en el mapa cuando el modal está cerrado
  if (window.AguaMap?.map) {
    window.AguaMap.map.on('click', (e) => {
      latInput.value = e.latlng.lat.toFixed(5);
      lonInput.value = e.latlng.lng.toFixed(5);
    });
  }

  document.getElementById('btn-use-gps').addEventListener('click', () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      latInput.value = pos.coords.latitude.toFixed(5);
      lonInput.value = pos.coords.longitude.toFixed(5);
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      lat: Number(fd.get('lat')),
      lon: Number(fd.get('lon')),
      visual_color: fd.get('visual_color'),
      odor_or_foam: form.querySelector('#rep-odor').checked,
      ph_opt: fd.get('ph_opt'),
      ec_us_cm_opt: fd.get('ec_us_cm_opt'),
      notes: fd.get('notes'),
    };

    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      form.reset();
      modal.classList.add('hidden');
      if (window.AguaMap?.reloadReports) {
        await window.AguaMap.reloadReports();
      }
    }
  });
})();

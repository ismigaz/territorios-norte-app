import { maximumBackupBytes, store, today } from './storage.js';

export function setupBackup({ onImport, canImport }) {
  const input = document.getElementById('backup-file');
  const button = document.getElementById('backup-import');
  const download = document.getElementById('backup-export');
  const caption = document.getElementById('backup-caption');
  const status = document.getElementById('backup-status');
  const landing = document.getElementById('backup-panel');

  function showMap(loaded) {
    landing.classList.toggle('ready', loaded);
    document.querySelectorAll('[data-requires-map]').forEach(element => { element.hidden = !loaded; });
    caption.textContent = loaded
      ? 'Comparte un respaldo actualizado para pasar los cambios a otro dispositivo.'
      : 'Importa el respaldo que te compartieron para cargar el mapa, las campañas y las salidas.';
    download.hidden = !loaded;
  }

  button.addEventListener('click', () => {
    if (canImport()) input.click();
    else status.textContent = 'Termina la edición o salida en curso antes de importar.';
  });

  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    button.disabled = true;
    status.textContent = 'Importando…';
    try {
      if (file.size > maximumBackupBytes) throw new Error('El archivo supera el tamaño admitido de 5 MB.');
      let incoming;
      try {
        incoming = JSON.parse(await file.text());
      } catch {
        throw new Error('Selecciona un archivo JSON de respaldo válido.');
      }
      await store.importBackup(incoming, () => confirm(
        'El respaldo incluye una edición diferente del mapa. Aceptar usa el mapa del archivo. Cancelar conserva el mapa de este navegador. Las campañas y salidas se combinan en ambos casos.'
      ));
      await onImport();
      status.textContent = 'Respaldo importado en este navegador.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  download.addEventListener('click', () => {
    try {
      const data = store.read();
      if (!data) throw new Error('Primero importa un respaldo.');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `territorios-norte-${today()}-${Date.now()}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      status.textContent = 'Respaldo exportado.';
    } catch (error) {
      status.textContent = error.message;
    }
  });
  return { showMap };
}

import { maximumBackupBytes, store, today } from './storage.js';

export function setupBackup({ onImport, canImport, notify }) {
  const input = document.getElementById('backup-file');
  const button = document.getElementById('backup-import');
  const download = document.getElementById('backup-export');
  const caption = document.getElementById('backup-caption');
  const trigger = document.getElementById('backup-menu-trigger');
  const menu = document.getElementById('backup-menu');
  const empty = document.getElementById('backup-empty');

  function showMap(loaded) {
    empty.hidden = loaded;
    document.querySelectorAll('[data-requires-map]').forEach(element => { element.hidden = !loaded; });
  }

  function updateSummary() {
    try {
      const data = store.read();
      download.disabled = !data;
      if (!data) {
        caption.textContent = 'Aún no hay un mapa importado.';
        return;
      }
      const campaigns = data.campaigns.length;
      const outings = data.outings.length;
      caption.textContent = `${campaigns} ${campaigns === 1 ? 'campaña' : 'campañas'} · ${outings} ${outings === 1 ? 'salida' : 'salidas'}`;
    } catch {
      download.disabled = true;
      caption.textContent = 'Los datos locales no se pudieron leer.';
    }
  }

  menu.addEventListener('toggle', event => {
    const open = event.newState === 'open';
    trigger.setAttribute('aria-expanded', String(open));
    if (open) updateSummary();
  });

  button.addEventListener('click', () => {
    menu.hidePopover();
    if (canImport()) input.click();
    else notify('Termina la edición o salida en curso antes de importar.');
  });

  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    button.disabled = true;
    notify('Importando…');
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
      notify(incoming.kind === 'territory' ? 'Territorio importado en este navegador.' : 'Respaldo importado en este navegador.');
    } catch (error) {
      notify(error.message);
    } finally {
      button.disabled = false;
    }
  });

  download.addEventListener('click', () => {
    menu.hidePopover();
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
      notify('Respaldo exportado.');
    } catch (error) {
      notify(error.message);
    }
  });
  return { showMap };
}

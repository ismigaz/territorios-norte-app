const order = new Intl.Collator('es-CO', { numeric: true, sensitivity: 'base' });
const weekday = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long' });
const $ = id => document.getElementById(id);
const singleLine = text => text.replace(/\s+/g, ' ').trim();
const filePart = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'campana';
const sections = { complete: 'completo', pending: 'faltantes', covered: 'abarcadas' };

function byDistrict(blocks, districts, prefix = '') {
  const indexes = new Map(districts.map(({ id, name }, index) => [id, { name, index }]));
  const groups = new Map();
  for (const block of blocks) {
    const id = block.districtId ?? block.district;
    const known = indexes.get(id);
    if (!groups.has(id)) {
      groups.set(id, {
        title: singleLine(block.districtName ?? known?.name ?? 'Barrio sin identificar'),
        index: known?.index ?? districts.length,
        blocks: [],
      });
    }
    groups.get(id).blocks.push(block);
  }
  return [...groups.values()].sort((a, b) => a.index - b.index || order.compare(a.title, b.title)).map(group => {
    const names = group.blocks.sort((a, b) => order.compare(a.name, b.name) || order.compare(a.id, b.id));
    return `${prefix}${group.title}: ${names.map(block => singleLine(block.name)).join(', ')}`;
  });
}

export function outingMessage({ day, shift, blocks, districts }) {
  const name = weekday.format(new Date(day + 'T00:00:00Z')).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const date = day.split('-').reverse().join('/');
  const heading = `Salida de predicacion ${name[0].toUpperCase() + name.slice(1)} ${date}`;
  const [first, ...otherDistricts] = byDistrict(blocks, districts);
  return [shift ? `${heading} ${shift}` : heading, first, otherDistricts.join(' | ')].filter(Boolean).join('\n');
}

export function campaignMessage({ campaign, startDate, day, blocks, districts, scope }) {
  const done = blocks.filter(block => block.covered);
  const pending = blocks.filter(block => !block.covered);
  const lines = [`Campaña: ${singleLine(campaign)}`, ...(startDate ? [`Inicio: ${startDate}`] : []), `Corte al ${day}`];
  if (scope !== 'covered') {
    lines.push('', `Cuadras faltantes (${pending.length} de ${blocks.length})`,
      ...(pending.length ? byDistrict(pending, districts, '• ') : ['Ninguna.']));
  }
  if (scope !== 'pending') {
    const heading = scope === 'covered' ? 'Cuadras abarcadas' : 'Resumen de cuadras abarcadas';
    lines.push('', `${heading} (${done.length} de ${blocks.length})`,
      ...(done.length ? byDistrict(done, districts, '• ') : ['Ninguna.']));
  }
  return lines.join('\n');
}

export function setupShare() {
  const dialog = $('share-dialog');
  const message = $('share-message');
  const status = $('share-status');
  const scope = $('share-scope');
  const copy = $('share-copy');
  const download = $('share-download');
  const retry = $('share-retry');
  let report = null;
  let sharingLink = false;
  let version = 0;

  function renderReport() {
    message.value = campaignMessage({ ...report.data, scope: scope.value });
    status.textContent = '';
  }

  function setReady(ready) {
    $('share-preview').hidden = !ready;
    $('share-scope-field').hidden = !ready || !report;
    copy.disabled = !ready;
    download.disabled = !ready;
  }

  function show(title, context, isReport, isLink = false) {
    sharingLink = isLink;
    $('share-preview-label').textContent = isLink ? 'Enlace' : 'Mensaje';
    $('share-copy-label').textContent = isLink ? 'Copiar enlace' : 'Copiar mensaje';
    message.rows = isReport ? 9 : 3;
    $('share-title').textContent = title;
    $('share-context').textContent = context;
    retry.hidden = true;
    download.hidden = !isReport;
    status.textContent = '';
    message.value = '';
    if (!dialog.open) dialog.showModal();
  }

  function showOuting(text, saved) {
    report = null;
    version++;
    show(saved ? 'Salida registrada' : 'Compartir salida', 'Copia el mensaje para pegarlo en WhatsApp.', false);
    message.value = text;
    setReady(true);
    copy.focus();
  }

  function showBlockLink(url, count) {
    report = null;
    version++;
    const detail = count === 1 ? '1 cuadra' : count + ' cuadras';
    show('Compartir cuadras', detail + ' · Envía el enlace a quien tenga acceso al sitio.', false, true);
    message.value = url;
    setReady(true);
    copy.focus();
  }

  async function loadReport() {
    const request = ++version;
    retry.hidden = true;
    setReady(false);
    status.textContent = 'Actualizando la cobertura…';
    try {
      const data = await report.load();
      if (request !== version) return;
      report.data = data;
      renderReport();
      setReady(true);
    } catch (error) {
      if (request !== version) return;
      status.textContent = error.message;
      retry.hidden = false;
    }
  }

  function showReport(campaign, load) {
    report = { load, data: null };
    scope.value = 'complete';
    show('Reporte de campaña', campaign, true);
    void loadReport();
  }

  dialog.addEventListener('close', () => { if (!dialog.open) version++; });
  retry.addEventListener('click', () => { void loadReport(); });
  scope.addEventListener('change', renderReport);
  copy.addEventListener('click', async () => {
    const request = version;
    const value = message.value;
    try {
      await navigator.clipboard.writeText(value);
      if (request === version) status.textContent = sharingLink ? 'Enlace copiado.' : 'Mensaje copiado.';
    } catch {
      if (request !== version) return;
      message.focus();
      message.select();
      message.setSelectionRange(0, value.length);
      status.textContent = 'Usa la opción Copiar de tu dispositivo para copiar el texto seleccionado.';
    }
  });
  download.addEventListener('click', () => {
    const file = new Blob([message.value + '\n'], { type: 'text/plain;charset=utf-8' });
    const href = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = href;
    link.download = `${filePart(report.data.campaign)}-${report.data.fileDate}-${sections[scope.value]}.txt`;
    dialog.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  });

  return { showOuting, showReport, showBlockLink };
}

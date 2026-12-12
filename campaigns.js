import { icon } from './icons.js';
import { outingMessage, setupShare } from './share.js';
import { store, today } from './storage.js';

const $ = id => document.getElementById(id);
const legacy = { id: 'previous', name: 'Cobertura anterior' };
const preferenceKey = 'territorios-norte.campaign';
const maximumSelection = 250;
const bogotaHour = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', hour: 'numeric', hourCycle: 'h23' });
const readableDate = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', dateStyle: 'medium' });
const compactDate = value => new Intl.DateTimeFormat('es-CO', {
  timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit',
}).format(new Date(value + 'T00:00:00Z'));

const daysBefore = (day, days) => {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};

function outingDateRange(campaign) {
  if (!campaign || campaign.id === legacy.id) return { min: '', max: '', available: false };
  const now = today();
  const recentLimit = daysBefore(now, 15);
  const min = campaign.startsOn > recentLimit ? campaign.startsOn : recentLimit;
  const max = campaign.endsOn && campaign.endsOn < now ? campaign.endsOn : now;
  return { min, max, available: min <= max };
}

const formatDate = value => readableDate.format(new Date(value + 'T00:00:00Z'));
const blockCount = n => `${n} ${n === 1 ? 'cuadra' : 'cuadras'}`;
const suggestedShift = day => day === today() ? (Number(bogotaHour.format(new Date())) < 12 ? 'AM' : 'PM') : '';

function remember(id) {
  try {
    localStorage.setItem(preferenceKey, id);
  } catch {
    // The selected campaign can still be used with browser storage disabled.
  }
}

function remembered() {
  try {
    return localStorage.getItem(preferenceKey);
  } catch {
    return null;
  }
}

function period(campaign) {
  if (!campaign) return '';
  if (campaign.id === legacy.id) return 'Sin fechas registradas';
  if (campaign.startsOn === campaign.endsOn) return formatDate(campaign.startsOn);
  return campaign.endsOn ? `${formatDate(campaign.startsOn)} a ${formatDate(campaign.endsOn)}` :
    `Desde el ${formatDate(campaign.startsOn)}`;
}

function completionDate(campaign, blocks) {
  if (!campaign || campaign.id === legacy.id) return '';
  const allBlocks = new Set(blocks().map(block => block.id));
  if (!allBlocks.size) return '';
  try {
    const data = store.read();
    const covered = new Set(store.coverage(campaign.id).blockIds);
    if (![...allBlocks].every(id => covered.has(id))) return '';
    const completed = new Set();
    const outings = data.outings.filter(outing => outing.campaignId === campaign.id)
      .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
    for (const outing of outings) {
      outing.blocks.forEach(block => completed.add(block.id));
      if ([...allBlocks].every(id => completed.has(id))) return outing.day;
    }
    return campaign.endsOn ?? '';
  } catch {
    return '';
  }
}

function alertBox(id, message = '') {
  const el = $(id);
  el.textContent = message;
  el.hidden = !message;
}

function setFormBusy(form, busy) {
  form.querySelectorAll('button, input, select').forEach(node => { node.disabled = busy; });
  form.dataset.busy = String(busy);
}

export function setupCampaigns({ blocks, districts, refreshMap, hasLegacy, mapBusy, hasSelectedBlocks, selectedBlockIds, onChange, onStart, toast }) {
  const share = setupShare();
  let list = [];
  let selected = '';
  let covered = new Set();
  let loaded = false, coverageReady = false, problem = '';
  let loadSequence = 0, historySequence = 0;
  let draft = null, campaignDraft = null, history = null, refreshing = false;

  const choices = () => hasLegacy() ? [...list, legacy] : list;
  const current = () => choices().find(c => c.id === selected);
  const isCovered = item => selected === legacy.id ? Boolean(item.covered) : covered.has(item.id);

  function renderCampaignOptions() {
    const options = choices().map(campaign => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'campaign-option';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(campaign.id === selected));
      const copy = document.createElement('span');
      copy.className = 'campaign-option-copy';
      const name = document.createElement('span');
      name.className = 'campaign-option-name';
      name.textContent = campaign.name;
      const date = document.createElement('span');
      date.className = 'campaign-option-date';
      const completedOn = completionDate(campaign, blocks);
      date.textContent = campaign.id === legacy.id ? 'Sin fechas registradas' :
        `Inicio ${compactDate(campaign.startsOn)}${completedOn ? ` · Fin ${compactDate(completedOn)}` : ''}`;
      copy.append(name, date);
      const mark = document.createElement('span');
      mark.className = 'campaign-option-mark';
      if (campaign.id === selected) icon('check', mark);
      option.append(copy, mark);
      option.addEventListener('click', () => {
        $('campaign-options').hidePopover();
        void choose(campaign.id);
      });
      return option;
    });
    $('campaign-options-list').replaceChildren(...options);
  }

  function render() {
    const campaign = current();
    $('coverage-title').textContent = campaign?.name ?? 'Cobertura';
    const select = $('campaign-select');
    const buttonLock = !loaded || Boolean(draft) || mapBusy();
    $('campaign-current-name').textContent = current()?.name ?? (loaded ? 'Sin campañas' : problem ? 'Sin datos' : 'Cargando…');
    select.setAttribute('aria-label', current() ? `Campaña: ${current().name}` : 'Seleccionar campaña');
    select.disabled = buttonLock;
    const description = $('campaign-period');
    description.textContent = problem || period(campaign);
    description.classList.toggle('campaign-problem', Boolean(problem));
    $('campaign-add').disabled = buttonLock;
    $('record-history').disabled = buttonLock || !campaign || hasSelectedBlocks();
    $('campaign-share').disabled = buttonLock || !campaign || hasSelectedBlocks();
    $('record-start').disabled = buttonLock || !campaign || campaign.id === legacy.id || campaign.startsOn > today() || !outingDateRange(campaign).available;

  }

  function update() {
    onChange();
  }

  async function choose(id, { keepCoverage = false } = {}) {
    const fetchId = ++loadSequence;
    const retain = keepCoverage && id === selected && coverageReady;
    selected = id;
    problem = '';
    if (!retain) {
      covered = new Set();
      coverageReady = id === legacy.id;
    }
    if (id) remember(id);
    update();
    if (!id || id === legacy.id) return;
    try {
      const data = store.coverage(id);
      if (fetchId !== loadSequence) return;
      covered = new Set(data.blockIds);
      coverageReady = true;
    } catch {
      if (fetchId !== loadSequence) return;
      problem = retain ? 'Cobertura por actualizar' : 'Cobertura no disponible';
    }
    update();
  }

  async function refresh(linkedCampaign = '') {
    if (refreshing || draft || campaignDraft || mapBusy()) return;
    refreshing = true;
    try {
      list = store.campaigns();
      loaded = true;
      if (draft || campaignDraft || mapBusy()) return;
      const available = choices();
      const saved = remembered();
      const now = today();
      const active = list.find(c => c.startsOn <= now && (!c.endsOn || c.endsOn >= now));
      const sessionChoice = [linkedCampaign, selected, saved].find(id => available.some(c => c.id === id));
      await choose(sessionChoice ?? active?.id ?? available[0]?.id ?? '', { keepCoverage: true });
    } catch {
      problem = 'Campañas no disponibles';
      update();
    } finally {
      refreshing = false;
    }
  }

  function countMessage() {
    if (!loaded) return problem || 'Cargando campañas…';
    if (!selected) return 'Crea una campaña para empezar.';
    if (!coverageReady) return problem || 'Cargando cobertura…';
    return null;
  }

  function start(ids = []) {
    if ($('record-start').disabled) return;
    const campaign = current();
    const range = outingDateRange(campaign);
    if (!range.available) return;
    const now = today();
    const suggestedDay = campaign.endsOn && campaign.endsOn < now ? campaign.endsOn : now;
    const day = suggestedDay < range.min ? range.min : suggestedDay > range.max ? range.max : suggestedDay;
    const currentIds = new Set(blocks().map(block => block.id));
    draft = {
      id: crypto.randomUUID(),
      campaign,
      ids: new Set(ids.filter(id => currentIds.has(id)).slice(0, maximumSelection)),
      day,
      shift: suggestedShift(day),
      participant: '',
    };
    onStart();
    update();
  }

  function stop() {
    draft = null;
    update();
  }

  function toggleBlock(id) {
    if (!draft) return;
    if (draft.ids.has(id)) {
      draft.ids.delete(id);
    } else {
      if (draft.ids.size >= maximumSelection) {
        toast('Una salida admite hasta 250 cuadras.');
        return;
      }
      draft.ids.add(id);
    }
    update();
  }

  $('campaign-options').addEventListener('toggle', event => {
    $('campaign-select').setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState === 'open') renderCampaignOptions();
  });
  $('campaign-select').addEventListener('click', () => {
    const menu = $('campaign-options');
    if (menu.matches(':popover-open')) {
      menu.hidePopover();
      return;
    }
    renderCampaignOptions();
    menu.showPopover();
  });
  $('campaign-add').addEventListener('click', () => {
    $('campaign-options').hidePopover();
    campaignDraft = crypto.randomUUID();
    $('campaign-form').reset();
    $('campaign-from').value = today();
    $('campaign-to').min = $('campaign-from').value;
    alertBox('campaign-error');
    $('campaign-dialog').showModal();
    $('campaign-name').focus();
  });
  $('campaign-dialog').addEventListener('close', () => { campaignDraft = null; });
  $('campaign-from').addEventListener('change', () => { $('campaign-to').min = $('campaign-from').value; });
  $('campaign-form').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    alertBox('campaign-error');
    if (!$('campaign-name').value.trim()) {
      alertBox('campaign-error', 'Escribe el nombre de la campaña.');
      return;
    }
    setFormBusy(form, true);
    try {
      const campaign = await store.createCampaign({
        id: campaignDraft,
        name: $('campaign-name').value,
        startsOn: $('campaign-from').value,
        endsOn: $('campaign-to').value || null,
      });
      if (!list.some(item => item.id === campaign.id)) list.unshift(campaign);
      $('campaign-dialog').close();
      await choose(campaign.id);
      toast('Campaña creada.');
    } catch (err) {
      alertBox('campaign-error', err.message);
    } finally {
      setFormBusy(form, false);
    }
  });

  $('campaign-share').addEventListener('click', () => {
    const campaign = current();
    if (!campaign) return;
    share.showReport(campaign.name, async () => {
      const [refreshed, coverage] = await Promise.all([
        refreshMap(),
        campaign.id === legacy.id ? null : store.coverage(campaign.id),
      ]);
      if (!refreshed) throw new Error('No se pudo actualizar el mapa. Intenta de nuevo.');
      const latest = new Set(coverage?.blockIds);
      const fileDate = today();
      return {
        campaign: campaign.name,
        startDate: campaign.id === legacy.id ? '' : compactDate(campaign.startsOn),
        day: formatDate(fileDate),
        fileDate,
        districts: districts(),
        blocks: blocks().map(block => ({
          ...block, covered: coverage ? latest.has(block.id) : Boolean(block.covered),
        })),
      };
    });
  });

  function shareOuting(entry, saved = false) {
    const catalog = new Map(blocks().map(block => [block.id, block]));
    share.showOuting(outingMessage({
      day: entry.day,
      shift: entry.shift,
      blocks: entry.blocks.map(block => ({
        ...block, district: catalog.get(block.id)?.district,
      })),
      districts: districts(),
    }), saved);
  }

  $('record-start').addEventListener('click', () => {
    const ids = selectedBlockIds();
    if (!ids.length) {
      toast('Selecciona una o varias cuadras antes de registrar la salida.');
      return;
    }
    start(ids);
    review();
  });
  function review() {
    if (!draft?.ids.size) return;
    $('record-campaign').textContent = `${draft.campaign.name} · ${period(draft.campaign)}`;
    const range = outingDateRange(draft.campaign);
    if (!range.available) return;
    draft.day = draft.day < range.min ? range.min : draft.day > range.max ? range.max : draft.day;
    $('record-date').min = range.min;
    $('record-date').max = range.max;
    $('record-date').value = draft.day;
    $('record-shift').value = draft.shift;
    $('record-participant').value = draft.participant;
    $('record-preview-count').textContent = blockCount(draft.ids.size);
    $('record-preview-blocks').textContent = blocks().filter(block => draft.ids.has(block.id)).map(block => block.name).join(', ');
    alertBox('record-error');
    $('record-dialog').showModal();
    update();
  }
  $('record-dialog').addEventListener('close', () => {
    if (!draft) return;
    draft.day = $('record-date').value;
    draft.shift = $('record-shift').value;
    draft.participant = $('record-participant').value;
    stop();
  });
  $('record-date').addEventListener('change', () => {
    $('record-shift').value = suggestedShift($('record-date').value);
  });
  $('record-form').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!draft?.ids.size) return;
    alertBox('record-error');
    const { campaign, id, ids } = draft;
    const formData = {
      id,
      campaignId: campaign.id,
      day: $('record-date').value,
      shift: $('record-shift').value,
      participant: $('record-participant').value,
      blockIds: [...ids],
    };
    const range = outingDateRange(campaign);
    if (!range.available || formData.day < range.min || formData.day > range.max) {
      alertBox('record-error', 'La fecha debe estar entre los últimos 15 días y hoy, dentro del período de la campaña.');
      return;
    }
    setFormBusy(form, true);
    let entry;
    try {
      entry = await store.createOuting(formData);
    } catch (err) {
      alertBox('record-error', err.message);
      return;
    } finally {
      setFormBusy(form, false);
    }
    for (const blockId of ids) covered.add(blockId);
    $('record-dialog').close();
    stop();
    shareOuting(entry, true);
    void choose(selected, { keepCoverage: true });
  });

  async function loadHistory(cursor) {
    const version = ++historySequence;
    const campaign = history.campaign;
    const more = $('history-more');
    more.hidden = true;
    alertBox('history-message', 'Cargando registros…');
    try {
      const data = store.history(campaign.id, cursor);
      if (version !== historySequence) return;
      for (const entry of data.entries) {
        const li = document.createElement('li');
        const heading = document.createElement('strong');
        heading.textContent = `${formatDate(entry.day)} · ${blockCount(entry.blocks.length)}`;
        li.append(heading);
        if (entry.participant) {
          const name = document.createElement('p');
          name.textContent = entry.participant;
          li.append(name);
        }
        const names = document.createElement('p');
        names.textContent = entry.blocks.map(block => block.name).join(', ');
        const shareButton = document.createElement('button');
        shareButton.type = 'button';
        shareButton.className = 'button';
        shareButton.textContent = 'Compartir salida';
        icon('share', shareButton);
        shareButton.addEventListener('click', () => shareOuting(entry));
        li.append(names, shareButton);
        $('history-list').append(li);
      }
      alertBox('history-message', !$('history-list').children.length ? 'Todavía no hay salidas registradas.' : '');
      history.next = data.next;
      more.textContent = 'Cargar más';
      more.hidden = !data.next;
    } catch (err) {
      if (version !== historySequence) return;
      alertBox('history-message', err.message);
      history.next = cursor;
      more.textContent = 'Reintentar';
      more.hidden = false;
    }
  }

  $('record-history').addEventListener('click', () => {
    const campaign = current();
    if (!campaign) return;
    history = { campaign, next: null };
    $('history-campaign').textContent = `${campaign.name} · ${period(campaign)}`;
    $('history-list').replaceChildren();
    $('history-dialog').showModal();
    if (campaign.id === legacy.id) {
      $('history-more').hidden = true;
      alertBox('history-message', 'Las marcas anteriores se conservan en el mapa. Se registraron sin fecha de salida.');
      return;
    }
    void loadHistory(null);
  });
  $('history-more').addEventListener('click', () => { void loadHistory(history.next); });
  $('history-dialog').addEventListener('close', () => { historySequence++; });

  document.querySelectorAll('[data-close]').forEach(button => {
    button.addEventListener('click', () => $(button.dataset.close).close());
  });
  for (const id of ['campaign-dialog', 'record-dialog']) {
    $(id).addEventListener('cancel', e => {
      if ($(id).querySelector('form').dataset.busy === 'true') e.preventDefault();
    });
  }

  return {
    render, refresh, start, stop, review, toggleBlock, isCovered, countMessage,
    currentId: () => current()?.id ?? '',
    selectedCount: () => draft?.ids.size ?? 0,
    showBlockLink: share.showBlockLink,
    isRecording: () => Boolean(draft),
    includes: id => draft?.ids.has(id) ?? false,
    canRecord: () => !$('record-start').disabled,
    isLegacy: () => selected === legacy.id,
  };
}

import { icon } from './icons.js?v=4.9.3';
import { setupCampaigns } from './campaigns.js?v=4.9.3';
import { buildBlockLink, readBlockLink } from './block-links.js';
import { area, containsPoint, isSimple, outsideArea } from './geometry.js';
import { setupBackup } from './backup.js';
import { storageKey, store, validateBackup } from './storage.js';

const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const mobile = matchMedia('(max-width: 760px)');
const latLng = ([x, y]) => [-y, x];
const position = ({ lat, lng }) => [Math.round(lng * 100) / 100, Math.round(-lat * 100) / 100];
const geometryCoords = groups => groups.map(poly => poly.map(ring => ring.map(latLng)));
const normalize = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
const palette = [
  ['#fcaebb', 'Rosa suave'], ['#9de7d7', 'Aguamarina'], ['#ff92da', 'Fucsia'],
  ['#f2f0a1', 'Amarillo'], ['#ffcd8a', 'Naranja'], ['#bf9bde', 'Lila'],
  ['#74d1ea', 'Azul'], ['#a9ee8a', 'Verde'], ['#f87089', 'Coral'],
  ['#a4b8ed', 'Azul lavanda'], ['#b4dcb1', 'Verde suave'], ['#ded1b8', 'Arena'],
];

let source, map, layers, referenceBounds, labelOverlay;
let revisions = { revision: 0, districts: {}, blocks: {} };
let records = { districts: [], blocks: [] };
let selection = null, openDistrict = null, drawing = null, editing = null;
let filter = 'all', showDistricts = true;
let linkDraft = null;
let selectedBlocks = new Set(), territoryEditing = false;
let linked = readBlockLink(location.href);
let syncState = 'loading', busy = false, toastTimeout;

document.querySelectorAll('[data-icon]').forEach(el => icon(el.dataset.icon, el));

function element(tag, className, content) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (content != null) el.textContent = content;
  return el;
}

function button(label, symbol, action, className = 'button', iconOnly = false) {
  const el = element('button', className, iconOnly ? undefined : label);
  el.type = 'button';
  if (iconOnly) {
    el.title = label;
    el.setAttribute('aria-label', label);
  }
  icon(symbol, el);
  el.addEventListener('click', action);
  return el;
}

function updateRecords() {
  for (const group of ['districts', 'blocks']) {
    const map = new Map(source[group].map(item => [item.id, item]));
    for (const [id, patch] of Object.entries(revisions[group])) {
      if (patch.deleted) map.delete(id);
      else map.set(id, { ...map.get(id), id, ...patch });
    }
    records[group] = [...map.values()];
  }
}

const itemFor = (type, id) => records[type].find(item => item.id === id);
const districtFor = block => itemFor('districts', block.district);
const childrenOf = id => records.blocks.filter(block => block.district === id);
const isCovered = item => Boolean(item) && campaigns.isCovered(item);
const countDone = items => items.filter(isCovered).length;
const blockStatus = item => campaigns.countMessage() ? 'Cuadra' : isCovered(item) ? 'Abarcada' : 'Pendiente';
const blockColor = block => districtFor(block)?.color ?? '#c4cfc7';
const codeFor = district => /^[A-I]$/.test(district.id) ? district.id : district.name[0].toUpperCase();

function stateIndicator(state, custom) {
  syncState = state;
  const copy = { loading: 'Cargando datos…', saving: 'Guardando…', ready: 'Guardado en este navegador', error: 'Datos locales no disponibles' };
  const el = $('sync');
  el.dataset.state = state;
  el.textContent = custom || copy[state];
  icon(state === 'error' ? 'circle-alert' : 'check', el);
}

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 4200);
}

function readState({ quiet = false } = {}) {
  if (busy) return false;
  try {
    const next = store.read().state;
    const changed = next.revision !== revisions.revision;
    revisions = next;
    if (changed) {
      updateRecords();
      if (map) render();
    }
    stateIndicator('ready');
    return true;
  } catch {
    stateIndicator('error');
    if (!quiet) toast('No se pudieron leer los cambios guardados en el navegador.');
    return false;
  }
}

function setBusy(value) {
  busy = value;
  $('edit-form').querySelector('button[type="submit"]').disabled = value;
  $('inspector').querySelectorAll('button[data-mutation]').forEach(el => { el.disabled = value; });
}

async function save(changes, message) {
  if (busy) return false;
  setBusy(true);
  stateIndicator('saving');
  try {
    const { state, conflict } = await store.saveChanges(revisions.revision, changes);
    revisions = state;
    updateRecords();
    render();
    stateIndicator('ready');
    if (conflict) {
      toast('El mapa cambió en otra pestaña. Revisa el cambio y vuelve a guardar.');
      return false;
    }
    toast(message);
    return true;
  } catch (error) {
    stateIndicator('error', 'Cambio sin guardar');
    toast(error.message);
    return false;
  } finally {
    setBusy(false);
  }
}

function renderCoverage() {
  const total = records.blocks.length;
  const covered = countDone(records.blocks);
  const rate = total ? Math.round(covered / total * 100) : 0;
  const message = campaigns.countMessage();
  $('percent').textContent = message ? '—' : `${rate}%`;
  $('coverage-count').textContent = message ?? `${covered} de ${total} cuadras abarcadas`;
  $('progress').firstElementChild.style.width = `${rate}%`;
  $('progress').setAttribute('aria-valuenow', String(rate));
  $('district-count').textContent = `${records.districts.length} barrios`;
}

const isSelectingBlocks = () => Boolean(linkDraft) || campaigns.isRecording();
const isPicked = id => selectedBlocks.has(id) || Boolean(linkDraft?.ids.has(id)) || campaigns.includes(id);
const isLinked = id => linked?.ids.has(id) ?? false;
const linkedBlocks = () => records.blocks.filter(block => isLinked(block.id));

function passesFilter(block) {
  if (!block) return false;
  return isLinked(block.id) || isPicked(block.id) || filter === 'all' || Boolean(campaigns.countMessage()) || (filter === 'covered') === isCovered(block);
}

function entry({ item, type, color, info, active = false, showBlocks }) {
  const picking = isSelectingBlocks();
  const picked = type === 'blocks' && isPicked(item.id);
  const el = button('', null, () => {
    if (picking) {
      if (type === 'blocks') pickBlock(item.id);
      else {
        openDistrict = showBlocks ? null : item.id;
        renderList();
      }
      return;
    }
    if (type === 'blocks' && !territoryEditing) {
      toggleSelectedBlock(item.id);
      return;
    }
    if (drawing) {
      toast('Termina o cancela el dibujo antes de cambiar la selección.');
      return;
    }
    select(type, item.id, { focus: true });
    if (type === 'districts') openDistrict = showBlocks ? null : item.id;
    showView('map');
    renderList();
  }, `entry${active ? ' active' : ''}${isLinked(item.id) ? ' block-linked' : ''}${picked ? ' record-selected' : ''}`);
  el.dataset.entry = item.id;
  if (type === 'blocks' && !territoryEditing) el.setAttribute('aria-pressed', String(picked));
  if (type === 'districts') el.setAttribute('aria-expanded', String(Boolean(showBlocks)));
  const token = element('span', 'token', type === 'districts' ? codeFor(item) : undefined);
  token.style.setProperty('--color', color);
  if (type === 'blocks') icon(isCovered(item) ? 'check' : 'grid', token);
  const description = element('span', 'entry-main');
  description.append(element('span', 'entry-name', item.name), element('span', 'entry-info', info));
  el.append(token, description);
  if (type === 'blocks' && !territoryEditing) {
    const check = element('span', 'record-check', picked ? '✓' : '□');
    check.setAttribute('aria-hidden', 'true');
    el.append(check);
  } else if (type === 'blocks') icon('map-pin', el.appendChild(element('span', 'sr-only')));
  else if (showBlocks) el.setAttribute('aria-current', 'true');
  return el;
}

function renderList() {
  const el = $('list');
  const search = normalize($('search').value.trim());
  const items = document.createDocumentFragment();
  for (const district of records.districts) {
    const blocks = childrenOf(district.id);
    const matching = blocks.filter(block => passesFilter(block) && normalize(`${block.name} ${block.id}`).includes(search));
    const districtMatches = normalize(`${district.name} ${district.id}`).includes(search);
    if (search && !districtMatches && !matching.length) continue;
    const showBlocks = openDistrict === district.id || Boolean(search && matching.length);
    const active = selection?.id === district.id || childrenOf(district.id).some(block => block.id === selection?.id);
    items.append(entry({ item: district, type: 'districts', color: district.color, active, showBlocks,
      info: campaigns.countMessage() ? `${blocks.length} cuadras` : `${countDone(blocks)}/${blocks.length} cuadras abarcadas` }));
    if (showBlocks) {
      const nested = element('div', 'nested');
      const visible = search && !districtMatches ? matching : blocks.filter(passesFilter);
      for (const block of visible) {
        nested.append(entry({ item: block, type: 'blocks', color: district.color,
          info: isLinked(block.id) ? `${blockStatus(block)} · Del enlace` : blockStatus(block), active: selection?.id === block.id }));
      }
      if (!visible.length) nested.append(element('p', 'empty', 'Sin cuadras para este filtro.'));
      items.append(nested);
    }
  }
  if (!items.childNodes.length) items.append(element('p', 'empty', 'No se encontraron resultados.'));
  const scroll = el.scrollTop;
  const focused = el.contains(document.activeElement) ? document.activeElement.dataset.entry : null;
  el.replaceChildren(items);
  if (focused) el.querySelector(`[data-entry="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  el.scrollTop = scroll;
}

function path(geometry, options, group) {
  return L.polygon(geometryCoords(geometry), {
    bubblingMouseEvents: false, smoothFactor: 0, ...options,
  }).addTo(group);
}

function textNode(text, point, size, className, rotation = 0) {
  const el = document.createElementNS(svgNS, 'text');
  el.setAttribute('x', point[0]);
  el.setAttribute('y', point[1]);
  el.style.setProperty('--label-size', size + 'px');
  el.setAttribute('class', className);
  if (rotation) el.setAttribute('transform', `rotate(${rotation} ${point[0]} ${point[1]})`);
  el.textContent = text;
  return el;
}

function renderMap() {
  const { districts, blocks, labels } = layers;
  [districts, blocks, labels].forEach(group => group.clearLayers());
  for (const district of records.districts) {
    const active = selection?.type === 'districts' && selection.id === district.id;
    if (active) path(district.geometry, {
      interactive: false, stroke: true, color: '#24503c', weight: 2, dashArray: '5 4',
      fillColor: district.color, fillOpacity: .35,
    }, districts);
    if (showDistricts) {
      const tag = element('span', 'pin-content');
      const letter = element('i', '', codeFor(district));
      tag.style.setProperty('--color', district.color);
      tag.append(letter, element('span', '', district.name));
      const pin = L.marker(latLng(district.label), {
        pane: 'markerPane', icon: L.divIcon({ className: `district-pin${active ? ' active' : ''}`, html: tag, iconSize: [0, 0] }),
        title: district.name, alt: district.name, keyboard: true, riseOnHover: true,
      }).on('click', () => { if (!drawing) select('districts', district.id, { focus: true }); }).addTo(labels);
      pin.getElement()?.setAttribute('aria-label', `Barrio ${district.name}`);
    }
  }
  const names = document.createElementNS(svgNS, 'g');
  names.setAttribute('class', 'block-names');
  for (const block of records.blocks) {
    const picked = isPicked(block.id);
    const highlighted = isLinked(block.id);
    const covered = isCovered(block);
    const active = selection?.type === 'blocks' && selection.id === block.id;
    const visible = picked || passesFilter(block);
    const color = blockColor(block);
    const neutral = block.kind === 'commercial' ? '#e7e7e0' : '#fcfdf9';
    const fill = visible && (block.solid || !block.source) ? color : neutral;
    path(block.geometry, {
      weight: active ? 2.3 : .75, color: active ? '#22543e' : '#506659',
      opacity: visible ? .78 : .18, fillColor: fill, fillOpacity: visible ? .93 : .20,
      interactive: false,
    }, blocks);
    if (visible && block.paint?.length && !block.geometryEdited) {
      for (const paint of block.paint) {
        path(paint.geometry, { stroke: false, fillColor: paint.color === '#e7e7e0' ? paint.color : color,
          fillOpacity: .93, interactive: false }, blocks);
      }
    }
    if (visible) {
      const selectBlock = event => {
        if (drawing) addVertex(event.latlng);
        else if (isSelectingBlocks()) pickBlock(block.id);
        else if (!territoryEditing) toggleSelectedBlock(block.id);
        else select('blocks', block.id, { focus: false });
      };
      const surface = path(block.geometry, {
        fill: true, fillOpacity: picked || covered || highlighted ? .8 : 0, fillColor: '#44835b',
        stroke: active || picked || highlighted, weight: 2.5, color: '#1d573e',
        className: `${covered ? 'covered ' : ''}${highlighted ? 'block-linked ' : ''}${picked ? 'record-selected ' : ''}block-surface`,
      }, blocks).on('click', selectBlock);
      const status = picked ? 'seleccionada' : campaigns.countMessage() ? '' : blockStatus(block).toLowerCase();
      surface.getElement()?.setAttribute('aria-label', `Cuadra ${block.name}${status ? ', ' + status : ''}${highlighted ? ', del enlace' : ''}`);
      const point = block.label;
      const shortName = block.name.length > 18 ? block.name.slice(0, 16) + '…' : block.name;
      const label = textNode(shortName, point, 5.8, 'block-label');
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('dominant-baseline', 'central');
      names.append(label);
    }
  }
  labelOverlay.querySelector('.block-names')?.remove();
  labelOverlay.append(names);
}

function renderInspector() {
  const node = $('inspector');
  const item = selection && itemFor(selection.type, selection.id);
  node.hidden = !item || Boolean(drawing) || isSelectingBlocks();
  if (node.hidden) {
    node.replaceChildren();
    return;
  }
  const block = selection.type === 'blocks';
  const district = block ? districtFor(item) : item;
  const head = element('div', 'inspect-head');
  const token = element('span', 'detail-token', block ? undefined : codeFor(district));
  token.style.setProperty('--color', district?.color ?? '#dce6df');
  if (block) icon('grid', token);
  const texts = element('div');
  const areaType = item.kind === 'commercial' ? ' · Uso comercial o no residencial' :
    item.kind === 'mixed' ? ' · Usos mixtos en el plano' : '';
  texts.append(element('h3', '', item.name), element('p', '', block ?
    `${district?.name ?? 'Barrio'} · Cuadra${areaType}` : 'Barrio'));
  head.append(token, texts, button('Cerrar detalles', 'x', clearSelection, 'icon-button', true));
  const actions = element('div', 'detail-actions');
  if (block) {
    const covered = isCovered(item);
    const status = element('span', `status${covered ? ' done' : ''}`, blockStatus(item));
    icon(covered ? 'check' : 'circle-alert', status);
    status.hidden = Boolean(campaigns.countMessage());
    if (campaigns.canRecord()) {
      actions.append(button('Registrar cuadra', 'check', () => { campaigns.start([item.id]); campaigns.review(); }, 'button primary'));
    }
    node.replaceChildren(head, status, actions);
  } else {
    const children = childrenOf(item.id);
    const count = countDone(children);
    const status = element('p', 'inspect-progress', children.length ?
      (campaigns.countMessage() ? `${children.length} cuadras` : `${count} de ${children.length} cuadras abarcadas`) :
      campaigns.isLegacy() && item.covered ? 'Barrio abarcado' : 'Sin cuadras delimitadas');
    if (children.length && campaigns.canRecord()) {
      actions.append(button('Seleccionar barrio', 'check', () => { campaigns.start(children.map(child => child.id)); campaigns.review(); }, 'button primary'));
    }
    if (children.length) actions.append(button('Ver cuadras', 'grid', () => {
      openDistrict = item.id;
      $('search').value = '';
      filter = 'all';
      document.querySelector('input[name="coverage-filter"][value="all"]').checked = true;
      showView('list');
      render();
      $('list').querySelector('.entry.active')?.scrollIntoView({ block: 'nearest' });
    }));
    node.replaceChildren(head, status, actions);
  }
  if (territoryEditing) {
    actions.append(
      button('Editar nombre y datos', 'pencil', () => openEditor(selection.type, item), 'icon-button', true),
      button('Editar límite', 'move', () => startDrawing(selection.type, item), 'icon-button', true),
    );
  }
  if (territoryEditing && !item.source && !/^[A-I]$/.test(item.id)) {
    actions.append(button('Eliminar área creada', 'trash', () => confirmDelete(selection.type, item), 'icon-button danger', true));
  }
}

function render() {
  campaigns.render();
  const selectedCount = linkDraft ? linkDraft.ids.size : campaigns.isRecording() ? campaigns.selectedCount() : selectedBlocks.size;
  $('map-label').hidden = selectedCount === 0;
  $('map-label-text').textContent = selectedCount === 1 ? '1 cuadra seleccionada' : `${selectedCount} cuadras seleccionadas`;
  renderCampaignActions();
  $('new').disabled = Boolean(drawing) || isSelectingBlocks() || !territoryEditing;
  document.body.classList.toggle('territory-editing', territoryEditing);
  $('edit-territory').setAttribute('aria-pressed', String(territoryEditing));
  $('edit-territory').title = territoryEditing ? 'Finalizar edición' : 'Editar territorio';
  $('edit-territory').setAttribute('aria-label', territoryEditing ? 'Finalizar edición' : 'Editar territorio');
  $('edit-territory').disabled = Boolean(drawing) || isSelectingBlocks();
  const labelsToggle = $('district-labels-toggle');
  const labelsAction = showDistricts ? 'Ocultar nombres de barrios' : 'Mostrar nombres de barrios';
  labelsToggle.setAttribute('aria-pressed', String(showDistricts));
  labelsToggle.setAttribute('aria-label', labelsAction);
  labelsToggle.title = labelsAction;
  labelsToggle.classList.toggle('is-active', showDistricts);
  renderSelectionTray();
  renderBlockLink();
  renderCoverage();
  renderList();
  renderMap();
  renderInspector();
}

function renderCampaignActions() {
  const menu = $('campaign-actions');
  const trigger = $('campaign-menu-trigger');
  const selected = selectedBlocks.size > 0;
  const blocked = Boolean(drawing) || territoryEditing || isSelectingBlocks();
  const mobileMenu = mobile.matches && !selected;
  menu.parentElement.classList.toggle('has-block-selection', mobile.matches && selected);
  if (menu.matches(':popover-open') && (!mobileMenu || blocked)) menu.hidePopover();
  if (mobileMenu) {
    if (!menu.hasAttribute('popover')) menu.setAttribute('popover', 'auto');
    menu.hidden = blocked;
    trigger.hidden = campaigns.isRecording();
    trigger.disabled = blocked;
    $('campaign-share').hidden = false;
    $('record-history').hidden = false;
  } else {
    menu.removeAttribute('popover');
    menu.hidden = false;
    trigger.hidden = true;
    trigger.disabled = true;
    $('campaign-share').hidden = mobile.matches && selected;
    $('record-history').hidden = mobile.matches && selected;
  }
  trigger.setAttribute('aria-expanded', String(menu.matches(':popover-open')));
}

function setCoverageFilter(value) {
  filter = value;
  document.querySelector(`input[name="coverage-filter"][value="${value}"]`).checked = true;
  $('filter').classList.toggle('filter-active', value !== 'all');
}

function renderSelectionTray() {
  const picking = isSelectingBlocks();
  const count = linkDraft ? linkDraft.ids.size : campaigns.selectedCount();
  const trayVisible = picking && !$('record-dialog').open;
  document.body.classList.toggle('selecting-blocks', trayVisible);
  const actionsBlocked = Boolean(drawing) || picking || territoryEditing;
  $('block-link-start').disabled = actionsBlocked || !records.blocks.length;
  $('record-tray').hidden = !trayVisible;
  if (!trayVisible) return;
  $('record-count').textContent = count === 1 ? '1 cuadra seleccionada' : `${count} cuadras seleccionadas`;
  $('selection-help').textContent = linkDraft ?
    'Elige las cuadras que quieres compartir.' : 'Elige una o varias cuadras en el mapa o en Barrios.';
  $('selection-continue-label').textContent = linkDraft ? 'Generar enlace' : 'Continuar';
  $('record-continue').disabled = !count;
}

function pickBlock(id) {
  if (!linkDraft) {
    campaigns.toggleBlock(id);
    return;
  }
  if (linkDraft.ids.has(id)) linkDraft.ids.delete(id);
  else linkDraft.ids.add(id);
  render();
}

function toggleSelectedBlock(id) {
  if (territoryEditing || drawing) return;
  if (selectedBlocks.has(id)) selectedBlocks.delete(id);
  else selectedBlocks.add(id);
  selection = null;
  render();
}

function closeLinkDraft() {
  setCoverageFilter(linkDraft.filter);
  linkDraft = null;
  render();
}

function renderBlockLink() {
  $('block-link-banner').hidden = !linked;
  if (!linked) return;
  const blocks = linkedBlocks();
  const names = blocks.map(block => block.name);
  const missing = linked.ids.size - blocks.length;
  $('block-link-summary').textContent = names.length ?
    `${names.length} ${names.length === 1 ? 'cuadra' : 'cuadras'} · ${names.join(', ')}${missing ? ` · ${missing} ya no disponibles en el mapa` : ''}` :
    'El enlace no incluye cuadras disponibles en el mapa.';
  $('block-link-focus').disabled = !blocks.length;
}

function focusBlockLink() {
  const blocks = linkedBlocks();
  if (!blocks.length) return;
  showView('map');
  repositionGeometry(blocks.flatMap(block => block.geometry), 3.5, false);
}

function showView(view) {
  document.body.dataset.view = view;
  $('tab-map').classList.toggle('selected', view === 'map');
  $('tab-list').classList.toggle('selected', view === 'list');
  $('tab-map').setAttribute('aria-pressed', String(view === 'map'));
  $('tab-list').setAttribute('aria-pressed', String(view === 'list'));
  if (map && (view === 'map' || !mobile.matches)) map.invalidateSize({ pan: false });
}

function repositionGeometry(geometry, limit, hasTray = true) {
  const b = L.latLngBounds(geometry.flatMap(poly => poly[0].map(latLng)));
  map.fitBounds(b, {
    paddingTopLeft: [32, 39],
    paddingBottomRight: [40, mobile.matches && hasTray ? 171 : 55],
    maxZoom: limit,
    animate: false,
  });
}

function select(type, id, { focus } = {}) {
  const item = itemFor(type, id);
  if (!item) return;
  selection = { type, id };
  if (type === 'blocks') openDistrict = item.district;
  render();
  if (focus) {
    showView('map');
    repositionGeometry(item.geometry, type === 'blocks' ? 3.5 : 2.15);
  }
}

function clearSelection() {
  selection = null;
  render();
}

function fitMap() {
  map.fitBounds(referenceBounds, { paddingTopLeft: [26, 26], paddingBottomRight: [27, 24], animate: false });
}

function currentColor(type, item) {
  return type === 'districts' ? item?.color ?? palette.find(([color]) =>
    !records.districts.some(district => district.color === color))?.[0] ?? palette[0][0] : undefined;
}

function startDrawing(type, item = null) {
  if (!territoryEditing || drawing || isSelectingBlocks()) return;
  const currentDistrict = item?.district ?? (selection?.type === 'districts' ? selection.id :
    itemFor('blocks', selection?.id)?.district);
  drawing = { type, item, currentDistrict, points: item ? item.geometry[0][0].map(p => [...p]) : [], history: [] };
  $('draw-error').hidden = true;
  $('draw-title').textContent = `${item ? 'Ajustar límite' : 'Dibujar'} · ${type === 'blocks' ? 'Cuadra' : 'Barrio'}`;
  $('map-frame').classList.add('drawing');
  $('draw-tray').hidden = false;
  $('inspector').hidden = true;
  $('new').disabled = true;
  campaigns.render();
  renderSelectionTray();
  map.doubleClickZoom.disable();
  showView('map');
  if (item) repositionGeometry(item.geometry, type === 'blocks' ? 4 : 2.35);
  else if (currentDistrict) repositionGeometry(itemFor('districts', currentDistrict).geometry, 2.5);
  renderDrawing();
}

function endDrawing() {
  if (!drawing) return;
  drawing = null;
  layers.draw.clearLayers();
  $('map-frame').classList.remove('drawing');
  $('draw-tray').hidden = true;
  $('new').disabled = false;
  map.doubleClickZoom.enable();
  campaigns.render();
  renderSelectionTray();
  renderInspector();
}

function updateDrawLine() {
  const coordinates = drawing.points.map(latLng);
  drawing.shape.setLatLngs(coordinates);
  drawing.line.setLatLngs(coordinates);
}

function renderDrawing() {
  layers.draw.clearLayers();
  drawing.shape = L.polygon([], { pane: 'drawPane', color: '#22533e', weight: 2, fillOpacity: .36,
    fillColor: '#96cbaa', interactive: false, smoothFactor: 0 }).addTo(layers.draw);
  drawing.line = L.polyline([], { pane: 'drawPane', color: '#22533e', weight: 2, interactive: false, smoothFactor: 0 }).addTo(layers.draw);
  updateDrawLine();
  for (let index = 0; index < drawing.points.length; index++) {
    const point = drawing.points[index];
    const marker = L.marker(latLng(point), {
      pane: 'vertexPane', draggable: true, keyboard: true,
      icon: L.divIcon({ className: 'draw-vertex', iconSize: [24, 24], iconAnchor: [12, 12] }),
    }).addTo(layers.draw);
    marker.getElement().setAttribute('aria-label', `Vértice ${index + 1}. Suprimir para quitar.`);
    marker.on('dragstart', rememberDrawing);
    marker.on('drag', () => {
      drawing.points[index] = position(marker.getLatLng());
      updateDrawLine();
    });
    marker.on('dragend', () => {
      drawing.points[index] = position(marker.getLatLng());
      $('draw-error').hidden = true;
      updateDrawLine();
    });
    marker.on('click', () => {
      if (!drawing.item && index === 0 && drawing.points.length >= 3) finishDrawing();
    });
    marker.getElement().addEventListener('keydown', event => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      event.preventDefault();
      removeVertex(index);
    });
    marker.on('contextmenu', () => removeVertex(index));
  }
  $('draw-help').textContent = drawing.item ?
    'Arrastra los vértices o toca un borde para añadir otro.' :
    `${drawing.points.length} vértices · Toca las esquinas del área. Añade al menos 3.`;
  $('undo').disabled = drawing.history.length === 0;
  $('draw-done').disabled = drawing.points.length < 3;
  $('draw-done').lastChild.textContent = drawing.item ? 'Guardar límite' : 'Continuar';
}

function rememberDrawing() {
  drawing.history.push(drawing.points.map(p => [...p]));
  $('undo').disabled = false;
}

function removeVertex(index) {
  rememberDrawing();
  drawing.points.splice(index, 1);
  $('draw-error').hidden = true;
  renderDrawing();
}

function drawError(message) {
  const el = $('draw-error');
  el.textContent = message;
  el.hidden = false;
}

function addVertex(latlng) {
  if (!drawing || busy || $('editor').open) return;
  const point = position(latlng);
  if (!containsPoint(source.bounds, point)) {
    drawError('Coloca el vértice dentro de la zona asignada.');
    return;
  }
  if (drawing.points.length >= 120) {
    drawError('El límite admite hasta 120 vértices.');
    return;
  }
  let index = drawing.points.length;
  if (drawing.item && index > 2) {
    const screen = map.latLngToLayerPoint(latlng);
    const vertices = drawing.points.map(p => map.latLngToLayerPoint(latLng(p)));
    const distances = vertices.map((p, i) => L.LineUtil.pointToSegmentDistance(screen, p, vertices[(i + 1) % vertices.length]));
    const closest = Math.min(...distances);
    if (closest > 24) {
      drawError('Toca cerca de un borde para añadir un vértice.');
      return;
    }
    index = distances.indexOf(closest) + 1;
  }
  rememberDrawing();
  drawing.points.splice(index, 0, point);
  $('draw-error').hidden = true;
  renderDrawing();
}

function findLabel(geometry, fallback) {
  if (fallback && containsPoint(geometry, fallback)) return fallback;
  const points = geometry[0][0];
  const [x, y] = points.reduce(([sumX, sumY], [a, b]) => [sumX + a, sumY + b], [0, 0]);
  const center = [x / points.length, y / points.length];
  if (containsPoint(geometry, center)) return center;
  const [minX, maxX] = [Math.min(...points.map(p => p[0])), Math.max(...points.map(p => p[0]))];
  const [minY, maxY] = [Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[1]))];
  for (let row = 1; row < 8; row++) {
    for (let col = 1; col < 8; col++) {
      const point = [minX + (maxX - minX) * col / 8, minY + (maxY - minY) * row / 8];
      if (containsPoint(geometry, point)) return point;
    }
  }
  return points[0];
}

async function finishDrawing() {
  if (!drawing || busy || drawing.points.length < 3 || $('editor').open) return;
  const points = drawing.points;
  if (!isSimple(points) || area(points) < 3) {
    drawError('El límite debe encerrar un área y sus bordes no pueden cruzarse.');
    return;
  }
  const geometry = [[points]];
  if (outsideArea(geometry, source.bounds) > .18) {
    drawError('El límite debe quedar dentro de la zona asignada.');
    return;
  }
  $('draw-error').hidden = true;
  const label = findLabel(geometry, drawing.item?.label);
  if (drawing.item) {
    const { type, item } = drawing;
    if (await save({ [type]: { [item.id]: { geometry, label, geometryEdited: true } } }, 'Límite actualizado.')) endDrawing();
    return;
  }
  openEditor(drawing.type, null, { geometry, label, district: drawing.currentDistrict });
}

function openEditor(type, item, shape = null) {
  if (busy) return;
  const block = type === 'blocks';
  editing = { type, item, shape, color: currentColor(type, item) };
  $('editor-title').textContent = `${item ? 'Editar' : block ? 'Nueva' : 'Nuevo'} ${block ? 'cuadra' : 'barrio'}`;
  $('edit-name').value = item?.name ?? '';
  $('district-field').hidden = !block;
  $('color-field').hidden = block;
  $('form-error').hidden = true;
  if (block) {
    const select = $('edit-district');
    const current = item?.district ?? shape?.district;
    select.replaceChildren(...records.districts.map(district => {
      const option = element('option', '', district.name);
      option.value = district.id;
      return option;
    }));
    if (current && itemFor('districts', current)) select.value = current;
    select.required = true;
  } else {
    $('edit-district').required = false;
    renderSwatches();
  }
  $('editor').showModal();
  $('edit-name').focus();
}

function renderSwatches() {
  $('swatches').replaceChildren(...palette.map(([color, label]) => {
    const el = button(label, null, () => {
      editing.color = color;
      for (const node of $('swatches').children) node.setAttribute('aria-checked', String(node === el));
    }, 'swatch', true);
    el.style.setProperty('--color', color);
    el.setAttribute('role', 'radio');
    el.setAttribute('aria-checked', String(editing.color === color));
    return el;
  }));
  $('swatches').setAttribute('role', 'radiogroup');
  $('swatches').setAttribute('aria-label', 'Color del barrio');
}

function editorClose() {
  if (!busy) $('editor').close();
}

async function saveEditor(event) {
  event.preventDefault();
  if (!editing || busy) return;
  const name = $('edit-name').value.trim();
  const { type, item, shape, color } = editing;
  if (!name.length) {
    $('form-error').textContent = 'Escribe un nombre.';
    $('form-error').hidden = false;
    return;
  }
  const id = item?.id ?? crypto.randomUUID();
  const properties = type === 'blocks' ? { district: $('edit-district').value } : { color };
  const geometry = shape ? { geometry: shape.geometry, label: shape.label } : {};
  if (!(await save({ [type]: { [id]: { name, ...properties, ...geometry } } }, item ? 'Detalles actualizados.' : 'Área guardada.'))) return;
  $('editor').close();
  endDrawing();
  select(type, id, { focus: false });
}

function confirmDelete(type, item) {
  if (type === 'districts' && childrenOf(item.id).length) {
    toast('Reasigna las cuadras a otro barrio antes de eliminar este.');
    return;
  }
  const dialog = $('confirm');
  $('confirm-copy').textContent = `¿Quieres eliminar “${item.name}” del mapa?`;
  dialog.returnValue = 'cancel';
  dialog.addEventListener('close', async () => {
    if (dialog.returnValue !== 'delete') return;
    if (await save({ [type]: { [item.id]: { deleted: true } } }, 'Área eliminada.')) clearSelection();
  }, { once: true });
  dialog.showModal();
}

function setMapVisibility() {
  const zoom = map.getZoom();
  const scale = 2 ** zoom;
  labelOverlay.style.setProperty('--font-max', 15 / scale + 'px');
  labelOverlay.style.setProperty('--halo-max', 2 / scale + 'px');
  $('map-frame').classList.toggle('close-in', zoom >= 2.7);
  labelOverlay.classList.toggle('road-detail', zoom >= 1.65);
  labelOverlay.classList.toggle('show-block-labels', zoom >= .6);
  labelOverlay.classList.toggle('show-roads', zoom >= -.35);
  $('zoom-in').disabled = zoom >= map.getMaxZoom();
  $('zoom-out').disabled = zoom <= map.getMinZoom();
}

function initMap() {
  map = L.map('map', {
    crs: L.CRS.Simple,
    attributionControl: false,
    zoomControl: false,
    minZoom: -3.5,
    maxZoom: 5,
    zoomSnap: .15,
    zoomDelta: .65,
    maxBoundsViscosity: .95,
  });
  const bounds = L.latLngBounds(source.bounds.flatMap(poly => poly[0].map(latLng)));
  referenceBounds = bounds;
  map.setMaxBounds(bounds.pad(.36));
  map.createPane('underlay').style.zIndex = '340';
  map.createPane('districts').style.zIndex = '365';
  map.createPane('mapLabels').style.zIndex = '460';
  map.createPane('drawPane').style.zIndex = '650';
  map.createPane('vertexPane').style.zIndex = '660';
  layers = Object.fromEntries(['base', 'districts', 'blocks', 'labels', 'draw'].map(key => [key, L.layerGroup().addTo(map)]));
  fitMap();
  path(source.bounds, {
    color: '#8daa96', weight: 1.5, fillColor: '#fbfcf9', fillOpacity: 1,
    interactive: false, pane: 'underlay',
  }, layers.base);
  for (const extra of source.extras) {
    path(extra.geometry, { color: '#7e8b7d', weight: .7, fillColor: extra.color, fillOpacity: .92, interactive: false, pane: 'underlay' }, layers.base);
  }

  labelOverlay = document.createElementNS(svgNS, 'svg');
  labelOverlay.setAttribute('viewBox', `0 0 ${source.size.join(' ')}`);
  labelOverlay.setAttribute('class', 'map-labels');
  labelOverlay.setAttribute('aria-hidden', 'true');
  for (const road of source.roads) {
    const major = road.size >= 4.5;
    labelOverlay.append(textNode(road.text, road.xy, road.size, `road-label${major ? ' major-road' : ' minor-road'}`, road.angle));
  }
  L.svgOverlay(labelOverlay, [[-source.size[1], 0], [0, source.size[0]]], {
    interactive: false, pane: 'mapLabels',
  }).addTo(map);

  const defs = document.createElementNS(svgNS, 'svg');
  defs.setAttribute('aria-hidden', 'true');
  defs.setAttribute('width', '0');
  defs.setAttribute('height', '0');
  defs.style.position = 'absolute';
  defs.innerHTML = '<defs><pattern id="coverage-hatch" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(42)"><rect width="7" height="7" fill="#c1e3cf" fill-opacity=".45"/><path d="M0 0v7" stroke="#20533a" stroke-width="2.6"/></pattern></defs>';
  $('map').append(defs);

  map.on('zoomend', setMapVisibility);
  map.on('click', event => {
    if (drawing) addVertex(event.latlng);
    else if (selection) clearSelection();
  });
  setMapVisibility();
  new ResizeObserver(entries => {
    if (entries[0].contentRect.width && entries[0].contentRect.height) map.invalidateSize({ pan: false });
  }).observe($('map'));
  mobile.addEventListener('change', () => {
    showView('map');
    if (linked) focusBlockLink();
    else if (!drawing && !selection && !isSelectingBlocks()) fitMap();
    if (map) render();
  });
}

function positionPopover(popover, trigger, align = 'end') {
  popover.addEventListener('toggle', e => {
    if (e.newState !== 'open') return;
    const target = trigger.getBoundingClientRect();
    const width = popover.offsetWidth;
    const left = align === 'start' ? target.left : target.right - width;
    popover.style.top = `${target.bottom + 6}px`;
    popover.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
  });
}

$('filter-menu').addEventListener('change', event => {
  if (event.target.name === 'coverage-filter') {
    setCoverageFilter(event.target.value);
    if (selection?.type === 'blocks' && !passesFilter(itemFor('blocks', selection.id))) selection = null;
  }
  if (map) render();
});
positionPopover($('filter-menu'), $('filter'));
positionPopover($('new-menu'), $('new'));
positionPopover($('backup-menu'), $('backup-menu-trigger'), 'start');
positionPopover($('campaign-actions'), $('campaign-menu-trigger'));
positionPopover($('campaign-options'), $('campaign-select'));
$('campaign-actions').addEventListener('toggle', event => {
  $('campaign-menu-trigger').setAttribute('aria-expanded', String(event.newState === 'open'));
});
$('campaign-actions').addEventListener('click', () => {
  if ($('campaign-actions').matches(':popover-open')) $('campaign-actions').hidePopover();
});

$('block-link-start').onclick = () => {
  if (!map || drawing || isSelectingBlocks() || territoryEditing) return;
  if (selectedBlocks.size) {
    const ids = records.blocks.filter(block => selectedBlocks.has(block.id)).map(block => block.id);
    const url = buildBlockLink(location.href, ids, campaigns.currentId());
    if (!url) {
      toast('El enlace es demasiado largo. Comparte las cuadras en grupos más pequeños.');
      return;
    }
    selectedBlocks.clear();
    render();
    campaigns.showBlockLink(url, ids.length);
    return;
  }
  linkDraft = { ids: new Set(), filter };
  selection = null;
  setCoverageFilter(campaigns.countMessage() ? 'all' : 'pending');
  render();
};
$('block-link-focus').onclick = focusBlockLink;
$('block-link-clear').onclick = () => {
  linked = null;
  const url = new URL(location.href);
  url.searchParams.delete('cuadras');
  url.searchParams.delete('campania');
  history.replaceState(history.state, '', url);
  render();
};
$('record-cancel').onclick = () => {
  if (linkDraft) closeLinkDraft();
  else campaigns.stop();
};
$('record-continue').onclick = () => {
  if (!linkDraft) {
    campaigns.review();
    return;
  }
  const ids = records.blocks.filter(block => linkDraft.ids.has(block.id)).map(block => block.id);
  if (!ids.length) {
    linkDraft.ids.clear();
    render();
    toast('Selecciona al menos una cuadra disponible.');
    return;
  }
  const url = buildBlockLink(location.href, ids, campaigns.currentId());
  if (!url) {
    toast('El enlace es demasiado largo. Comparte las cuadras en grupos más pequeños.');
    return;
  }
  closeLinkDraft();
  campaigns.showBlockLink(url, ids.length);
};
$('tab-map').addEventListener('click', () => showView('map'));
$('tab-list').addEventListener('click', () => showView('list'));
$('search').addEventListener('input', () => { if (source) renderList(); });
$('zoom-in').onclick = () => map?.zoomIn();
$('zoom-out').onclick = () => map?.zoomOut();
$('edit-territory').onclick = () => {
  if (drawing || isSelectingBlocks()) return;
  territoryEditing = !territoryEditing;
  selectedBlocks.clear();
  selection = null;
  render();
  toast(territoryEditing ? 'Edición activada. Elige un área para modificarla o dibuja una nueva.' : 'Edición finalizada.');
};
$('district-labels-toggle').onclick = () => {
  showDistricts = !showDistricts;
  render();
};
$('fit').onclick = () => {
  if (!map) return;
  if (!drawing) clearSelection();
  fitMap();
};
$('reload').onclick = () => location.reload();
$('new-district').onclick = () => {
  $('new-menu').hidePopover();
  if (map) startDrawing('districts');
};
$('new-block').onclick = () => {
  $('new-menu').hidePopover();
  if (!map) return;
  if (!records.districts.length) {
    toast('Dibuja un barrio antes de añadir una cuadra.');
    return;
  }
  startDrawing('blocks');
};
$('draw-cancel').onclick = () => { if (!busy) endDrawing(); };
$('draw-done').onclick = finishDrawing;
$('undo').onclick = () => {
  if (!drawing?.history.length || busy) return;
  drawing.points = drawing.history.pop();
  $('draw-error').hidden = true;
  renderDrawing();
};
$('editor-close').onclick = editorClose;
$('editor-cancel').onclick = editorClose;
$('editor').addEventListener('cancel', e => { if (busy) e.preventDefault(); });
$('editor').addEventListener('close', () => { editing = null; });
$('edit-form').addEventListener('submit', saveEditor);

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && drawing && !busy && !$('editor').open && !$('confirm').open) endDrawing();
});
async function refreshData() {
  if (!source) return;
  await readState({ quiet: true });
  await campaigns.refresh();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !drawing && !editing) void refreshData();
});

const campaigns = setupCampaigns({
  blocks: () => records.blocks,
  districts: () => records.districts,
  refreshMap: () => readState({ quiet: true }),
  hasLegacy: () => records.blocks.some(block => block.covered) || records.districts.some(district => district.covered),
  mapBusy: () => Boolean(drawing || linkDraft || territoryEditing),
  hasSelectedBlocks: () => selectedBlocks.size > 0,
  selectedBlockIds: () => records.blocks.filter(block => selectedBlocks.has(block.id)).map(block => block.id),
  onChange: () => { if (map) render(); },
  onStart: () => {
    selectedBlocks.clear();
    selection = null;
    setCoverageFilter('all');
  },
  toast,
});

async function initialize() {
  const data = store.read();
  if (!data) return;
  validateBackup(data);
  source = data.map;
  revisions = data.state;
  backup.showMap(true);
  updateRecords();
  showView('map');
  initMap();
  render();
  await readState();
  await campaigns.refresh(linked?.campaign);
  if (linked) focusBlockLink();
}

const backup = setupBackup({
  canImport: () => !busy && !drawing && !editing && !isSelectingBlocks() && !document.querySelector('dialog[open]'),
  onImport: () => map ? refreshData() : initialize(),
  notify: toast,
});

window.addEventListener('storage', event => {
  if (event.key === storageKey && event.newValue && !busy && !drawing && !editing && !isSelectingBlocks()) {
    if (map) void refreshData();
    else location.reload();
  }
});

try {
  await initialize();
} catch (error) {
  $('backup-empty-hint').textContent = 'No se pudo abrir el mapa guardado: ' + error.message;
  $('load-error').hidden = false;
  stateIndicator('error', 'Mapa no disponible');
}

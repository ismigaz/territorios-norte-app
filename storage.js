export const storageKey = 'territorios-norte.backup.v1';
export const maximumBackupBytes = 5 * 1024 * 1024;

const format = 'territorios-norte';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const itemId = /^(?:[A-I](?:-\d{1,3})?|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const byDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });
const groups = ['districts', 'blocks'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const shortText = value => typeof value === 'string' && value.length <= 150;
const name = value => shortText(value) && Boolean(value.trim());
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const point = value => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const points = value => Array.isArray(value) && value.length >= 3 && value.every(point);
const geometry = value => Array.isArray(value) && value.length > 0 &&
  value.every(poly => Array.isArray(poly) && poly.length > 0 && poly.every(points));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function today() {
  const parts = Object.fromEntries(byDate.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function validCampaign(record) {
  return object(record) && uuid.test(record.id) && name(record.name) && day(record.startsOn) &&
    (record.endsOn === null || (day(record.endsOn) && record.endsOn >= record.startsOn));
}

function validOuting(record, campaigns) {
  if (!object(record) || !uuid.test(record.id) || !shortText(record.participant) || !day(record.day) ||
      ![null, 'AM', 'PM'].includes(record.shift) || !Array.isArray(record.blocks) ||
      record.blocks.length < 1 || record.blocks.length > 250) return false;
  const campaign = campaigns.get(record.campaignId);
  return campaign && record.day >= campaign.startsOn && (!campaign.endsOn || record.day <= campaign.endsOn) &&
    record.blocks.every(block => object(block) && itemId.test(block.id) && name(block.name) &&
      (block.districtId === undefined || itemId.test(block.districtId)) &&
      (block.districtName === undefined || name(block.districtName))) &&
    new Set(record.blocks.map(block => block.id)).size === record.blocks.length;
}

function index(rows) {
  return new Map(rows.map(row => [row.id, row]));
}

function readMap(map, state) {
  if (!object(map) || !point(map.size) || map.size.some(value => value <= 0) || !geometry(map.bounds) ||
      !Array.isArray(map.extras) || !map.extras.every(extra => object(extra) && color(extra.color) && geometry(extra.geometry)) ||
      !Array.isArray(map.roads) || !map.roads.every(road => object(road) && shortText(road.text) &&
        point(road.xy) && Number.isFinite(road.size) && Number.isFinite(road.angle)) ||
      !object(state) || !Number.isSafeInteger(state.revision) || state.revision < 0) {
    throw new Error('El respaldo contiene un plano o una revisión inválidos.');
  }

  const records = {};
  for (const group of groups) {
    if (!Array.isArray(map[group]) || !map[group].every(item => object(item) && itemId.test(item.id)) || !object(state[group])) {
      throw new Error('El respaldo contiene barrios o cuadras inválidos.');
    }
    const entries = index(map[group]);
    if (entries.size !== map[group].length) throw new Error('Hay identificadores repetidos en el plano.');
    for (const [id, patch] of Object.entries(state[group])) {
      if (!itemId.test(id) || !object(patch)) throw new Error('El respaldo contiene cambios de mapa inválidos.');
      if (patch.deleted === true) entries.delete(id);
      else entries.set(id, { ...entries.get(id), ...patch, id });
    }
    records[group] = entries;
  }
  for (const [group, entries] of Object.entries(records)) {
    for (const item of entries.values()) {
      if (!name(item.name) || !geometry(item.geometry) || !point(item.label) ||
          (item.paint !== undefined && (!Array.isArray(item.paint) || !item.paint.every(paint =>
            object(paint) && color(paint.color) && geometry(paint.geometry)))) ||
          (group === 'districts' ? !color(item.color) : !records.districts.has(item.district))) {
        throw new Error('Hay barrios o cuadras con datos de mapa incompletos.');
      }
    }
  }
  return records;
}

export function validateBackup(data) {
  if (!object(data) || data.format !== format || data.version !== 1) {
    throw new Error('El archivo no corresponde a un respaldo compatible de Territorios Norte.');
  }
  readMap(data.map, data.state);
  if (data.kind === 'territory') {
    const { map, state, version } = data;
    return { format, version, map, state, campaigns: [], outings: [], coverage: {} };
  }
  if (!Array.isArray(data.campaigns) || !data.campaigns.every(validCampaign) || !Array.isArray(data.outings) ||
      !object(data.coverage)) throw new Error('El respaldo contiene campañas, salidas o cobertura inválidas.');
  const campaigns = index(data.campaigns);
  if (campaigns.size !== data.campaigns.length || !data.outings.every(record => validOuting(record, campaigns)) ||
      index(data.outings).size !== data.outings.length ||
      !Object.entries(data.coverage).every(([id, ids]) => campaigns.has(id) && Array.isArray(ids) && ids.every(id => itemId.test(id)))) {
    throw new Error('Hay registros inválidos o repetidos en el respaldo.');
  }
  return data;
}

export const store = createStore({
  getItem: key => globalThis.localStorage.getItem(key),
  setItem: (key, value) => globalThis.localStorage.setItem(key, value),
}, globalThis.navigator?.locks);

function mergeRows(current, incoming) {
  const merged = index(current);
  for (const row of incoming) {
    const existing = merged.get(row.id);
    if (existing && !same(existing, row)) throw new Error('Un registro tiene versiones diferentes. Conserva ambas copias para revisarlo.');
    merged.set(row.id, row);
  }
  return [...merged.values()];
}

function withoutCoverage(changes) {
  return Object.fromEntries(groups.map(group => [group, Object.fromEntries(
    Object.entries(changes[group]).map(([id, { covered, ...edit }]) => [id, edit])
      .filter(([, edit]) => Object.keys(edit).length)
  )]));
}

function keepCoverage(map, state, previous) {
  const records = readMap(map, state);
  for (const group of groups) {
    for (const [id, patch] of Object.entries(previous[group])) {
      if (typeof patch.covered === 'boolean' && records[group].has(id)) {
        state[group][id] = { ...state[group][id], covered: patch.covered };
      }
    }
  }
}

export function mergeBackups(current, incoming, useIncomingMap = () => false, territoryOnly = false) {
  if (!current) return incoming;
  if (!same(current.map, incoming.map)) throw new Error('Este respaldo pertenece a otro plano base.');
  const campaigns = mergeRows(current.campaigns, incoming.campaigns);
  const outings = mergeRows(current.outings, incoming.outings);
  const coverage = {};
  for (const { id } of campaigns) coverage[id] = [...new Set([...(current.coverage[id] ?? []), ...(incoming.coverage[id] ?? [])])];
  const { revision: currentRevision, ...currentChanges } = current.state;
  const { revision: incomingRevision, ...incomingChanges } = incoming.state;
  const localMap = territoryOnly ? withoutCoverage(currentChanges) : currentChanges;
  const importMap = !same(localMap, incomingChanges) && useIncomingMap();
  const state = importMap
    ? { ...structuredClone(incomingChanges), revision: Math.max(currentRevision, incomingRevision) + 1 }
    : current.state;
  if (importMap && territoryOnly) keepCoverage(current.map, state, currentChanges);
  return { ...current, state, campaigns, outings, coverage };
}

function compareHistory(a, b) {
  return b.day.localeCompare(a.day) || b.id.localeCompare(a.id);
}

export function createStore(storage, locks) {
  function read() {
    const value = storage.getItem(storageKey);
    return value === null ? null : JSON.parse(value);
  }

  function current() {
    const data = read();
    if (!data) throw new Error('Importa primero un respaldo.');
    return data;
  }

  function write(data) {
    try {
      storage.setItem(storageKey, JSON.stringify(data));
    } catch {
      throw new Error('No hay espacio o tu navegador bloqueó el guardado. Exporta un respaldo de la copia actual.');
    }
  }

  function update(action) {
    return locks ? locks.request(storageKey, action) : Promise.resolve().then(action);
  }

  return {
    read,
    importBackup(incoming, useIncomingMap) {
      const data = validateBackup(incoming);
      return update(() => write(mergeBackups(read(), data, useIncomingMap, incoming.kind === 'territory')));
    },
    saveChanges(revision, changes) {
      return update(() => {
        const data = current();
        if (data.state.revision !== revision) return { state: data.state, conflict: true };
        for (const group of groups) {
          for (const [id, patch] of Object.entries(changes[group] ?? {})) {
            if (patch.deleted) delete data.state[group][id];
            else data.state[group][id] = { ...data.state[group][id], ...patch };
          }
        }
        readMap(data.map, data.state);
        data.state.revision++;
        write(data);
        return { state: data.state, conflict: false };
      });
    },
    campaigns() {
      return current().campaigns.sort((a, b) => b.startsOn.localeCompare(a.startsOn));
    },
    createCampaign(record) {
      const campaign = { ...record, name: record.name.trim() };
      if (!validCampaign(campaign) || campaign.name.length > 90) throw new Error('Revisa el nombre y las fechas de la campaña.');
      return update(() => {
        const data = current();
        data.campaigns = mergeRows(data.campaigns, [campaign]);
        write(data);
        return campaign;
      });
    },
    coverage(id) {
      const data = current();
      const ids = new Set(data.coverage[id] ?? []);
      for (const record of data.outings) {
        if (record.campaignId === id) for (const block of record.blocks) ids.add(block.id);
      }
      return { blockIds: [...ids] };
    },
    createOuting({ id, campaignId, day, shift, participant, blockIds }) {
      return update(() => {
        const data = current();
        const ids = [...new Set(blockIds)].sort();
        const existing = data.outings.find(record => record.id === id);
        if (existing) {
          const savedIds = existing.blocks.map(block => block.id).sort();
          if (existing.campaignId === campaignId && existing.day === day && existing.shift === shift &&
              existing.participant === participant.trim() && same(savedIds, ids)) return existing;
          throw new Error('Esta salida ya se guardó con otros datos.');
        }
        const records = readMap(data.map, data.state);
        if (ids.some(id => !records.blocks.has(id))) throw new Error('Una cuadra seleccionada ya no está en el mapa.');
        const blocks = ids.map(id => {
          const block = records.blocks.get(id);
          return { id, name: block.name, districtId: block.district, districtName: records.districts.get(block.district).name };
        });
        const record = { id, campaignId, day, shift, participant: participant.trim(), blocks };
        if (!validOuting(record, index(data.campaigns)) || day > today() || record.participant.length > 90) {
          throw new Error('Revisa la fecha, el turno y las cuadras de la salida.');
        }
        data.outings.push(record);
        write(data);
        return record;
      });
    },
    history(id, cursor) {
      const entries = current().outings.filter(record => record.campaignId === id &&
        (!cursor || compareHistory(record, cursor) > 0)).sort(compareHistory).slice(0, 21);
      const page = entries.slice(0, 20);
      const last = page.at(-1);
      return { entries: page, next: entries.length > 20 ? { day: last.day, id: last.id } : null };
    },
  };
}

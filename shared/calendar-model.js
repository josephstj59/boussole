/* Boussole — modèle partagé entre le navigateur et le Worker Cloudflare.
   Il convertit les données locales d’agenda en événements Google Agenda,
   calcule une empreinte stable pour détecter les changements et applique
   les modifications venues de Google Agenda dans les listes Boussole.

   Aucune dépendance au DOM ni à un runtime précis : ce module fonctionne
   dans le navigateur, dans le Worker et dans les tests Node. */

export const CALENDAR_GOOGLE_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const CALENDAR_EVENT_MINUTES = 60;

export const CALENDAR_SOURCES = Object.freeze([
  {
    id: 'rendezvous',
    storageKey: 'boussole:tool:gestionnaire-rendez-vous:v1',
    kind: 'tracker',
    label: 'Rendez-vous',
    defaultTime: '09:00',
  },
  {
    id: 'evenements',
    storageKey: 'boussole:tool:gestionnaire-evenements:v1',
    kind: 'tracker',
    label: 'Événements',
    defaultTime: '19:00',
  },
  {
    id: 'semaine',
    storageKey: 'boussole:org:calendrier-hebdomadaire:v1',
    kind: 'week',
    label: 'Calendrier hebdomadaire',
    defaultTime: '09:00',
  },
  {
    id: 'journee',
    storageKey: 'boussole:org:agenda-quotidien:v1',
    kind: 'day',
    label: 'Agenda quotidien',
    defaultTime: '08:00',
  },
  {
    id: 'rappels',
    storageKey: 'boussole:org:rappels:v1',
    kind: 'reminders',
    label: 'Rappels',
    defaultTime: '09:00',
  },
]);

export const CALENDAR_SOURCE_KEYS = Object.freeze(CALENDAR_SOURCES.map((source) => source.storageKey));
export const CALENDAR_TOOL_IDS = Object.freeze([
  'gestionnaire-rendez-vous',
  'gestionnaire-evenements',
  'calendrier-hebdomadaire',
  'agenda-quotidien',
  'rappels',
]);

const SOURCE_BY_ID = new Map(CALENDAR_SOURCES.map((source) => [source.id, source]));
const SOURCE_BY_STORAGE_KEY = new Map(CALENDAR_SOURCES.map((source) => [source.storageKey, source]));
const SOURCE_BY_TOOL_ID = new Map([
  ['gestionnaire-rendez-vous', SOURCE_BY_ID.get('rendezvous')],
  ['gestionnaire-evenements', SOURCE_BY_ID.get('evenements')],
  ['calendrier-hebdomadaire', SOURCE_BY_ID.get('semaine')],
  ['agenda-quotidien', SOURCE_BY_ID.get('journee')],
  ['rappels', SOURCE_BY_ID.get('rappels')],
]);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function isValidCalendarDate(value) {
  const match = DATE_RE.exec(String(value || ''));
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidCalendarTime(value) {
  return TIME_RE.test(String(value || ''));
}

export function nextCalendarDate(isoDate) {
  const match = DATE_RE.exec(String(isoDate || ''));
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** Ajoute des minutes à une heure murale (sans conversion de fuseau). */
export function addMinutesToWallClock(isoDate, time, minutes) {
  const dm = DATE_RE.exec(String(isoDate || ''));
  const tm = TIME_RE.exec(String(time || ''));
  if (!dm || !tm) return { date: isoDate, time };
  const date = new Date(Date.UTC(
    Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]),
    Number(tm[1]), Number(tm[2]) + Number(minutes || 0),
  ));
  return {
    date: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`,
    time: `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`,
  };
}

export function normalizeTimeZone(value, fallback = 'UTC') {
  const zone = String(value || '').trim().slice(0, 100);
  if (!zone) return fallback;
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: zone }).format(new Date());
    return zone;
  } catch {
    return fallback;
  }
}

function cleanText(value, max = 400) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function sourceDescription(source) {
  return `Ajouté depuis Boussole · ${source.label}`;
}

export function calendarStorageKeyForTool(toolId) {
  return SOURCE_BY_TOOL_ID.get(toolId)?.storageKey || null;
}

export function calendarSourceForStorageKey(storageKey) {
  return SOURCE_BY_STORAGE_KEY.get(storageKey) || null;
}

export function parseCalendarEventKey(key) {
  const text = String(key || '');
  const index = text.indexOf(':');
  if (index <= 0) return null;
  const sourceId = text.slice(0, index);
  const rest = text.slice(index + 1);
  const source = SOURCE_BY_ID.get(sourceId);
  if (!source || !rest) return null;
  return { source, sourceId, rest };
}

function eventKey(sourceId, id) {
  return `${sourceId}:${String(id)}`;
}

function makeEvent(source, rest, fields) {
  const allDay = Boolean(fields.allDay);
  const time = allDay ? null : (isValidCalendarTime(fields.time) ? fields.time : source.defaultTime);
  return {
    key: eventKey(source.id, rest),
    source: source.id,
    sourceId: rest,
    title: cleanText(fields.title, 300) || '(Sans titre)',
    date: fields.date,
    time,
    allDay,
    location: cleanText(fields.location, 300),
    description: sourceDescription(source),
  };
}

/** Empreinte déterministe des champs qui font l’aller-retour avec Google Agenda. */
export function calendarEventHash(event) {
  const text = JSON.stringify([
    String(event.title || ''),
    String(event.date || ''),
    Boolean(event.allDay),
    event.allDay ? '' : String(event.time || ''),
    String(event.location || ''),
    String(event.description || ''),
  ]);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}${text.length.toString(16)}`;
}

/** Valide et normalise un événement reçu par le Worker avant synchronisation. */
export function canonicalizeCalendarEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = parseCalendarEventKey(raw.key);
  if (!parsed) return null;
  if (!isValidCalendarDate(raw.date)) return null;
  const allDay = Boolean(raw.allDay) || !isValidCalendarTime(raw.time);
  return makeEvent(parsed.source, parsed.rest, {
    title: raw.title,
    date: raw.date,
    time: raw.time,
    allDay,
    location: raw.location,
  });
}

/** Extrait les événements datés des outils Boussole compatibles. */
export function extractCalendarEvents(entries = {}) {
  const events = [];
  const seen = new Set();
  const add = (source, rest, fields) => {
    if (!rest || !isValidCalendarDate(fields.date)) return;
    const event = makeEvent(source, rest, fields);
    if (seen.has(event.key)) return;
    seen.add(event.key);
    events.push(event);
  };

  for (const source of CALENDAR_SOURCES) {
    const raw = entries[source.storageKey];
    if (typeof raw !== 'string') continue;
    const data = safeJsonParse(raw, null);
    if (data === null) continue;

    if (source.kind === 'tracker') {
      if (!Array.isArray(data)) continue;
      for (const item of data) {
        if (!item || typeof item !== 'object' || item.done) continue;
        const id = cleanText(item.id, 120);
        if (!id) continue;
        const allDay = !isValidCalendarTime(item.time);
        add(source, id, {
          title: item.text,
          date: item.date,
          time: item.time,
          allDay,
          location: item.place,
        });
      }
      continue;
    }

    if (source.kind === 'week') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      for (const date of Object.keys(data).sort()) {
        if (!Array.isArray(data[date])) continue;
        for (const entry of data[date]) {
          if (!entry || typeof entry !== 'object') continue;
          const id = cleanText(entry.id, 120);
          if (!id) continue;
          const allDay = entry.allDay === true;
          add(source, id, {
            title: entry.title,
            date,
            time: entry.time,
            allDay,
            location: '',
          });
        }
      }
      continue;
    }

    if (source.kind === 'day') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      for (const date of Object.keys(data).sort()) {
        const day = data[date];
        if (!day || typeof day !== 'object' || Array.isArray(day)) continue;
        for (const hour of Object.keys(day).sort()) {
          const text = cleanText(day[hour], 300);
          if (!text || !isValidCalendarTime(hour)) continue;
          add(source, `${date}:${hour}`, {
            title: text,
            date,
            time: hour,
            allDay: false,
            location: '',
          });
        }
      }
      continue;
    }

    if (source.kind === 'reminders') {
      if (!Array.isArray(data)) continue;
      for (const item of data) {
        if (!item || typeof item !== 'object' || item.done) continue;
        const id = cleanText(item.id, 120);
        const when = String(item.when || '');
        const date = when.slice(0, 10);
        const time = when.slice(11, 16);
        if (!id || !isValidCalendarDate(date)) continue;
        const allDay = item.allDay === true || !isValidCalendarTime(time);
        add(source, id, {
          title: item.text,
          date,
          time,
          allDay,
          location: '',
        });
      }
    }
  }

  return events;
}

function clampDaySlot(hourValue) {
  const hour = Number.parseInt(String(hourValue || '').slice(0, 2), 10);
  const safe = Number.isFinite(hour) ? Math.max(7, Math.min(21, hour)) : 8;
  return `${String(safe).padStart(2, '0')}:00`;
}

/** Applique au stockage local les changements renvoyés par la synchronisation. */
export function applyCalendarChanges(entries = {}, changes = []) {
  const next = { ...entries };
  const cache = new Map();
  const dirty = new Set();

  const load = (storageKey, fallback) => {
    if (!cache.has(storageKey)) {
      const parsed = safeJsonParse(next[storageKey], null);
      cache.set(storageKey, parsed === null ? fallback : parsed);
    }
    return cache.get(storageKey);
  };
  const markDirty = (storageKey) => dirty.add(storageKey);

  for (const change of Array.isArray(changes) ? changes : []) {
    const parsed = parseCalendarEventKey(change?.key);
    if (!parsed) continue;
    const { source, rest } = parsed;
    const action = change.action === 'delete' ? 'delete' : change.action === 'upsert' ? 'upsert' : '';
    if (!action) continue;
    const event = action === 'upsert' ? change.event || null : null;
    if (action === 'upsert' && (!event || !isValidCalendarDate(event.date))) continue;
    const title = event ? cleanText(event.title, 300) || '(Sans titre)' : '';
    const location = event ? cleanText(event.location, 300) : '';
    const allDay = Boolean(event?.allDay);
    const date = event?.date;
    const time = event && !allDay && isValidCalendarTime(event.time) ? event.time : source.defaultTime;

    if (source.kind === 'tracker') {
      const list = load(source.storageKey, []);
      if (!Array.isArray(list)) continue;
      const index = list.findIndex((item) => item && String(item.id) === rest);
      if (index < 0) continue;
      if (action === 'delete') {
        list.splice(index, 1);
      } else {
        const item = list[index];
        list[index] = {
          ...item,
          text: title,
          date,
          time: allDay ? '' : time,
          place: location,
        };
      }
      markDirty(source.storageKey);
      continue;
    }

    if (source.kind === 'week') {
      const data = load(source.storageKey, {});
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      let found = null;
      let oldDate = null;
      let oldIndex = -1;
      for (const day of Object.keys(data)) {
        if (!Array.isArray(data[day])) continue;
        const idx = data[day].findIndex((item) => item && String(item.id) === rest);
        if (idx >= 0) {
          found = data[day][idx];
          oldDate = day;
          oldIndex = idx;
          break;
        }
      }
      if (!found) continue;
      data[oldDate].splice(oldIndex, 1);
      if (!data[oldDate].length) delete data[oldDate];
      if (action === 'upsert') {
        const updated = { ...found, title, time };
        if (allDay) updated.allDay = true;
        else delete updated.allDay;
        if (!Array.isArray(data[date])) data[date] = [];
        data[date].push(updated);
      }
      markDirty(source.storageKey);
      continue;
    }

    if (source.kind === 'day') {
      const data = load(source.storageKey, {});
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      const separator = rest.indexOf(':');
      const oldDate = separator > 0 ? rest.slice(0, separator) : '';
      const oldHour = separator > 0 ? rest.slice(separator + 1) : '';
      if (!isValidCalendarDate(oldDate) || !isValidCalendarTime(oldHour)) continue;
      if (data[oldDate] && typeof data[oldDate] === 'object' && !Array.isArray(data[oldDate])) {
        delete data[oldDate][oldHour];
        if (!Object.keys(data[oldDate]).length) delete data[oldDate];
      }
      if (action === 'upsert') {
        const targetHour = allDay ? clampDaySlot(oldHour) : clampDaySlot(time);
        if (!data[date] || typeof data[date] !== 'object' || Array.isArray(data[date])) data[date] = {};
        data[date][targetHour] = title;
      }
      markDirty(source.storageKey);
      continue;
    }

    if (source.kind === 'reminders') {
      const list = load(source.storageKey, []);
      if (!Array.isArray(list)) continue;
      const index = list.findIndex((item) => item && String(item.id) === rest);
      if (index < 0) continue;
      if (action === 'delete') {
        list.splice(index, 1);
      } else {
        const item = list[index];
        const oldWhen = String(item.when || '');
        const oldTime = isValidCalendarTime(oldWhen.slice(11, 16)) ? oldWhen.slice(11, 16) : '09:00';
        const updated = { ...item, text: title, notified: false };
        if (allDay) {
          updated.allDay = true;
          updated.when = `${date}T${oldTime}`;
        } else {
          delete updated.allDay;
          updated.when = `${date}T${time}`;
        }
        list[index] = updated;
      }
      markDirty(source.storageKey);
    }
  }

  for (const storageKey of dirty) {
    if (cache.has(storageKey)) next[storageKey] = JSON.stringify(cache.get(storageKey));
  }
  return { entries: next, changedStorageKeys: [...dirty] };
}

/** Construit la ressource Google Calendar (events.insert / events.patch). */
export function eventToGoogleResource(event, timeZone = 'UTC') {
  const zone = normalizeTimeZone(timeZone, 'UTC');
  const start = event.allDay
    ? { date: event.date }
    : { dateTime: `${event.date}T${event.time || '09:00'}:00`, timeZone: zone };
  let end;
  if (event.allDay) {
    end = { date: nextCalendarDate(event.date) };
  } else {
    const finish = addMinutesToWallClock(event.date, event.time || '09:00', CALENDAR_EVENT_MINUTES);
    end = { dateTime: `${finish.date}T${finish.time}:00`, timeZone: zone };
  }
  const resource = {
    summary: event.title,
    start,
    end,
    extendedProperties: {
      private: {
        boussoleSource: 'boussole',
        boussoleKey: String(event.key || '').slice(0, 1024),
      },
    },
  };
  if (event.location) resource.location = event.location;
  if (event.description) resource.description = event.description;
  return resource;
}

function wallClockFromDateTime(start, fallbackTimeZone) {
  const raw = String(start?.dateTime || '');
  // Heure murale sans décalage (ex. « 2026-12-20T09:30:00 » + timeZone) :
  // on la garde telle quelle, sans la convertir avec le fuseau de la machine.
  const floating = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(raw);
  if (floating && isValidCalendarDate(floating[1]) && isValidCalendarTime(floating[2])) {
    return { date: floating[1], time: floating[2] };
  }
  const zone = start?.timeZone ? normalizeTimeZone(start.timeZone, '') : '';
  if (zone) {
    try {
      const date = new Date(raw);
      if (!Number.isNaN(date.getTime())) {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).formatToParts(date);
        const pick = (type) => parts.find((part) => part.type === type)?.value || '';
        const datePart = `${pick('year')}-${pick('month')}-${pick('day')}`;
        const timePart = `${pick('hour')}:${pick('minute')}`;
        if (isValidCalendarDate(datePart) && isValidCalendarTime(timePart)) {
          return { date: datePart, time: timePart };
        }
      }
    } catch {
      /* repli sur l’heure murale de la chaîne */
    }
  }
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(raw);
  if (match && isValidCalendarDate(match[1]) && isValidCalendarTime(match[2])) {
    return { date: match[1], time: match[2] };
  }
  // Repli ultime : conversion dans le fuseau du navigateur / de la requête.
  const fallback = normalizeTimeZone(fallbackTimeZone, 'UTC');
  const date = new Date(raw);
  if (!Number.isNaN(date.getTime())) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: fallback,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(date);
      const pick = (type) => parts.find((part) => part.type === type)?.value || '';
      const datePart = `${pick('year')}-${pick('month')}-${pick('day')}`;
      const timePart = `${pick('hour')}:${pick('minute')}`;
      if (isValidCalendarDate(datePart) && isValidCalendarTime(timePart)) {
        return { date: datePart, time: timePart };
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** Convertit un événement Google en champs Boussole (titre, date, heure, lieu). */
export function googleResourceToCalendar(resource, fallbackTimeZone = 'UTC') {
  const key = resource?.extendedProperties?.private?.boussoleKey;
  const parsed = parseCalendarEventKey(key);
  if (!parsed) return null;
  const summary = cleanText(resource.summary, 300) || '(Sans titre)';
  const location = cleanText(resource.location, 300);
  const start = resource.start || {};
  if (start.date) {
    if (!isValidCalendarDate(start.date)) return null;
    return {
      key,
      sourceId: parsed.sourceId,
      rest: parsed.rest,
      title: summary,
      location,
      date: start.date,
      time: null,
      allDay: true,
    };
  }
  if (start.dateTime) {
    const clock = wallClockFromDateTime(start, fallbackTimeZone);
    if (!clock) return null;
    return {
      key,
      sourceId: parsed.sourceId,
      rest: parsed.rest,
      title: summary,
      location,
      date: clock.date,
      time: clock.time,
      allDay: false,
    };
  }
  return null;
}

/** Reconstruit l’événement canonique (avec description) pour recalculer l’empreinte. */
export function canonicalEventFromGoogle(resource, fallbackTimeZone = 'UTC') {
  const parsedResource = googleResourceToCalendar(resource, fallbackTimeZone);
  if (!parsedResource) return null;
  const source = SOURCE_BY_ID.get(parsedResource.sourceId);
  if (!source) return null;
  return makeEvent(source, parsedResource.rest, {
    title: parsedResource.title,
    date: parsedResource.date,
    time: parsedResource.time,
    allDay: parsedResource.allDay,
    location: parsedResource.location,
  });
}

/* Vaskelista – appen */
(function () {
  'use strict';

  const MEMBERS = [
    { id: 'alexander', name: 'Alexander' },
    { id: 'olav', name: 'Olav' },
    { id: 'aanund', name: 'Ånund' },
    { id: 'simon', name: 'Simon' },
  ];
  const DEFAULT_ZONES = ['Bad nede', 'Bad oppe', 'Kjøkken', 'Fellesareal'];
  const DEFAULT_PRIORITY = [1, 0, 2, 3]; // Bad oppe, Bad nede, Kjøkken, Fellesareal
  const AWAY_MIN_DAYS = 4; // borte minst 4 av ukas 7 dager = borte den uka
  const NTFY_APP_STORE = 'https://apps.apple.com/no/app/ntfy/id1625396347';
  const NTFY_SERVER = 'https://ntfy.sh';
  const LEVELS = { shiny: 'Skinnende ren', clean: 'Ren', meh: 'Litt sliten', dirty: 'Skitten og sur' };

  // ─── Små hjelpere ──────────────────────────────────────────────────────────
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = (kind) => ({
    get(k) { try { return window[kind].getItem(k); } catch { return null; } },
    set(k, v) { try { window[kind].setItem(k, v); } catch { /* ignore */ } },
    del(k) { try { window[kind].removeItem(k); } catch { /* ignore */ } },
  });
  const LS = store('localStorage');
  const SS = store('sessionStorage');
  const listNames = (names) => names.length <= 1 ? (names[0] || '') : `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}`;

  // ─── Datoer (lokal tid) ────────────────────────────────────────────────────
  const DAY = 864e5;
  const pad = (n) => String(n).padStart(2, '0');
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mondayOf = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const weeksBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / (7 * DAY));
  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - y0) / DAY + 1) / 7);
  }
  const MONTHS = ['jan.', 'feb.', 'mars', 'apr.', 'mai', 'juni', 'juli', 'aug.', 'sep.', 'okt.', 'nov.', 'des.'];
  const WEEKDAYS = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'];
  const fmtShort = (d) => `${d.getDate()}. ${MONTHS[d.getMonth()]}`;
  const fmtDay = (d) => `${WEEKDAYS[d.getDay()]} ${fmtShort(d)}`;
  const fmtTime = (d) => `${pad(d.getHours())}.${pad(d.getMinutes())}`;

  function weekContext(now = new Date()) {
    const monday = mondayOf(now);
    return {
      now, monday,
      sunday: addDays(monday, 6),
      weekStart: toISO(monday),
      weekNo: isoWeek(monday),
      deadline: new Date(addDays(monday, 7).getTime() - 1), // søndag 23.59.59
    };
  }

  // ─── Fravær og fordeling ───────────────────────────────────────────────────
  function awayDays(absences, memberId, monday) {
    const days = new Set();
    absences.filter((a) => a.memberId === memberId).forEach((a) => {
      const f = fromISO(a.from), t = fromISO(a.to);
      for (let i = 0; i < 7; i++) { const d = addDays(monday, i); if (d >= f && d <= t) days.add(i); }
    });
    return days.size;
  }
  const isAway = (absences, memberId, monday) => awayDays(absences, memberId, monday) >= AWAY_MIN_DAYS;

  /* Hvem vasker hva en uke. Vanlig rullering med bytte hver 2. uke. Er noen borte, vaskes bare
   * de viktigste sonene: de som er hjemme beholder sonen sin hvis den fortsatt skal vaskes,
   * ellers tar de den viktigste ledige. Ingen får mer enn én sone. Speiler week_assignment i SQL. */
  function assignment(settings, absences, monday) {
    const start = fromISO(settings.startMonday);
    const weekIdx = weeksBetween(start, monday);
    const w = Math.max(0, weekIdx);
    const period = Math.floor(w / 2);
    const prio = settings.priority || DEFAULT_PRIORITY;
    const normal = {};
    MEMBERS.forEach((m) => { normal[m.id] = (Number(settings.startZones[m.id] ?? 0) + period) % 4; });
    const away = MEMBERS.filter((m) => isAway(absences, m.id, monday)).map((m) => m.id);
    const present = MEMBERS.map((m) => m.id).filter((id) => !away.includes(id));
    const needed = prio.slice(0, present.length);
    const zones = {};
    const taken = new Set();
    const leftover = [];
    present.forEach((id) => {
      if (needed.includes(normal[id])) { zones[id] = normal[id]; taken.add(normal[id]); } else leftover.push(id);
    });
    leftover.forEach((id) => { const z = needed.find((x) => !taken.has(x)); zones[id] = z; taken.add(z); });
    away.forEach((id) => { zones[id] = null; });
    return { before: weekIdx < 0, weekIdx, weekInPeriod: w % 2, start, normal, zones, away, skipped: prio.slice(present.length) };
  }

  // ─── Datalag: Supabase eller demo ─────────────────────────────────────────
  function supabaseApi(cfg) {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false } });
    const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    return {
      demo: false,
      async load() {
        const [members, zones, settings, completions, absences] = await Promise.all([
          sb.from('members').select('id,name').then(ok),
          sb.from('zones').select('*').order('id').then(ok),
          sb.from('settings').select('*').eq('id', 1).single().then(ok),
          sb.from('completions').select('*').then(ok),
          sb.from('absences').select('*').order('from_date').then(ok),
        ]);
        return {
          members: members.map((m) => ({ id: m.id, name: m.name })),
          zones: zones.map((z) => ({ id: z.id, name: z.name, tasks: Array.isArray(z.tasks) ? z.tasks : [] })),
          settings: {
            startMonday: settings.start_monday,
            startZones: settings.start_zones,
            priority: settings.priority || DEFAULT_PRIORITY,
            ntfyPrefix: settings.ntfy_prefix || null,
          },
          completions: completions.map((c) => ({ memberId: c.member_id, weekStart: c.week_start, zoneId: c.zone_id, completedAt: c.completed_at })),
          absences: absences.map((a) => ({ id: a.id, memberId: a.member_id, from: a.from_date, to: a.to_date })),
        };
      },
      async saveMember(m) {
        ok(await sb.from('members').upsert({ id: m.id, name: m.name, updated_at: new Date().toISOString() }));
      },
      async complete(memberId, weekStart, zoneId) {
        ok(await sb.from('completions').insert({ member_id: memberId, week_start: weekStart, zone_id: zoneId }));
      },
      async undo(memberId, weekStart) {
        ok(await sb.from('completions').delete().eq('member_id', memberId).eq('week_start', weekStart));
      },
      async addAbsence(memberId, from, to) {
        ok(await sb.from('absences').insert({ member_id: memberId, from_date: from, to_date: to }));
      },
      async deleteAbsence(id) {
        ok(await sb.from('absences').delete().eq('id', id));
      },
      async adminCheck(pin) { return ok(await sb.rpc('admin_check', { p_pin: pin })) === true; },
      async adminSaveSettings(pin, startMonday, startZones, siteUrl, priority) {
        ok(await sb.rpc('admin_save_settings', { p_pin: pin, p_start: startMonday, p_zones: startZones, p_site_url: siteUrl, p_priority: priority }));
      },
      async adminSaveZone(pin, id, name, tasks) {
        ok(await sb.rpc('admin_save_zone', { p_pin: pin, p_id: id, p_name: name, p_tasks: tasks }));
      },
      async adminSetCompletion(pin, memberId, weekStart, done) {
        ok(await sb.rpc('admin_set_completion', { p_pin: pin, p_member: memberId, p_week: weekStart, p_done: done }));
      },
    };
  }

  function demoApi() {
    const KEY = 'vask.demo.v3';
    const DEMO_TASKS = [
      ['Vask toalett, inkludert under setet', 'Vask vask og speil', 'Skrubb dusjen og fjern hår fra sluket', 'Tøm søppel', 'Vask gulvet'],
      ['Vask toalett, inkludert under setet', 'Vask vask og speil', 'Skrubb dusjen og fjern hår fra sluket', 'Tøm søppel', 'Vask gulvet'],
      ['Tørk av benker, komfyr og bord', 'Rengjør mikroen', 'Tøm og vask søppelbøtta', 'Kast gammel mat i kjøleskapet', 'Vask gulvet'],
      ['Støvsug gang, trapp og begge stuene', 'Vask gulv i gang og vaskerom', 'Tørk støv på hyller og lister', 'Rydd sko og jakker i gangen', 'Tøm lofilteret i tørketrommelen'],
    ];
    function seed() {
      const thisMonday = mondayOf(new Date());
      const start = addDays(thisMonday, -21); // tre uker tilbake, så rulleringen er i gang
      const wk = (n) => toISO(addDays(thisMonday, -7 * n));
      const at = (n, d) => addDays(thisMonday, -7 * n + d).toISOString();
      return {
        members: [{ id: 'alexander', name: 'Alexander' }, { id: 'olav', name: 'Olav' }, { id: 'simon', name: 'Simon' }],
        zones: DEFAULT_ZONES.map((name, id) => ({ id, name, tasks: DEMO_TASKS[id] })),
        settings: { startMonday: toISO(start), startZones: { alexander: 0, olav: 1, aanund: 2, simon: 3 }, priority: DEFAULT_PRIORITY, ntfyPrefix: 'vaskelista-demo' },
        completions: [
          { memberId: 'alexander', weekStart: wk(3), zoneId: 0, completedAt: at(3, 5) },
          { memberId: 'alexander', weekStart: wk(2), zoneId: 0, completedAt: at(2, 5) },
          { memberId: 'alexander', weekStart: wk(1), zoneId: 1, completedAt: at(1, 6) },
          { memberId: 'olav', weekStart: wk(3), zoneId: 1, completedAt: at(3, 6) },
          { memberId: 'olav', weekStart: wk(1), zoneId: 2, completedAt: at(1, 6) },
          { memberId: 'simon', weekStart: wk(2), zoneId: 3, completedAt: at(2, 4) },
        ],
        absences: [
          { id: 'demo1', memberId: 'olav', from: toISO(addDays(thisMonday, -1)), to: toISO(addDays(thisMonday, 6)) },
          { id: 'demo2', memberId: 'simon', from: toISO(addDays(thisMonday, 19)), to: toISO(addDays(thisMonday, 33)) },
        ],
      };
    }
    let db;
    try { db = JSON.parse(LS.get(KEY)) || seed(); } catch { db = seed(); }
    const save = () => LS.set(KEY, JSON.stringify(db));
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const PIN = '1234';
    return {
      demo: true,
      async load() { save(); return clone(db); },
      async saveMember(m) { db.members = db.members.filter((x) => x.id !== m.id).concat([{ id: m.id, name: m.name }]); save(); },
      async complete(memberId, weekStart, zoneId) {
        if (weekStart !== weekContext().weekStart) throw new Error('Du kan bare krysse av for denne uka');
        if (db.completions.some((c) => c.memberId === memberId && c.weekStart === weekStart)) throw new Error('Allerede registrert');
        db.completions.push({ memberId, weekStart, zoneId, completedAt: new Date().toISOString() });
        save();
      },
      async undo(memberId, weekStart) {
        db.completions = db.completions.filter((c) => !(c.memberId === memberId && c.weekStart === weekStart));
        save();
      },
      async addAbsence(memberId, from, to) {
        db.absences.push({ id: 'a' + Date.now(), memberId, from, to });
        db.absences.sort((a, b) => a.from.localeCompare(b.from));
        save();
      },
      async deleteAbsence(id) { db.absences = db.absences.filter((a) => a.id !== id); save(); },
      async adminCheck(pin) { return pin === PIN; },
      async adminSaveSettings(pin, startMonday, startZones, siteUrl, priority) {
        if (pin !== PIN) throw new Error('Feil PIN-kode');
        db.settings = { ...db.settings, startMonday, startZones, priority };
        save();
      },
      async adminSaveZone(pin, id, name, tasks) {
        if (pin !== PIN) throw new Error('Feil PIN-kode');
        db.zones = db.zones.map((z) => (z.id === id ? { id, name, tasks } : z));
        save();
      },
      async adminSetCompletion(pin, memberId, weekStart, done) {
        if (pin !== PIN) throw new Error('Feil PIN-kode');
        db.completions = db.completions.filter((c) => !(c.memberId === memberId && c.weekStart === weekStart));
        if (done) {
          const zoneId = assignment(db.settings, db.absences, fromISO(weekStart)).zones[memberId];
          db.completions.push({ memberId, weekStart, zoneId, completedAt: new Date().toISOString() });
        }
        save();
      },
      reset() { db = seed(); save(); },
    };
  }

  const cfg = window.VASK_CONFIG || {};
  const api = cfg.supabaseUrl && cfg.supabaseKey && window.supabase ? supabaseApi(cfg) : demoApi();

  // ─── Tilstand ──────────────────────────────────────────────────────────────
  // view: home | kollektiv | admin | ntfy (varsler) ; ntfyFirst = vises rett etter første innlogging
  const state = {
    data: null,
    loadError: null,
    me: LS.get('vask.me'),
    view: 'home',
    ntfyFirst: false,
    pin: SS.get('vask.pin'),
    pastWeek: null, // uka som vises under «Tidligere uker» i Admin
    modal: null,
    busy: false,
  };

  const params = new URLSearchParams(location.search);
  const fromLink = params.get('m');
  if (fromLink && MEMBERS.some((m) => m.id === fromLink)) { state.me = fromLink; LS.set('vask.me', fromLink); }
  if (params.has('m')) history.replaceState(null, '', location.pathname + location.hash);
  if (location.hash === '#admin') state.view = 'admin';

  const siteUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
  const memberRow = (id) => state.data?.members.find((m) => m.id === id);
  const memberName = (id) => MEMBERS.find((m) => m.id === id)?.name || id;
  const zoneById = (id) => state.data.zones.find((z) => z.id === id) || { id, name: DEFAULT_ZONES[id], tasks: [] };
  const shortZone = (name) => (name.includes(',') ? name.split(',')[0] + ' m.m.' : name);
  const completionFor = (id, weekStart) => state.data.completions.find((c) => c.memberId === id && c.weekStart === weekStart);
  const weekAssign = (monday) => assignment(state.data.settings, state.data.absences, monday);
  const topicFor = (id) => (state.data.settings.ntfyPrefix ? `${state.data.settings.ntfyPrefix}-${id}` : null);

  /* Score: fullførte uker delt på uker man skulle vasket (uker man var borte teller ikke).
   * Inneværende uke teller først når den er fullført. */
  function scores() {
    const ctx = weekContext();
    const start = fromISO(state.data.settings.startMonday);
    const pastWeeks = Math.max(0, weeksBetween(start, ctx.monday));
    const stats = MEMBERS.map((m) => {
      const done = state.data.completions.filter((c) => c.memberId === m.id).length;
      let expected = 0;
      for (let i = 0; i < pastWeeks; i++) if (!isAway(state.data.absences, m.id, addDays(start, 7 * i))) expected++;
      if (completionFor(m.id, ctx.weekStart)) expected++;
      const rate = expected ? Math.min(1, done / expected) : null;
      return { ...m, done, expected, rate };
    });
    const rated = stats.filter((s) => s.rate !== null).map((s) => s.rate);
    const max = Math.max(...rated);
    const min = Math.min(...rated);
    const level = (r) => {
      if (r === null) return 'clean';
      if (max === min) return r >= 0.9 ? 'shiny' : r >= 0.5 ? 'clean' : r > 0 ? 'meh' : 'dirty';
      const t = (r - min) / (max - min);
      return t === 1 ? 'shiny' : t >= 0.5 ? 'clean' : t > 0 ? 'meh' : 'dirty';
    };
    const better = (a, b) => (a.rate ?? -1) > (b.rate ?? -1) || ((a.rate ?? -1) === (b.rate ?? -1) && a.done > b.done);
    return stats
      .map((s) => ({ ...s, level: level(s.rate), rank: 1 + stats.filter((o) => better(o, s)).length }))
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'no'));
  }

  const initial = (id, cls = '') => `<span class="avatar ${cls}" aria-hidden="true">${esc(memberName(id)[0])}</span>`;

  // ─── Visninger ─────────────────────────────────────────────────────────────
  function render() {
    const app = $('#app');
    if (state.loadError) {
      app.innerHTML = `<section class="panel error-panel"><h1>Fikk ikke kontakt med databasen</h1>
        <p>${esc(state.loadError)}</p><p class="lead">Sjekk nettet og prøv igjen.</p>
        <button class="btn btn--primary" data-action="reload">Prøv igjen</button></section>`;
      return;
    }
    if (!state.data) return;

    let html = api.demo ? `<p class="demo-banner"><strong>Demomodus.</strong> Eksempeldata, lagres bare i denne nettleseren. <button class="linklike" data-action="demo-reset">Nullstill</button></p>` : '';

    if (state.view === 'admin') {
      html += topbar() + viewAdmin();
    } else if (!state.me || !memberRow(state.me)) {
      html += viewPick();
    } else if (state.view === 'ntfy') {
      html += topbar() + viewNtfy();
    } else {
      html += topbar() + tabs() + (state.view === 'kollektiv' ? viewKollektiv() : viewHome()) + footer();
    }
    app.innerHTML = html;
    if (state.modal) app.insertAdjacentHTML('beforeend', modalHTML());
    if (state.view === 'admin' && state.pin) updatePreview();
  }

  function topbar() {
    const me = state.me && memberRow(state.me);
    return `<header class="topbar">
      <button class="brand" data-view="home">Vaskelista</button>
      ${me ? `<button class="me-btn" data-view="ntfy" aria-label="Varsler og innstillinger">${initial(me.id, 'avatar--sm')}<span>${esc(me.name)}</span></button>` : ''}
    </header>`;
  }

  function tabs() {
    const t = (v, label) => `<button class="tab" data-view="${v}" ${state.view === v ? 'aria-current="page"' : ''}>${label}</button>`;
    return `<nav class="tabs" aria-label="Visninger">${t('home', 'Min uke')}${t('kollektiv', 'Kollektivet')}</nav>`;
  }

  const footer = () => `<footer class="foot"><button class="linklike" data-view="admin">Admin</button></footer>`;

  function countdown(ctx) {
    const ms = ctx.deadline - ctx.now;
    const days = Math.floor(ms / DAY);
    const hours = Math.floor((ms % DAY) / 36e5);
    if (days >= 1) return { big: String(days), unit: days === 1 ? 'dag igjen' : 'dager igjen', tone: days >= 3 ? 'calm' : 'soon' };
    if (hours >= 1) return { big: String(hours), unit: hours === 1 ? 'time igjen' : 'timer igjen', tone: 'late' };
    return { big: '<1', unit: 'time igjen', tone: 'late' };
  }

  function viewPick() {
    return `<main class="onboard">
      <header class="onboard-head">
        <p class="label">Vaskelista</p>
        <h1>Hvem er du?</h1>
        <p>Velg navnet ditt. Telefonen husker deg til neste gang.</p>
      </header>
      <div class="pick-grid">${MEMBERS.map((m) => `
        <button class="pick" data-pick="${m.id}">${initial(m.id, 'avatar--md')}<span class="pick-name">${esc(m.name)}</span></button>`).join('')}
      </div>
    </main>`;
  }

  function viewNtfy() {
    const topic = topicFor(state.me);
    const me = memberRow(state.me);
    const first = state.ntfyFirst;
    const topicBlock = topic
      ? `<div class="copy-row"><code id="ntfy-topic">${esc(topic)}</code><button class="icon-btn" data-copy="${esc(topic)}">Kopier</button></div>`
      : `<p class="field-error">Varsler er ikke satt opp i databasen ennå. Be Ånund kjøre den nye schema.sql.</p>`;
    return `<main class="stack">
      ${first ? '' : '<button class="linklike back" data-view="home">← Tilbake</button>'}
      <header class="stack" style="gap:6px">
        ${first ? `<p class="label">Velkommen, ${esc(me.name)}</p>` : ''}
        <h1 class="page-title">Varsler</h1>
        <p class="lead">Har du ikke trykket «Ferdig» innen søndag kl. 18, får du en automatisk (og svært dramatisk) påminnelse.</p>
      </header>

      <a class="btn btn--primary btn--big" href="${NTFY_APP_STORE}" target="_blank" rel="noopener">Last ned ntfy for å motta varslinger</a>

      <section class="panel">
        <h2>Når appen er installert</h2>
        <ol class="steps-list">
          <li>Kopier emnet ditt:${topicBlock}</li>
          <li>Åpne ntfy, trykk <strong>+</strong> og lim inn emnet. La serveren stå som den er (ntfy.sh), og trykk <strong>Subscribe</strong>.</li>
          <li>Tillat varsler når telefonen spør.</li>
          <li>Send et testvarsel for å sjekke at det virker:
            <button class="btn btn--ghost" data-action="ntfy-test" ${topic ? '' : 'disabled'}>Send testvarsel</button></li>
        </ol>
      </section>

      <button class="btn ${first ? 'btn--primary' : 'btn--ghost'}" data-action="ntfy-done">${first ? 'Gå til vaskelista' : 'Ferdig'}</button>

      ${first ? '' : `<section class="panel">
        <h2>Personlig lenke</h2>
        <p class="hint">Åpner siden som deg direkte, også på en ny telefon.</p>
        <div class="copy-row"><code>${esc(siteUrl())}?m=${state.me}</code><button class="icon-btn" data-copy="${esc(siteUrl())}?m=${state.me}">Kopier</button></div>
        <button class="linklike" data-action="switch-user">Ikke ${esc(me.name)}? Bytt person</button>
      </section>`}
    </main>`;
  }

  // Avkrysning per oppgave lagres lokalt per person, uke og sone.
  const checksKey = (me, week, zoneId) => `vask.checks.${me}.${week}.${zoneId}`;
  const getChecks = (me, week, zoneId) => { try { const v = JSON.parse(LS.get(checksKey(me, week, zoneId)) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const setChecks = (me, week, zoneId, list) => LS.set(checksKey(me, week, zoneId), JSON.stringify(list));

  function onTaskToggle(input) {
    const list = input.closest('.tasks--check');
    const zone = zoneById(Number(list.dataset.zone));
    const week = weekContext().weekStart;
    const checked = [...list.querySelectorAll('input[data-task]')].filter((el) => el.checked).map((el) => zone.tasks[Number(el.dataset.task)]);
    setChecks(state.me, week, zone.id, checked);
    input.closest('li').classList.toggle('is-checked', input.checked);
    const all = checked.length === zone.tasks.length;
    const count = $('#task-count'); if (count) count.textContent = `${checked.length} av ${zone.tasks.length}`;
    const btn = $('#complete-btn'); if (btn) btn.disabled = state.busy || !all;
    const hint = $('#complete-hint'); if (hint) hint.hidden = all;
  }

  function viewHome() {
    const ctx = weekContext();
    const a = weekAssign(ctx.monday);
    const me = state.me;
    const range = `${fmtShort(ctx.monday)}–${fmtShort(ctx.sunday)}`;
    const head = `<p class="label">Uke ${ctx.weekNo} · ${range}</p>`;

    if (a.zones[me] === null) {
      return `<main class="stack">
        <section class="zone-card zone-card--away">
          <div class="zone-head">${head}<h1 class="zone-name">Du er borte</h1></div>
          <p class="zone-note">Ingen vask på deg denne uka. De som er hjemme tar de viktigste sonene.</p>
        </section>
        ${absencePanel()}
      </main>`;
    }

    const zoneId = a.before ? a.normal[me] : a.zones[me];
    const zone = zoneById(zoneId);
    const done = completionFor(me, ctx.weekStart);
    let meta = '';
    let notice = '';

    if (a.before) {
      meta = `<p class="zone-note">Rulleringen starter <strong>mandag ${fmtShort(a.start)}</strong>. Dette blir din første sone.</p>`;
    } else {
      const cd = countdown(ctx);
      const status = done
        ? `<div class="countdown countdown--done"><span class="countdown-big" aria-hidden="true">✓</span><span class="countdown-unit">Ferdig<small>${fmtDay(new Date(done.completedAt))} kl. ${fmtTime(new Date(done.completedAt))}</small></span></div>`
        : `<div class="countdown countdown--${cd.tone}"><span class="countdown-big">${cd.big}</span><span class="countdown-unit">${cd.unit}<small>Frist søndag 23.59</small></span></div>`;
      const next = weekAssign(addDays(ctx.monday, 7));
      const nextZone = next.zones[me];
      const nextText = nextZone === null ? 'Neste uke: borte' : nextZone === zoneId ? 'Samme sone neste uke' : `Neste uke: <strong>${esc(zoneById(nextZone).name)}</strong>`;
      meta = `${status}<p class="zone-note">${nextText}</p>`;
      if (a.away.length && a.zones[me] !== a.normal[me]) {
        notice = `<p class="notice">${esc(listNames(a.away.map(memberName)))} er borte, så du tar ${esc(zone.name)} i stedet for ${esc(zoneById(a.normal[me]).name)}.</p>`;
      }
    }

    const checkable = !a.before && !done;
    const checks = checkable ? getChecks(me, ctx.weekStart, zoneId) : null;
    const nChecked = checks ? zone.tasks.filter((t) => checks.includes(t)).length : 0;
    const allChecked = nChecked === zone.tasks.length;
    const tasks = !zone.tasks.length
      ? `<p class="empty">Oppgavene for denne sonen er ikke lagt inn ennå.</p>`
      : checkable
        ? `<ul class="tasks tasks--check" data-zone="${zoneId}">${zone.tasks.map((t, i) => {
            const on = checks.includes(t);
            return `<li class="${on ? 'is-checked' : ''}"><label><input type="checkbox" data-task="${i}" ${on ? 'checked' : ''}><span>${esc(t)}</span></label></li>`;
          }).join('')}</ul>`
        : `<ul class="tasks tasks--check">${zone.tasks.map((t) => `<li class="${done ? 'is-checked' : ''}"><label><input type="checkbox" ${done ? 'checked' : ''} disabled><span>${esc(t)}</span></label></li>`).join('')}</ul>`;
    const taskCount = checkable && zone.tasks.length
      ? `<span class="task-count" id="task-count">${nChecked} av ${zone.tasks.length}</span>` : '';

    let action = '';
    if (!a.before) {
      action = done
        ? `<div class="done-row"><button class="btn btn--ghost" data-action="show-board">Se scoreboard</button>
             <button class="linklike" data-action="undo">Angre</button></div>`
        : `<div class="complete-wrap"><button class="btn btn--primary btn--big" data-action="complete" id="complete-btn" ${state.busy || !allChecked ? 'disabled' : ''}>Ferdig med ${esc(zone.name.toLowerCase())}</button>
             <p class="hint complete-hint" id="complete-hint" ${allChecked ? 'hidden' : ''}>Kryss av alle oppgavene for å bli ferdig.</p></div>`;
    }

    return `<main class="stack">
      <section class="zone-card ${done ? 'zone-card--done' : ''}">
        <div class="zone-head">${head}<h1 class="zone-name">${esc(zone.name)}</h1></div>
        ${notice}
        <div class="zone-meta">${meta}</div>
      </section>
      <section class="panel"><div class="panel-head"><h2>Oppgaver</h2>${taskCount}</div>${tasks}</section>
      ${action}
      ${absencePanel()}
    </main>`;
  }

  function absenceWeeks(abs) {
    const weeks = [];
    let m = mondayOf(fromISO(abs.from));
    const end = fromISO(abs.to);
    while (m <= end) {
      if (awayDays([abs], abs.memberId, m) >= AWAY_MIN_DAYS) weeks.push(isoWeek(m));
      m = addDays(m, 7);
    }
    return weeks;
  }

  function absencePanel() {
    const today = toISO(startOfDay(new Date()));
    const mine = state.data.absences.filter((a) => a.memberId === state.me && a.to >= today);
    const list = mine.length
      ? `<ul class="absence-list">${mine.map((a) => {
          const weeks = absenceWeeks(a);
          const sub = weeks.length ? `Borte uke ${listNames(weeks.map(String))}` : 'Under 4 dager i en uke, så du vasker som vanlig';
          return `<li><span class="absence-dates"><strong>${fmtShort(fromISO(a.from))} – ${fmtShort(fromISO(a.to))}</strong><span>${sub}</span></span>
            <button class="icon-btn" data-delete-absence="${esc(a.id)}">Fjern</button></li>`;
        }).join('')}</ul>`
      : '';
    return `<section class="panel">
      <div class="panel-head"><h2>Fravær</h2></div>
      <p class="hint">Er du borte minst 4 dager i en uke, slipper du vasken den uka. De som er hjemme vasker de viktigste sonene i stedet, og ingen får mer å gjøre.</p>
      ${list}
      <form id="absence-form" class="absence-form" novalidate>
        <div class="field"><label for="abs-from">Fra</label><input id="abs-from" type="date" min="${today}" required></div>
        <div class="field"><label for="abs-to">Til og med</label><input id="abs-to" type="date" min="${today}" required></div>
        <button class="btn btn--ghost" type="submit">Legg til</button>
      </form>
      <p class="field-error" id="abs-error" hidden></p>
    </section>`;
  }

  function viewKollektiv() {
    const ctx = weekContext();
    const a = weekAssign(ctx.monday);
    const rows = MEMBERS.map((m) => {
      const z = a.before ? a.normal[m.id] : a.zones[m.id];
      const done = completionFor(m.id, ctx.weekStart);
      const pill = z === null ? `<span class="pill pill--away">Borte</span>`
        : a.before ? `<span class="pill">Starter snart</span>`
        : done ? `<span class="pill pill--done">Ferdig</span>`
        : `<span class="pill pill--todo">Ikke ferdig</span>`;
      return `<li class="week-row">
        ${initial(m.id, 'avatar--md')}
        <div class="week-who"><strong>${esc(m.name)}${m.id === state.me ? ' <span class="muted">(deg)</span>' : ''}</strong>
          <span class="week-zone">${z === null ? '–' : esc(zoneById(z).name)}</span></div>
        ${pill}
      </li>`;
    }).join('');
    const skipped = !a.before && a.skipped.length
      ? `<p class="hint">Vaskes ikke denne uka: ${esc(listNames(a.skipped.map((z) => zoneById(z).name)))}.</p>` : '';

    const today = toISO(startOfDay(new Date()));
    const upcoming = state.data.absences.filter((x) => x.to >= today);
    const absList = upcoming.length
      ? `<ul class="absence-list">${upcoming.map((x) => `<li><span class="absence-dates"><strong>${esc(memberName(x.memberId))}</strong>
          <span>${fmtShort(fromISO(x.from))} – ${fmtShort(fromISO(x.to))}</span></span></li>`).join('')}</ul>`
      : `<p class="empty">Ingen har lagt inn fravær.</p>`;

    return `<main class="stack">
      <section class="panel"><h2>Uke ${ctx.weekNo}</h2><ul class="week-list">${rows}</ul>${skipped}</section>
      <section class="panel"><h2>Scoreboard</h2>${scoreboardHTML()}</section>
      <section class="panel"><h2>Fravær framover</h2>${absList}</section>
    </main>`;
  }

  function scoreboardHTML() {
    return `<ol class="board">${scores().map((s) => `
      <li class="board-row board-row--${s.level} ${s.id === state.me ? 'is-me' : ''}">
        <span class="board-rank">${s.rank}</span>
        <span class="board-info"><strong>${esc(s.name)}</strong><span class="board-level">${LEVELS[s.level]}</span></span>
        <span class="board-score"><b>${s.done}</b><small>av ${s.expected} uker</small></span>
      </li>`).join('')}</ol>`;
  }

  // Tidligere uker i rulleringen, nyeste først
  function pastWeeks() {
    const start = fromISO(state.data.settings.startMonday);
    const n = Math.max(0, weeksBetween(start, weekContext().monday));
    return Array.from({ length: n }, (_, i) => addDays(start, 7 * (n - 1 - i)));
  }

  function pastWeekRows() {
    const weeks = pastWeeks();
    const monday = weeks.find((w) => toISO(w) === state.pastWeek) || weeks[0];
    const week = toISO(monday);
    const a = weekAssign(monday);
    return MEMBERS.map((m) => {
      const done = completionFor(m.id, week);
      const z = done ? done.zoneId : a.zones[m.id];
      const btn = (on, label) => `<button type="button" class="${on ? 'btn btn--ghost btn--sm' : 'icon-btn'}" data-past-member="${m.id}" data-past-week="${week}" data-past-done="${on}" aria-label="${label} vask for ${esc(m.name)}">${label}</button>`;
      const right = done ? `<span class="pill pill--done">Ferdig</span>${btn(false, 'Fjern')}`
        : z === null ? `<span class="pill pill--away">Borte</span>`
        : btn(true, 'Registrer');
      return `<li class="week-row"><div class="week-who"><strong>${esc(m.name)}</strong>
        <span class="week-zone">${z === null ? '–' : esc(zoneById(z).name)}</span></div>${right}</li>`;
    }).join('');
  }

  function pastWeeksPanel() {
    const weeks = pastWeeks();
    const body = weeks.length
      ? `<p class="hint">Glemte noen å trykke «Ferdig»? Registrer vasken her.</p>
        <div class="field"><label for="past-week">Uke</label>
          <select id="past-week">${weeks.map((w) => `<option value="${toISO(w)}" ${toISO(w) === state.pastWeek ? 'selected' : ''}>Uke ${isoWeek(w)} · ${fmtShort(w)}–${fmtShort(addDays(w, 6))}</option>`).join('')}</select></div>
        <ul class="week-list" id="past-rows">${pastWeekRows()}</ul>`
      : '<p class="empty">Ingen tidligere uker ennå.</p>';
    return `<section class="panel"><h2>Tidligere uker</h2>${body}</section>`;
  }

  function viewAdmin() {
    if (!state.pin) {
      return `<main class="stack narrow">
        <button class="linklike back" data-view="home">← Tilbake</button>
        <section class="panel">
          <h1 class="page-title">Admin</h1>
          <p class="lead">Skriv inn PIN-koden for å endre rullering og oppgaver.${api.demo ? ' I demomodus er koden 1234.' : ''}</p>
          <form id="pin-form" class="pin-row">
            <label for="pin" class="sr-only">PIN-kode</label>
            <input id="pin" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN-kode" required>
            <button class="btn btn--primary" type="submit">Åpne</button>
          </form>
          <p class="field-error" id="pin-error" hidden></p>
        </section>
      </main>`;
    }
    const s = state.data.settings;
    const prio = s.priority || DEFAULT_PRIORITY;
    const zoneOpts = (sel) => state.data.zones.map((z) => `<option value="${z.id}" ${Number(sel) === z.id ? 'selected' : ''}>${esc(z.name)}</option>`).join('');
    const today = toISO(startOfDay(new Date()));
    const abs = state.data.absences.filter((a) => a.to >= today);
    return `<main class="stack">
      <div class="admin-head"><button class="linklike back" data-view="home">← Tilbake</button><button class="linklike" data-action="admin-logout">Lås</button></div>
      <h1 class="page-title">Admin</h1>

      ${pastWeeksPanel()}

      <section class="panel">
        <h2>Rullering</h2>
        <form id="rotation-form" class="stack">
          <div class="field">
            <label for="start-monday">Første uke (mandag)</label>
            <input id="start-monday" type="date" value="${esc(s.startMonday)}" required>
            <p class="hint" id="start-hint"></p>
          </div>
          <div class="start-grid">${MEMBERS.map((m) => `
            <div class="field"><label for="sz-${m.id}">${esc(m.name)} starter på</label>
              <select id="sz-${m.id}" data-member="${m.id}">${zoneOpts(s.startZones[m.id])}</select></div>`).join('')}
          </div>
          <p class="label">Prioritering når noen er borte</p>
          <div class="start-grid">${[0, 1, 2, 3].map((i) => `
            <div class="field"><label for="prio-${i}">${i + 1}. prioritet</label>
              <select id="prio-${i}" data-prio="${i}">${zoneOpts(prio[i])}</select></div>`).join('')}
          </div>
          <p class="field-error" id="rotation-error" hidden></p>
          <div class="table-scroll"><table class="preview" id="rotation-preview"></table></div>
          <p class="hint">Gul = flyttet til en viktigere sone fordi noen er borte.</p>
          <button class="btn btn--primary" type="submit">Lagre rullering</button>
        </form>
      </section>

      <section class="panel">
        <h2>Oppgaver per sone</h2>
        <p class="hint">Én oppgave per linje.</p>
        <div class="stack">${state.data.zones.map((z) => `
          <form class="zone-form stack" data-zone="${z.id}">
            <div class="field"><label for="zn-${z.id}">Sone ${z.id + 1}</label>
              <input id="zn-${z.id}" type="text" value="${esc(z.name)}" required></div>
            <div class="field"><label for="zt-${z.id}" class="sr-only">Oppgaver for ${esc(z.name)}</label>
              <textarea id="zt-${z.id}" rows="6" placeholder="Vask toalett&#10;Vask gulvet">${esc(z.tasks.join('\n'))}</textarea></div>
            <button class="btn btn--ghost" type="submit">Lagre sone ${z.id + 1}</button>
          </form>`).join('')}
        </div>
      </section>

      <section class="panel">
        <h2>Fravær</h2>
        ${abs.length ? `<ul class="absence-list">${abs.map((a) => `<li><span class="absence-dates"><strong>${esc(memberName(a.memberId))}</strong>
          <span>${fmtShort(fromISO(a.from))} – ${fmtShort(fromISO(a.to))}</span></span>
          <button class="icon-btn" data-delete-absence="${esc(a.id)}">Fjern</button></li>`).join('')}</ul>` : '<p class="empty">Ingen fravær lagt inn.</p>'}
      </section>

      <section class="panel">
        <h2>Varslingsemner (ntfy)</h2>
        <p class="hint">Hver person abonnerer på sitt emne i ntfy-appen. De finner det selv ved å trykke på navnet sitt øverst.</p>
        <ul class="absence-list">${MEMBERS.map((m) => `<li><span class="absence-dates"><strong>${esc(m.name)}</strong><span>${esc(topicFor(m.id) || 'Ikke satt opp')}</span></span></li>`).join('')}</ul>
      </section>
    </main>`;
  }

  function readRotationForm() {
    const startRaw = $('#start-monday')?.value;
    const startZones = {};
    $$('[data-member]').forEach((el) => { startZones[el.dataset.member] = Number(el.value); });
    const priority = $$('[data-prio]').map((el) => Number(el.value));
    return { startRaw, startZones, priority };
  }

  function updatePreview() {
    const table = $('#rotation-preview');
    if (!table) return;
    const { startRaw, startZones, priority } = readRotationForm();
    const hint = $('#start-hint');
    if (!startRaw) { table.innerHTML = ''; return; }
    const picked = fromISO(startRaw);
    const monday = mondayOf(picked);
    hint.textContent = picked.getDay() === 1
      ? `Uke ${isoWeek(monday)}, mandag ${fmtShort(monday)}`
      : `Ikke en mandag. Lagres som mandag ${fmtShort(monday)} (uke ${isoWeek(monday)})`;
    const settings = { startMonday: toISO(monday), startZones, priority };
    const nowMonday = mondayOf(new Date());
    const first = monday > nowMonday ? monday : nowMonday;
    let rows = '';
    for (let i = 0; i < 8; i++) {
      const wk = addDays(first, 7 * i);
      const a = assignment(settings, state.data.absences, wk);
      rows += `<tr ${wk.getTime() === nowMonday.getTime() ? 'class="is-now"' : ''}><th scope="row">Uke ${isoWeek(wk)}</th>${MEMBERS.map((m) => {
        const z = a.zones[m.id];
        if (z === null) return `<td class="is-away">borte</td>`;
        const name = zoneById(z).name;
        return `<td title="${esc(name)}" ${z !== a.normal[m.id] ? 'class="is-moved"' : ''}>${esc(shortZone(name))}</td>`;
      }).join('')}</tr>`;
    }
    table.innerHTML = `<caption>De neste åtte ukene</caption><thead><tr><th scope="col">Uke</th>${MEMBERS.map((m) => `<th scope="col">${esc(m.name)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>`;
    const errs = [];
    if (new Set(Object.values(startZones)).size !== 4) errs.push('To personer starter på samme sone.');
    if (new Set(priority).size !== 4) errs.push('Hver sone må stå én gang i prioriteringen.');
    const err = $('#rotation-error');
    err.hidden = !errs.length;
    err.textContent = errs.join(' ');
  }

  function modalHTML() {
    const me = memberRow(state.me);
    const ctx = weekContext();
    const z = weekAssign(ctx.monday).zones[state.me];
    const title = state.modal === 'celebrate' ? `Bra, ${esc(me.name)}` : 'Scoreboard';
    const lead = state.modal === 'celebrate' && z !== null ? `<p class="lead">${esc(zoneById(z).name)} er registrert for uke ${ctx.weekNo}.</p>` : '';
    return `<div class="modal-backdrop" data-action="close-modal">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h2 id="modal-title">${title}</h2>
        ${lead}
        ${scoreboardHTML()}
        <button class="btn btn--primary" data-action="close-modal" id="modal-close">Lukk</button>
      </div>
    </div>`;
  }

  // ─── Handlinger ────────────────────────────────────────────────────────────
  let toastTimer;
  function toast(msg, kind = '') {
    const el = $('#toast');
    el.textContent = msg;
    el.className = `toast ${kind ? 'toast--' + kind : ''}`;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  async function refresh() {
    try {
      state.data = await api.load();
      state.loadError = null;
    } catch (e) {
      if (!state.data) state.loadError = e.message;
    }
    render();
  }

  async function run(fn, okMsg) {
    if (state.busy) return false;
    state.busy = true;
    let ok = false;
    try {
      await fn();
      state.data = await api.load();
      if (okMsg) toast(okMsg, 'ok');
      ok = true;
    } catch (e) {
      toast(e.message || 'Noe gikk galt', 'err');
    } finally {
      state.busy = false;
      render();
    }
    return ok;
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Kopiert', 'ok'); } catch { toast(text); }
  }

  async function sendTestNotification() {
    const topic = topicFor(state.me);
    if (!topic) return;
    try {
      const res = await fetch(`${NTFY_SERVER}/${encodeURIComponent(topic)}`, {
        method: 'POST',
        headers: { Title: 'Vaskelista', Tags: 'white_check_mark' },
        body: `Testvarsel til ${memberName(state.me)}. Det virker! Søndag kl. 18 kommer det et varsel hvis du ikke har vasket.`,
      });
      if (!res.ok) throw new Error(String(res.status));
      toast('Testvarsel sendt. Sjekk telefonen.', 'ok');
    } catch {
      toast('Fikk ikke sendt testvarselet. Prøv igjen.', 'err');
    }
  }

  function setView(v) {
    state.view = v;
    if (v !== 'ntfy') state.ntfyFirst = false;
    if (v === 'admin') history.replaceState(null, '', '#admin');
    else if (location.hash) history.replaceState(null, '', location.pathname);
    render();
    window.scrollTo(0, 0);
  }

  document.addEventListener('click', (ev) => {
    const copyBtn = ev.target.closest('[data-copy]');
    if (copyBtn) { copy(copyBtn.dataset.copy); return; }

    const viewBtn = ev.target.closest('[data-view]');
    if (viewBtn) { setView(viewBtn.dataset.view); return; }

    const delAbs = ev.target.closest('[data-delete-absence]');
    if (delAbs) { run(() => api.deleteAbsence(delAbs.dataset.deleteAbsence), 'Fraværet er fjernet'); return; }

    const past = ev.target.closest('[data-past-member]');
    if (past) {
      const { pastMember, pastWeek, pastDone } = past.dataset;
      const on = pastDone === 'true';
      run(() => api.adminSetCompletion(state.pin, pastMember, pastWeek, on), `Vasken til ${memberName(pastMember)} er ${on ? 'registrert' : 'fjernet'}`);
      return;
    }

    const pick = ev.target.closest('[data-pick]');
    if (pick) {
      const id = pick.dataset.pick;
      if (memberRow(id)) {
        state.me = id; LS.set('vask.me', id);
        toast(`Velkommen tilbake, ${memberName(id)}`, 'ok');
        setView('home');
      } else {
        run(() => api.saveMember({ id, name: memberName(id) })).then((ok) => {
          if (!ok) return;
          state.me = id; LS.set('vask.me', id);
          state.ntfyFirst = true;
          state.view = 'ntfy';
          render();
          window.scrollTo(0, 0);
        });
      }
      return;
    }

    const act = ev.target.closest('[data-action]');
    if (!act) return;
    const a = act.dataset.action;
    if (a === 'close-modal') {
      if (act.classList.contains('modal-backdrop') && ev.target !== act) return;
      state.modal = null; render(); return;
    }
    if (a === 'reload') { state.loadError = null; refresh(); return; }
    if (a === 'demo-reset') { api.reset(); LS.del('vask.me'); state.me = null; state.view = 'home'; refresh(); return; }
    if (a === 'switch-user') { LS.del('vask.me'); state.me = null; setView('home'); return; }
    if (a === 'ntfy-test') { sendTestNotification(); return; }
    if (a === 'ntfy-done') { setView('home'); return; }
    if (a === 'show-board') { state.modal = 'board'; render(); $('#modal-close')?.focus(); return; }
    if (a === 'complete') {
      const ctx = weekContext();
      const zone = weekAssign(ctx.monday).zones[state.me];
      if (zone === null || zone === undefined) return;
      const need = zoneById(zone).tasks;
      const have = getChecks(state.me, ctx.weekStart, zone);
      if (!need.every((t) => have.includes(t))) { toast('Kryss av alle oppgavene først'); return; }
      run(() => api.complete(state.me, ctx.weekStart, zone)).then((ok) => {
        if (ok) { state.modal = 'celebrate'; render(); $('#modal-close')?.focus(); }
      });
      return;
    }
    if (a === 'undo') { run(() => api.undo(state.me, weekContext().weekStart), 'Avkrysningen er fjernet'); return; }
    if (a === 'admin-logout') { SS.del('vask.pin'); state.pin = null; render(); }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.modal) { state.modal = null; render(); }
  });
  const onRotationEdit = (ev) => { if (ev.target.closest('#rotation-form')) updatePreview(); };
  document.addEventListener('input', onRotationEdit);
  document.addEventListener('change', (ev) => {
    onRotationEdit(ev);
    if (ev.target.matches('.tasks--check input[data-task]')) { onTaskToggle(ev.target); return; }
    if (ev.target.id === 'past-week') { state.pastWeek = ev.target.value; $('#past-rows').innerHTML = pastWeekRows(); return; }
    if (ev.target.id === 'abs-from') { const to = $('#abs-to'); to.min = ev.target.value; if (!to.value || to.value < ev.target.value) to.value = ev.target.value; }
  });

  document.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.target;

    if (form.id === 'absence-form') {
      const from = $('#abs-from').value;
      const to = $('#abs-to').value;
      const err = $('#abs-error');
      const today = toISO(startOfDay(new Date()));
      let msg = '';
      if (!from || !to) msg = 'Velg både fra- og til-dato.';
      else if (to < from) msg = 'Til-datoen må være etter fra-datoen.';
      else if (to < today) msg = 'Fraværet er allerede over.';
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      run(() => api.addAbsence(state.me, from, to), 'Fraværet er lagt inn');
      return;
    }

    if (form.id === 'pin-form') {
      const pin = $('#pin').value.trim();
      const err = $('#pin-error');
      try {
        if (await api.adminCheck(pin)) { state.pin = pin; SS.set('vask.pin', pin); render(); }
        else { err.textContent = 'Feil PIN-kode.'; err.hidden = false; }
      } catch (e) { err.textContent = e.message; err.hidden = false; }
      return;
    }

    if (form.id === 'rotation-form') {
      const { startRaw, startZones, priority } = readRotationForm();
      if (new Set(Object.values(startZones)).size !== 4) { toast('Hver sone må ha nøyaktig én person', 'err'); return; }
      if (new Set(priority).size !== 4) { toast('Hver sone må stå én gang i prioriteringen', 'err'); return; }
      const monday = toISO(mondayOf(fromISO(startRaw)));
      run(() => api.adminSaveSettings(state.pin, monday, startZones, siteUrl(), priority), 'Rulleringen er lagret');
      return;
    }

    if (form.classList.contains('zone-form')) {
      const id = Number(form.dataset.zone);
      const name = $(`#zn-${id}`).value.trim() || DEFAULT_ZONES[id];
      const tasks = $(`#zt-${id}`).value.split('\n').map((t) => t.trim()).filter(Boolean);
      run(() => api.adminSaveZone(state.pin, id, name, tasks), `${name} er lagret`);
    }
  });

  window.addEventListener('hashchange', () => {
    if (location.hash === '#admin' && state.view !== 'admin') { state.view = 'admin'; render(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.data) refresh();
  });
  // Oppdater nedtellingen hvert minutt (ikke mens man skriver i et skjema)
  setInterval(() => {
    if (state.data && !state.modal && !document.activeElement?.closest('form')) render();
  }, 60000);

  refresh();
})();

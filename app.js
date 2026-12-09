(function () {
  'use strict';

  const STORE_KEY = 'tomte.groups.v1';
  const TEMPLATE_KEY = 'tomte.template.v1';
  const ME_KEY = 'tomte.me.v1';
  const APP_VERSION = 5;

  const DEFAULT_TEMPLATE =
`Hej [NAMN]! 🎅

Du är med i Hemliga tomten – [GRUPP].
Maxpris: [MAXPRIS]
[RIM]

Öppna din hemliga länk för att se vem du ska köpa en julklapp till:
[LÄNK]

Berätta inte för någon! 🤫`;

  const PLACEHOLDERS = [
    { tag: '[NAMN]', help: 'mottagarens namn' },
    { tag: '[GRUPP]', help: 'gruppnamnet' },
    { tag: '[MAXPRIS]', help: 't.ex. 200 kr' },
    { tag: '[RIM]', help: 'rim-texten om rutan är ikryssad' },
    { tag: '[LÄNK]', help: 'den hemliga länken' },
  ];

  const RHYME_TEXT = 'Du måste skriva ett rim på paketet! ✍️';

  const STEPS = ['Grupp', 'Deltagare', 'Undantag', 'Maxpris', 'Meddelande', 'Skicka'];

  // ---------- Tillstånd ----------

  let groups = load();
  let currentId = null;
  let view = 'home'; // 'home' | 'group'

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
    catch (e) { return []; }
  }
  function save() { localStorage.setItem(STORE_KEY, JSON.stringify(groups)); }

  function current() { return groups.find(g => g.id === currentId); }

  function uid() {
    const a = new Uint8Array(6);
    crypto.getRandomValues(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  }

  function newGroup() {
    return {
      id: uid(),
      name: '',
      created: Date.now(),
      people: [],
      exclusions: [], // { a, b, mutual }
      noMutual: true,
      maxPrice: '',
      rhyme: false,
      template: localStorage.getItem(TEMPLATE_KEY) || DEFAULT_TEMPLATE,
      assignment: null, // { givarId: mottagarId }
      sent: {},
      includeMe: null, // null = inte besvarat
      step: 0,
    };
  }

  // ---------- Hjälpfunktioner ----------

  const $ = sel => document.querySelector(sel);
  const main = $('#main');

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function initials(name) {
    const parts = name.trim().split(/\s+/);
    return ((parts[0] || '')[0] || '?').toUpperCase() + ((parts[1] || '')[0] || '').toUpperCase();
  }

  function personById(g, id) { return g.people.find(p => p.id === id); }
  function mePerson(g) { return g.people.find(p => p.me); }

  function loadMe() {
    try { return JSON.parse(localStorage.getItem(ME_KEY)) || { name: '', phone: '' }; }
    catch (e) { return { name: '', phone: '' }; }
  }
  function rememberMe(p) { localStorage.setItem(ME_KEY, JSON.stringify({ name: p.name, phone: p.phone })); }

  function cleanPhone(phone) { return (phone || '').replace(/[^\d+]/g, ''); }

  // Svenska nummer visas som 070-123 45 67, oavsett hur de skrivits.
  function formatPhone(phone) {
    const raw = (phone || '').trim();
    let d = cleanPhone(raw);
    if (!d) return raw;
    if (d.startsWith('+46')) d = '0' + d.slice(3);
    else if (d.startsWith('0046')) d = '0' + d.slice(4);
    else if (d.startsWith('+') || d.startsWith('00')) return raw; // utländskt nummer
    else if (!d.startsWith('0') && /^7\d{8}$/.test(d)) d = '0' + d; // 701234567
    if (d.startsWith('00')) d = d.slice(1); // +46 (0)70…
    if (!/^0\d+$/.test(d)) return raw;
    const group = (rest, sizes) => {
      const out = []; let i = 0;
      for (const n of sizes) { out.push(rest.slice(i, i + n)); i += n; }
      return out.join(' ');
    };
    const restSizes = { 5: [3, 2], 6: [2, 2, 2], 7: [3, 2, 2], 8: [3, 3, 2] };
    if (d.startsWith('08')) {
      const rest = d.slice(2);
      return restSizes[rest.length] ? '08-' + group(rest, restSizes[rest.length]) : raw;
    }
    // Mobilnummer och de flesta andra: 3 siffror riktnummer.
    const rest = d.slice(3);
    return restSizes[rest.length] ? d.slice(0, 3) + '-' + group(rest, restSizes[rest.length]) : raw;
  }

  function forbiddenSet(g, exclusions) {
    const set = new Set();
    for (const e of exclusions || g.exclusions) {
      set.add(e.a + '>' + e.b);
      if (e.mutual) set.add(e.b + '>' + e.a);
    }
    return set;
  }

  function ids(g) { return g.people.map(p => p.id); }

  function isFeasible(g, exclusions, noMutual) {
    return SecretSanta.feasible(ids(g), forbiddenSet(g, exclusions), noMutual);
  }

  function priceText(g) {
    const p = String(g.maxPrice || '').trim();
    return p ? p + ' kr' : '';
  }

  function linkBase() {
    return new URL('v.html', location.href).href.split('#')[0];
  }

  function makeLink(g, giver, receiver) {
    const code = TomteLink.encode({
      g: g.name, f: giver.name, t: receiver.name,
      p: String(g.maxPrice || '').trim(), r: g.rhyme ? 1 : 0,
    });
    return linkBase() + '#' + code;
  }

  function renderMessage(g, person, link) {
    const values = {
      '[NAMN]': person ? person.name : 'Anna',
      '[GRUPP]': g.name,
      '[MAXPRIS]': priceText(g),
      '[RIM]': g.rhyme ? RHYME_TEXT : '',
      '[LÄNK]': link,
    };
    const lines = (g.template || '').split('\n');
    const out = [];
    for (const line of lines) {
      const tags = Object.keys(values).filter(t => line.includes(t));
      let l = line;
      for (const t of tags) l = l.split(t).join(values[t]);
      // Ta bort rader där alla platshållare blev tomma (t.ex. inget rim).
      if (tags.length && tags.every(t => !values[t])) continue;
      out.push(l);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  let closeModal = null;

  // Enkel modal. buttons: [{label, value, cls}]
  function modal(title, bodyHtml, buttons) {
    return new Promise(resolve => {
      const m = $('#modal');
      $('#modalTitle').textContent = title;
      $('#modalBody').innerHTML = bodyHtml;
      const actions = $('#modalActions');
      actions.innerHTML = '';
      const close = val => {
        closeModal = null;
        m.hidden = true;
        m.onclick = null;
        resolve(val);
      };
      (buttons || [{ label: 'OK', value: true, cls: 'primary' }]).forEach(b => {
        const btn = document.createElement('button');
        btn.className = 'btn ' + (b.cls || 'ghost');
        btn.textContent = b.label;
        btn.onclick = () => close(typeof b.value === 'function' ? b.value() : b.value);
        actions.appendChild(btn);
      });
      closeModal = () => close(null);
      const openedAt = Date.now();
      m.onclick = e => { if (e.target === m && Date.now() - openedAt > 800) close(null); };
      m.hidden = false;
      const first = m.querySelector('input');
      if (first) setTimeout(() => first.focus(), 50);
    });
  }

  function confirmBox(title, text, yes, cls) {
    return modal(title, `<p>${text}</p>`, [
      { label: 'Avbryt', value: false },
      { label: yes || 'OK', value: true, cls: cls || 'primary' },
    ]);
  }

  function alertBox(title, text) {
    return modal(title, `<p>${text}</p>`, [{ label: 'OK', value: true, cls: 'primary' }]);
  }

  // Om lottningen redan är gjord måste användaren godkänna att den nollställs.
  async function guardDraw(g) {
    if (!g.assignment) return true;
    const sentCount = Object.keys(g.sent).length;
    const ok = await confirmBox(
      'Lottningen är redan gjord',
      'Om du ändrar deltagare eller undantag nu nollställs lottningen och du måste lotta om' +
      (sentCount ? ` och skicka nya sms till alla. <b>${sentCount} sms har redan skickats</b> och deras länkar blir då fel.` : '.'),
      'Ändra ändå', 'danger');
    if (ok) { g.assignment = null; g.sent = {}; save(); }
    return ok;
  }

  // ---------- Validering ----------

  function stepError(g, step) {
    switch (step) {
      case 0: {
        if (!g.name.trim()) return 'Skriv ett gruppnamn först.';
        if (g.includeMe === null || g.includeMe === undefined) return 'Svara på om du själv är med.';
        const me = mePerson(g);
        if (me && !me.name.trim()) return 'Skriv ditt namn.';
        if (me && g.people.some(p => p !== me && p.name.toLowerCase() === me.name.trim().toLowerCase()))
          return 'Det finns redan en deltagare som heter ' + me.name.trim() + '.';
        return null;
      }
      case 1: return g.people.length >= 3 ? null : 'Lägg till minst tre personer.';
      case 2: return isFeasible(g, g.exclusions, g.noMutual) ? null :
        'Undantagen går inte ihop – ta bort något undantag.';
      case 3: return null;
      case 4: return g.template.trim() ? null : 'Meddelandet får inte vara tomt.';
      default: return null;
    }
  }

  function firstInvalidStepBefore(g, step) {
    for (let i = 0; i < step; i++) if (stepError(g, i)) return i;
    return -1;
  }

  // ---------- Rendering ----------

  function render() {
    const g = current();
    const homeBtn = $('#homeBtn');
    const steps = $('#steps');
    const bottom = $('#bottombar');

    if (view === 'home' || !g) {
      view = 'home';
      homeBtn.hidden = true;
      steps.hidden = true;
      bottom.hidden = true;
      $('#title').textContent = 'Hemliga tomten';
      renderHome();
      return;
    }

    homeBtn.hidden = false;
    steps.hidden = false;
    bottom.hidden = false;
    $('#title').textContent = g.name.trim() || 'Ny grupp';

    steps.innerHTML = STEPS.map((s, i) => {
      const cls = i === g.step ? 'active' : (i < g.step ? 'done' : '');
      const disabled = i > g.step && firstInvalidStepBefore(g, i) !== -1;
      return `<button class="step ${cls}" data-step="${i}" ${disabled ? 'disabled' : ''}>
        <span class="dot">${i < g.step ? '✓' : i + 1}</span><span>${s}</span></button>`;
    }).join('');

    $('#prevBtn').textContent = g.step === 0 ? 'Avbryt' : 'Tillbaka';
    const next = $('#nextBtn');
    next.hidden = g.step === STEPS.length - 1;
    $('#prevBtn').style.flex = next.hidden ? '1' : '';

    [renderName, renderPeople, renderExclusions, renderPrice, renderMessageStep, renderSend][g.step](g);
    window.scrollTo(0, 0);
  }

  function renderHome() {
    const list = groups.slice().sort((a, b) => b.created - a.created);
    main.innerHTML = `
      <div class="hero">
        <div class="big">🎅🎁</div>
        <h2>Hemliga tomten</h2>
        <p class="lead">Lotta vem som köper julklapp till vem och skicka det med sms – utan att du själv ser vem som fått vem.</p>
      </div>
      <button class="btn primary block" id="newGroup">+ Ny grupp</button>
      ${list.length ? '<h3>Dina grupper</h3>' : ''}
      ${list.map(g => {
        const sent = Object.keys(g.sent).length;
        const status = g.assignment
          ? (sent >= g.people.length ? 'Alla sms skickade ✓' : `Lottad · ${sent} av ${g.people.length} sms skickade`)
          : `${g.people.length} deltagare · inte lottad`;
        return `<div class="card group-card" data-open="${g.id}">
          <div class="avatar">🎄</div>
          <div class="who"><div class="name">${esc(g.name || 'Namnlös grupp')}</div>
          <div class="sub">${esc(status)}</div></div>
          <button class="mini-btn" data-del="${g.id}" aria-label="Ta bort">🗑</button>
        </div>`;
      }).join('')}
      <p class="small muted" style="text-align:center;margin-top:28px">Version ${APP_VERSION}</p>
    `;
    $('#newGroup').onclick = () => {
      const g = newGroup();
      groups.push(g);
      currentId = g.id;
      localStorage.setItem('tomte.last', g.id);
      view = 'group';
      save();
      render();
    };
    main.querySelectorAll('[data-open]').forEach(el => {
      el.onclick = e => {
        if (e.target.closest('[data-del]')) return;
        currentId = el.dataset.open;
        localStorage.setItem('tomte.last', currentId);
        view = 'group';
        render();
      };
    });
    main.querySelectorAll('[data-del]').forEach(el => {
      el.onclick = async () => {
        const g = groups.find(x => x.id === el.dataset.del);
        if (await confirmBox('Ta bort grupp?', `Vill du ta bort <b>${esc(g.name || 'Namnlös grupp')}</b>? Det går inte att ångra.`, 'Ta bort', 'danger')) {
          groups = groups.filter(x => x.id !== g.id);
          save();
          render();
        }
      };
    });
  }

  // Steg 1
  function renderName(g) {
    main.innerHTML = `
      <h2>Vad heter gruppen?</h2>
      <p class="lead">Namnet syns i sms:et till alla deltagare.</p>
      <div class="card">
        <label class="field"><span>Gruppnamn</span>
          <input type="text" id="groupName" placeholder="t.ex. Julen 2026" value="${esc(g.name)}" autocomplete="off">
        </label>
        <div class="chips">
          ${['Julen ' + new Date().getFullYear(), 'Familjen', 'Jobbet'].map(s =>
            `<button class="chip" data-suggest="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Är du själv med i lottningen?</h3>
        <div class="row">
          <button class="btn ${g.includeMe === true ? 'primary' : 'ghost'} grow" id="meYes">Ja, jag är med</button>
          <button class="btn ${g.includeMe === false ? 'primary' : 'ghost'} grow" id="meNo">Nej</button>
        </div>
        ${g.includeMe ? `
          <label class="field" style="margin-top:14px"><span>Ditt namn</span>
            <input type="text" id="meName" value="${esc(mePerson(g).name)}" placeholder="Ditt namn" autocapitalize="words" autocomplete="off"></label>
          <label class="field"><span>Ditt telefonnummer (valfritt)</span>
            <input type="tel" id="mePhone" value="${esc(formatPhone(mePerson(g).phone))}" placeholder="070-123 45 67" autocomplete="off"></label>
          <p class="small muted" style="margin:0">Du lottas som alla andra. När det är dags att skicka trycker du på <b>Se min</b> för att se vem du själv ska köpa till – utan att se de andras.</p>` : ''}
      </div>`;
    $('#meYes').onclick = async () => {
      if (g.includeMe === true) return;
      if (!(await guardDraw(g))) return;
      g.includeMe = true;
      if (!mePerson(g)) {
        const m = loadMe();
        g.people.unshift({ id: uid(), name: m.name || '', phone: formatPhone(m.phone || ''), me: true });
      }
      save();
      render();
      if (!mePerson(g).name) setTimeout(() => $('#meName') && $('#meName').focus(), 60);
    };
    $('#meNo').onclick = async () => {
      if (g.includeMe === false) return;
      const me = mePerson(g);
      if (me && !(await guardDraw(g))) return;
      g.includeMe = false;
      if (me) {
        g.people = g.people.filter(p => p !== me);
        g.exclusions = g.exclusions.filter(e => e.a !== me.id && e.b !== me.id);
      }
      save();
      render();
    };
    if (g.includeMe) {
      const me = mePerson(g);
      $('#meName').oninput = e => { me.name = e.target.value.trim(); rememberMe(me); save(); };
      $('#mePhone').oninput = e => { me.phone = formatPhone(e.target.value); rememberMe(me); save(); };
      $('#mePhone').onblur = e => { e.target.value = me.phone; };
    }
    const input = $('#groupName');
    input.oninput = () => {
      g.name = input.value;
      $('#title').textContent = g.name.trim() || 'Ny grupp';
      save();
    };
    input.onkeydown = e => { if (e.key === 'Enter') goNext(); };
    main.querySelectorAll('[data-suggest]').forEach(b => {
      b.onclick = () => { input.value = b.dataset.suggest; input.oninput(); };
    });
    if (!g.name) setTimeout(() => input.focus(), 50);
  }

  // Steg 2
  function renderPeople(g) {
    const hasContacts = 'contacts' in navigator && 'ContactsManager' in window;
    main.innerHTML = `
      <h2>Vilka är med?</h2>
      <p class="lead">Lägg till alla som ska vara med i lottningen.</p>
      ${hasContacts ? `<button class="btn soft block" id="pickContacts">📇 Välj från kontakter</button>
        <p class="small muted" style="margin:8px 4px 0">Tryck på varje kontakt så att den får en bock ✓. Tryck sedan på <b>Klart</b>.</p>` : ''}
      <button class="btn ghost block sm" id="otherWays" style="margin-top:10px">Fler sätt att hämta kontakter</button>
      <div class="card" style="margin-top:14px">
        <label class="field"><span>Namn</span>
          <input type="text" id="pName" placeholder="Namn" autocomplete="off" autocapitalize="words">
        </label>
        <label class="field"><span>Telefonnummer</span>
          <input type="tel" id="pPhone" placeholder="070-123 45 67" autocomplete="off">
        </label>
        <button class="btn primary block" id="addPerson">Lägg till</button>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Deltagare (${g.people.length})</h3>
        ${g.people.length ? `<ul class="list">${g.people.map(p => `
          <li>
            <div class="avatar">${esc(initials(p.name))}</div>
            <div class="who"><div class="name">${esc(p.name)}${p.me ? ' <span class="muted">(du)</span>' : ''}</div>
              <div class="sub">${p.phone ? esc(formatPhone(p.phone)) : (p.me ? 'Du ser din person i appen' : '⚠️ Inget telefonnummer')}</div></div>
            <button class="mini-btn" data-edit="${p.id}" aria-label="Ändra">✏️</button>
            <button class="mini-btn" data-remove="${p.id}" aria-label="Ta bort">✕</button>
          </li>`).join('')}</ul>`
        : `<div class="empty">Inga deltagare än.</div>`}
        ${g.people.length && g.people.length < 3 ? `<div class="notice">Det behövs minst tre personer.</div>` : ''}
      </div>`;

    const nameIn = $('#pName'), phoneIn = $('#pPhone');
    const add = async () => {
      const name = nameIn.value.trim();
      const phone = phoneIn.value.trim();
      if (!name) { nameIn.focus(); return; }
      if (g.people.some(p => p.name.toLowerCase() === name.toLowerCase())) {
        await alertBox('Namnet finns redan', `Det finns redan någon som heter <b>${esc(name)}</b>. Skriv till exempel ett efternamn så att det går att skilja dem åt.`);
        return;
      }
      if (!(await guardDraw(g))) return;
      g.people.push({ id: uid(), name, phone: formatPhone(phone) });
      save();
      render();
      setTimeout(() => $('#pName') && $('#pName').focus(), 60);
    };
    $('#addPerson').onclick = add;
    nameIn.onkeydown = e => { if (e.key === 'Enter') phoneIn.focus(); };
    phoneIn.onkeydown = e => { if (e.key === 'Enter') add(); };

    if (hasContacts) $('#pickContacts').onclick = () => pickContacts(g, true);
    $('#otherWays').onclick = () => otherWays(g);

    main.querySelectorAll('[data-remove]').forEach(b => {
      b.onclick = async () => {
        const p = personById(g, b.dataset.remove);
        if (!(await guardDraw(g))) return;
        g.people = g.people.filter(x => x.id !== p.id);
        g.exclusions = g.exclusions.filter(e => e.a !== p.id && e.b !== p.id);
        if (p.me) g.includeMe = false;
        save();
        render();
        toast(`${p.name} togs bort`);
      };
    });
    main.querySelectorAll('[data-edit]').forEach(b => {
      b.onclick = () => editPerson(g, personById(g, b.dataset.edit));
    });
  }

  async function editPerson(g, p) {
    const res = await modal('Ändra deltagare', `
      <label class="field"><span>Namn</span><input type="text" id="eName" value="${esc(p.name)}"></label>
      <label class="field"><span>Telefonnummer</span><input type="tel" id="ePhone" value="${esc(formatPhone(p.phone))}"></label>`,
      [
        { label: 'Avbryt', value: null },
        { label: 'Spara', cls: 'primary', value: () => ({ name: $('#eName').value.trim(), phone: $('#ePhone').value.trim() }) },
      ]);
    if (!res) return;
    if (!res.name) return;
    if (g.people.some(x => x.id !== p.id && x.name.toLowerCase() === res.name.toLowerCase())) {
      await alertBox('Namnet finns redan', `Det finns redan någon som heter <b>${esc(res.name)}</b>.`);
      return;
    }
    p.name = res.name;
    p.phone = formatPhone(res.phone);
    if (p.me) rememberMe(p);
    save();
    render();
  }

  function pickPhone(tels) {
    const list = (tels || []).filter(Boolean);
    const mobile = list.find(t => /^(\+467|00467|07)/.test(cleanPhone(t)));
    return mobile || list[0] || '';
  }

  async function pickContacts(g, multiple) {
    let contacts;
    try {
      contacts = await navigator.contacts.select(['name', 'tel'], { multiple: multiple !== false });
    } catch (e) {
      await alertBox('Kunde inte öppna kontakterna',
        'Telefonen svarade: <i>' + esc(e && e.message || e) + '</i><br><br>Du kan skriva in namn och nummer för hand i stället.');
      return;
    }
    if (!contacts || !contacts.length) {
      const c = await modal('Inga kontakter valdes',
        '<p>Telefonen skickade inga kontakter till appen.</p>' +
        (multiple !== false
          ? '<p>Om det inte går att bocka för kontakterna i listan kan du prova att välja <b>en i taget</b> i stället.</p>'
          : '') +
        '<p>Det går också att hämta kontakter direkt från telefonens Kontakter-app.</p>',
        [
          multiple !== false ? { label: 'Välj en i taget', value: 'single', cls: 'primary block' } : null,
          { label: 'Andra sätt', value: 'other', cls: 'ghost block' },
          { label: 'Stäng', value: null, cls: 'ghost block' },
        ].filter(Boolean));
      if (c === 'single') pickContacts(g, false);
      else if (c === 'other') otherWays(g);
      return;
    }
    await addContactRows(g, contacts.map(c => ({
      name: ((c.name || []).find(n => n && n.trim()) || '').trim(),
      tels: c.tel || [],
    })));
    // I läget en i taget: erbjud att fortsätta med nästa.
    if (multiple === false && $('#pickContacts')) {
      const more = await modal('Fler kontakter?', '', [
        { label: 'Klar', value: false },
        { label: 'Välj en till', value: true, cls: 'primary' },
      ]);
      if (more) pickContacts(g, false);
    }
  }

  // Andra sätt: dela från Kontakter-appen eller välja en .vcf-fil.
  async function otherWays(g) {
    const installed = matchMedia('(display-mode: standalone)').matches;
    const c = await modal('Hämta kontakter på annat sätt', `
      <h3 style="margin-top:0">Dela från Kontakter-appen</h3>
      <ol style="padding-left:20px;margin:0 0 8px">
        <li>Öppna telefonens <b>Kontakter</b>-app.</li>
        <li>Håll fingret på en kontakt och markera sedan alla som ska vara med.</li>
        <li>Tryck på <b>Dela</b> och välj <b>Hemliga tomten</b>.</li>
      </ol>
      <p class="small muted">${installed
        ? 'Syns inte Hemliga tomten i listan? Ta bort appen från startskärmen och lägg till den igen, så uppdateras den.'
        : 'Det kräver att appen är tillagd på startskärmen (Chrome-menyn ⋮ → Lägg till på startskärmen / Installera app).'}</p>
      <h3>Eller: välj en kontaktfil</h3>
      <p class="small" style="margin:0">Välj <b>Dela</b> i Kontakter-appen som ovan och spara som fil (.vcf), eller exportera kontakter till en fil. Välj sedan filen här.</p>`,
      [
        { label: 'Välj kontaktfil', value: 'file', cls: 'primary block' },
        { label: 'Stäng', value: null, cls: 'ghost block' },
      ]);
    if (c === 'file') $('#vcfInput').click();
  }

  // Vissa appar delar kontakter som vanlig text: "Namn\n070-123 45 67".
  function parsePlainContacts(text) {
    const out = [];
    let lastName = '';
    for (const line of String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
      const digits = line.replace(/[^\d]/g, '');
      if (digits.length >= 7 && /^[\d\s+()\-.]+$/.test(line.replace(/^(tel|mobil|mobile|telefon)[:\s]*/i, ''))) {
        const tel = line.replace(/^(tel|mobil|mobile|telefon)[:\s]*/i, '');
        if (lastName) { out.push({ name: lastName, tels: [tel] }); lastName = ''; }
        else out.push({ name: '', tels: [tel] });
      } else {
        lastName = line;
      }
    }
    return out;
  }

  async function importVCardText(g, text) {
    let cards = VCard.parse(text);
    if (!cards.length) cards = parsePlainContacts(text);
    if (!cards.length) {
      await alertBox('Hittade inga kontakter', 'Det gick inte att läsa några kontakter ur det som delades.');
      return;
    }
    await addContactRows(g, cards);
  }

  // rows: [{ name, tels: [] }]. Visar en lista att kontrollera innan de läggs till.
  async function addContactRows(g, contacts) {
    const rows = contacts.map((c, i) => ({ i, name: c.name || '', tel: pickPhone(c.tels) }));
    const body = `<p class="small muted" style="margin-top:0">Kontrollera namnen. Bocka ur den som inte ska vara med.</p>
      <ul class="list">${rows.map(r => `<li>
        <input type="checkbox" class="c-on" data-i="${r.i}" checked style="width:22px;height:22px;accent-color:var(--red);flex:none">
        <div class="who">
          <input type="text" class="c-name" data-i="${r.i}" value="${esc(r.name)}" placeholder="Skriv namn">
          <div class="sub" style="margin-top:4px">${r.tel ? esc(formatPhone(r.tel)) : '⚠️ Inget telefonnummer'}</div>
        </div></li>`).join('')}</ul>`;
    const picked = await modal(`Lägg till ${rows.length} ${rows.length === 1 ? 'kontakt' : 'kontakter'}?`, body, [
      { label: 'Avbryt', value: null },
      { label: 'Lägg till', cls: 'primary', value: () => rows
          .filter(r => document.querySelector(`.c-on[data-i="${r.i}"]`).checked)
          .map(r => ({ name: document.querySelector(`.c-name[data-i="${r.i}"]`).value.trim(), phone: r.tel })) },
    ]);
    if (!picked || !picked.length) return;
    if (!(await guardDraw(g))) return;

    let added = 0;
    const skipped = [];
    for (const c of picked) {
      const name = c.name || c.phone;
      if (!name) { skipped.push('(utan namn)'); continue; }
      if (g.people.some(p => p.name.toLowerCase() === name.toLowerCase())) { skipped.push(name); continue; }
      g.people.push({ id: uid(), name, phone: formatPhone(c.phone) });
      added++;
    }
    save();
    render();
    if (skipped.length) {
      await alertBox(`${added} ${added === 1 ? 'person tillagd' : 'personer tillagda'}`,
        'De här lades inte till eftersom namnet redan fanns eller saknades: <b>' + skipped.map(esc).join(', ') + '</b>');
    } else {
      toast(`${added} ${added === 1 ? 'person tillagd' : 'personer tillagda'}`);
    }
  }


  // Steg 3
  function renderExclusions(g) {
    const opts = g.people.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    main.innerHTML = `
      <h2>Undantag</h2>
      <p class="lead">Välj om någon inte ska kunna få en viss person, till exempel par som ändå köper till varandra.</p>
      <div class="card">
        <label class="check">
          <input type="checkbox" id="noMutual" ${g.noMutual ? 'checked' : ''}>
          <span>Två personer får inte ha fått varandra<br>
          <span class="small muted">Om Anna ger till Erik kan Erik inte ge till Anna.</span></span>
        </label>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Nytt undantag</h3>
        <label class="field"><span>Den här personen…</span>
          <select id="exA"><option value="">Välj person</option>${opts}</select></label>
        <label class="field"><span>…ska inte kunna få</span>
          <select id="exB"><option value="">Välj person</option>${opts}</select></label>
        <label class="check" style="margin-bottom:12px">
          <input type="checkbox" id="exMutual" checked>
          <span>Gäller åt båda hållen<br><span class="small muted">De ska inte kunna få varandra.</span></span>
        </label>
        <button class="btn primary block" id="addEx">Lägg till undantag</button>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Undantag (${g.exclusions.length})</h3>
        ${g.exclusions.length ? `<ul class="list">${g.exclusions.map((e, i) => {
          const a = personById(g, e.a), b = personById(g, e.b);
          return `<li><div class="who"><div class="name">${esc(a.name)} ${e.mutual ? '⇎' : '↛'} ${esc(b.name)}</div>
            <div class="sub">${e.mutual
              ? `${esc(a.name)} och ${esc(b.name)} ska inte få varandra`
              : `${esc(a.name)} ska inte få ${esc(b.name)}`}</div></div>
            <button class="mini-btn" data-exdel="${i}" aria-label="Ta bort">✕</button></li>`;
        }).join('')}</ul>` : `<div class="empty">Inga undantag. Alla kan få alla.</div>`}
        ${stepError(g, 2) ? `<div class="notice">${stepError(g, 2)}</div>` : ''}
      </div>`;

    $('#noMutual').onchange = async e => {
      const val = e.target.checked;
      if (val && !isFeasible(g, g.exclusions, true)) {
        e.target.checked = false;
        await alertBox('Det går inte', 'Med de undantag som finns går det inte att lotta om två personer inte får ha fått varandra. Ta bort något undantag först.');
        return;
      }
      if (!(await guardDraw(g))) { e.target.checked = !val; return; }
      g.noMutual = val;
      save();
      render();
    };

    $('#addEx').onclick = async () => {
      const a = $('#exA').value, b = $('#exB').value, mutual = $('#exMutual').checked;
      if (!a || !b) { toast('Välj två personer'); return; }
      if (a === b) { toast('Välj två olika personer'); return; }
      const before = forbiddenSet(g);
      const covered = before.has(a + '>' + b) && (!mutual || before.has(b + '>' + a));
      if (covered) { toast('Det undantaget finns redan'); return; }
      const candidate = g.exclusions.concat([{ a, b, mutual }]);
      if (!isFeasible(g, candidate, g.noMutual)) {
        await alertBox('För många undantag',
          'Med det här undantaget går det inte längre att lotta så att alla får någon att ge en julklapp till. Undantaget lades inte till.');
        return;
      }
      if (!(await guardDraw(g))) return;
      g.exclusions = candidate;
      save();
      render();
    };

    main.querySelectorAll('[data-exdel]').forEach(btn => {
      btn.onclick = async () => {
        if (!(await guardDraw(g))) return;
        g.exclusions.splice(Number(btn.dataset.exdel), 1);
        save();
        render();
      };
    });
  }

  // Steg 4
  function renderPrice(g) {
    main.innerHTML = `
      <h2>Maxpris</h2>
      <p class="lead">Hur mycket får julklappen kosta?</p>
      <div class="card">
        <div class="price">
          <input type="number" id="maxPrice" inputmode="numeric" min="0" step="10" placeholder="200" value="${esc(g.maxPrice)}">
          <span>kr</span>
        </div>
        <div class="chips" style="margin-top:12px">
          ${[100, 150, 200, 300, 500].map(v => `<button class="chip" data-price="${v}">${v} kr</button>`).join('')}
        </div>
      </div>
      <div class="card">
        <label class="check">
          <input type="checkbox" id="rhyme" ${g.rhyme ? 'checked' : ''}>
          <span><b>Man måste skriva ett rim på paketet</b><br>
          <span class="small muted">Texten ”${esc(RHYME_TEXT)}” läggs till i sms:et.</span></span>
        </label>
      </div>`;
    const input = $('#maxPrice');
    input.oninput = () => { g.maxPrice = input.value; save(); };
    main.querySelectorAll('[data-price]').forEach(b => {
      b.onclick = () => { input.value = b.dataset.price; input.oninput(); };
    });
    $('#rhyme').onchange = e => { g.rhyme = e.target.checked; save(); };
  }

  // Steg 5
  function renderMessageStep(g) {
    const exampleLink = linkBase() + '#' + 'x'.repeat(10) + '…';
    main.innerHTML = `
      <h2>Meddelandet</h2>
      <p class="lead">Så här ser sms:et ut. Du kan ändra texten fritt. Ord inom hakparentes byts ut för varje person.</p>
      <div class="card">
        <label class="field"><span>Förhandsvisning för</span>
          <select id="previewFor">${g.people.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
        </label>
        <div class="preview" id="preview"></div>
        <p class="small muted" style="margin-bottom:0">Länken leder till en sida där personen trycker för att se vem hen ska köpa till. Namnet står aldrig i sms:et.</p>
      </div>
      <div class="card">
        <label class="field" style="margin-bottom:6px"><span>Text</span>
          <textarea id="template" spellcheck="true">${esc(g.template)}</textarea>
        </label>
        <div class="small muted">Tryck för att infoga:</div>
        <div class="chips">${PLACEHOLDERS.map(p =>
          `<button class="chip" data-tag="${p.tag}" title="${esc(p.help)}">${p.tag}</button>`).join('')}</div>
        <div id="tplWarn"></div>
        <button class="btn ghost sm" id="resetTpl">Återställ standardtext</button>
      </div>`;

    const ta = $('#template');
    const sel = $('#previewFor');
    const update = () => {
      const p = personById(g, sel.value) || g.people[0];
      $('#preview').textContent = renderMessage(g, p, exampleLink);
      $('#tplWarn').innerHTML = g.template.includes('[LÄNK]') ? '' :
        `<div class="notice">⚠️ Texten saknar <b>[LÄNK]</b>. Utan länken får ingen veta vem de ska köpa till.</div>`;
    };
    ta.oninput = () => {
      g.template = ta.value;
      localStorage.setItem(TEMPLATE_KEY, g.template);
      save();
      update();
    };
    sel.onchange = update;
    main.querySelectorAll('[data-tag]').forEach(b => {
      b.onclick = () => {
        const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
        ta.value = ta.value.slice(0, s) + b.dataset.tag + ta.value.slice(e);
        ta.focus();
        ta.selectionStart = ta.selectionEnd = s + b.dataset.tag.length;
        ta.oninput();
      };
    });
    $('#resetTpl').onclick = async () => {
      if (await confirmBox('Återställ text?', 'Din egen text ersätts med standardtexten.', 'Återställ')) {
        ta.value = DEFAULT_TEMPLATE;
        ta.oninput();
      }
    };
    update();
  }

  // Steg 6
  function renderSend(g) {
    if (!g.assignment) {
      const noPhone = g.people.filter(p => !p.me && !cleanPhone(p.phone));
      main.innerHTML = `
        <h2>Dags att lotta!</h2>
        <p class="lead">När du trycker på <b>Lotta</b> får alla en hemlig person. Du ser inte själv vem som fått vem.</p>
        <div class="card">
          <ul class="list">
            <li><div class="who"><div class="sub">Deltagare</div><div class="name">${g.people.length} personer</div></div></li>
            <li><div class="who"><div class="sub">Undantag</div><div class="name">${g.exclusions.length || 'Inga'}${g.noMutual ? ' · ingen får varandra' : ''}</div></div></li>
            <li><div class="who"><div class="sub">Maxpris</div><div class="name">${esc(priceText(g) || 'Inget angivet')}</div></div></li>
            <li><div class="who"><div class="sub">Rim på paketet</div><div class="name">${g.rhyme ? 'Ja' : 'Nej'}</div></div></li>
          </ul>
          ${noPhone.length ? `<div class="notice">⚠️ ${noPhone.map(p => esc(p.name)).join(', ')} saknar telefonnummer. Du kan lägga till det i steg 2 eller dela länken på annat sätt.</div>` : ''}
        </div>
        <button class="btn primary block" id="drawBtn" style="font-size:20px;min-height:58px">🎲 Lotta</button>`;
      $('#drawBtn').onclick = () => {
        const a = SecretSanta.draw(ids(g), forbiddenSet(g), g.noMutual);
        if (!a) {
          alertBox('Det gick inte att lotta', 'Undantagen går inte ihop. Gå tillbaka och ta bort något undantag.');
          return;
        }
        g.assignment = a;
        g.sent = {};
        save();
        render();
        toast('Klart! Nu kan du skicka sms:en.');
      };
      return;
    }

    const sentCount = g.people.filter(p => g.sent[p.id]).length;
    const total = g.people.length;
    const nextUnsent = g.people.find(p => !p.me && !g.sent[p.id] && cleanPhone(p.phone));

    main.innerHTML = `
      <h2>Skicka</h2>
      <p class="lead">Tryck på <b>Skicka</b>. Meddelanden öppnas med en färdig text, och du trycker på skicka där. Kom sedan tillbaka hit för nästa person.</p>
      <div class="card">
        <div class="row"><b class="grow">${sentCount} av ${total} klara</b>${sentCount === total ? '<span class="status-sent">Klart! 🎉</span>' : ''}</div>
        <div class="progress"><div style="width:${total ? (100 * sentCount / total) : 0}%"></div></div>
        ${nextUnsent ? `<a class="btn green block" style="margin-top:10px" data-sms="${nextUnsent.id}" href="${esc(smsHref(g, nextUnsent))}">Skicka till nästa: ${esc(nextUnsent.name)} ›</a>` : ''}
      </div>
      <div class="card">
        <ul class="list">${g.people.map(p => {
          const phone = cleanPhone(p.phone);
          if (p.me) return `<li>
            <div class="avatar">🎅</div>
            <div class="who"><div class="name">${esc(p.name)} <span class="muted">(du)</span></div>
              <div class="sub">${g.sent[p.id] ? '<span class="status-sent">✓ Du har sett din</span>' : 'Se vem du ska köpa till'}</div></div>
            <a class="btn ${g.sent[p.id] ? 'ghost' : 'green'} sm" data-mine="${p.id}" href="${esc(myLink(g, p))}" target="_blank" rel="noopener">Se min</a>
            <button class="mini-btn" data-menu="${p.id}" aria-label="Mer">⋯</button>
          </li>`;
          return `<li>
            <div class="avatar">${esc(initials(p.name))}</div>
            <div class="who"><div class="name">${esc(p.name)}</div>
              <div class="sub">${g.sent[p.id] ? '<span class="status-sent">✓ Skickat</span>' : (phone ? esc(formatPhone(p.phone)) : '⚠️ Inget nummer')}</div></div>
            ${phone
              ? `<a class="btn ${g.sent[p.id] ? 'ghost' : 'primary'} sm" data-sms="${p.id}" href="${esc(smsHref(g, p))}">${g.sent[p.id] ? 'Igen' : 'Skicka'}</a>`
              : `<button class="btn soft sm" data-share="${p.id}">Dela</button>`}
            <button class="mini-btn" data-menu="${p.id}" aria-label="Mer">⋯</button>
          </li>`;
        }).join('')}</ul>
      </div>
      <button class="btn ghost block" id="showAll">👀 Visa vem alla har fått</button>
      <button class="btn danger block" id="redraw" style="margin-top:10px">🎲 Lotta om</button>`;

    main.querySelectorAll('[data-sms]').forEach(a => {
      a.addEventListener('click', () => {
        const id = a.dataset.sms;
        // Länken öppnar Meddelanden; markera som skickad strax efteråt.
        setTimeout(() => { g.sent[id] = true; save(); render(); }, 400);
      });
    });
    main.querySelectorAll('[data-mine]').forEach(a => {
      a.addEventListener('click', () => {
        setTimeout(() => { g.sent[a.dataset.mine] = true; save(); render(); }, 400);
      });
    });
    main.querySelectorAll('[data-share]').forEach(b => {
      b.onclick = () => shareOther(g, personById(g, b.dataset.share));
    });
    main.querySelectorAll('[data-menu]').forEach(b => {
      b.onclick = () => personMenu(g, personById(g, b.dataset.menu));
    });
    $('#showAll').onclick = () => revealAll(g);
    $('#redraw').onclick = async () => {
      const ok = await confirmBox('Lotta om?',
        'Alla får en ny person.' + (sentCount ? ` <b>${sentCount} sms har redan skickats</b> och deras länkar visar då fel person, så du måste skicka nya sms till alla.` : ''),
        'Lotta om', 'danger');
      if (!ok) return;
      g.assignment = null;
      g.sent = {};
      save();
      render();
    };
  }

  function messageFor(g, p) {
    const receiver = personById(g, g.assignment[p.id]);
    return renderMessage(g, p, makeLink(g, p, receiver));
  }

  function myLink(g, p) {
    return makeLink(g, p, personById(g, g.assignment[p.id]));
  }

  function smsHref(g, p) {
    return 'sms:' + cleanPhone(p.phone) + '?body=' + encodeURIComponent(messageFor(g, p));
  }

  async function shareOther(g, p) {
    const text = messageFor(g, p);
    if (navigator.share) {
      try {
        await navigator.share({ text });
        g.sent[p.id] = true; save(); render();
      } catch (e) { /* avbrutet */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      g.sent[p.id] = true; save(); render();
      toast('Meddelandet kopierades');
    } catch (e) {
      toast('Kunde inte kopiera');
    }
  }

  async function personMenu(g, p) {
    if (p.me) {
      const phone = cleanPhone(p.phone);
      const c = await modal(p.name + ' (du)', '<p class="small muted" style="margin-top:0">Du kan också skicka sms:et till dig själv, så har du länken kvar.</p>', [
        phone ? { label: '💬 Skicka sms till mig', value: 'sms', cls: 'ghost block' } : null,
        { label: '📤 Dela till mig på annat sätt', value: 'share', cls: 'ghost block' },
        { label: 'Stäng', value: null, cls: 'primary block' },
      ].filter(Boolean));
      if (c === 'sms') location.href = smsHref(g, p);
      else if (c === 'share') shareOther(g, p);
      return;
    }
    const choice = await modal(p.name, '', [
      { label: '👀 Visa vem ' + p.name + ' har fått', value: 'reveal', cls: 'ghost block' },
      { label: '📤 Dela på annat sätt', value: 'share', cls: 'ghost block' },
      g.sent[p.id]
        ? { label: 'Markera som ej skickad', value: 'unsent', cls: 'ghost block' }
        : { label: 'Markera som skickad', value: 'sent', cls: 'ghost block' },
      { label: 'Stäng', value: null, cls: 'primary block' },
    ]);
    if (choice === 'reveal') revealOne(g, p);
    else if (choice === 'share') shareOther(g, p);
    else if (choice === 'unsent') { delete g.sent[p.id]; save(); render(); }
    else if (choice === 'sent') { g.sent[p.id] = true; save(); render(); }
  }

  async function revealOne(g, p) {
    const ok = await confirmBox('Visa hemlighet?', `Vill du se vem <b>${esc(p.name)}</b> ska köpa julklapp till?`, 'Visa');
    if (!ok) return;
    const r = personById(g, g.assignment[p.id]);
    await modal(`${p.name} köper till…`, `<div class="reveal-big">🎁 ${esc(r.name)}</div>`,
      [{ label: 'Dölj', value: true, cls: 'primary' }]);
  }

  async function revealAll(g) {
    const ok = await confirmBox('Visa alla?', 'Då ser du vem alla har fått och det är inte hemligt för dig längre. Vill du fortsätta?', 'Visa alla', 'danger');
    if (!ok) return;
    const html = g.people.map(p => {
      const r = personById(g, g.assignment[p.id]);
      return `<div class="reveal-pair"><b>${esc(p.name)}</b> → ${esc(r.name)}</div>`;
    }).join('');
    await modal('Vem köper till vem', html, [{ label: 'Dölj', value: true, cls: 'primary' }]);
  }

  // ---------- Navigering ----------

  async function goNext() {
    const g = current();
    const err = stepError(g, g.step);
    if (err) { toast(err); return; }
    if (g.step === 4 && !g.template.includes('[LÄNK]')) {
      const ok = await confirmBox('Länken saknas', 'Meddelandet innehåller inte <b>[LÄNK]</b>, så ingen får veta vem de ska köpa till. Vill du fortsätta ändå?', 'Fortsätt');
      if (!ok) return;
    }
    g.step = Math.min(g.step + 1, STEPS.length - 1);
    save();
    render();
  }

  function goPrev() {
    const g = current();
    if (g.step === 0) { view = 'home'; render(); return; }
    g.step -= 1;
    save();
    render();
  }

  $('#nextBtn').onclick = goNext;
  $('#prevBtn').onclick = goPrev;
  $('#homeBtn').onclick = () => { view = 'home'; render(); };
  $('#steps').onclick = e => {
    const btn = e.target.closest('[data-step]');
    if (!btn || btn.disabled) return;
    const g = current();
    const i = Number(btn.dataset.step);
    const bad = firstInvalidStepBefore(g, i);
    if (bad !== -1) { g.step = bad; toast(stepError(g, bad)); }
    else g.step = i;
    save();
    render();
  };

  // Tillbaka-knappen i Android stänger modal eller går till föregående steg.
  history.replaceState({ app: true }, '');
  history.pushState({ app: true }, '');
  window.addEventListener('popstate', () => {
    const m = $('#modal');
    if (!m.hidden && closeModal) { closeModal(); }
    else if (view === 'group') goPrev();
    else { history.back(); return; }
    history.pushState({ app: true }, '');
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  groups.forEach(g => g.people.forEach(p => { p.phone = formatPhone(p.phone); }));
  save();

  const vcfInput = document.createElement('input');
  vcfInput.type = 'file';
  vcfInput.id = 'vcfInput';
  vcfInput.accept = '.vcf,text/vcard,text/x-vcard,text/directory';
  vcfInput.multiple = true;
  vcfInput.hidden = true;
  document.body.appendChild(vcfInput);
  vcfInput.onchange = async () => {
    const g = current();
    if (!g) return;
    const texts = await Promise.all(Array.from(vcfInput.files).map(f => f.text()));
    vcfInput.value = '';
    importVCardText(g, texts.join('\n'));
  };

  // Kontakter som delats till appen från Kontakter-appen (se sw.js).
  async function receiveShared() {
    if (!new URLSearchParams(location.search).has('shared')) return;
    history.replaceState({ app: true }, '', location.pathname);
    let text = '';
    try {
      const cache = await caches.open('tomte-share');
      const res = await cache.match('shared-contacts');
      if (res) text = await res.text();
      await cache.delete('shared-contacts');
    } catch (e) { /* ingen cache */ }
    if (!text) { toast('Inget kom med när du delade'); return; }
    let g = groups.find(x => x.id === localStorage.getItem('tomte.last'));
    if (!g) {
      g = newGroup();
      groups.push(g);
      localStorage.setItem('tomte.last', g.id);
    }
    currentId = g.id;
    view = 'group';
    g.step = 1;
    save();
    render();
    importVCardText(g, text);
  }

  render();
  receiveShared();
})();

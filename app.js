(function () {
  'use strict';

  const STORE_KEY = 'tomte.groups.v1';
  const TEMPLATE_KEY = 'tomte.template.v1';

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

  function cleanPhone(phone) { return (phone || '').replace(/[^\d+]/g, ''); }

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
      m.onclick = e => { if (e.target === m) close(null); };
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
      case 0: return g.name.trim() ? null : 'Skriv ett gruppnamn först.';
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
    `;
    $('#newGroup').onclick = () => {
      const g = newGroup();
      groups.push(g);
      currentId = g.id;
      view = 'group';
      save();
      render();
    };
    main.querySelectorAll('[data-open]').forEach(el => {
      el.onclick = e => {
        if (e.target.closest('[data-del]')) return;
        currentId = el.dataset.open;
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
      </div>`;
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
      ${hasContacts ? `<button class="btn soft block" id="pickContacts">📇 Välj från kontakter</button>` : ''}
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
            <div class="who"><div class="name">${esc(p.name)}</div>
              <div class="sub">${p.phone ? esc(p.phone) : '⚠️ Inget telefonnummer'}</div></div>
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
      g.people.push({ id: uid(), name, phone });
      save();
      render();
      setTimeout(() => $('#pName') && $('#pName').focus(), 60);
    };
    $('#addPerson').onclick = add;
    nameIn.onkeydown = e => { if (e.key === 'Enter') phoneIn.focus(); };
    phoneIn.onkeydown = e => { if (e.key === 'Enter') add(); };

    if (hasContacts) $('#pickContacts').onclick = () => pickContacts(g);

    main.querySelectorAll('[data-remove]').forEach(b => {
      b.onclick = async () => {
        const p = personById(g, b.dataset.remove);
        if (!(await guardDraw(g))) return;
        g.people = g.people.filter(x => x.id !== p.id);
        g.exclusions = g.exclusions.filter(e => e.a !== p.id && e.b !== p.id);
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
      <label class="field"><span>Telefonnummer</span><input type="tel" id="ePhone" value="${esc(p.phone)}"></label>`,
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
    p.phone = res.phone;
    save();
    render();
  }

  function pickPhone(tels) {
    const list = (tels || []).filter(Boolean);
    const mobile = list.find(t => /^(\+467|00467|07)/.test(cleanPhone(t)));
    return mobile || list[0] || '';
  }

  async function pickContacts(g) {
    let contacts;
    try {
      contacts = await navigator.contacts.select(['name', 'tel'], { multiple: true });
    } catch (e) {
      toast('Kunde inte öppna kontakterna');
      return;
    }
    if (!contacts || !contacts.length) return;
    if (!(await guardDraw(g))) return;
    let added = 0;
    const skipped = [];
    for (const c of contacts) {
      const name = ((c.name && c.name[0]) || '').trim();
      if (!name) continue;
      if (g.people.some(p => p.name.toLowerCase() === name.toLowerCase())) { skipped.push(name); continue; }
      g.people.push({ id: uid(), name, phone: pickPhone(c.tel) });
      added++;
    }
    save();
    render();
    toast(`${added} ${added === 1 ? 'person' : 'personer'} tillagda` + (skipped.length ? ` · ${skipped.length} fanns redan` : ''));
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
      const noPhone = g.people.filter(p => !cleanPhone(p.phone));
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
    const nextUnsent = g.people.find(p => !g.sent[p.id] && cleanPhone(p.phone));

    main.innerHTML = `
      <h2>Skicka</h2>
      <p class="lead">Tryck på <b>Skicka</b>. Meddelanden öppnas med en färdig text, och du trycker på skicka där. Kom sedan tillbaka hit för nästa person.</p>
      <div class="card">
        <div class="row"><b class="grow">${sentCount} av ${total} skickade</b>${sentCount === total ? '<span class="status-sent">Klart! 🎉</span>' : ''}</div>
        <div class="progress"><div style="width:${total ? (100 * sentCount / total) : 0}%"></div></div>
        ${nextUnsent ? `<a class="btn green block" style="margin-top:10px" data-sms="${nextUnsent.id}" href="${esc(smsHref(g, nextUnsent))}">Skicka till nästa: ${esc(nextUnsent.name)} ›</a>` : ''}
      </div>
      <div class="card">
        <ul class="list">${g.people.map(p => {
          const phone = cleanPhone(p.phone);
          return `<li>
            <div class="avatar">${esc(initials(p.name))}</div>
            <div class="who"><div class="name">${esc(p.name)}</div>
              <div class="sub">${g.sent[p.id] ? '<span class="status-sent">✓ Skickat</span>' : (phone ? esc(p.phone) : '⚠️ Inget nummer')}</div></div>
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

  render();
})();

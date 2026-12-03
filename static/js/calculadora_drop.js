/**
 * views/calculadora_drop.js
 * ---------------------------------------------------------------------------
 * Camada de INTERFACE da Calculadora de Drop: estado da tela e persistência
 * (localStorage), manipulação de DOM, leitura de inputs, renderização de
 * resultados e eventos.
 *
 * Regras, fórmulas e chamadas à API ficam nos módulos abaixo, que devem ser
 * carregados ANTES deste arquivo (nesta ordem):
 *   utilitarios.js        -> window.DofusUtil        (U)  helpers genéricos e paginação
 *   regras_prospeccao.js  -> window.DofusProspeccao  (P)  PP, chance de drop, lutas
 *   api_dofusdb.js        -> window.DofusApi         (A)  API do DofusDB e normalização
 *   regras_financeiras.js -> window.DofusFinanceiro  (F)  finanças e receitas do craft
 * Este arquivo apenas orquestra a tela e apresenta os dados.
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  var U = window.DofusUtil;
  var P = window.DofusProspeccao;
  var A = window.DofusApi;
  var F = window.DofusFinanceiro;
  var STORAGE_KEY = 'simuladorDrop.v1';

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function $(id) { return document.getElementById(id); }
  var num = U.numUtil;
  function fmt(n, d) {
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: d === undefined ? 2 : d });
  }
  function el(tag, props) {
    var e = document.createElement(tag);
    if (props) for (var k in props) e[k] = props[k];
    return e;
  }

  /* ---------- Estado e persistência ---------- */
  function defaults() {
    return {
      chars: [{ id: uid(), active: true, name: 'Personagem 1', pp: '100' }],
      mods: { shield: false, anomaliaAtiva: false, anomaliaManual: '60', desafio: '60', anomalia: '60', extras: '0', elixir: 'sem' },
      tab: 'simple',
      simple: { nome: '', taxa: '10', valor: '0', qtd: '1', ignorar: false },
      creature: { nome: '', items: [{ id: uid(), nome: '', taxa: '10', valor: '0' }] },
      adv: { query: '', page: 1, limit: 20, sort: 'nome', dir: 'asc', monster: null, grade: 5, prices: {}, names: {}, imgs: {} },
      res: { items: [], sel: {} },
      craft: { items: [], sel: {} }
    };
  }

  function load() {
    var d = defaults();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return d;
      var s = JSON.parse(raw);
      if (Array.isArray(s.chars) && s.chars.length) d.chars = s.chars;
      if (s.mods) Object.assign(d.mods, s.mods);
      if (s.tab) d.tab = s.tab;
      if (s.simple) Object.assign(d.simple, s.simple);
      if (s.creature) {
        if (typeof s.creature.nome === 'string') d.creature.nome = s.creature.nome;
        if (Array.isArray(s.creature.items) && s.creature.items.length) d.creature.items = s.creature.items;
      }
      if (s.adv) Object.assign(d.adv, s.adv);
      if (!d.adv.prices) d.adv.prices = {};
      if (!d.adv.names) d.adv.names = {};
      if (!d.adv.imgs) d.adv.imgs = {};
      if (s.res && Array.isArray(s.res.items)) d.res.items = s.res.items;
      if (s.craft && Array.isArray(s.craft.items)) d.craft.items = s.craft.items;
      if (s.res && s.res.sel && typeof s.res.sel === 'object') d.res.sel = s.res.sel;
      if (s.craft && s.craft.sel && typeof s.craft.sel === 'object') d.craft.sel = s.craft.sel;
    } catch (e) { /* localStorage indisponível ou JSON inválido: usa padrões */ }
    return d;
  }

  var state = load();

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignora */ }
  }

  /* ---------- Ponte entre o estado da tela e as regras ---------- */
  // Contexto de taxa (Anomalia ativa + Elixir ucrônico) lido do estado da tela.
  function ctxTaxa() {
    return { anomaliaAtiva: !!state.mods.anomaliaAtiva, elixir: state.mods.elixir };
  }

  function multFinal(pp) { return P.multFinalDrop(pp, state.mods); }

  function taxaEfetiva(nome, taxa) { return P.taxaEfetivaDrop(nome, taxa, ctxTaxa()); }

  function grupoAtivo() { return P.grupoAtivoDrop(state.chars, state.mods); }

  var stats = P.statsDrop;
  var langName = A.langNameDofusdb;

  function expectedSoma(drop, monster, grupo) {
    return P.expectedSomaDrop(drop, monster, grupo, ctxTaxa(), state.adv.names);
  }

  function fightsFor(wantedMap, monster, grupo) {
    return P.fightsForDrop(wantedMap, monster, grupo, ctxTaxa(), state.adv.names);
  }

  function itemImgUrl(it) { return A.itemImgUrlDofusdb(it, state.adv.imgs); }

  /* ---------- Seção 1: personagens ---------- */
  function renderChars() {
    var tb = $('charList');
    tb.innerHTML = '';
    state.chars.forEach(function (c) {
      var tr = el('tr');

      var td1 = el('td'); var cb = el('input', { type: 'checkbox', checked: !!c.active });
      cb.setAttribute('aria-label', 'Em uso');
      cb.addEventListener('change', function () { c.active = cb.checked; save(); recalc(); });
      td1.appendChild(cb);

      var td2 = el('td'); var nm = el('input', { type: 'text', value: c.name });
      nm.setAttribute('aria-label', 'Nome');
      nm.addEventListener('input', function () { c.name = nm.value; save(); recalc(); });
      td2.appendChild(nm);

      var td3 = el('td'); var pp = el('input', { type: 'number', min: '0', step: 'any', value: c.pp });
      pp.setAttribute('aria-label', 'PP');
      pp.addEventListener('input', function () { c.pp = pp.value; save(); recalc(); });
      td3.appendChild(pp);

      var td4 = el('td'); td4.className = 'mult'; td4.dataset.id = c.id;

      var td5 = el('td'); var rm = el('button', { type: 'button', textContent: 'Remover' });
      rm.addEventListener('click', function () {
        state.chars = state.chars.filter(function (x) { return x.id !== c.id; });
        save(); renderChars(); recalc();
      });
      td5.appendChild(rm);

      [td1, td2, td3, td4, td5].forEach(function (td) { tr.appendChild(td); });
      tb.appendChild(tr);
    });
  }

  function updateMultCells() {
    state.chars.forEach(function (c) {
      var cell = document.querySelector('#charList td.mult[data-id="' + c.id + '"]');
      if (cell) cell.textContent = fmt(multFinal(Math.max(0, num(c.pp))), 4) + 'x';
    });
  }

  $('btnAddChar').addEventListener('click', function () {
    state.chars.push({ id: uid(), active: true, name: 'Personagem ' + (state.chars.length + 1), pp: '100' });
    save(); renderChars(); recalc();
  });

  /* ---------- Seção 2: modificadores ---------- */
  function initMods() {
    var m = state.mods;
    $('modShield').checked = !!m.shield;
    $('modDesafio').value = m.desafio;
    $('modAnomalia').value = m.anomalia;
    $('modExtras').value = m.extras;

    $('modAnomaliaAtiva').checked = !!m.anomaliaAtiva;
    $('modElixir').value = m.elixir || 'sem';
    $('modAnomalia').disabled = !!m.anomaliaAtiva;
    $('elixirBox').classList.toggle('oculta', !m.anomaliaAtiva);
    if (m.anomaliaAtiva) { m.anomalia = String(P.ANOMALIA_MAX_DROP); $('modAnomalia').value = String(P.ANOMALIA_MAX_DROP); }

    $('modAnomaliaAtiva').addEventListener('change', function () {
      m.anomaliaAtiva = this.checked;
      if (this.checked) {
        m.anomaliaManual = m.anomalia;      // guarda o valor manual para restaurar depois
        m.anomalia = String(P.ANOMALIA_MAX_DROP);
      } else {
        m.anomalia = m.anomaliaManual;
      }
      $('modAnomalia').value = m.anomalia;
      $('modAnomalia').disabled = this.checked;
      $('elixirBox').classList.toggle('oculta', !this.checked);
      save(); recalc();
    });
    $('modElixir').addEventListener('change', function () { m.elixir = this.value; save(); recalc(); });
    $('modShield').addEventListener('change', function () { m.shield = this.checked; save(); recalc(); });
    $('modDesafio').addEventListener('input', function () { m.desafio = this.value; save(); recalc(); });
    $('modAnomalia').addEventListener('input', function () { m.anomalia = this.value; m.anomaliaManual = this.value; save(); recalc(); });
    $('modAnomalia').addEventListener('change', function () {
      var v = P.clampAnomaliaDrop(this.value);
      this.value = v; m.anomalia = String(v); m.anomaliaManual = String(v); save(); recalc();
    });
    $('modExtras').addEventListener('input', function () { m.extras = this.value; save(); recalc(); });
  }

  /* ---------- Abas ---------- */
  var TABS = ['simple', 'creature', 'adv', 'res', 'craft'];
  function showTab(name) {
    if (TABS.indexOf(name) < 0) name = 'simple';
    state.tab = name;
    TABS.forEach(function (t) {
      $('tab-' + t).hidden = (t !== name);
      $('tabBtn-' + t).disabled = (t === name);
    });
    save();
    if (name === 'adv' && (state.adv.query || '').trim() && !advLoaded) loadList();
  }
  TABS.forEach(function (t) {
    $('tabBtn-' + t).addEventListener('click', function () { showTab(t); });
  });

  /* ---------- Aba 1 ---------- */
  function initSimple() {
    var s = state.simple;
    $('sIgnorar').checked = !!s.ignorar;
    $('sIgnorar').addEventListener('change', function () { s.ignorar = this.checked; save(); updateSimple(); });
    $('sNome').value = s.nome; $('sTaxa').value = s.taxa; $('sValor').value = s.valor; $('sQtd').value = s.qtd;
    [['sNome', 'nome'], ['sTaxa', 'taxa'], ['sValor', 'valor'], ['sQtd', 'qtd']].forEach(function (p) {
      $(p[0]).addEventListener('input', function () { s[p[1]] = this.value; save(); updateSimple(); });
    });
  }

  function updateSimple() {
    var s = state.simple, g = grupoAtivo();
    var ef = taxaEfetiva(s.nome, Math.max(0, num(s.taxa)));
    var taxa = ef.taxa, valor = Math.max(0, num(s.valor)), qtd = Math.max(0, num(s.qtd));
    var st = stats(taxa, valor, g, !!s.ignorar);
    var tb = $('sRows'); tb.innerHTML = '';
    g.forEach(function (c, i) {
      var tr = el('tr');
      var pi = st.ps[i];
      var lutas = qtd <= 0 ? '0' : (pi <= 0 ? '-' : fmt(qtd / pi, 2));
      [c.name || '(sem nome)', fmt(pi * 100, 2), fmt(valor * pi, 2), lutas].forEach(function (t) {
        tr.appendChild(el('td', { textContent: t }));
      });
      tb.appendChild(tr);
    });
    $('sAjuste').hidden = !ef.ajustada;
    $('sTotal').textContent = fmt(st.valorMedio, 2);
    $('sGrupo').textContent = g.length ? fmt(st.chanceGrupo, 2) : '0';
    $('sLutas').textContent = st.soma > 0 ? fmt(qtd / st.soma, 2) : '—';
  }

  /* ---------- Aba 2 ---------- */
  function renderCreatureItems() {
    var tb = $('cItems'); tb.innerHTML = '';
    state.creature.items.forEach(function (it) {
      var tr = el('tr');
      var fields = [['nome', 'text'], ['taxa', 'number'], ['valor', 'number']];
      fields.forEach(function (f) {
        var td = el('td');
        var inp = el('input', { type: f[1], value: it[f[0]] });
        if (f[1] === 'number') { inp.min = '0'; inp.step = 'any'; }
        inp.addEventListener('input', function () { it[f[0]] = inp.value; save(); updateCreature(); });
        td.appendChild(inp); tr.appendChild(td);
      });
      var td = el('td');
      var rm = el('button', { type: 'button', textContent: 'Remover Item' });
      rm.addEventListener('click', function () {
        if (state.creature.items.length <= 1) return; // mínimo 1 item
        state.creature.items = state.creature.items.filter(function (x) { return x.id !== it.id; });
        save(); renderCreatureItems(); updateCreature();
      });
      td.appendChild(rm); tr.appendChild(td);
      tb.appendChild(tr);
    });
  }

  function initCreature() {
    $('cNome').value = state.creature.nome;
    $('cNome').addEventListener('input', function () { state.creature.nome = this.value; save(); });
    $('btnAddItem').addEventListener('click', function () {
      state.creature.items.push({ id: uid(), nome: '', taxa: '10', valor: '0' });
      save(); renderCreatureItems(); updateCreature();
    });
    renderCreatureItems();
  }

  function updateCreature() {
    var g = grupoAtivo(), total = 0;
    var tb = $('cRows'); tb.innerHTML = '';
    state.creature.items.forEach(function (it) {
      var ef = taxaEfetiva(it.nome, Math.max(0, num(it.taxa)));
      var st = stats(ef.taxa, Math.max(0, num(it.valor)), g);
      total += st.valorMedio;
      var tr = el('tr');
      [(it.nome || '(sem nome)') + (ef.ajustada ? ' [Taxa ajustada por Anomalia ativa / Elixir ucrônico]' : ''), g.length ? fmt(st.chanceGrupo, 2) : '0', fmt(st.valorMedio, 2)].forEach(function (t) {
        tr.appendChild(el('td', { textContent: t }));
      });
      tb.appendChild(tr);
    });
    $('cTotal').textContent = fmt(total, 2);
  }

  /* ---------- Aba 3: DofusDB ---------- */
  var advLoaded = false, listSeq = 0, debounceTimer = null, listData = [], listTotal = 0;

  function clearError() { var box = $('aErro'); box.hidden = true; box.innerHTML = ''; }

  function showError(err, retry) {
    var box = $('aErro');
    box.innerHTML = '';
    box.hidden = false;
    box.appendChild(el('p', { textContent: 'Erro ao consultar a API do DofusDB.' }));
    var ul = el('ul');
    ul.appendChild(el('li', { textContent: 'Status HTTP: ' + (err.status ? err.status : 'sem resposta (0)') }));
    ul.appendChild(el('li', { textContent: 'URL: ' + (err.url || '(desconhecida)') }));
    ul.appendChild(el('li', { textContent: 'Motivo: ' + (err.message || String(err)) }));
    box.appendChild(ul);
    var b = el('button', { type: 'button', textContent: 'Tentar novamente' });
    b.addEventListener('click', function () { clearError(); retry(); });
    box.appendChild(b);
  }

  function setStatus(t) { $('aStatus').textContent = t; }

  function loadList() {
    if (!(state.adv.query || '').trim()) {
      advLoaded = false;
      listData = [];
      listTotal = 0;
      $('aLista').innerHTML = '';
      $('aNota').textContent = '';
      $('aPager').hidden = true;
      setStatus('Busque um monstro pelo nome em português para exibir resultados.');
      clearError();
      return;
    }
    advLoaded = true;
    var seq = ++listSeq;
    clearError();
    $('aPager').hidden = false;
    setStatus('Carregando monstros...');
    A.fetchMonsterPageDofusdb(state.adv).then(function (page) {
      var res = page.res;
      if (seq !== listSeq) return;
      if (!res || !Array.isArray(res.data)) throw A.apiErrorDofusdb(A.API_BASE_DOFUSDB + '/monsters', 200, 'Formato de resposta inesperado (sem "data")');
      listData = res.data;
      if (!page.serverSorted) {
        listData = A.sortLocalDofusdb(listData, state.adv.sort, state.adv.dir);
        $('aNota').textContent = 'A API recusou a ordenação por ' + (state.adv.sort === 'nivel' ? 'nível' : 'nome') +
          '; a ordem vale apenas dentro desta página.';
      } else {
        $('aNota').textContent = '';
      }
      listTotal = Number(res.total) || res.data.length;
      var pages = U.pageCountUtil(listTotal, state.adv.limit);
      if (state.adv.page > pages && listTotal > 0) { state.adv.page = pages; save(); return loadList(); }
      setStatus(listData.length ? '' : 'Nenhum monstro encontrado.');
      renderList();
    }).catch(function (err) {
      if (seq !== listSeq) return;
      setStatus('');
      showError(err, loadList);
    });
  }

  function renderList() {
    var ul = $('aLista'); ul.innerHTML = '';
    var selId = state.adv.monster ? state.adv.monster.id : null;
    listData.forEach(function (m) {
      var li = el('li');
      var btn = el('button', { type: 'button' });
      var selected = (m.id === selId);
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');

      var img = el('img', { src: A.imageUrlDofusdb(m), alt: '', width: 48, height: 48, loading: 'lazy' });
      img.addEventListener('error', function () { img.replaceWith(el('span', { textContent: '[sem imagem] ' })); });
      btn.appendChild(img);

      var nome = langName(m.name, 'Monstro #' + m.id);
      var title = el('strong', { textContent: nome });
      if (selected) {
        var mk = el('mark'); mk.appendChild(title); btn.appendChild(mk);
        btn.appendChild(el('span', { textContent: ' [Selecionado]' }));
      } else {
        btn.appendChild(title);
      }
      btn.appendChild(el('span', { textContent: ' — Nível: ' + A.levelTextDofusdb(m) }));
      btn.addEventListener('click', function () { selectMonster(m); });
      li.appendChild(btn); ul.appendChild(li);
    });

    var pages = U.pageCountUtil(listTotal, state.adv.limit);
    $('aPagina').textContent = 'Página ' + state.adv.page + ' de ' + pages + ' (' + listTotal + ' monstros)';
    $('aAnt').disabled = state.adv.page <= 1;
    $('aProx').disabled = state.adv.page >= pages;
  }

  // Busca nomes/imagens dos itens ainda desconhecidos e os guarda no estado da tela.
  function fetchItemNames(ids) {
    var missing = ids.filter(function (id) { return !state.adv.names[id]; });
    if (!missing.length) return Promise.resolve();
    return A.fetchByIdsDofusdb('/items', missing).then(function (list) {
      list.forEach(function (it) {
        rememberItem(it);
      });
    }).then(save);
  }

  function selectMonster(m) {
    clearError();
    var ready = Array.isArray(m.drops) ? Promise.resolve(m) : A.fetchMonsterDofusdb(m.id);
    setStatus('Carregando drops...');
    ready.then(function (full) {
      var raw = full.drops || [];
      var drops = A.normalizeDropsDofusdb(raw);
      state.adv.monster = { id: full.id, name: langName(full.name, 'Monstro #' + full.id), drops: drops };
      state.adv.grade = A.pickDefaultGradeDofusdb(raw);
      save();
      renderList();
      return fetchItemNames(drops.map(function (d) { return d.objectId; })).then(function () {
        setStatus(drops.length ? '' : 'Esta criatura não possui drops cadastrados.');
        buildAdv();
      }, function (err) {
        setStatus('');
        showError(err, function () { selectMonster(m); });
        buildAdv();
      });
    }).catch(function (err) {
      setStatus('');
      showError(err, function () { selectMonster(m); });
    });
  }

  function buildAdv() {
    var m = state.adv.monster;
    $('aMonster').hidden = !m;
    if (!m) return;
    $('aNome').textContent = m.name;

    var sel = $('aGrau'); sel.innerHTML = '';
    for (var g = 1; g <= 5; g++) {
      var has = m.drops.some(function (d) { return d.pct[g - 1] !== null; });
      var o = el('option', { value: String(g), textContent: 'Grau ' + g + (has ? '' : ' (sem dados)') });
      if (!has) o.disabled = true;
      sel.appendChild(o);
    }
    sel.value = String(state.adv.grade);

    var tb = $('aRows'); tb.innerHTML = '';
    m.drops.forEach(function (d) {
      var tr = el('tr'); tr.dataset.id = d.objectId;
      var tdNome = el('td', { textContent: state.adv.names[d.objectId] || ('Item #' + d.objectId) });
      var ajuste = el('small', { textContent: ' [Taxa ajustada por Anomalia ativa / Elixir ucrônico]' });
      ajuste.className = 'ajuste'; ajuste.hidden = true;
      tdNome.appendChild(ajuste);
      if (d.fixo) {
        var tag = el('small', { textContent: ' [Drop fixo / sem modificadores]' });
        tag.title = 'PP, Ankama Shield, Desafio, Anomalia e Extras não alteram a chance deste item.';
        tdNome.appendChild(tag);
      }
      tr.appendChild(tdNome);
      var tdTaxa = el('td'); tdTaxa.className = 'taxa'; tr.appendChild(tdTaxa);
      var tdV = el('td');
      var inp = el('input', { type: 'number', min: '0', step: 'any' });
      inp.setAttribute('aria-label', 'Valor unitário');
      bindPriceInput(inp, d.objectId);
      tdV.appendChild(inp); tr.appendChild(tdV);
      var tdC = el('td'); tdC.className = 'chance'; tr.appendChild(tdC);
      var tdM = el('td'); tdM.className = 'vm'; tr.appendChild(tdM);
      tb.appendChild(tr);
    });
    updateAdv();
  }

  function updateAdv() {
    var m = state.adv.monster;
    if (!m) return;
    var g = grupoAtivo(), total = 0, grade = state.adv.grade;
    m.drops.forEach(function (d) {
      var tr = document.querySelector('#aRows tr[data-id="' + d.objectId + '"]');
      if (!tr) return;
      var valor = Math.max(0, num(state.adv.prices[d.objectId]));
      var r = P.statsDropPorGrau(d, grade, valor, g, ctxTaxa(), state.adv.names[d.objectId]);
      var taxa = r.taxa, st = r.st;
      tr.querySelector('.ajuste').hidden = !r.ajustada;
      total += st.valorMedio;
      tr.querySelector('.taxa').textContent = taxa === null ? '—' : fmt(taxa, 4);
      tr.querySelector('.chance').textContent = g.length ? fmt(st.chanceGrupo, 2) : '0';
      tr.querySelector('.vm').textContent = fmt(st.valorMedio, 2);
    });
    $('aTotal').textContent = fmt(total, 2);
  }

  function initAdv() {
    var a = state.adv;
    if ([20, 40, 60, 80, 100].indexOf(Number(a.limit)) < 0) a.limit = 20;
    a.limit = Number(a.limit);
    if (!(a.page >= 1)) a.page = 1;
    $('aBusca').value = a.query || '';
    $('aLimit').value = String(a.limit);

    $('aBusca').addEventListener('input', function () {
      a.query = this.value; a.page = 1; save();
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(loadList, 400);
    });
    $('aLimpar').addEventListener('click', function () {
      $('aBusca').value = ''; a.query = ''; a.page = 1; save();
      clearTimeout(debounceTimer); loadList();
    });
    $('aOrdem').value = a.sort === 'nivel' ? 'nivel' : 'nome';
    $('aDir').value = a.dir === 'desc' ? 'desc' : 'asc';
    function onSort() {
      a.sort = $('aOrdem').value; a.dir = $('aDir').value; a.page = 1;
      A.resetSortMemoDofusdb(); save(); loadList();
    }
    $('aOrdem').addEventListener('change', onSort);
    $('aDir').addEventListener('change', onSort);
    $('aLimit').addEventListener('change', function () {
      a.limit = parseInt(this.value, 10); a.page = 1; save(); loadList();
    });
    $('aAnt').addEventListener('click', function () {
      if (a.page > 1) { a.page--; save(); loadList(); }
    });
    $('aProx').addEventListener('click', function () {
      a.page++; save(); loadList();
    });
    $('aGrau').addEventListener('change', function () {
      a.grade = parseInt(this.value, 10); save(); updateAdv();
    });
    buildAdv();
    if (!(a.query || '').trim()) {
      setStatus('Busque um monstro pelo nome em português para exibir resultados.');
    }
  }

  /* ---------- Itens, preços e planejamento ---------- */
  // Guarda nome e imagem do item no estado da tela (persistido).
  function rememberItem(it) {
    if (!it || it.id === undefined) return;
    state.adv.names[it.id] = langName(it.name, 'Item #' + it.id);
    var img = itemImgUrl(it);
    if (img) state.adv.imgs[it.id] = img;
  }

  function priceOf(id) {
    var v = state.adv.prices[id];
    return v === undefined ? '0' : String(v);
  }

  function setPrice(id, value, origin) {
    state.adv.prices[id] = value;
    save();
    var nodes = document.querySelectorAll('input[data-price-id="' + id + '"]');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i] !== origin) nodes[i].value = value;
    }
    updateAdv();
    updatePlanNumbers('r');
    updatePlanNumbers('k');
    updateCraftFinance();
  }

  function bindPriceInput(inp, id) {
    inp.setAttribute('data-price-id', String(id));
    inp.value = priceOf(id);
    inp.addEventListener('input', function () { setPrice(id, inp.value, inp); });
  }

  function renderSug(ul, items, onPick) {
    ul.innerHTML = '';
    if (!items.length) { ul.hidden = true; return; }
    items.forEach(function (it) {
      var li = el('li');
      var btn = el('button', { type: 'button' });
      var img = itemImgUrl(it);
      if (img) {
        var im = el('img', { src: img, alt: '', width: 32, height: 32, loading: 'lazy' });
        btn.appendChild(im);
      }
      btn.appendChild(el('span', { textContent: langName(it.name, 'Item #' + it.id) }));
      btn.addEventListener('click', function () { onPick(it); ul.hidden = true; ul.innerHTML = ''; });
      li.appendChild(btn);
      ul.appendChild(li);
    });
    ul.hidden = false;
  }

  // Item compacto para as listas de planejamento; também guarda nome/imagem no estado.
  function compactItem(it) {
    rememberItem(it);
    return A.compactItemDofusdb(it, state.adv.imgs);
  }

  function renderPlanList(kind) {
    var box = $(kind === 'res' ? 'rLista' : 'kLista');
    var items = kind === 'res' ? state.res.items : state.craft.items;
    box.innerHTML = '';
    items.forEach(function (it) {
      var li = el('li');
      if (it.img) {
        var im = el('img', { src: it.img, alt: '', width: 40, height: 40, loading: 'lazy' });
        im.addEventListener('error', function () { im.remove(); });
        li.appendChild(im);
      }
      li.appendChild(el('strong', { textContent: it.name || ('Item #' + it.id) }));
      var qLab = el('label', { textContent: 'Quantidade' });
      var qIn = el('input', { type: 'number', min: '0', step: 'any', value: it.qty });
      qIn.setAttribute('aria-label', 'Quantidade');
      qIn.addEventListener('input', function () { it.qty = qIn.value; save(); });
      qLab.appendChild(qIn);
      li.appendChild(qLab);
      var pLab = el('label', { textContent: 'Preço' });
      var pIn = el('input', { type: 'number', min: '0', step: 'any' });
      pIn.setAttribute('aria-label', 'Preço unitário');
      bindPriceInput(pIn, it.id);
      pLab.appendChild(pIn);
      li.appendChild(pLab);
      var rm = el('button', { type: 'button', textContent: 'Remover' });
      rm.addEventListener('click', function () {
        if (kind === 'res') state.res.items = state.res.items.filter(function (x) { return x.id !== it.id; });
        else state.craft.items = state.craft.items.filter(function (x) { return x.id !== it.id; });
        save();
        renderPlanList(kind);
      });
      li.appendChild(rm);
      box.appendChild(li);
    });
  }

  function addPlanItem(kind, it) {
    var list = kind === 'res' ? state.res.items : state.craft.items;
    if (list.some(function (x) { return x.id === it.id; })) return;
    list.push(compactItem(it));
    save();
    renderPlanList(kind);
  }

  function wireItemSearch(kind) {
    var busca = $(kind === 'res' ? 'rBusca' : 'kBusca');
    var sug = $(kind === 'res' ? 'rSug' : 'kSug');
    var add = $(kind === 'res' ? 'rAdd' : 'kAdd');
    var timer = null;
    var picked = null;
    var extra = kind === 'craft' ? [['hasRecipe', 'true']] : null;

    function runSearch(thenAdd) {
      var term = (busca.value || '').trim();
      if (!term) { sug.hidden = true; sug.innerHTML = ''; return Promise.resolve(); }
      return A.searchItemsDofusdb(term, extra).then(function (data) {
        data.forEach(rememberItem);
        if (thenAdd) {
          var it = picked && data.some(function (d) { return d.id === picked.id; }) ? picked : A.pickItemDofusdb(data, term);
          picked = null;
          if (it) addPlanItem(kind, it);
          sug.hidden = true;
        } else {
          renderSug(sug, data, function (it) { picked = it; busca.value = langName(it.name, ''); });
        }
        save();
      });
    }

    busca.addEventListener('input', function () {
      picked = null;
      clearTimeout(timer);
      timer = setTimeout(function () { runSearch(false); }, 400);
    });
    add.addEventListener('click', function () { runSearch(true); });
    busca.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); runSearch(true); }
    });
    document.addEventListener('click', function (ev) {
      if (!sug.contains(ev.target) && ev.target !== busca) sug.hidden = true;
    });
  }

  var planData = { r: null, k: null };

  function bossIcon() {
    var wrap = el('span');
    wrap.className = 'boss-icon';
    wrap.setAttribute('title', 'Chefe');
    wrap.setAttribute('aria-label', 'Chefe');
    wrap.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M5 20h14v-2H5v2zm0-4h14l-1.2-9-3.8 3-4-6-4 6-3.8-3L5 16z"/></svg>';
    return wrap;
  }

  function selMap(kind) { return kind === 'r' ? state.res.sel : state.craft.sel; }
  function isSel(kind, id) { return !!selMap(kind)[id]; }

  function renderMonsterAccordions(host, monsters, wantedMap, kind) {
    var grupo = grupoAtivo();
    monsters.forEach(function (m) {
      var n = fightsFor(wantedMap, m, grupo);
      var det = el('details');
      det.className = 'plan-monster' + (isSel(kind, m.id) ? '' : ' desmarcado');
      det.dataset.monsterId = m.id;
      var sum = el('summary');
      var cb = el('input', { type: 'checkbox', checked: isSel(kind, m.id) });
      cb.className = 'mob-sel';
      cb.setAttribute('aria-label', 'Usar este monstro no resultado');
      cb.addEventListener('change', function () {
        if (cb.checked) selMap(kind)[m.id] = true; else delete selMap(kind)[m.id];
        save();
        updatePlanNumbers(kind);
      });
      sum.appendChild(cb);
      if (m.img) {
        var im = el('img', { src: m.img, alt: '', width: 48, height: 48, loading: 'lazy' });
        im.className = 'mob-icon';
        im.addEventListener('error', function () { im.remove(); });
        sum.appendChild(im);
      }
      var meta = el('span');
      meta.className = 'mob-meta';
      var nm = el('strong');
      nm.className = 'mob-name';
      nm.textContent = m.name;
      meta.appendChild(nm);
      if (m.isBoss) meta.appendChild(bossIcon());
      meta.appendChild(el('br'));
      meta.appendChild(document.createTextNode('Nível ' + m.level));
      meta.appendChild(el('br'));
      var loc = el('small');
      loc.className = 'mob-loc';
      loc.textContent = m.location;
      meta.appendChild(loc);
      sum.appendChild(meta);
      var nEl = el('strong');
      nEl.className = 'mob-n';
      nEl.textContent = n > 0 ? 'x' + fmt(n, 0) : '—';
      sum.appendChild(nEl);
      det.appendChild(sum);

      var table = el('table');
      var thead = el('thead');
      var hr = el('tr');
      ['Item', 'Chance média do grupo (%)', 'Valor unitário (Kamas)'].forEach(function (h) {
        hr.appendChild(el('th', { textContent: h }));
      });
      thead.appendChild(hr);
      table.appendChild(thead);
      var tb = el('tbody');
      m.drops.forEach(function (d) {
        var tr = el('tr');
        tr.dataset.id = d.objectId;
        var tdN = el('td');
        var imgSrc = state.adv.imgs[d.objectId];
        if (imgSrc) {
          var ii = el('img', { src: imgSrc, alt: '', width: 28, height: 28, loading: 'lazy' });
          ii.className = 'item-mini';
          tdN.appendChild(ii);
        }
        tdN.appendChild(el('span', { textContent: state.adv.names[d.objectId] || ('Item #' + d.objectId) }));
        if (d.fixo) tdN.appendChild(el('small', { textContent: ' [Drop fixo / sem modificadores]' }));
        tr.appendChild(tdN);
        var tdC = el('td'); tdC.className = 'chance'; tr.appendChild(tdC);
        var tdV = el('td');
        var inp = el('input', { type: 'number', min: '0', step: 'any' });
        inp.setAttribute('aria-label', 'Valor unitário');
        bindPriceInput(inp, d.objectId);
        tdV.appendChild(inp);
        tr.appendChild(tdV);
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      det.appendChild(table);
      host.appendChild(det);
    });
  }

  // Recalcula via regras e apenas apresenta: lutas, chances por drop, seleção e totais.
  function updatePlanNumbers(kind) {
    var data = planData[kind];
    if (!data) return;
    var host = $(kind === 'r' ? 'rResult' : 'kResult');
    var grupo = grupoAtivo();
    var resumo = P.planSummaryDrop(data, grupo, ctxTaxa(), state.adv.names, state.adv.prices, selMap(kind));
    resumo.monsters.forEach(function (ms) {
      var det = host.querySelector('details[data-monster-id="' + ms.id + '"]');
      if (!det) return;
      det.classList.toggle('desmarcado', !ms.selected);
      var nEl = det.querySelector('.mob-n');
      if (nEl) nEl.textContent = ms.fights > 0 ? 'x' + fmt(ms.fights, 0) : '—';
      ms.drops.forEach(function (d) {
        var tr = det.querySelector('tr[data-id="' + d.objectId + '"]');
        if (tr) {
          var cell = tr.querySelector('.chance');
          if (cell) cell.textContent = grupo.length ? fmt(d.chance, 2) : '0';
        }
      });
    });
    data.valorMedio = resumo.valorMedio;
    data.lucroExtra = resumo.lucroExtra;
    var vmEl = host.querySelector('.valor-medio');
    if (vmEl) vmEl.textContent = fmt(resumo.valorMedio, 2);
    if (kind === 'k') updateCraftFinance();
  }

  function showPlanError(kind, err, retry) {
    var box = $(kind === 'r' ? 'rErro' : 'kErro');
    box.innerHTML = '';
    box.hidden = false;
    box.appendChild(el('p', { textContent: 'Erro ao consultar a API do DofusDB.' }));
    var ul = el('ul');
    ul.appendChild(el('li', { textContent: 'Status HTTP: ' + (err.status ? err.status : 'sem resposta (0)') }));
    ul.appendChild(el('li', { textContent: 'URL: ' + (err.url || '(desconhecida)') }));
    ul.appendChild(el('li', { textContent: 'Motivo: ' + (err.message || String(err)) }));
    box.appendChild(ul);
    var b = el('button', { type: 'button', textContent: 'Tentar novamente' });
    b.addEventListener('click', function () { box.hidden = true; retry(); });
    box.appendChild(b);
  }

  // Carrega os monstros dos itens e guarda nomes/imagens dos drops no estado da tela.
  function loadMonstersForItems(items) {
    return A.loadMonstersForItemsDofusdb(items).then(function (r) {
      return fetchItemNames(r.dropIds).then(function () {
        return r.monsters;
      });
    });
  }

  function calcResources() {
    var status = $('rStatus');
    var err = $('rErro');
    var out = $('rResult');
    err.hidden = true;
    out.innerHTML = '';
    if (!state.res.items.length) {
      status.textContent = 'Adicione ao menos um recurso.';
      planData.r = null;
      return;
    }
    status.textContent = 'Calculando...';
    A.fetchByIdsDofusdb('/items', state.res.items.map(function (it) { return it.id; })).then(function (full) {
      var byId = {};
      full.forEach(function (it) {
        rememberItem(it);
        byId[it.id] = compactItem(it);
      });
      var items = state.res.items.map(function (it) {
        var f = byId[it.id];
        if (!f) return it;
        f.qty = it.qty;
        it.dropMonsterIds = f.dropMonsterIds;
        it.img = f.img || it.img;
        it.name = f.name || it.name;
        return f;
      });
      save();
      renderPlanList('res');
      return loadMonstersForItems(items);
    }).then(function (monsters) {
      monsters.sort(function (a, b) {
        return langName({ pt: a.name }, a.name).localeCompare(langName({ pt: b.name }, b.name), 'pt', { sensitivity: 'base' });
      });
      planData.r = { monsters: monsters, wanted: F.wantedMapFromPlano(state.res.items) };
      if (!monsters.length) {
        status.textContent = 'Nenhum monstro dropa os recursos selecionados.';
        return;
      }
      status.textContent = '';
      var wrap = el('div');
      wrap.className = 'plan-results';
      renderMonsterAccordions(wrap, monsters, planData.r.wanted, 'r');
      var p = el('p');
      p.appendChild(document.createTextNode('Valor médio adquirido: '));
      var sm = el('strong');
      sm.className = 'valor-medio';
      p.appendChild(sm);
      p.appendChild(document.createTextNode(' Kamas'));
      wrap.appendChild(p);
      out.appendChild(wrap);
      updatePlanNumbers('r');
    }).catch(function (e) {
      status.textContent = '';
      showPlanError('r', e, calcResources);
    });
  }

  function calcCraft() {
    var status = $('kStatus');
    var err = $('kErro');
    var out = $('kResult');
    err.hidden = true;
    out.innerHTML = '';
    if (!state.craft.items.length) {
      status.textContent = 'Adicione ao menos um item craftado.';
      planData.k = null;
      return;
    }
    status.textContent = 'Calculando...';
    Promise.all(state.craft.items.map(function (it) {
      return A.fetchRecipeDofusdb(it.id).then(function (rec) {
        return { item: it, rec: rec };
      });
    })).then(function (rows) {
      var need = {};
      var ings = {};
      rows.forEach(function (row) {
        var rec = row.rec || {};
        var ids = rec.ingredientIds || [];
        var details = rec.ingredients || [];
        var qCraft = Math.max(0, num(row.item.qty));
        F.addRecipeNeedsCraft(need, rec, qCraft);
        details.forEach(function (ing) {
          rememberItem(ing);
          ings[ing.id] = compactItem(ing);
          ings[ing.id].qty = String(need[ing.id] || 0);
        });
        ids.forEach(function (id) {
          if (!ings[id]) ings[id] = { id: id, name: state.adv.names[id] || ('Item #' + id), img: state.adv.imgs[id] || '', qty: String(need[id] || 0), dropMonsterIds: [] };
        });
      });
      var missingNames = [];
      Object.keys(need).forEach(function (id) {
        if (!state.adv.names[id]) missingNames.push(Number(id));
      });
      return fetchItemNames(missingNames).then(function () {
        return A.fetchByIdsDofusdb('/items', Object.keys(need).map(Number)).then(function (fullIngs) {
          fullIngs.forEach(function (it) {
            rememberItem(it);
            ings[it.id] = compactItem(it);
            ings[it.id].qty = String(need[it.id] || 0);
          });
          var list = Object.keys(need).map(function (id) { return ings[Number(id)] || ings[id]; }).filter(Boolean);
          var droppable = list.filter(function (it) { return it.dropMonsterIds && it.dropMonsterIds.length; });
          var notDropped = list.filter(function (it) { return !it.dropMonsterIds || !it.dropMonsterIds.length; });
          return loadMonstersForItems(droppable).then(function (monsters) {
            monsters.sort(function (a, b) {
              return a.name.localeCompare(b.name, 'pt', { sensitivity: 'base' });
            });
            var recipeIds = {};
            list.forEach(function (it) { recipeIds[it.id] = true; });
            var wanted = {};
            droppable.forEach(function (it) { wanted[it.id] = it.qty; });
            planData.k = {
              monsters: monsters,
              wanted: wanted,
              recipeIds: recipeIds,
              ingredients: list,
              notDropped: notDropped,
              droppable: droppable
            };
            status.textContent = '';
            var wrap = el('div');
            wrap.className = 'plan-results';
            wrap.appendChild(el('h3', { textContent: 'Ingredientes necessários' }));
            var ulNeed = el('ul');
            ulNeed.className = 'ing-list';
            list.forEach(function (it) {
              var li = el('li');
              if (!it.dropMonsterIds || !it.dropMonsterIds.length) li.className = 'nao-drop';
              if (it.img) {
                var im = el('img', { src: it.img, alt: '', width: 28, height: 28, loading: 'lazy' });
                li.appendChild(im);
              }
              li.appendChild(el('span', { textContent: (it.name || ('Item #' + it.id)) + ': ' + fmt(Math.max(0, num(it.qty)), 2) }));
              ulNeed.appendChild(li);
            });
            wrap.appendChild(ulNeed);

            if (notDropped.length) {
              wrap.appendChild(el('h3', { textContent: 'Ingredientes não dropados de monstros' }));
              var ulNd = el('ul');
              ulNd.className = 'ing-list';
              notDropped.forEach(function (it) {
                var li = el('li');
                li.className = 'nao-drop';
                if (it.img) {
                  var im = el('img', { src: it.img, alt: '', width: 28, height: 28, loading: 'lazy' });
                  li.appendChild(im);
                }
                li.appendChild(el('span', { textContent: it.name || ('Item #' + it.id) }));
                var pLab = el('label', { textContent: 'Preço' });
                var pIn = el('input', { type: 'number', min: '0', step: 'any' });
                pIn.setAttribute('aria-label', 'Valor unitário');
                bindPriceInput(pIn, it.id);
                pLab.appendChild(pIn);
                li.appendChild(pLab);
                ulNd.appendChild(li);
              });
              wrap.appendChild(ulNd);
            }

            if (monsters.length) {
              wrap.appendChild(el('h3', { textContent: 'Monstros' }));
              renderMonsterAccordions(wrap, monsters, wanted, 'k');
            } else {
              wrap.appendChild(el('p', { textContent: 'Nenhum monstro dropa os ingredientes dropáveis selecionados.' }));
            }

            var fin = el('div');
            fin.className = 'craft-fin';
            fin.innerHTML = '<h3>Resumo financeiro do craft</h3>' +
              '<p>Preço de venda dos produtos: <strong class="fin-venda">0</strong> Kamas</p>' +
              '<p>Custo dos itens não dropados: <strong class="fin-nao">0</strong> Kamas</p>' +
              '<p>Lucro total: <strong class="fin-lucro">0</strong> Kamas</p>' +
              '<p>Lucro extra: <strong class="fin-extra">0</strong> Kamas</p>' +
              '<p>Lucro de craft sem drop: <strong class="fin-sem">0</strong> Kamas</p>';
            wrap.appendChild(fin);
            out.appendChild(wrap);
            updatePlanNumbers('k');
          });
        });
      });
    }).catch(function (e) {
      status.textContent = '';
      showPlanError('k', e, calcCraft);
    });
  }

  function updateCraftFinance() {
    var data = planData.k;
    if (!data) return;
    var host = $('kResult');
    var fin = F.resumoFinanceiroCraft(state.craft.items, state.adv.prices, data.notDropped, data.droppable, data.lucroExtra);
    function setFin(cls, v) {
      var n = host.querySelector('.' + cls);
      if (n) n.textContent = fmt(v, 2);
    }
    setFin('fin-venda', fin.venda);
    setFin('fin-nao', fin.custoNao);
    setFin('fin-lucro', fin.lucroTotal);
    setFin('fin-extra', fin.lucroExtra);
    setFin('fin-sem', fin.lucroSem);
  }

  function initPlans() {
    renderPlanList('res');
    renderPlanList('craft');
    wireItemSearch('res');
    wireItemSearch('craft');
    $('rCalc').addEventListener('click', calcResources);
    $('kCalc').addEventListener('click', calcCraft);
  }

  /* ---------- Recalcular tudo ---------- */
  function recalc() {
    updateMultCells();
    updateSimple();
    updateCreature();
    updateAdv();
    updatePlanNumbers('r');
    updatePlanNumbers('k');
  }

  /* ---------- Inicialização ---------- */
  renderChars();
  initMods();
  initSimple();
  initCreature();
  initAdv();
  initPlans();
  showTab(state.tab);
  recalc();

  // Exposto para testes
  window.__drop = { multPP: P.multPPDrop, stats: P.statsDrop };
})();

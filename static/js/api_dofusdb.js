/**
 * api_dofusdb.js
 * ---------------------------------------------------------------------------
 * Acesso genérico à API do DofusDB (https://api.dofusdb.fr) e normalização
 * dos dados que ela devolve.
 *
 * PREMISSAS:
 *  - Não toca em DOM nem em localStorage. Nada de estado de tela: o que a tela
 *    quiser guardar (nomes, imagens, preços) ela guarda por conta própria.
 *  - Exposto em window.DofusApi (script clássico). Em Node, via module.exports.
 *  - Depende de utilitarios.js (window.DofusUtil): carregue-o ANTES.
 *  - Todos os nomes terminam em "Dofusdb" para não colidir com funções futuras.
 *  - A API é tratada como fonte de dados estáticos do jogo; fórmulas de drop
 *    NÃO ficam aqui (ver regras_prospeccao.js).
 *  - Único estado interno: memória de "qual variação de filtro/ordenação a API
 *    aceitou" e cache de nomes de subáreas (otimizações de rede).
 *  - Nomes sempre em português (name.pt) com fallback seguro para fr/en.
 *
 * Formatos:
 *  - drop normalizado: { objectId, fixo, pct:[g1..g5] } (pct = taxa por grau).
 *  - monstro normalizado: { id, name, img, isBoss, level, location, grade, drops }.
 * ---------------------------------------------------------------------------
 */
(function (root) {
  'use strict';

  var U = root.DofusUtil || (typeof require === 'function' ? require('./utilitarios.js') : null);
  if (!U) throw new Error('api_dofusdb.js requer utilitarios.js carregado antes.');
  var queryStringUtil = U.queryStringUtil;
  var escRegexUtil = U.escRegexUtil;
  var ciPatternUtil = U.ciPatternUtil;

  /** Endereço base da API do DofusDB. */
  var API_BASE_DOFUSDB = 'https://api.dofusdb.fr';

  /* ======================================================================
   * Normalização de dados da API (sem efeitos colaterais)
   * ==================================================================== */

  /**
   * Nome localizado: pt com fallback seguro para fr/en.
   * @param {{pt?:string, fr?:string, en?:string}} n Objeto de nomes da API.
   * @param {string} fallback Texto usado se não houver nenhum nome.
   * @returns {string}
   */
  function langNameDofusdb(n, fallback) {
    if (!n) return fallback;
    return n.pt || n.fr || n.en || fallback;
  }

  /**
   * Percentual de drop de um grau específico.
   * @param {object} drop Drop bruto da API.
   * @param {number} g Grau (1-5).
   * @returns {(number|null)} null se o grau não tem dado.
   */
  function gradePctDofusdb(drop, g) {
    var v = drop['percentDropForGrade' + g];
    return (v === undefined || v === null) ? null : Number(v);
  }

  /**
   * Maior grau (5 a 1) que possui dado de drop; 5 se nenhum tiver.
   * @param {object[]} drops Drops brutos da API.
   * @returns {number}
   */
  function pickDefaultGradeDofusdb(drops) {
    for (var g = 5; g >= 1; g--) {
      if (drops.some(function (d) { return gradePctDofusdb(d, g) !== null; })) return g;
    }
    return 5;
  }

  /**
   * Converte drops brutos da API em drops normalizados.
   * @param {object[]} raw Drops brutos.
   * @returns {Array<{objectId:*, fixo:boolean, pct:Array<number|null>}>}
   */
  function normalizeDropsDofusdb(raw) {
    return (raw || []).map(function (d) {
      return { objectId: d.objectId, fixo: !!d.disableDropModificator, pct: [1, 2, 3, 4, 5].map(function (g) { return gradePctDofusdb(d, g); }) };
    });
  }

  /**
   * Menor nível entre os graus de um monstro.
   * @param {object} m Monstro da API.
   * @returns {number} Infinity se não houver nível.
   */
  function levelMinDofusdb(m) {
    var lv = [];
    if (Array.isArray(m.grades)) {
      m.grades.forEach(function (g) { if (g && g.level !== undefined && g.level !== null) lv.push(Number(g.level)); });
    }
    if (!lv.length && m.level !== undefined && m.level !== null) lv.push(Number(m.level));
    return lv.length ? Math.min.apply(null, lv) : Infinity;
  }

  /**
   * Texto do nível de um monstro: "62" ou "62 a 105" (menor a maior grau).
   * @param {object} m Monstro da API.
   * @returns {string} "—" se não houver nível.
   */
  function levelTextDofusdb(m) {
    var lv = [];
    if (Array.isArray(m.grades)) {
      m.grades.forEach(function (g) { if (g && g.level !== undefined && g.level !== null) lv.push(Number(g.level)); });
    }
    if (!lv.length && m.level !== undefined && m.level !== null) lv.push(Number(m.level));
    if (!lv.length) return '—';
    var min = Math.min.apply(null, lv), max = Math.max.apply(null, lv);
    return min === max ? String(min) : (min + ' a ' + max);
  }

  /**
   * Ordena uma cópia da lista de monstros (usada quando a API recusa ordenar).
   * @param {object[]} list Monstros da API.
   * @param {'nome'|'nivel'} sort Critério principal.
   * @param {'asc'|'desc'} dir Direção.
   * @returns {object[]} Nova lista ordenada (nome é o desempate).
   */
  function sortLocalDofusdb(list, sort, dir) {
    var f = dir === 'desc' ? -1 : 1;
    return list.slice().sort(function (x, y) {
      if (sort === 'nivel') {
        var d = levelMinDofusdb(x) - levelMinDofusdb(y);
        if (d !== 0 && !isNaN(d)) return d * f;
      }
      return langNameDofusdb(x.name, '').localeCompare(langNameDofusdb(y.name, ''), 'pt', { sensitivity: 'base' }) * f;
    });
  }

  /**
   * URL absoluta da imagem de um monstro.
   * @param {object} m Monstro da API.
   * @returns {string}
   */
  function imageUrlDofusdb(m) {
    var i = m.img;
    if (typeof i === 'string' && i) return /^https?:/.test(i) ? i : API_BASE_DOFUSDB + (i.charAt(0) === '/' ? '' : '/') + i;
    if (typeof i === 'number') return API_BASE_DOFUSDB + '/img/monsters/' + i + '.png';
    return API_BASE_DOFUSDB + '/img/monsters/' + m.id + '.png';
  }

  /**
   * URL absoluta da imagem de um item.
   * @param {object} it Item da API.
   * @param {Object<string,string>} [knownImgs] Mapa idDoItem -> URL já conhecida (último recurso).
   * @returns {string} '' se não houver imagem.
   */
  function itemImgUrlDofusdb(it, knownImgs) {
    if (it && typeof it.img === 'string' && it.img) {
      return /^https?:/.test(it.img) ? it.img : API_BASE_DOFUSDB + (it.img.charAt(0) === '/' ? '' : '/') + it.img;
    }
    if (it && it.iconId) return API_BASE_DOFUSDB + '/img/items/' + it.iconId + '.png';
    if (it && it.id && knownImgs && knownImgs[it.id]) return knownImgs[it.id];
    return '';
  }

  /**
   * Versão compacta de um item da API, pronta para guardar em listas de planejamento.
   * @param {object} it Item da API.
   * @param {Object<string,string>} [knownImgs] Mapa de imagens já conhecidas.
   * @returns {{id:*, name:string, img:string, qty:string, dropMonsterIds:Array}}
   *   qty começa em '1' (quantidade padrão a obter).
   */
  function compactItemDofusdb(it, knownImgs) {
    return {
      id: it.id,
      name: langNameDofusdb(it.name, 'Item #' + it.id),
      img: itemImgUrlDofusdb(it, knownImgs),
      qty: '1',
      dropMonsterIds: Array.isArray(it.dropMonsterIds) ? it.dropMonsterIds.slice() : []
    };
  }

  /**
   * Texto de localização de um monstro (nomes das subáreas, sem repetição).
   * @param {{subareas?:Array}} m Monstro da API.
   * @param {Object<string,string>} subNames Mapa idDaSubárea -> nome.
   * @returns {string} "—" se não houver subáreas conhecidas.
   */
  function locationTextDofusdb(m, subNames) {
    var ids = Array.isArray(m.subareas) ? m.subareas : [];
    var names = [];
    ids.forEach(function (id) {
      var n = subNames[id];
      if (n && names.indexOf(n) < 0) names.push(n);
    });
    return names.length ? names.join(', ') : '—';
  }

  /**
   * Converte um monstro completo da API no formato normalizado usado pelos cálculos.
   * @param {object} full Monstro completo (com drops).
   * @param {Object<string,string>} [subNames] Mapa idDaSubárea -> nome.
   * @returns {{id:*, name:string, img:string, isBoss:boolean, level:string, location:string, grade:number, drops:object[]}}
   */
  function normalizeMonsterDofusdb(full, subNames) {
    var raw = full.drops || [];
    return {
      id: full.id,
      name: langNameDofusdb(full.name, 'Monstro #' + full.id),
      img: imageUrlDofusdb(full),
      isBoss: !!full.isBoss,
      level: levelTextDofusdb(full),
      location: locationTextDofusdb(full, subNames || {}),
      grade: pickDefaultGradeDofusdb(raw),
      drops: normalizeDropsDofusdb(raw)
    };
  }

  /**
   * Escolhe o item de uma lista de resultados: o de nome exatamente igual ao termo
   * (sem diferenciar caixa) ou, na falta dele, o primeiro.
   * @param {object[]} list Itens da API.
   * @param {string} term Termo buscado.
   * @returns {(object|null)}
   */
  function pickItemDofusdb(list, term) {
    if (!list || !list.length) return null;
    var t = term.trim().toLowerCase();
    var exact = null;
    list.forEach(function (it) {
      var n = langNameDofusdb(it.name, '').toLowerCase();
      if (n === t && !exact) exact = it;
    });
    return exact || list[0];
  }

  /* ======================================================================
   * Requisições
   * ==================================================================== */

  /**
   * Cria um Error com os detalhes da chamada à API.
   * @param {string} url    URL consultada.
   * @param {number} status Status HTTP (0 = sem resposta).
   * @param {string} reason Motivo legível.
   * @returns {Error} Com as propriedades url e status.
   */
  function apiErrorDofusdb(url, status, reason) {
    var e = new Error(reason); e.url = url; e.status = status; return e;
  }

  /**
   * GET na API com timeout de 15 s e tratamento de status não-OK, resposta vazia e JSON inválido.
   * @param {string} path Caminho iniciado por "/" (ex.: "/items?...").
   * @returns {Promise<*>} JSON da resposta. Rejeita com apiErrorDofusdb().
   */
  function apiDofusdb(path) {
    var url = API_BASE_DOFUSDB + path;
    var ctl = ('AbortController' in root) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    return fetch(url, ctl ? { signal: ctl.signal } : undefined).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw apiErrorDofusdb(url, r.status, 'HTTP ' + r.status + ' ' + (r.statusText || ''));
      return r.text().then(function (t) {
        if (!t) throw apiErrorDofusdb(url, r.status, 'Resposta vazia');
        try { return JSON.parse(t); }
        catch (e) { throw apiErrorDofusdb(url, r.status, 'A resposta não é um JSON válido'); }
      });
    }, function (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') throw apiErrorDofusdb(url, 0, 'Timeout: sem resposta em 15 s');
      throw apiErrorDofusdb(url, 0, 'Falha de rede ou bloqueio de CORS (' + ((err && err.message) || err) + ')');
    });
  }

  /**
   * Estratégias de filtro por nome em ordem de preferência; a primeira aceita pela
   * API é memorizada e reutilizada.
   */
  var FILTER_MODES_DOFUSDB = ['regexOpt', 'regexCI', 'like'];

  /**
   * Pares de query para filtrar por name.pt segundo a estratégia escolhida.
   * @param {string} term Termo (não vazio).
   * @param {'regexOpt'|'regexCI'|'like'} mode Estratégia de filtro.
   * @returns {Array<[string, *]>}
   */
  function nameFilterPairsDofusdb(term, mode) {
    var pairs = [];
    if (mode === 'regexOpt') {
      pairs.push(['name.pt[$regex]', escRegexUtil(term)]);
      pairs.push(['name.pt[$options]', 'i']);
    } else if (mode === 'regexCI') {
      pairs.push(['name.pt[$regex]', ciPatternUtil(term)]);
    } else {
      pairs.push(['name.pt[$like]', '%' + term + '%']);
    }
    return pairs;
  }

  /**
   * Indica se o erro é de cliente (HTTP 4xx), caso em que vale tentar outra variação de consulta.
   * @param {Error} err
   * @returns {boolean}
   */
  function isClientErrorDofusdb(err) { return err && err.status >= 400 && err.status < 500; }

  /* Memória de variações aceitas pela API (otimização de rede). */
  var okMode = null, okSort = null;
  var itemFilterOk = null;

  /**
   * Esquece a ordenação memorizada; chame quando o critério de ordenação mudar.
   */
  function resetSortMemoDofusdb() { okSort = null; }

  /**
   * Pares de query para listar monstros.
   * @param {{query:string, page:number, limit:number, sort:string, dir:string}} opts
   * @param {boolean} withSort Incluir $sort.
   * @param {(string|null)} mode Estratégia de filtro (ignorada sem termo).
   * @returns {Array<[string, *]>}
   */
  function monsterListPairsDofusdb(opts, withSort, mode) {
    var pairs = [['$limit', opts.limit], ['$skip', (opts.page - 1) * opts.limit]];
    var term = (opts.query || '').trim();
    if (term) pairs = pairs.concat(nameFilterPairsDofusdb(term, mode));
    if (withSort) pairs.push(['$sort[' + (opts.sort === 'nivel' ? 'grades.0.level' : 'name.pt') + ']', opts.dir === 'desc' ? -1 : 1]);
    return pairs;
  }

  /**
   * Busca uma página de monstros. Tenta combinações de filtro/ordenação até a API
   * aceitar e lembra a que funcionou.
   * @param {{query:string, page:number, limit:number, sort:'nome'|'nivel', dir:'asc'|'desc'}} opts
   *   query vazio = sem filtro de nome; page começa em 1.
   * @returns {Promise<{res:{data:object[], total:number}, serverSorted:boolean}>}
   *   serverSorted=false indica que a API recusou ordenar (use sortLocalDofusdb).
   */
  function fetchMonsterPageDofusdb(opts) {
    var hasTerm = !!(opts.query || '').trim();
    var modes = hasTerm ? (okMode ? [okMode] : FILTER_MODES_DOFUSDB) : [null];
    var sorts = okSort === null ? [true, false] : [okSort];
    var combos = [];
    modes.forEach(function (m) { sorts.forEach(function (so) { combos.push([m, so]); }); });
    var lastErr = null;
    function next(i) {
      if (i >= combos.length) {
        if (lastErr) lastErr.message += ' (todas as ' + combos.length + ' variações de consulta foram recusadas)';
        throw lastErr;
      }
      var c = combos[i];
      return apiDofusdb('/monsters?' + queryStringUtil(monsterListPairsDofusdb(opts, c[1], c[0]))).then(function (res) {
        if (c[0]) okMode = c[0];
        okSort = c[1];
        return { res: res, serverSorted: c[1] };
      }, function (err) {
        lastErr = err;
        if (isClientErrorDofusdb(err)) return next(i + 1);
        throw err;
      });
    }
    return next(0);
  }

  /**
   * Busca um monstro completo (com drops) pelo id.
   * @param {*} id Id do monstro.
   * @returns {Promise<object>}
   */
  function fetchMonsterDofusdb(id) { return apiDofusdb('/monsters/' + encodeURIComponent(id)); }

  /**
   * Busca uma receita pelo id do item craftado.
   * @param {*} id Id do item.
   * @returns {Promise<object>} Receita ({ingredientIds, quantities, ingredients}).
   */
  function fetchRecipeDofusdb(id) { return apiDofusdb('/recipes/' + encodeURIComponent(id)); }

  /**
   * Busca vários registros por id em lotes de 40 (ids repetidos são descartados).
   * @param {string} path Endpoint (ex.: "/items", "/monsters", "/subareas").
   * @param {Array} ids Ids desejados.
   * @returns {Promise<object[]>} Registros encontrados (ordem por lote).
   */
  function fetchByIdsDofusdb(path, ids) {
    var uniq = [];
    ids.forEach(function (id) {
      if (uniq.indexOf(id) < 0) uniq.push(id);
    });
    if (!uniq.length) return Promise.resolve([]);
    var chunks = [];
    for (var i = 0; i < uniq.length; i += 40) chunks.push(uniq.slice(i, i + 40));
    return Promise.all(chunks.map(function (ch) {
      var pairs = ch.map(function (id) { return ['id[$in][]', id]; });
      pairs.push(['$limit', ch.length]);
      return apiDofusdb(path + '?' + queryStringUtil(pairs)).then(function (res) { return (res && res.data) || []; });
    })).then(function (parts) {
      return Array.prototype.concat.apply([], parts);
    });
  }

  /**
   * Busca itens pelo nome em português (até 12 resultados).
   * @param {string} term Termo de busca (não vazio).
   * @param {Array<[string, *]>} [extra] Pares extras de query (ex.: [['hasRecipe','true']]).
   * @returns {Promise<object[]>} Itens da API.
   */
  function searchItemsDofusdb(term, extra) {
    var modes = itemFilterOk ? [itemFilterOk] : FILTER_MODES_DOFUSDB;
    var lastErr = null;
    function next(i) {
      if (i >= modes.length) throw lastErr || apiErrorDofusdb(API_BASE_DOFUSDB + '/items', 0, 'Busca recusada');
      var mode = modes[i];
      var pairs = [['$limit', 12]].concat(nameFilterPairsDofusdb(term, mode));
      if (extra) extra.forEach(function (p) { pairs.push(p); });
      return apiDofusdb('/items?' + queryStringUtil(pairs)).then(function (res) {
        itemFilterOk = mode;
        return (res && res.data) || [];
      }, function (err) {
        lastErr = err;
        if (isClientErrorDofusdb(err)) return next(i + 1);
        throw err;
      });
    }
    return next(0);
  }

  /* Cache de nomes de subáreas (idDaSubárea -> nome). */
  var subNameCache = {};

  /**
   * Carrega os nomes das subáreas ainda desconhecidas.
   * @param {Array} ids Ids de subáreas.
   * @returns {Promise<Object<string,string>>} Cache completo idDaSubárea -> nome ('' se desconhecida).
   */
  function loadSubNamesDofusdb(ids) {
    var missing = ids.filter(function (id) { return subNameCache[id] === undefined; });
    if (!missing.length) return Promise.resolve(subNameCache);
    return fetchByIdsDofusdb('/subareas', missing).then(function (list) {
      list.forEach(function (s) {
        subNameCache[s.id] = langNameDofusdb(s.name, 'Subárea #' + s.id);
      });
      missing.forEach(function (id) {
        if (subNameCache[id] === undefined) subNameCache[id] = '';
      });
      return subNameCache;
    });
  }

  /**
   * Carrega e normaliza todos os monstros que dropam ao menos um dos itens dados.
   * @param {Array<{dropMonsterIds?:Array}>} items Itens (com a lista de monstros que os dropam).
   * @returns {Promise<{monsters:object[], dropIds:Array}>}
   *   monsters = monstros normalizados; dropIds = ids de todos os itens que esses
   *   monstros dropam (para o chamador buscar nomes/imagens, se quiser).
   */
  function loadMonstersForItemsDofusdb(items) {
    var monsterIds = [];
    items.forEach(function (it) {
      (it.dropMonsterIds || []).forEach(function (id) {
        if (monsterIds.indexOf(id) < 0) monsterIds.push(id);
      });
    });
    if (!monsterIds.length) return Promise.resolve({ monsters: [], dropIds: [] });
    return fetchByIdsDofusdb('/monsters', monsterIds).then(function (list) {
      var subIds = [];
      list.forEach(function (m) {
        (m.subareas || []).forEach(function (id) {
          if (subIds.indexOf(id) < 0) subIds.push(id);
        });
      });
      var dropIds = [];
      list.forEach(function (m) {
        (m.drops || []).forEach(function (d) {
          if (dropIds.indexOf(d.objectId) < 0) dropIds.push(d.objectId);
        });
      });
      return loadSubNamesDofusdb(subIds).then(function (subs) {
        return {
          monsters: list.map(function (m) { return normalizeMonsterDofusdb(m, subs); }),
          dropIds: dropIds
        };
      });
    });
  }

  var DofusApi = {
    API_BASE_DOFUSDB: API_BASE_DOFUSDB,
    FILTER_MODES_DOFUSDB: FILTER_MODES_DOFUSDB,

    // normalização
    langNameDofusdb: langNameDofusdb,
    gradePctDofusdb: gradePctDofusdb,
    pickDefaultGradeDofusdb: pickDefaultGradeDofusdb,
    normalizeDropsDofusdb: normalizeDropsDofusdb,
    levelMinDofusdb: levelMinDofusdb,
    levelTextDofusdb: levelTextDofusdb,
    sortLocalDofusdb: sortLocalDofusdb,
    imageUrlDofusdb: imageUrlDofusdb,
    itemImgUrlDofusdb: itemImgUrlDofusdb,
    compactItemDofusdb: compactItemDofusdb,
    locationTextDofusdb: locationTextDofusdb,
    normalizeMonsterDofusdb: normalizeMonsterDofusdb,
    pickItemDofusdb: pickItemDofusdb,

    // requisições
    apiErrorDofusdb: apiErrorDofusdb,
    apiDofusdb: apiDofusdb,
    nameFilterPairsDofusdb: nameFilterPairsDofusdb,
    isClientErrorDofusdb: isClientErrorDofusdb,
    resetSortMemoDofusdb: resetSortMemoDofusdb,
    monsterListPairsDofusdb: monsterListPairsDofusdb,
    fetchMonsterPageDofusdb: fetchMonsterPageDofusdb,
    fetchMonsterDofusdb: fetchMonsterDofusdb,
    fetchRecipeDofusdb: fetchRecipeDofusdb,
    fetchByIdsDofusdb: fetchByIdsDofusdb,
    searchItemsDofusdb: searchItemsDofusdb,
    loadSubNamesDofusdb: loadSubNamesDofusdb,
    loadMonstersForItemsDofusdb: loadMonstersForItemsDofusdb
  };

  root.DofusApi = DofusApi;
  if (typeof module !== 'undefined' && module.exports) module.exports = DofusApi;
})(typeof window !== 'undefined' ? window : globalThis);

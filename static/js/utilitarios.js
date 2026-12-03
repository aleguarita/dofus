/**
 * utilitarios.js
 * ---------------------------------------------------------------------------
 * Utilitários genéricos, sem regra de negócio do jogo: conversão numérica,
 * paginação, montagem de query string e helpers de regex.
 *
 * PREMISSAS:
 *  - Não toca em DOM, localStorage nem em rede. Funções puras.
 *  - Exposto em window.DofusUtil (script clássico). Em Node, via module.exports.
 *  - Não depende de nenhum outro arquivo do projeto: carregue-o PRIMEIRO.
 *  - Todos os nomes terminam em "Util" para não colidir com funções futuras.
 * ---------------------------------------------------------------------------
 */
(function (root) {
  'use strict';

  /**
   * Converte qualquer valor em número finito.
   * @param {*} v      Valor (string, número, undefined...).
   * @param {number} [def=0] Valor devolvido quando v não é um número finito.
   * @returns {number}
   */
  function numUtil(v, def) {
    var n = parseFloat(v);
    return isFinite(n) ? n : (def === undefined ? 0 : def);
  }

  /**
   * Quantidade de páginas de uma listagem paginada (mínimo 1).
   * @param {number} total Total de registros.
   * @param {number} limit Registros por página.
   * @returns {number}
   */
  function pageCountUtil(total, limit) {
    return Math.max(1, Math.ceil(total / limit));
  }

  /**
   * Monta uma query string a partir de pares [chave, valor], com encode.
   * @param {Array<[string, *]>} pairs
   * @returns {string}
   */
  function queryStringUtil(pairs) {
    return pairs.map(function (p) {
      return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]);
    }).join('&');
  }

  /**
   * Escapa caracteres especiais de regex.
   * @param {string} s
   * @returns {string}
   */
  function escRegexUtil(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /**
   * Padrão regex que ignora maiúsculas e acentos sem depender de $options.
   * @param {string} term Termo digitado.
   * @returns {string} Regex (como texto), útil em filtros de API como name.pt[$regex].
   */
  function ciPatternUtil(term) {
    var groups = { a: 'aàáâãä', e: 'eèéêë', i: 'iìíîï', o: 'oòóôõö', u: 'uùúûü', c: 'cç', n: 'nñ' };
    return term.split('').map(function (ch) {
      var lower = ch.toLowerCase();
      var base = lower.normalize('NFD').replace(/[̀-ͯ]/g, '');
      var set = groups[base];
      if (set) return '[' + set + set.toUpperCase() + ']';
      if (lower !== ch.toUpperCase()) return '[' + lower + ch.toUpperCase() + ']';
      return escRegexUtil(ch);
    }).join('');
  }

  var DofusUtil = {
    numUtil: numUtil,
    pageCountUtil: pageCountUtil,
    queryStringUtil: queryStringUtil,
    escRegexUtil: escRegexUtil,
    ciPatternUtil: ciPatternUtil
  };

  root.DofusUtil = DofusUtil;
  if (typeof module !== 'undefined' && module.exports) module.exports = DofusUtil;
})(typeof window !== 'undefined' ? window : globalThis);

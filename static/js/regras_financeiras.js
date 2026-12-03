/**
 * regras_financeiras.js
 * ---------------------------------------------------------------------------
 * Regras FINANCEIRAS e de RECEITAS (craft) que NÃO dependem da chance de drop:
 * valor total de listas de itens, resumo financeiro do craft, necessidades de
 * ingredientes a partir de receitas e mapa de quantidades de um plano.
 *
 * PREMISSAS:
 *  - Não toca em DOM, localStorage nem em rede. Entram dados por parâmetro e
 *    o resultado volta por retorno.
 *  - Exposto em window.DofusFinanceiro (script clássico). Em Node, via module.exports.
 *  - Depende de utilitarios.js (window.DofusUtil): carregue-o ANTES.
 *  - Todos os nomes terminam em "Craft" ou "Plano" (ou "Kamas") para não
 *    colidir com funções futuras.
 *  - O lucro extra (que depende de drop) vem pronto de planSummaryDrop(), em
 *    regras_prospeccao.js, e entra aqui apenas como número.
 *
 * Vocabulário:
 *  - prices: mapa idDoItem -> preço unitário (Kamas, número ou string).
 *  - item de plano: { id, qty, ... } (qty = quantidade, número ou string).
 *  - receita: formato da API (/recipes/:id): { ingredientIds, quantities }.
 * ---------------------------------------------------------------------------
 */
(function (root) {
  'use strict';

  var U = root.DofusUtil || (typeof require === 'function' ? require('./utilitarios.js') : null);
  if (!U) throw new Error('regras_financeiras.js requer utilitarios.js carregado antes.');
  var numUtil = U.numUtil;

  /**
   * Valor total (Kamas) de uma lista de itens: soma de quantidade x preço unitário.
   * Quantidades e preços negativos ou inválidos contam como 0.
   * @param {Array<{id:*, qty:*}>} list Itens com id e quantidade.
   * @param {Object<string,*>} prices Mapa idDoItem -> preço unitário.
   * @returns {number}
   */
  function totalValorItensKamas(list, prices) {
    var s = 0;
    (list || []).forEach(function (it) {
      s += Math.max(0, numUtil(it.qty)) * Math.max(0, numUtil((prices || {})[it.id]));
    });
    return s;
  }

  /**
   * Resumo financeiro de um craft.
   * @param {Array<{id:*, qty:*}>} items Itens craftados (qty = quantidade a produzir).
   * @param {Object<string,*>} prices Mapa idDoItem -> preço unitário.
   * @param {Array<{id:*, qty:*}>} notDropped Ingredientes que nenhum monstro dropa.
   * @param {Array<{id:*, qty:*}>} droppable Ingredientes obtidos por drop.
   * @param {number} [lucroExtra=0] Lucro extra vindo de planSummaryDrop().
   * @returns {{venda:number, custoNao:number, lucroTotal:number, lucroExtra:number, lucroSem:number}}
   *   venda = preço de venda dos produtos; custoNao = custo dos não dropados;
   *   lucroTotal = venda - custoNao; lucroSem = venda - custo dos dropáveis - custoNao.
   */
  function resumoFinanceiroCraft(items, prices, notDropped, droppable, lucroExtra) {
    var venda = totalValorItensKamas(items, prices);
    var custoNao = totalValorItensKamas(notDropped, prices);
    var custoDrop = totalValorItensKamas(droppable, prices);
    return {
      venda: venda,
      custoNao: custoNao,
      lucroTotal: venda - custoNao,
      lucroExtra: lucroExtra || 0,
      lucroSem: venda - custoDrop - custoNao
    };
  }

  /**
   * Soma uma quantidade à necessidade acumulada de um ingrediente.
   * @param {Object<string,number>} need Mapa idDoItem -> quantidade necessária (alterado no lugar).
   * @param {*} id Id do ingrediente.
   * @param {number} qty Quantidade a somar.
   */
  function mergeNeedCraft(need, id, qty) {
    need[id] = (need[id] || 0) + qty;
  }

  /**
   * Acumula em `need` os ingredientes de UMA receita multiplicados pela quantidade a produzir.
   * @param {Object<string,number>} need Mapa idDoItem -> quantidade (alterado no lugar).
   * @param {{ingredientIds?:Array, quantities?:Array}} rec Receita da API (/recipes/:id).
   * @param {number} qCraft Quantidade de itens a produzir.
   */
  function addRecipeNeedsCraft(need, rec, qCraft) {
    var ids = rec.ingredientIds || [];
    var qsArr = rec.quantities || [];
    ids.forEach(function (id, i) {
      mergeNeedCraft(need, id, (Number(qsArr[i]) || 0) * qCraft);
    });
  }

  /**
   * Monta o mapa idDoItem -> quantidade a partir de uma lista de itens de um plano.
   * @param {Array<{id:*, qty:*}>} list
   * @returns {Object<string,*>}
   */
  function wantedMapFromPlano(list) {
    var map = {};
    list.forEach(function (it) { map[it.id] = it.qty; });
    return map;
  }

  var DofusFinanceiro = {
    totalValorItensKamas: totalValorItensKamas,
    resumoFinanceiroCraft: resumoFinanceiroCraft,
    mergeNeedCraft: mergeNeedCraft,
    addRecipeNeedsCraft: addRecipeNeedsCraft,
    wantedMapFromPlano: wantedMapFromPlano
  };

  root.DofusFinanceiro = DofusFinanceiro;
  if (typeof module !== 'undefined' && module.exports) module.exports = DofusFinanceiro;
})(typeof window !== 'undefined' ? window : globalThis);

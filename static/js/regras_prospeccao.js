/**
 * regras_prospeccao.js
 * ---------------------------------------------------------------------------
 * Regras e fórmulas de PROSPECÇÃO e CHANCE DE DROP.
 *
 * PREMISSAS:
 *  - Não toca em DOM, localStorage nem em rede. Tudo o que depende de
 *    configuração do usuário (modificadores, personagens, preços, nomes de
 *    itens...) chega por PARÂMETRO e o resultado volta por RETORNO.
 *  - Exposto em window.DofusProspeccao (script clássico). Em Node, via module.exports.
 *  - Depende de utilitarios.js (window.DofusUtil): carregue-o ANTES.
 *  - Todos os nomes terminam em "Drop" para não colidir com funções futuras.
 *  - Regras financeiras e de receitas NÃO ficam aqui (ver regras_financeiras.js).
 *
 * Vocabulário:
 *  - PP: Prospecção do personagem.   - grupo: lista de personagens ativos,
 *    cada um reduzido a { name, mult } (multiplicador final de drop).
 *  - taxa: chance base do drop em % (0-100).   - fixo: drop com
 *    disableDropModificator (PP e bônus não se aplicam).
 *  - mods: { shield:bool, desafio, anomalia, extras } (números ou strings).
 *  - ctx (contexto de taxa): { anomaliaAtiva:bool, elixir:'sem'|'menor'|... }.
 *  - drop normalizado: { objectId, fixo, pct:[g1..g5] } (pct = taxa por grau).
 *  - monstro normalizado: { id, name, img, isBoss, level, location, grade, drops }.
 * ---------------------------------------------------------------------------
 */
(function (root) {
  'use strict';

  var U = root.DofusUtil || (typeof require === 'function' ? require('./utilitarios.js') : null);
  if (!U) throw new Error('regras_prospeccao.js requer utilitarios.js carregado antes.');
  var numUtil = U.numUtil;

  /** Valor máximo aceito para o bônus de Anomalia (em %). */
  var ANOMALIA_MAX_DROP = 120;

  /**
   * Limita o bônus de Anomalia ao intervalo [0, ANOMALIA_MAX_DROP].
   * @param {*} v Valor digitado (string ou número).
   * @returns {number}
   */
  function clampAnomaliaDrop(v) {
    return Math.min(ANOMALIA_MAX_DROP, Math.max(0, numUtil(v)));
  }

  /**
   * Multiplicador de drop causado pela Prospecção (curva logística).
   * Regra: o multiplicador mínimo é 1.
   * @param {number} pp Prospecção (>= 0).
   * @returns {number} Multiplicador (>= 1).
   */
  function multPPDrop(pp) {
    var bruto = 0.74 + 1.755 / (1 + Math.exp((250 - pp) / 85));
    return Math.max(1, bruto);
  }

  /**
   * Fator multiplicativo dos modificadores globais da luta.
   * Fórmula: (Ankama Shield 1,05x) * (1 + (desafio + anomalia + extras) / 100).
   * A anomalia é limitada a [0, ANOMALIA_MAX_DROP].
   * @param {{shield:boolean, desafio:*, anomalia:*, extras:*}} mods
   * @returns {number}
   */
  function fatorBonusDrop(mods) {
    var shield = mods.shield ? 1.05 : 1.0;
    var anomalia = clampAnomaliaDrop(mods.anomalia);
    return shield * (1 + (numUtil(mods.desafio) + anomalia + numUtil(mods.extras)) / 100);
  }

  /**
   * Multiplicador final de drop de um personagem (PP x modificadores).
   * @param {number} pp   Prospecção do personagem.
   * @param {object} mods Modificadores globais (ver fatorBonusDrop).
   * @returns {number}
   */
  function multFinalDrop(pp, mods) { return multPPDrop(pp) * fatorBonusDrop(mods); }

  /** Taxa base (%) do Fragmento de Anomalia conforme o Elixir ucrônico usado. */
  var ELIXIR_TAXA_DROP = { sem: 1, menor: 5, melhorado: 10, maior: 20 };

  /**
   * Indica se o nome é o do item "Fragmento de Anomalia" (sem diferenciar caixa).
   * @param {string} nome
   * @returns {boolean}
   */
  function isFragmentoAnomaliaDrop(nome) {
    return String(nome || '').trim().toLowerCase() === 'fragmento de anomalia';
  }

  /**
   * Taxa efetiva de um item.
   * Regra: com Anomalia ativa, a taxa base do Fragmento de Anomalia vem do
   * Elixir ucrônico (ELIXIR_TAXA_DROP), ignorando a taxa informada.
   * @param {string} nome Nome do item.
   * @param {number} taxa Taxa base informada (%).
   * @param {{anomaliaAtiva:boolean, elixir:string}} ctx Contexto de taxa.
   * @returns {{taxa:number, ajustada:boolean}} ajustada=true quando a regra do Elixir foi aplicada.
   */
  function taxaEfetivaDrop(nome, taxa, ctx) {
    if (ctx && ctx.anomaliaAtiva && isFragmentoAnomaliaDrop(nome)) {
      return { taxa: ELIXIR_TAXA_DROP[ctx.elixir] || ELIXIR_TAXA_DROP.sem, ajustada: true };
    }
    return { taxa: taxa, ajustada: false };
  }

  /**
   * Reduz a lista de personagens ao grupo ativo com o multiplicador final de cada um.
   * @param {Array<{active:boolean, name:string, pp:*}>} chars Personagens.
   * @param {object} mods Modificadores globais (ver fatorBonusDrop).
   * @returns {Array<{name:string, mult:number}>}
   */
  function grupoAtivoDrop(chars, mods) {
    return chars.filter(function (c) { return c.active; }).map(function (c) {
      return { name: c.name, mult: multFinalDrop(Math.max(0, numUtil(c.pp)), mods) };
    });
  }

  /**
   * Chance (%) de um drop para um multiplicador, limitada a 100.
   * @param {number} taxa Taxa base (%).
   * @param {number} mult Multiplicador do personagem.
   * @returns {number} 0-100.
   */
  function chancePctDrop(taxa, mult) { return Math.min(100, taxa * mult); }

  /**
   * Estatísticas de um item para o grupo ativo.
   * Se fixo=true (disableDropModificator), PP e bônus não se aplicam: chance = min(100, taxa).
   * @param {number} taxa Taxa base (%).
   * @param {number} valor Valor unitário (Kamas).
   * @param {Array<{mult:number}>} grupo Grupo ativo.
   * @param {boolean} [fixo] Drop sem modificadores.
   * @returns {{ps:number[], chanceGrupo:number, soma:number, valorMedio:number}}
   *   ps = probabilidade (0-1) por personagem; chanceGrupo = chance (%) de ao menos um
   *   personagem dropar; soma = drops esperados por luta (soma das probabilidades);
   *   valorMedio = valor esperado por luta (Kamas).
   */
  function statsDrop(taxa, valor, grupo, fixo) {
    var ps = grupo.map(function (c) { return chancePctDrop(taxa, fixo ? 1 : c.mult) / 100; });
    var prod = 1, soma = 0, vm = 0;
    ps.forEach(function (p) { prod *= (1 - p); soma += p; vm += valor * p; });
    return { ps: ps, chanceGrupo: (1 - prod) * 100, soma: soma, valorMedio: vm };
  }

  /**
   * Estatísticas de um drop normalizado em um grau específico do monstro,
   * já aplicando a regra de taxa efetiva (Elixir ucrônico).
   * @param {{pct:Array<number|null>, fixo:boolean}} drop Drop normalizado.
   * @param {number} grade Grau do monstro (1-5).
   * @param {number} valor Valor unitário (Kamas).
   * @param {Array<{mult:number}>} grupo Grupo ativo.
   * @param {object} ctx Contexto de taxa (ver taxaEfetivaDrop).
   * @param {string} nome Nome do item (necessário para a regra do Fragmento).
   * @returns {{taxa:(number|null), ajustada:boolean, st:object}}
   *   taxa = taxa usada (null se o grau não tem dado e não houve ajuste); st = retorno de statsDrop().
   */
  function statsDropPorGrau(drop, grade, valor, grupo, ctx, nome) {
    var taxa = drop.pct[grade - 1];
    var ef = taxaEfetivaDrop(nome, taxa === null ? 0 : taxa, ctx);
    if (ef.ajustada) taxa = ef.taxa;
    var st = statsDrop(Math.max(0, taxa === null ? 0 : taxa), valor, grupo, drop.fixo);
    return { taxa: taxa, ajustada: ef.ajustada, st: st };
  }

  /**
   * Drops esperados por luta de um drop no grau padrão do monstro.
   * @param {object} drop Drop normalizado.
   * @param {{grade:number}} monster Monstro normalizado.
   * @param {Array<{mult:number}>} grupo Grupo ativo.
   * @param {object} ctx Contexto de taxa.
   * @param {Object<string,string>} nomes Mapa idDoItem -> nome (para a regra do Fragmento).
   * @returns {{soma:number, chance:number, taxa:(number|null), ajustada:boolean}}
   *   soma = drops esperados por luta; chance = chance (%) do grupo.
   */
  function expectedSomaDrop(drop, monster, grupo, ctx, nomes) {
    var r = statsDropPorGrau(drop, monster.grade, 0, grupo, ctx, nomes && nomes[drop.objectId]);
    return { soma: r.st.soma, chance: r.st.chanceGrupo, taxa: r.taxa, ajustada: r.ajustada };
  }

  /**
   * Quantidade de lutas necessárias contra um monstro para obter as quantidades desejadas.
   * Regra: é o MAIOR número de lutas entre os itens desejados que o monstro dropa;
   * o resultado é INTEIRO, arredondado para cima (10,1 vira 11). A tolerância 1e-9
   * evita que ruído de ponto flutuante transforme 10,0000000001 em 11.
   * Itens com soma esperada <= 0 são ignorados no máximo.
   * @param {Object<string,*>} wantedMap Mapa idDoItem -> quantidade desejada.
   * @param {object} monster Monstro normalizado.
   * @param {Array<{mult:number}>} grupo Grupo ativo.
   * @param {object} ctx Contexto de taxa.
   * @param {Object<string,string>} nomes Mapa idDoItem -> nome.
   * @returns {number} Inteiro >= 0 (0 se o monstro não dropa nenhum item desejado).
   */
  function fightsForDrop(wantedMap, monster, grupo, ctx, nomes) {
    var n = 0, has = false;
    monster.drops.forEach(function (d) {
      if (wantedMap[d.objectId] === undefined) return;
      var qtd = Math.max(0, numUtil(wantedMap[d.objectId]));
      var ex = expectedSomaDrop(d, monster, grupo, ctx, nomes);
      has = true;
      if (ex.soma <= 0) return;
      var f = qtd / ex.soma;
      if (f > n) n = f;
    });
    return has ? Math.max(0, Math.ceil(n - 1e-9)) : 0;
  }

  /**
   * Resumo de um planejamento (recursos ou craft): lutas por monstro, chances por
   * drop e totais financeiros. Só entram nos totais os monstros SELECIONADOS.
   * @param {{monsters:object[], wanted:Object<string,*>, recipeIds?:Object<string,boolean>}} data
   *   monsters = monstros normalizados; wanted = idDoItem -> quantidade desejada;
   *   recipeIds (opcional, só craft) = ids dos ingredientes da receita; drops fora
   *   dele contam como "extra".
   * @param {Array<{mult:number}>} grupo Grupo ativo.
   * @param {object} ctx Contexto de taxa.
   * @param {Object<string,string>} nomes Mapa idDoItem -> nome.
   * @param {Object<string,*>} prices Mapa idDoItem -> preço unitário (Kamas).
   * @param {Object<string,boolean>} selected Mapa idDoMonstro -> selecionado.
   * @returns {{monsters:Array<{id:*, fights:number, selected:boolean, valorLuta:number,
   *   extraLuta:number, drops:Array<{objectId:*, chance:number, soma:number}>}>,
   *   valorMedio:number, lucroExtra:number}}
   *   valorMedio = soma de (lutas x valor esperado por luta) dos selecionados;
   *   lucroExtra = mesma soma, apenas dos drops fora de recipeIds.
   */
  function planSummaryDrop(data, grupo, ctx, nomes, prices, selected) {
    var totalValor = 0;
    var extraValor = 0;
    var monsters = data.monsters.map(function (m) {
      var n = fightsForDrop(data.wanted, m, grupo, ctx, nomes);
      var lutaValor = 0, lutaExtra = 0;
      var drops = m.drops.map(function (d) {
        var ex = expectedSomaDrop(d, m, grupo, ctx, nomes);
        var valor = Math.max(0, numUtil((prices || {})[d.objectId]));
        var vm = valor * ex.soma;
        lutaValor += vm;
        if (data.recipeIds && data.recipeIds[d.objectId] === undefined) lutaExtra += vm;
        return { objectId: d.objectId, chance: ex.chance, soma: ex.soma };
      });
      var sel = !!(selected && selected[m.id]);
      if (sel) {
        totalValor += n * lutaValor;
        extraValor += n * lutaExtra;
      }
      return { id: m.id, fights: n, selected: sel, valorLuta: lutaValor, extraLuta: lutaExtra, drops: drops };
    });
    return { monsters: monsters, valorMedio: totalValor, lucroExtra: extraValor };
  }

  var DofusProspeccao = {
    ANOMALIA_MAX_DROP: ANOMALIA_MAX_DROP,
    ELIXIR_TAXA_DROP: ELIXIR_TAXA_DROP,
    clampAnomaliaDrop: clampAnomaliaDrop,
    multPPDrop: multPPDrop,
    fatorBonusDrop: fatorBonusDrop,
    multFinalDrop: multFinalDrop,
    isFragmentoAnomaliaDrop: isFragmentoAnomaliaDrop,
    taxaEfetivaDrop: taxaEfetivaDrop,
    grupoAtivoDrop: grupoAtivoDrop,
    chancePctDrop: chancePctDrop,
    statsDrop: statsDrop,
    statsDropPorGrau: statsDropPorGrau,
    expectedSomaDrop: expectedSomaDrop,
    fightsForDrop: fightsForDrop,
    planSummaryDrop: planSummaryDrop
  };

  root.DofusProspeccao = DofusProspeccao;
  if (typeof module !== 'undefined' && module.exports) module.exports = DofusProspeccao;
})(typeof window !== 'undefined' ? window : globalThis);

import { semAcento } from './extratoParsers';

// ════════════════════════════════════════════════════════════════════════
// IDENTIFICAÇÃO AUTOMÁTICA — extrato × lançamentos do sistema
// Critérios: VALOR (exato, mesmo sentido), DATA (tolerância) e DESCRIÇÃO (trechos em comum).
//  • Alta  → vincula sozinho (valor + data próxima + texto em comum, sem ambiguidade)
//  • Média → só sugere (você aceita ou recusa)
// ════════════════════════════════════════════════════════════════════════

const PARASITAS = new Set([
  'PIX', 'TED', 'DOC', 'RECEBIMENTO', 'RECEBIDO', 'ENVIADO', 'PAGAMENTO', 'PAGTO', 'DEBITO', 'CREDITO', 'AUTOMATICO',
  'TRANSFERENCIA', 'LTDA', 'EIRELI', 'DAS', 'DOS', 'COM', 'CARTAO', 'COMPRA', 'DEPOSITO', 'BOLETO', 'CPF', 'CNPJ',
  'PARA', 'MENSALIDADE', 'LOJA', 'REF', 'REFERENTE', 'PGTO', 'PAG', 'ONLINE', 'CONTA', 'EXTRATO',
]);

export const tokens = (texto) => {
  const t = semAcento(texto).toUpperCase().replace(/[0-9]+/g, ' ').replace(/[^A-Z\s]/g, ' ');
  return new Set(t.split(/\s+/).filter(p => p.length >= 3 && !PARASITAS.has(p)));
};

export const diasEntre = (a, b) => Math.abs(Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000));
export const centavos = (v) => Math.round(Number(v || 0) * 100);

// Quanto o texto do extrato "conversa" com o do lançamento (0, 1 ou 2+ trechos em comum)
const textoEmComum = (tokensItem, tokensLanc) => {
  let n = 0;
  tokensItem.forEach(t => { if (tokensLanc.has(t)) n++; });
  return n;
};

const pontuar = (item, lanc) => {
  if (centavos(item.valor) !== centavos(lanc.valorAssinado)) return null;
  const d = diasEntre(item.data, lanc.data);
  if (d > 5) return null;
  const pData = d === 0 ? 35 : d === 1 ? 30 : d <= 3 ? 20 : 8;
  const comum = textoEmComum(item._tok, lanc._tok);
  const pTexto = comum >= 2 ? 25 : comum === 1 ? 15 : 0;
  return { score: 50 + pData + pTexto, dias: d, comum };
};

// itens e lancs já devem vir SEM vínculo. Retorna { altas:[{itemId,lancId,score}], sugestoes: Map(itemId → {lancId,score,dias,comum}) }
export const identificar = (itens, lancs) => {
  const its = itens.map(i => ({ ...i, _tok: tokens(i.descricao) }));
  const ls = lancs.map(l => ({ ...l, _tok: tokens(`${l.descricao || ''} ${l.irmaoNome || ''} ${l.observacoes || ''}`) }));

  const pares = [];
  for (const i of its) for (const l of ls) {
    const p = pontuar(i, l);
    if (p && p.score >= 70) pares.push({ itemId: i.id, lancId: l.id, ...p });
  }
  pares.sort((a, b) => b.score - a.score || a.dias - b.dias);

  // segundo melhor de cada item e de cada lançamento (para detectar ambiguidade)
  const melhores = (chave) => {
    const m = new Map();
    for (const p of pares) {
      const arr = m.get(p[chave]) || [];
      arr.push(p.score);
      m.set(p[chave], arr);
    }
    return m;
  };
  const porItem = melhores('itemId'), porLanc = melhores('lancId');
  const folga = (arr, score) => { const outros = arr.filter(s => s !== undefined); return outros.filter(s => s >= score - 9).length <= 1; };

  const usadosI = new Set(), usadosL = new Set();
  const altas = [];
  for (const p of pares) {
    if (usadosI.has(p.itemId) || usadosL.has(p.lancId)) continue;
    const alta = p.score >= 95 && folga(porItem.get(p.itemId), p.score) && folga(porLanc.get(p.lancId), p.score);
    if (alta) { altas.push(p); usadosI.add(p.itemId); usadosL.add(p.lancId); }
  }

  const sugestoes = new Map();
  for (const p of pares) {
    if (usadosI.has(p.itemId) || usadosL.has(p.lancId) || sugestoes.has(p.itemId)) continue;
    sugestoes.set(p.itemId, p);
  }
  // uma sugestão por lançamento (a de maior pontuação já veio primeiro)
  const lancJa = new Set();
  for (const [itemId, p] of [...sugestoes.entries()]) {
    if (lancJa.has(p.lancId)) sugestoes.delete(itemId); else lancJa.add(p.lancId);
  }
  return { altas, sugestoes };
};

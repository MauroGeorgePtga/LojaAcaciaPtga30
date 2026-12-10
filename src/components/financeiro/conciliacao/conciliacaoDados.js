import { supabase } from '../../../supabaseClient';
import { normalizarTexto } from '../utils/conciliacaoTexto';

// ════════════════════════════════════════════════════════════════════════
// Acesso ao banco — Conciliação Bancária
// Tudo é gravado na hora (nada fica só na tela): sair e voltar continua de onde parou.
// ════════════════════════════════════════════════════════════════════════

const BLOCO = 1000;

const todasPaginas = async (montar) => {
  const out = [];
  for (let de = 0; ; de += BLOCO) {
    const { data, error } = await montar().range(de, de + BLOCO - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < BLOCO) break;
  }
  return out;
};

const emBlocos = (arr, n = 200) => { const r = []; for (let i = 0; i < arr.length; i += n) r.push(arr.slice(i, i + n)); return r; };

export const listarConciliacoes = async () => {
  const { data, error } = await supabase.from('v_conciliacoes_resumo').select('*').order('criado_em', { ascending: false });
  if (error) throw error;
  return data || [];
};

export const buscarRegras = async () => {
  const { data, error } = await supabase.from('conciliacao_regras').select('*').order('id');
  if (error) throw error;
  return data || [];
};
export const criarRegra = async ({ banco, texto, motivo, usuario }) => {
  const { data, error } = await supabase.from('conciliacao_regras').insert([{ banco, texto: normalizarTexto(texto), motivo: motivo || null, criado_por: usuario }]).select();
  if (error) throw error;
  return data?.[0];
};
export const excluirRegra = async (id) => {
  const { data, error } = await supabase.from('conciliacao_regras').delete().eq('id', id).select();
  if (error) throw error;
  if (!data?.length) throw new Error('Sem permissão para excluir a regra.');
};

// Linhas desse banco já importadas antes (mesma chave) dentro do período
export const chavesJaImportadas = async (banco, ini, fim) => {
  const linhas = await todasPaginas(() => supabase.from('conciliacao_itens').select('chave, id').eq('banco', banco).gte('data', ini).lte('data', fim).order('id'));
  return new Set(linhas.map(l => l.chave));
};

export const criarConciliacao = async ({ banco, ini, fim, arquivo, linhas, usuario }) => {
  const { data: c, error } = await supabase.from('conciliacoes').insert([{ banco, periodo_ini: ini, periodo_fim: fim, arquivo_nome: arquivo, criado_por: usuario }]).select().single();
  if (error) throw error;
  try {
    for (const bloco of emBlocos(linhas, 400)) {
      const { error: e2 } = await supabase.from('conciliacao_itens').insert(bloco.map(l => ({
        conciliacao_id: c.id, banco, ordem: l.ordem, data: l.data, descricao: l.descricao, documento: l.documento || null,
        valor: l.valor, saldo: l.saldo, chave: l.chave, ignorado: !!l.ignorar, motivo_ignorar: l.ignorar ? (l.motivoIgnorar || null) : null,
      })));
      if (e2) throw e2;
    }
  } catch (e) {
    await supabase.from('conciliacoes').delete().eq('id', c.id); // não deixa importação pela metade
    throw e;
  }
  return c;
};

const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().substring(0, 10); };

// Lançamentos que mexem no banco (mesma regra do saldo bancário do sistema)
const buscarLancamentos = async (ini, fim) => {
  const de = somaDias(ini, -5), ate = somaDias(fim, 5);
  const dados = await todasPaginas(() => supabase.from('lancamentos_loja')
    .select('id, tipo, valor, descricao, observacoes, data_pagamento, tipo_pagamento, status, eh_transferencia_interna, origem_irmao_id, categorias_financeiras(nome, tipo), irmaos(nome)')
    .eq('status', 'pago').gte('data_pagamento', de).lte('data_pagamento', ate).order('id'));
  return dados.filter(l => {
    if (!l.data_pagamento || l.tipo_pagamento === 'dinheiro' || l.tipo_pagamento === 'compensacao') return false;
    const tipo = l.categorias_financeiras?.tipo || l.tipo;
    if (l.eh_transferencia_interna && tipo !== 'receita') return false; // depósito entra no banco; o resto da transferência não
    if (normalizarTexto(l.categorias_financeiras?.nome || '').includes('AJUSTE INTERNO')) return false; // só informativo, não mexe no banco
    return true;
  }).map(l => {
    const tipo = l.categorias_financeiras?.tipo || l.tipo;
    const valor = parseFloat(l.valor || 0);
    return {
      id: l.id, data: l.data_pagamento, descricao: l.descricao || '', observacoes: l.observacoes || '',
      irmaoNome: l.irmaos?.nome || '', categoria: l.categorias_financeiras?.nome || '', forma: l.tipo_pagamento,
      valorAssinado: tipo === 'receita' ? valor : -valor, tronco: normalizarTexto(l.categorias_financeiras?.nome || '').includes('TRONCO'),
    };
  });
};

export const carregarConciliacao = async (id) => {
  const { data: c, error } = await supabase.from('conciliacoes').select('*').eq('id', id).single();
  if (error) throw error;
  const [itens, vinculos, lancs] = await Promise.all([
    todasPaginas(() => supabase.from('conciliacao_itens').select('*').eq('conciliacao_id', id).order('data').order('ordem')),
    todasPaginas(() => supabase.from('conciliacao_vinculos').select('*').eq('conciliacao_id', id).order('id')),
    buscarLancamentos(c.periodo_ini, c.periodo_fim),
  ]);
  // lançamentos já conciliados em OUTRA conciliação não voltam para a lista
  const ids = lancs.map(l => l.id);
  const emOutras = new Set();
  for (const bloco of emBlocos(ids, 200)) {
    const { data, error: e } = await supabase.from('conciliacao_vinculos').select('lancamento_id, conciliacao_id').in('lancamento_id', bloco).neq('conciliacao_id', id);
    if (e) throw e;
    (data || []).forEach(v => emOutras.add(v.lancamento_id));
  }
  return { conciliacao: c, itens, vinculos, lancamentos: lancs.filter(l => !emOutras.has(l.id)) };
};

const novoGrupo = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export const vincular = async (conciliacaoId, itemIds, lancIds, metodo, confianca = null) => {
  const grupo = novoGrupo();
  const linhas = [
    ...itemIds.map(i => ({ conciliacao_id: conciliacaoId, grupo, item_id: i, lancamento_id: null, metodo, confianca })),
    ...lancIds.map(l => ({ conciliacao_id: conciliacaoId, grupo, item_id: null, lancamento_id: l, metodo, confianca })),
  ];
  const { error } = await supabase.from('conciliacao_vinculos').insert(linhas);
  if (error) throw new Error(error.code === '23505' ? 'Um desses registros já está vinculado (talvez em outra conciliação).' : error.message);
  return grupo;
};

export const vincularVarios = async (conciliacaoId, pares, metodo, confianca) => {
  if (!pares.length) return;
  const linhas = [];
  pares.forEach(p => {
    const grupo = novoGrupo();
    linhas.push({ conciliacao_id: conciliacaoId, grupo, item_id: p.itemId, lancamento_id: null, metodo, confianca });
    linhas.push({ conciliacao_id: conciliacaoId, grupo, item_id: null, lancamento_id: p.lancId, metodo, confianca });
  });
  for (const bloco of emBlocos(linhas, 400)) {
    const { error } = await supabase.from('conciliacao_vinculos').insert(bloco);
    if (error) throw error;
  }
};

export const desvincular = async (conciliacaoId, grupo) => {
  const { data, error } = await supabase.from('conciliacao_vinculos').delete().eq('conciliacao_id', conciliacaoId).eq('grupo', grupo).select();
  if (error) throw error;
  if (!data?.length) throw new Error('Não foi possível desfazer o vínculo (sem permissão?).');
};

export const ignorarItens = async (itemIds, motivo, ignorar = true) => {
  for (const bloco of emBlocos(itemIds, 200)) {
    const { data, error } = await supabase.from('conciliacao_itens')
      .update({ ignorado: ignorar, motivo_ignorar: ignorar ? (motivo || null) : null }).in('id', bloco).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Não foi possível atualizar as linhas (sem permissão?).');
  }
};

const atualizar = async (id, campos) => {
  const { data, error } = await supabase.from('conciliacoes').update({ ...campos, atualizado_em: new Date().toISOString() }).eq('id', id).select();
  if (error) throw error;
  if (!data?.length) throw new Error('Não foi possível atualizar a conciliação (sem permissão?).');
  return data[0];
};
export const finalizarConciliacao = (id, usuario, observacoes) => atualizar(id, { status: 'finalizada', finalizado_em: new Date().toISOString(), finalizado_por: usuario, observacoes: observacoes || null });
export const reabrirConciliacao = (id) => atualizar(id, { status: 'em_andamento', finalizado_em: null, finalizado_por: null });
export const tocarConciliacao = (id) => atualizar(id, {});

export const excluirConciliacao = async (id) => {
  const { data, error } = await supabase.from('conciliacoes').delete().eq('id', id).select();
  if (error) throw error;
  if (!data?.length) throw new Error('Não foi possível excluir (sem permissão?).');
};

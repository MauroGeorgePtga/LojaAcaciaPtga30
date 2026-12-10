import { useCallback, useEffect, useMemo, useState } from 'react';
import ModalBase from '../components/ModalBase';
import { identificar, centavos } from '../utils/conciliacaoMatch';
import { nomeBanco } from '../utils/extratoParsers';
import { normalizarTexto } from '../utils/conciliacaoTexto';
import { safeConfirm } from '../../../utils/confirmHelper';
import {
  carregarConciliacao, vincular, vincularVarios, desvincular, ignorarItens, criarRegra,
  finalizarConciliacao, reabrirConciliacao,
} from './conciliacaoDados';
import { arred, btn, btnLeve, chip, cor, dataBR, dataHoraBR, inp, lab, moeda } from './estilos';

// Estrutura derivada (pura): grupos de vínculos, pendências e sugestões
const montar = (dados) => {
  const { itens, vinculos, lancamentos } = dados;
  const itemPorId = new Map(itens.map(i => [i.id, i]));
  const lancPorId = new Map(lancamentos.map(l => [l.id, l]));
  const gruposMap = new Map();
  vinculos.forEach(v => {
    const g = gruposMap.get(v.grupo) || { grupo: v.grupo, itemIds: [], lancIds: [], metodo: v.metodo, confianca: v.confianca };
    if (v.item_id != null) g.itemIds.push(v.item_id); else g.lancIds.push(v.lancamento_id);
    gruposMap.set(v.grupo, g);
  });
  const grupos = [...gruposMap.values()];
  const itemGrupo = new Set(), lancGrupo = new Set();
  grupos.forEach(g => { g.itemIds.forEach(i => itemGrupo.add(i)); g.lancIds.forEach(l => lancGrupo.add(l)); });
  const pendItens = itens.filter(i => !i.ignorado && !itemGrupo.has(i.id)).map(i => ({ ...i, valor: Number(i.valor) }));
  const pendLancs = lancamentos.filter(l => !lancGrupo.has(l.id));
  const ignorados = itens.filter(i => i.ignorado);
  return { itemPorId, lancPorId, grupos, pendItens, pendLancs, ignorados };
};

const cabCol = { fontSize: '0.7rem', fontWeight: 800, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' };

function CelulaItem({ item, sel, onToggle, desabilitado, esmaecer }) {
  const v = Number(item.valor);
  return (
    <div onClick={onToggle && !desabilitado ? () => onToggle(item.id) : undefined}
      style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', padding: '0.4rem 0.55rem', borderRadius: 'var(--radius-md)', cursor: onToggle && !desabilitado ? 'pointer' : 'default',
        background: sel ? `${cor.azul}22` : 'transparent', border: sel ? `1px solid ${cor.azul}` : '1px solid transparent', opacity: esmaecer ? 0.6 : 1 }}>
      {onToggle && !desabilitado && <input type="checkbox" checked={!!sel} readOnly style={{ marginTop: '0.2rem' }} />}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{dataBR(item.data)}{item.documento ? ` · ${String(item.documento).slice(0, 18)}` : ''}</div>
        <div title={item.descricao} style={{ fontSize: '0.8rem', color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.descricao}</div>
        {item.ignorado && <span style={chip(cor.cinza)}>ignorada{item.motivo_ignorar ? `: ${item.motivo_ignorar}` : ''}</span>}
      </div>
      <div style={{ fontWeight: 800, fontSize: '0.85rem', color: v < 0 ? cor.vermelho : cor.verde, whiteSpace: 'nowrap' }}>{moeda(v)}</div>
    </div>
  );
}

function CelulaLanc({ l, sel, onToggle, desabilitado }) {
  const v = l.valorAssinado;
  return (
    <div onClick={onToggle && !desabilitado ? () => onToggle(l.id) : undefined}
      style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', padding: '0.4rem 0.55rem', borderRadius: 'var(--radius-md)', cursor: onToggle && !desabilitado ? 'pointer' : 'default',
        background: sel ? `${cor.azul}22` : 'transparent', border: sel ? `1px solid ${cor.azul}` : '1px solid transparent' }}>
      {onToggle && !desabilitado && <input type="checkbox" checked={!!sel} readOnly style={{ marginTop: '0.2rem' }} />}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{dataBR(l.data)} · {l.forma}{l.tronco ? ' · Tronco' : ''}</div>
        <div title={`${l.descricao} ${l.observacoes}`} style={{ fontSize: '0.8rem', color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {l.irmaoNome ? `${l.irmaoNome} — ` : ''}{l.descricao || l.categoria}
        </div>
        {l.categoria && <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>{l.categoria}</div>}
      </div>
      <div style={{ fontWeight: 800, fontSize: '0.85rem', color: v < 0 ? cor.vermelho : cor.verde, whiteSpace: 'nowrap' }}>{moeda(v)}</div>
    </div>
  );
}

export default function TelaConciliacao({ conciliacaoId, autoAoAbrir, userData, onVoltar, showSuccess, showError }) {
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [aba, setAba] = useState('todos');
  const [busca, setBusca] = useState('');
  const [selI, setSelI] = useState(new Set());
  const [selL, setSelL] = useState(new Set());
  const [recusadas, setRecusadas] = useState(new Set());
  const [modalIgnorar, setModalIgnorar] = useState(false);
  const [modalFinalizar, setModalFinalizar] = useState(false);
  const [motivo, setMotivo] = useState('Tarifa bancária');
  const [regraSempre, setRegraSempre] = useState(false);
  const [regraTexto, setRegraTexto] = useState('');
  const [obs, setObs] = useState('');

  const c = dados?.conciliacao;
  const finalizada = c?.status === 'finalizada';
  const der = useMemo(() => (dados ? montar(dados) : null), [dados]);
  const sug = useMemo(() => {
    if (!der) return new Map();
    return identificar(der.pendItens, der.pendLancs).sugestoes;
  }, [der]);
  const sugestoesAtivas = useMemo(() => [...sug.entries()].filter(([id]) => !recusadas.has(id)), [sug, recusadas]);

  const recarregar = useCallback(async () => {
    const r = await carregarConciliacao(conciliacaoId);
    setDados(r);
    return r;
  }, [conciliacaoId]);

  // abre e, na primeira vez após importar, já vincula o que for certeza (alta)
  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        setCarregando(true);
        let r = await carregarConciliacao(conciliacaoId);
        if (!ativo) return;
        if (autoAoAbrir && r.vinculos.length === 0) {
          const d = montar(r);
          const { altas } = identificar(d.pendItens, d.pendLancs);
          if (altas.length) {
            await vincularVarios(conciliacaoId, altas, 'auto', 'alta');
            r = await carregarConciliacao(conciliacaoId);
            showSuccess?.(`${altas.length} linha(s) vinculada(s) automaticamente.`);
          }
        }
        if (ativo) setDados(r);
      } catch (e) {
        console.error(e); showError?.('Erro ao abrir a conciliação: ' + e.message);
      } finally { if (ativo) setCarregando(false); }
    })();
    return () => { ativo = false; };
  }, [conciliacaoId]); // eslint-disable-line react-hooks/exhaustive-deps

  const executar = async (fn, okMsg) => {
    setOcupado(true);
    try { await fn(); await recarregar(); if (okMsg) showSuccess?.(okMsg); }
    catch (e) { console.error(e); showError?.(e.message || 'Erro na operação.'); try { await recarregar(); } catch { /* mantém tela */ } }
    finally { setOcupado(false); }
  };

  const toggle = (setFn) => (id) => setFn(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const limparSel = () => { setSelI(new Set()); setSelL(new Set()); };

  const somaI = der ? [...selI].reduce((s, id) => s + Number(der.itemPorId.get(id)?.valor || 0), 0) : 0;
  const somaL = der ? [...selL].reduce((s, id) => s + Number(der.lancPorId.get(id)?.valorAssinado || 0), 0) : 0;
  const diferenca = arred(somaI - somaL);

  const acaoVincular = async () => {
    if (!selI.size || !selL.size) return;
    if (centavos(diferenca) !== 0 && !safeConfirm(`A diferença entre extrato e sistema é de ${moeda(diferenca)}. Vincular mesmo assim?`)) return;
    await executar(async () => { await vincular(conciliacaoId, [...selI], [...selL], 'manual'); limparSel(); }, 'Vinculado.');
  };

  const aceitarSugestao = (itemId, lancId) => executar(() => vincular(conciliacaoId, [itemId], [lancId], 'sugestao', 'media'), 'Sugestão aceita.');
  const aceitarTodas = async () => {
    if (!sugestoesAtivas.length) return;
    if (!safeConfirm(`Aceitar as ${sugestoesAtivas.length} sugestões de uma vez? Confira antes se fizer sentido.`)) return;
    await executar(() => vincularVarios(conciliacaoId, sugestoesAtivas.map(([itemId, p]) => ({ itemId, lancId: p.lancId })), 'sugestao', 'media'), 'Sugestões aceitas.');
  };
  const rodarIdentificacao = () => executar(async () => {
    const { altas } = identificar(der.pendItens, der.pendLancs);
    if (!altas.length) { showSuccess?.('Nenhuma identificação nova com certeza alta. Veja as sugestões.'); return; }
    await vincularVarios(conciliacaoId, altas, 'auto', 'alta');
    showSuccess?.(`${altas.length} linha(s) vinculada(s) automaticamente.`);
  });
  const acaoDesvincular = (grupo) => {
    if (!safeConfirm('Desfazer este vínculo?')) return;
    executar(() => desvincular(conciliacaoId, grupo), 'Vínculo desfeito.');
  };

  const abrirIgnorar = () => {
    const primeiro = der.itemPorId.get([...selI][0]);
    setRegraTexto(normalizarTexto(primeiro?.descricao || '').replace(/[0-9./-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40));
    setRegraSempre(false); setMotivo('Tarifa bancária'); setModalIgnorar(true);
  };
  const confirmarIgnorar = () => executar(async () => {
    await ignorarItens([...selI], motivo, true);
    if (regraSempre && regraTexto.trim()) await criarRegra({ banco: c.banco, texto: regraTexto, motivo, usuario: userData?.email });
    limparSel(); setModalIgnorar(false);
  }, 'Linhas ignoradas.');
  const reativar = (id) => executar(() => ignorarItens([id], null, false), 'Linha reativada.');

  const confirmarFinalizar = () => executar(async () => { await finalizarConciliacao(conciliacaoId, userData?.email, obs); setModalFinalizar(false); }, 'Conciliação finalizada.');
  const reabrir = () => executar(() => reabrirConciliacao(conciliacaoId), 'Conciliação reaberta.');

  if (carregando || !dados || !der) return <div style={{ padding: '2rem', color: 'var(--color-text-muted)' }}>⏳ Carregando conciliação…</div>;

  // ── linhas da grade ──────────────────────────────────────────────────
  const termo = normalizarTexto(busca);
  const casaBusca = (txt, valor) => !termo || normalizarTexto(txt).includes(termo) || (valor != null && moeda(valor).replace(/\s/g, '').includes(busca.replace(/\s/g, '')));

  const linhas = [];
  der.grupos.forEach(g => {
    const its = g.itemIds.map(id => der.itemPorId.get(id)).filter(Boolean);
    const ls = g.lancIds.map(id => der.lancPorId.get(id)).filter(Boolean);
    const data = [...its.map(i => i.data), ...ls.map(l => l.data)].sort()[0];
    linhas.push({ tipo: 'grupo', data, its, ls, g });
  });
  const itensComSug = new Set(), lancsComSug = new Set();
  sugestoesAtivas.forEach(([itemId, p]) => {
    const it = der.pendItens.find(i => i.id === itemId); const l = der.lancPorId.get(p.lancId);
    if (it && l) { itensComSug.add(itemId); lancsComSug.add(p.lancId); linhas.push({ tipo: 'sug', data: it.data, its: [it], ls: [l], p }); }
  });
  der.pendItens.filter(i => !itensComSug.has(i.id)).forEach(i => linhas.push({ tipo: 'item', data: i.data, its: [i], ls: [] }));
  der.pendLancs.filter(l => !lancsComSug.has(l.id)).forEach(l => linhas.push({ tipo: 'lanc', data: l.data, its: [], ls: [l] }));
  der.ignorados.forEach(i => linhas.push({ tipo: 'ign', data: i.data, its: [i], ls: [] }));
  const ordemTipo = { grupo: 0, sug: 1, item: 2, lanc: 3, ign: 4 };
  linhas.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : ordemTipo[a.tipo] - ordemTipo[b.tipo]));

  const visiveis = linhas.filter(r => {
    if (aba === 'conferidos' && r.tipo !== 'grupo') return false;
    if (aba === 'sugestoes' && r.tipo !== 'sug') return false;
    if (aba === 'ignorados' && r.tipo !== 'ign') return false;
    if (aba === 'todos' && r.tipo === 'ign') return false;
    const txt = [...r.its.map(i => i.descricao), ...r.ls.map(l => `${l.descricao} ${l.irmaoNome} ${l.categoria}`)].join(' ');
    const val = r.its[0] ? Number(r.its[0].valor) : r.ls[0]?.valorAssinado;
    return casaBusca(txt, val);
  });

  const pendI = der.pendItens.filter(i => casaBusca(i.descricao, Number(i.valor)));
  const pendL = der.pendLancs.filter(l => casaBusca(`${l.descricao} ${l.irmaoNome} ${l.categoria}`, l.valorAssinado));

  const totais = {
    conc: der.grupos.length, sug: sugestoesAtivas.length, pendI: der.pendItens.length, pendL: der.pendLancs.length, ign: der.ignorados.length,
    valPendI: arred(der.pendItens.reduce((s, i) => s + i.valor, 0)), valPendL: arred(der.pendLancs.reduce((s, l) => s + l.valorAssinado, 0)),
  };
  const abas = [['todos', 'Todos'], ['conferidos', `Conferidos (${totais.conc})`], ['sugestoes', `Sugestões (${totais.sug})`], ['pendentes', `Pendentes (${totais.pendI + totais.pendL})`], ['ignorados', `Ignorados (${totais.ign})`]];
  const desab = finalizada || ocupado;

  const statusCentro = (r) => {
    if (r.tipo === 'grupo') {
      const auto = r.g.metodo === 'auto';
      return (<>
        <span style={chip(auto ? cor.verde : cor.azul)}>{auto ? '✔ Automático' : r.g.metodo === 'sugestao' ? '✔ Sugestão aceita' : '🔗 Manual'}</span>
        {r.its.length + r.ls.length > 2 && <span style={{ fontSize: '0.65rem', color: 'var(--color-text-muted)' }}>{r.its.length}×{r.ls.length}</span>}
        {!desab && <button title="Desfazer vínculo" style={{ ...btnLeve, padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => acaoDesvincular(r.g.grupo)}>Desfazer</button>}
      </>);
    }
    if (r.tipo === 'sug') {
      return (<>
        <span style={chip(cor.ambar)}>? Sugestão</span>
        {!desab && <div style={{ display: 'flex', gap: '0.25rem' }}>
          <button title="Aceitar" style={{ ...btn(cor.verde), padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => aceitarSugestao(r.its[0].id, r.ls[0].id)}>✔</button>
          <button title="Recusar sugestão" style={{ ...btnLeve, padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => setRecusadas(prev => new Set(prev).add(r.its[0].id))}>✖</button>
        </div>}
      </>);
    }
    if (r.tipo === 'ign') return (<>
      <span style={chip(cor.cinza)}>ignorada</span>
      {!desab && <button style={{ ...btnLeve, padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => reativar(r.its[0].id)}>Reativar</button>}
    </>);
    return <span style={chip(cor.cinza)}>sem par</span>;
  };
  const fundo = { grupo: `${cor.verde}14`, sug: `${cor.ambar}1f`, item: 'transparent', lanc: 'transparent', ign: 'transparent' };
  const borda = { grupo: cor.verde, sug: cor.ambar, item: cor.cinza, lanc: cor.cinza, ign: cor.cinza };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', paddingBottom: selI.size + selL.size ? '5rem' : 0 }}>
      {/* Cabeçalho */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button style={btnLeve} onClick={onVoltar}>← Voltar</button>
          <div>
            <div style={{ fontWeight: 800, color: 'var(--color-text)' }}>🏦 {nomeBanco(c.banco)} · {dataBR(c.periodo_ini)} a {dataBR(c.periodo_fim)}</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{c.arquivo_nome} · {finalizada ? `finalizada em ${dataHoraBR(c.finalizado_em)}` : 'em andamento — tudo é salvo automaticamente'}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {!finalizada && <button style={btnLeve} disabled={ocupado} onClick={rodarIdentificacao}>🔄 Identificar automaticamente</button>}
          {!finalizada && sugestoesAtivas.length > 0 && <button style={btn(cor.ambar)} disabled={ocupado} onClick={aceitarTodas}>✔ Aceitar sugestões ({sugestoesAtivas.length})</button>}
          {!finalizada && <button style={btn(cor.verde)} disabled={ocupado} onClick={() => { setObs(c.observacoes || ''); setModalFinalizar(true); }}>✅ Finalizar</button>}
          {finalizada && <button style={btnLeve} disabled={ocupado} onClick={reabrir}>↩ Reabrir</button>}
        </div>
      </div>

      {/* Resumo */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.8rem' }}>
        <span style={chip(cor.verde)}>{totais.conc} conferidos</span>
        <span style={chip(cor.ambar)}>{totais.sug} sugestões</span>
        <span style={chip(cor.vermelho)}>{totais.pendI} do extrato sem par ({moeda(totais.valPendI)})</span>
        <span style={chip(cor.vermelho)}>{totais.pendL} do sistema sem par ({moeda(totais.valPendL)})</span>
        <span style={chip(cor.cinza)}>{totais.ign} ignoradas</span>
      </div>

      {/* Abas + busca */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
          {abas.map(([k, rot]) => (
            <button key={k} onClick={() => setAba(k)} style={{ ...btnLeve, background: aba === k ? 'var(--color-accent)' : 'var(--color-surface-2)', color: aba === k ? '#fff' : 'var(--color-text)' }}>{rot}</button>
          ))}
        </div>
        <input style={{ ...inp, maxWidth: '260px' }} placeholder="🔎 Buscar texto ou valor" value={busca} onChange={e => setBusca(e.target.value)} />
      </div>

      {/* Grade em duas colunas */}
      {aba === 'pendentes' ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.8rem' }}>
          {[['EXTRATO DO BANCO', pendI, 'i'], ['SISTEMA (LANÇAMENTOS)', pendL, 'l']].map(([titulo, lista, k]) => (
            <div key={k} style={{ ...{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)' }, padding: '0.6rem' }}>
              <div style={{ ...cabCol, padding: '0.2rem 0.4rem 0.5rem' }}>{titulo} — {lista.length} sem par</div>
              <div style={{ maxHeight: '58vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                {lista.length === 0 && <div style={{ padding: '1rem', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Nada pendente aqui. 🎉</div>}
                {k === 'i' ? lista.map(i => <CelulaItem key={i.id} item={i} sel={selI.has(i.id)} onToggle={toggle(setSelI)} desabilitado={desab} />)
                  : lista.map(l => <CelulaLanc key={l.id} l={l} sel={selL.has(l.id)} onToggle={toggle(setSelL)} desabilitado={desab} />)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', padding: '0.6rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 1fr', gap: '0.5rem', padding: '0.2rem 0.4rem 0.5rem' }}>
            <div style={cabCol}>Extrato do banco ({nomeBanco(c.banco)})</div><div style={{ ...cabCol, textAlign: 'center' }}>Situação</div><div style={cabCol}>Sistema (lançamentos)</div>
          </div>
          <div style={{ maxHeight: '62vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            {visiveis.length === 0 && <div style={{ padding: '1.2rem', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Nenhum registro nesta visão.</div>}
            {visiveis.map((r, idx) => (
              <div key={`${r.tipo}-${r.g?.grupo || r.its[0]?.id || r.ls[0]?.id}-${idx}`}
                style={{ display: 'grid', gridTemplateColumns: '1fr 120px 1fr', gap: '0.5rem', alignItems: 'center', background: fundo[r.tipo], borderLeft: `3px solid ${borda[r.tipo]}`, borderRadius: 'var(--radius-md)', padding: '0.15rem 0' }}>
                <div>{r.its.map(i => <CelulaItem key={i.id} item={i} sel={selI.has(i.id)} onToggle={r.tipo === 'item' ? toggle(setSelI) : null} desabilitado={desab} esmaecer={r.tipo === 'ign'} />)}</div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem' }}>{statusCentro(r)}</div>
                <div>{r.ls.map(l => <CelulaLanc key={l.id} l={l} sel={selL.has(l.id)} onToggle={r.tipo === 'lanc' ? toggle(setSelL) : null} desabilitado={desab} />)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {!finalizada && <div style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>Para juntar manualmente: marque a(s) linha(s) do extrato e a(s) do sistema (aba "Todos" ou "Pendentes") e use a barra que aparece embaixo.</div>}

      {/* Barra de vínculo manual */}
      {!finalizada && (selI.size + selL.size > 0) && (
        <div style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: '1rem', zIndex: 40, background: 'var(--color-surface)', border: '1px solid var(--color-accent)', borderRadius: 'var(--radius-xl)', padding: '0.7rem 1rem', boxShadow: '0 12px 40px rgba(0,0,0,0.45)', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', maxWidth: '95vw' }}>
          <span style={{ fontSize: '0.82rem' }}>Extrato: <b>{selI.size}</b> = <b>{moeda(somaI)}</b></span>
          <span style={{ fontSize: '0.82rem' }}>Sistema: <b>{selL.size}</b> = <b>{moeda(somaL)}</b></span>
          <span style={{ fontSize: '0.82rem', color: selI.size && selL.size ? (centavos(diferenca) === 0 ? cor.verde : cor.vermelho) : 'var(--color-text-muted)', fontWeight: 800 }}>Diferença {moeda(diferenca)}</span>
          <button style={btn(cor.verde, !selI.size || !selL.size || ocupado)} disabled={!selI.size || !selL.size || ocupado} onClick={acaoVincular}>🔗 Vincular</button>
          <button style={btn(cor.cinza, !selI.size || ocupado)} disabled={!selI.size || ocupado} onClick={abrirIgnorar}>🚫 Ignorar extrato</button>
          <button style={btnLeve} onClick={limparSel}>Limpar</button>
        </div>
      )}

      {/* Ignorar */}
      <ModalBase aberto={modalIgnorar} onFechar={() => setModalIgnorar(false)} titulo={`🚫 Ignorar ${selI.size} linha(s) do extrato`} tamanho="lg">
        <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <div><label style={lab}>Motivo</label>
            <select style={inp} value={motivo} onChange={e => setMotivo(e.target.value)}>
              {['Tarifa bancária', 'Aplicação/resgate automático', 'Juros / IOF', 'Movimento fora do financeiro da Loja', 'Outro'].map(m => <option key={m}>{m}</option>)}
            </select></div>
          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem' }}>
            <input type="checkbox" checked={regraSempre} onChange={e => setRegraSempre(e.target.checked)} /> Ignorar sempre (nas próximas importações do {nomeBanco(c.banco)}) linhas com este trecho:
          </label>
          {regraSempre && <input style={inp} value={regraTexto} onChange={e => setRegraTexto(e.target.value)} placeholder="trecho da descrição" />}
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
            <button style={btnLeve} onClick={() => setModalIgnorar(false)}>Cancelar</button>
            <button style={btn(cor.cinza, ocupado)} disabled={ocupado} onClick={confirmarIgnorar}>Ignorar</button>
          </div>
        </div>
      </ModalBase>

      {/* Finalizar */}
      <ModalBase aberto={modalFinalizar} onFechar={() => setModalFinalizar(false)} titulo="✅ Finalizar conciliação" tamanho="lg">
        <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem', fontSize: '0.88rem', color: 'var(--color-text)' }}>
          <div>✔ {totais.conc} conferidos · ? {totais.sug} sugestões não aceitas · 🚫 {totais.ign} ignoradas</div>
          <div style={{ color: (totais.pendI + totais.pendL) ? cor.vermelho : cor.verde }}>
            {totais.pendI} linha(s) do extrato sem par ({moeda(totais.valPendI)}) e {totais.pendL} lançamento(s) do sistema sem par ({moeda(totais.valPendL)}).
          </div>
          {(totais.pendI + totais.pendL) > 0 && <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>Dá para finalizar com pendências; elas ficam registradas e você pode reabrir depois.</div>}
          <div><label style={lab}>Observações (opcional)</label><textarea style={inp} rows={3} value={obs} onChange={e => setObs(e.target.value)} /></div>
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
            <button style={btnLeve} onClick={() => setModalFinalizar(false)}>Cancelar</button>
            <button style={btn(cor.verde, ocupado)} disabled={ocupado} onClick={confirmarFinalizar}>Finalizar</button>
          </div>
        </div>
      </ModalBase>
    </div>
  );
}

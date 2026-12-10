import { useCallback, useEffect, useState } from 'react';
import ModalBase from './components/ModalBase';
import ModalNovaImportacao from './conciliacao/ModalNovaImportacao';
import TelaConciliacao from './conciliacao/TelaConciliacao';
import { BANCOS, nomeBanco } from './utils/extratoParsers';
import { buscarRegras, criarRegra, excluirConciliacao, excluirRegra, listarConciliacoes } from './conciliacao/conciliacaoDados';
import { safeConfirm } from '../../utils/confirmHelper';
import { btn, btnLeve, card, chip, cor, dataBR, dataHoraBR, inp, lab } from './conciliacao/estilos';

// ════════════════════════════════════════════════════════════════════════
// CONCILIAÇÃO BANCÁRIA (só versão PC) — lista de conciliações + tela de conferência
// Acesso: quem edita o financeiro (Admin, Venerável e Tesoureiro).
// ════════════════════════════════════════════════════════════════════════

function ModalRegras({ aberto, onFechar, userData, showError, showSuccess }) {
  const [regras, setRegras] = useState([]);
  const [banco, setBanco] = useState('sicredi');
  const [texto, setTexto] = useState('');
  const [motivo, setMotivo] = useState('');

  const carregar = useCallback(() => buscarRegras().then(setRegras).catch(e => showError?.('Erro ao carregar regras: ' + e.message)), [showError]);
  useEffect(() => { if (aberto) carregar(); }, [aberto, carregar]);

  const adicionar = async () => {
    if (!texto.trim()) return;
    try { await criarRegra({ banco, texto, motivo, usuario: userData?.email }); setTexto(''); setMotivo(''); await carregar(); showSuccess?.('Regra criada.'); }
    catch (e) { showError?.('Erro ao criar regra: ' + e.message); }
  };
  const remover = async (id) => {
    if (!safeConfirm('Excluir esta regra?')) return;
    try { await excluirRegra(id); await carregar(); } catch (e) { showError?.(e.message); }
  };

  return (
    <ModalBase aberto={aberto} onFechar={onFechar} titulo="🚫 Regras de “ignorar sempre”" tamanho="2xl">
      <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>Linhas do extrato cuja descrição tenha o trecho abaixo entram já como ignoradas nas próximas importações. (No Banco do Brasil, “BB Rende Fácil” já é ignorado automaticamente.)</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 2fr auto', gap: '0.5rem', alignItems: 'end' }}>
          <div><label style={lab}>Banco</label><select style={inp} value={banco} onChange={e => setBanco(e.target.value)}>{BANCOS.map(b => <option key={b.id} value={b.id}>{b.nome}</option>)}</select></div>
          <div><label style={lab}>Trecho da descrição</label><input style={inp} value={texto} onChange={e => setTexto(e.target.value)} placeholder="ex.: TARIFA" /></div>
          <div><label style={lab}>Motivo</label><input style={inp} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="ex.: Tarifa bancária" /></div>
          <button style={btn(cor.verde, !texto.trim())} disabled={!texto.trim()} onClick={adicionar}>Adicionar</button>
        </div>
        <div style={{ maxHeight: '260px', overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)' }}>
          {regras.length === 0 && <div style={{ padding: '0.8rem', fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Nenhuma regra cadastrada.</div>}
          {regras.map(r => (
            <div key={r.id} style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', padding: '0.45rem 0.7rem', borderTop: '1px solid var(--color-border)', fontSize: '0.82rem', color: 'var(--color-text)' }}>
              <span style={chip(cor.azul)}>{nomeBanco(r.banco)}</span><b style={{ flex: 1 }}>{r.texto}</b><span style={{ color: 'var(--color-text-muted)' }}>{r.motivo}</span>
              <button style={{ ...btnLeve, padding: '0.15rem 0.5rem' }} onClick={() => remover(r.id)}>✖</button>
            </div>
          ))}
        </div>
      </div>
    </ModalBase>
  );
}

export default function ConciliacaoBancaria({ userData, permissoes, showSuccess, showError }) {
  const podeEditar = !!permissoes?.canEditFinancial;
  const [lista, setLista] = useState([]);
  const [loading, setLoading] = useState(true);
  const [abertaId, setAbertaId] = useState(null);
  const [primeiraVez, setPrimeiraVez] = useState(false);
  const [modalNova, setModalNova] = useState(false);
  const [modalRegras, setModalRegras] = useState(false);

  const carregar = useCallback(async () => {
    try { setLoading(true); setLista(await listarConciliacoes()); }
    catch (e) { console.error(e); showError?.('Erro ao carregar conciliações: ' + e.message); }
    finally { setLoading(false); }
  }, [showError]);

  useEffect(() => { if (podeEditar && !abertaId) carregar(); }, [podeEditar, abertaId, carregar]);

  if (!podeEditar) return <div style={{ padding: '2rem', color: 'var(--color-text-muted)' }}>Você não tem permissão para a Conciliação Bancária.</div>;

  if (abertaId) {
    return <TelaConciliacao conciliacaoId={abertaId} autoAoAbrir={primeiraVez} userData={userData}
      onVoltar={() => { setAbertaId(null); setPrimeiraVez(false); }} showSuccess={showSuccess} showError={showError} />;
  }

  const excluir = async (c) => {
    if (!safeConfirm(`Excluir a conciliação ${nomeBanco(c.banco)} (${dataBR(c.periodo_ini)} a ${dataBR(c.periodo_fim)})? Os vínculos feitos nela serão desfeitos. Os lançamentos do sistema NÃO são alterados.`)) return;
    try { await excluirConciliacao(c.id); showSuccess?.('Conciliação excluída.'); await carregar(); }
    catch (e) { showError?.(e.message); }
  };

  const andamento = lista.filter(c => c.status === 'em_andamento');
  const finalizadas = lista.filter(c => c.status === 'finalizada');

  const Cartao = ({ c }) => {
    const total = Number(c.total_itens), conc = Number(c.total_conciliados);
    const pct = total ? Math.round((conc / total) * 100) : 100;
    return (
      <div style={{ ...card, padding: '0.9rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ fontWeight: 800, color: 'var(--color-text)' }}>🏦 {nomeBanco(c.banco)}</div>
          <span style={chip(c.status === 'finalizada' ? cor.verde : cor.ambar)}>{c.status === 'finalizada' ? 'Finalizada' : 'Em andamento'}</span>
        </div>
        <div style={{ fontSize: '0.85rem', color: 'var(--color-text)' }}>{dataBR(c.periodo_ini)} a {dataBR(c.periodo_fim)}</div>
        <div>
          <div style={{ height: '6px', background: 'var(--color-surface-2)', borderRadius: '999px', overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: cor.verde }} /></div>
          <div style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)', marginTop: '0.25rem' }}>{conc} de {total} linhas conferidas{Number(c.total_ignorados) ? ` · ${c.total_ignorados} ignoradas` : ''}</div>
        </div>
        <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>
          {c.status === 'finalizada' ? `Finalizada em ${dataHoraBR(c.finalizado_em)}` : `Última atividade ${dataHoraBR(c.atualizado_em)}`}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button style={btn(c.status === 'finalizada' ? 'var(--color-accent)' : cor.verde)} onClick={() => setAbertaId(c.id)}>{c.status === 'finalizada' ? 'Abrir' : '▶ Continuar'}</button>
          {c.status === 'em_andamento' && <button style={btnLeve} onClick={() => excluir(c)}>Excluir</button>}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', maxWidth: '640px' }}>
          Importe o extrato do banco e confira lado a lado com os lançamentos do sistema. A conferência fica salva: pode sair e continuar depois. Nada é alterado nos lançamentos.
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button style={btnLeve} onClick={() => setModalRegras(true)}>🚫 Regras de ignorar</button>
          <button style={btn(cor.verde)} onClick={() => setModalNova(true)}>📥 Nova importação</button>
        </div>
      </div>

      {loading && <div style={{ color: 'var(--color-text-muted)' }}>⏳ Carregando…</div>}

      {!loading && (
        <>
          <div>
            <div style={{ fontWeight: 800, color: 'var(--color-text)', marginBottom: '0.5rem' }}>Em andamento ({andamento.length})</div>
            {andamento.length === 0 ? <div style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Nenhuma conciliação em andamento.</div>
              : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.8rem' }}>{andamento.map(c => <Cartao key={c.id} c={c} />)}</div>}
          </div>
          <div>
            <div style={{ fontWeight: 800, color: 'var(--color-text)', marginBottom: '0.5rem' }}>Finalizadas ({finalizadas.length})</div>
            {finalizadas.length === 0 ? <div style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Ainda não há conciliações finalizadas.</div>
              : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.8rem' }}>{finalizadas.map(c => <Cartao key={c.id} c={c} />)}</div>}
          </div>
        </>
      )}

      <ModalNovaImportacao aberto={modalNova} onFechar={() => setModalNova(false)} userData={userData} showError={showError}
        onCriada={(c) => { setModalNova(false); setPrimeiraVez(true); setAbertaId(c.id); }} />
      <ModalRegras aberto={modalRegras} onFechar={() => setModalRegras(false)} userData={userData} showError={showError} showSuccess={showSuccess} />
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import ModalBase from '../components/ModalBase';
import { BANCOS, lerExtrato, nomeBanco } from '../utils/extratoParsers';
import { normalizarTexto } from '../utils/conciliacaoTexto';
import { buscarRegras, chavesJaImportadas, criarConciliacao } from './conciliacaoDados';
import { btn, btnLeve, cor, dataBR, inp, lab, moeda, arred } from './estilos';

// Nova importação: banco → arquivo → período → prévia → importar
export default function ModalNovaImportacao({ aberto, onFechar, userData, onCriada, showError }) {
  const [banco, setBanco] = useState('sicredi');
  const [arquivo, setArquivo] = useState(null);
  const [leitura, setLeitura] = useState(null);
  const [ini, setIni] = useState('');
  const [fim, setFim] = useState('');
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState('');
  const [regras, setRegras] = useState([]);
  const [repetidas, setRepetidas] = useState(new Set());
  const [pularRepetidas, setPularRepetidas] = useState(true);
  const [importando, setImportando] = useState(false);

  const info = BANCOS.find(b => b.id === banco);

  useEffect(() => {
    if (!aberto) return;
    setBanco('sicredi'); setArquivo(null); setLeitura(null); setIni(''); setFim(''); setErro(''); setRepetidas(new Set()); setPularRepetidas(true);
    buscarRegras().then(setRegras).catch(() => setRegras([]));
  }, [aberto]);

  const trocarBanco = (b) => { setBanco(b); setArquivo(null); setLeitura(null); setErro(''); setIni(''); setFim(''); };

  const escolherArquivo = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setArquivo(f); setLeitura(null); setErro(''); setLendo(true);
    try {
      const r = await lerExtrato(banco, f);
      setLeitura(r); setIni(r.periodoArquivo.ini || ''); setFim(r.periodoArquivo.fim || '');
    } catch (err) {
      console.error(err); setErro(err.message || 'Não consegui ler o arquivo.');
    } finally { setLendo(false); }
  };

  // linhas dentro do período, já com as regras "ignorar sempre" aplicadas
  const linhas = useMemo(() => {
    if (!leitura || !ini || !fim) return [];
    const regrasBanco = regras.filter(r => r.banco === banco);
    return leitura.linhas.filter(l => l.data >= ini && l.data <= fim).map(l => {
      if (l.ignorar) return l;
      const norm = normalizarTexto(l.descricao);
      const r = regrasBanco.find(x => x.texto && norm.includes(x.texto));
      return r ? { ...l, ignorar: true, motivoIgnorar: r.motivo || `Regra: ${r.texto}` } : l;
    });
  }, [leitura, ini, fim, regras, banco]);

  useEffect(() => {
    if (!leitura || !ini || !fim || ini > fim) { setRepetidas(new Set()); return; }
    let ativo = true;
    chavesJaImportadas(banco, ini, fim).then(s => { if (ativo) setRepetidas(s); }).catch(() => {});
    return () => { ativo = false; };
  }, [leitura, ini, fim, banco]);

  const resumo = useMemo(() => {
    const rep = linhas.filter(l => repetidas.has(l.chave));
    const novas = pularRepetidas ? linhas.filter(l => !repetidas.has(l.chave)) : linhas;
    return {
      total: linhas.length, rep: rep.length, importar: novas,
      cred: arred(novas.filter(l => l.valor > 0).reduce((s, l) => s + l.valor, 0)),
      deb: arred(novas.filter(l => l.valor < 0).reduce((s, l) => s + l.valor, 0)),
      ign: novas.filter(l => l.ignorar).length,
    };
  }, [linhas, repetidas, pularRepetidas]);

  const importar = async () => {
    if (!resumo.importar.length) { setErro('Nenhuma linha para importar neste período.'); return; }
    setImportando(true); setErro('');
    try {
      const c = await criarConciliacao({ banco, ini, fim, arquivo: arquivo?.name, linhas: resumo.importar, usuario: userData?.email });
      onCriada(c);
    } catch (e) {
      console.error(e); setErro('Erro ao importar: ' + e.message); showError?.('Erro ao importar o extrato: ' + e.message);
    } finally { setImportando(false); }
  };

  const podeImportar = leitura && ini && fim && ini <= fim && resumo.importar.length > 0 && !importando;

  return (
    <ModalBase aberto={aberto} onFechar={importando ? () => {} : onFechar} titulo="📥 Nova importação de extrato" tamanho="3xl">
      <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.8rem' }}>
          <div>
            <label style={lab}>Banco</label>
            <select style={inp} value={banco} onChange={e => trocarBanco(e.target.value)}>
              {BANCOS.map(b => <option key={b.id} value={b.id}>{b.nome}</option>)}
            </select>
          </div>
          <div>
            <label style={lab}>Arquivo do extrato ({info?.aceita})</label>
            <input key={banco} type="file" accept={info?.aceita} onChange={escolherArquivo} style={{ ...inp, padding: '0.35rem 0.6rem' }} />
          </div>
        </div>

        {lendo && <div style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>⏳ Lendo o arquivo…</div>}
        {erro && <div style={{ background: `${cor.vermelho}22`, border: `1px solid ${cor.vermelho}`, color: cor.vermelho, borderRadius: 'var(--radius-lg)', padding: '0.6rem 0.8rem', fontSize: '0.85rem' }}>{erro}</div>}

        {leitura && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: '0.8rem', alignItems: 'end' }}>
              <div><label style={lab}>Importar de</label><input type="date" style={inp} value={ini} onChange={e => setIni(e.target.value)} /></div>
              <div><label style={lab}>até</label><input type="date" style={inp} value={fim} onChange={e => setFim(e.target.value)} /></div>
              <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                O arquivo vai de {dataBR(leitura.periodoArquivo.ini)} a {dataBR(leitura.periodoArquivo.fim)}. Só as linhas do período escolhido são importadas.
              </div>
            </div>
            {ini && fim && ini > fim && <div style={{ color: cor.vermelho, fontSize: '0.82rem' }}>A data inicial não pode ser maior que a final.</div>}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.85rem', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-lg)', padding: '0.7rem 0.9rem' }}>
              <span><b>{resumo.importar.length}</b> linhas</span>
              <span style={{ color: cor.verde }}>Entradas {moeda(resumo.cred)}</span>
              <span style={{ color: cor.vermelho }}>Saídas {moeda(Math.abs(resumo.deb))}</span>
              {resumo.ign > 0 && <span style={{ color: 'var(--color-text-muted)' }}>{resumo.ign} já entram como ignoradas</span>}
            </div>

            {resumo.rep > 0 && (
              <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem', background: `${cor.ambar}22`, border: `1px solid ${cor.ambar}`, borderRadius: 'var(--radius-lg)', padding: '0.6rem 0.8rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={pularRepetidas} onChange={e => setPularRepetidas(e.target.checked)} />
                {resumo.rep} linha(s) deste período já foram importadas antes no {nomeBanco(banco)}. Pular as repetidas (recomendado).
              </label>
            )}

            <div style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)' }}>
              <table style={{ width: '100%', fontSize: '0.78rem', borderCollapse: 'collapse' }}>
                <thead><tr style={{ background: 'var(--color-surface-2)', color: 'var(--color-text-muted)', textAlign: 'left' }}>
                  <th style={{ padding: '0.35rem 0.6rem' }}>Data</th><th style={{ padding: '0.35rem 0.6rem' }}>Descrição</th><th style={{ padding: '0.35rem 0.6rem', textAlign: 'right' }}>Valor</th>
                </tr></thead>
                <tbody>
                  {linhas.slice(0, 30).map((l, i) => (
                    <tr key={l.chave} style={{ borderTop: '1px solid var(--color-border)', opacity: l.ignorar || repetidas.has(l.chave) ? 0.5 : 1 }}>
                      <td style={{ padding: '0.3rem 0.6rem', whiteSpace: 'nowrap' }}>{dataBR(l.data)}</td>
                      <td style={{ padding: '0.3rem 0.6rem' }}>{l.descricao}{l.ignorar ? ' · ignorada' : ''}{repetidas.has(l.chave) ? ' · repetida' : ''}</td>
                      <td style={{ padding: '0.3rem 0.6rem', textAlign: 'right', color: l.valor < 0 ? cor.vermelho : cor.verde, fontWeight: 700 }}>{moeda(l.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {linhas.length > 30 && <div style={{ padding: '0.4rem 0.6rem', fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>… e mais {linhas.length - 30} linhas (prévia das primeiras 30)</div>}
            </div>
          </>
        )}

        <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
          <button style={btnLeve} onClick={onFechar} disabled={importando}>Cancelar</button>
          <button style={btn(cor.verde, !podeImportar)} disabled={!podeImportar} onClick={importar}>{importando ? '⏳ Importando…' : '📥 Importar e conciliar'}</button>
        </div>
      </div>
    </ModalBase>
  );
}

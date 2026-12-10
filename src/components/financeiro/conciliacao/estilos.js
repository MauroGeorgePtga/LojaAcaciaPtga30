// Estilos e pequenos auxiliares compartilhados pelas telas de Conciliação (padrão visual do app: variáveis do tema)
export const cor = { verde: '#10b981', ambar: '#f59e0b', vermelho: '#ef4444', azul: '#3b82f6', cinza: '#94a3b8' };

export const inp = { padding: '0.45rem 0.7rem', borderRadius: 'var(--radius-lg)', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', fontSize: '0.85rem', outline: 'none', width: '100%' };
export const lab = { fontSize: '0.68rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: '0.2rem' };
export const card = { background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)' };

export const btn = (c = 'var(--color-accent)', desabilitado = false) => ({
  padding: '0.45rem 0.9rem', borderRadius: 'var(--radius-lg)', border: 'none', background: desabilitado ? 'var(--color-surface-2)' : c,
  color: desabilitado ? 'var(--color-text-muted)' : '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: desabilitado ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap',
});
export const btnLeve = { padding: '0.4rem 0.8rem', borderRadius: 'var(--radius-lg)', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer', whiteSpace: 'nowrap' };

export const chip = (c) => ({ display: 'inline-block', padding: '0.1rem 0.5rem', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 700, background: `${c}22`, color: c, border: `1px solid ${c}55` });

export const dataBR = (iso) => (iso ? String(iso).substring(0, 10).split('-').reverse().join('/') : '');
export const dataHoraBR = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};
export const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const arred = (v) => Math.round(Number(v || 0) * 100) / 100;

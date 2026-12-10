// Texto sem acento, maiúsculo e com espaços simples — usado nas regras de "ignorar sempre" e na busca
export const normalizarTexto = (s) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

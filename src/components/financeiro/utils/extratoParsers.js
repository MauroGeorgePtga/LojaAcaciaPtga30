// ════════════════════════════════════════════════════════════════════════
// LEITORES DE EXTRATO BANCÁRIO
//  • Sicredi  → CSV (separador ;)            • Banco do Brasil → XLSX (ou CSV)
//  • Sicoob   → PDF do Sisbr (texto)         • OFX de qualquer banco
// Saída padrão de todos os leitores:
//  { linhas: [{ data:'AAAA-MM-DD', descricao, documento, valor (+entrada / −saída), saldo, ignorar, motivoIgnorar }],
//    periodoArquivo: { ini, fim }, avisos: [] }
// Bibliotecas pesadas (xlsx, pdf.js) só são carregadas quando o arquivo exige.
// ════════════════════════════════════════════════════════════════════════

export const BANCOS = [
  { id: 'sicredi', nome: 'Sicredi', aceita: '.csv,.ofx', dica: 'Arquivo CSV (ou OFX) do extrato' },
  { id: 'bb', nome: 'Banco do Brasil', aceita: '.xlsx,.xls,.csv,.ofx', dica: 'Arquivo XLSX (ou OFX) do extrato' },
  { id: 'sicoob', nome: 'Sicoob', aceita: '.pdf,.ofx', dica: 'PDF do extrato (ou OFX, se o Sisbr gerar)' },
];
export const nomeBanco = (id) => BANCOS.find(b => b.id === id)?.nome || id;

// ── utilidades ──────────────────────────────────────────────────────────
export const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');

export const parseValorBR = (v) => {
  if (typeof v === 'number') return v;
  const bruto = String(v ?? '').trim();
  if (!bruto) return NaN;
  const neg = bruto.includes('-') || /^\(.*\)$/.test(bruto);
  let s = bruto.replace(/[^0-9.,]/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  if (Number.isNaN(n)) return NaN;
  return neg ? -n : n;
};

const iso = (a, m, d) => `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export const parseDataBR = (v) => {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return iso(m[3], m[2], m[1]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (m) return iso(2000 + Number(m[3]), m[2], m[1]);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return iso(m[1], m[2], m[3]);
  return null;
};

const fnv = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
};

const decodificarTexto = (buffer) => {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
};

const splitCSV = (linha, sep) => {
  const out = []; let atual = ''; let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') { if (aspas && linha[i + 1] === '"') { atual += '"'; i++; } else aspas = !aspas; }
    else if (c === sep && !aspas) { out.push(atual); atual = ''; }
    else atual += c;
  }
  out.push(atual);
  return out.map(x => x.trim());
};

// Acabamento comum: ordena por data, gera chave única de cada linha e período do arquivo
const finalizarLeitura = (linhas, avisos = []) => {
  let lista = linhas.filter(l => l.data && Number.isFinite(l.valor) && Math.abs(l.valor) > 0.0001);
  // extrato do Sicredi vem do mais novo para o mais antigo: inverte para manter a ordem do dia
  if (lista.length > 1 && lista[0].data > lista[lista.length - 1].data) lista = lista.reverse();
  lista = lista.map((l, i) => ({ ...l, _i: i })).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a._i - b._i));
  const ocorrencias = {};
  const final = lista.map(({ _i, ...l }, idx) => {
    const base = `${l.data}|${l.valor.toFixed(2)}|${semAcento(l.descricao).toUpperCase().replace(/\s+/g, ' ').slice(0, 60)}|${l.documento || ''}`;
    ocorrencias[base] = (ocorrencias[base] || 0) + 1;
    return { ...l, ordem: idx + 1, chave: `${fnv(base)}#${ocorrencias[base]}` };
  });
  const datas = final.map(l => l.data);
  return {
    linhas: final,
    periodoArquivo: { ini: datas.length ? datas[0] : null, fim: datas.length ? datas[datas.length - 1] : null },
    avisos,
  };
};

const novaLinha = (o) => ({ data: o.data, descricao: String(o.descricao || '').replace(/\s+/g, ' ').trim(), documento: String(o.documento || '').trim(), valor: Math.round(o.valor * 100) / 100, saldo: Number.isFinite(o.saldo) ? o.saldo : null, ignorar: !!o.ignorar, motivoIgnorar: o.motivoIgnorar || '' });

// ── CSV (Sicredi e genérico) ────────────────────────────────────────────
const nomeCol = (s) => semAcento(s).toLowerCase().replace(/[^a-z]/g, '');

export const lerCsv = (texto) => {
  const brutas = texto.split(/\r?\n/).filter(l => l.trim() !== '');
  if (!brutas.length) throw new Error('Arquivo vazio.');
  const sep = (brutas[0].match(/;/g) || []).length >= (brutas[0].match(/,/g) || []).length ? ';' : ',';
  // acha a linha de cabeçalho (tem "data" e "valor")
  let h = brutas.findIndex(l => { const c = splitCSV(l, sep).map(nomeCol); return c.includes('data') && c.includes('valor'); });
  if (h < 0) throw new Error('Não encontrei o cabeçalho (colunas Data e Valor) no CSV.');
  const cab = splitCSV(brutas[h], sep).map(nomeCol);
  const col = (...nomes) => cab.findIndex(c => nomes.includes(c));
  const iData = col('data'), iDesc = col('descricao', 'historico', 'lancamento'), iVal = col('valor'),
    iTipo = col('tipo', 'tipolancamento'), iDoc = col('identificador', 'documento', 'ndocumento', 'coddocumento'),
    iCod = col('codtransacao'), iSaldo = col('saldo');
  const linhas = [];
  for (const l of brutas.slice(h + 1)) {
    const c = splitCSV(l, sep);
    const data = parseDataBR(c[iData]);
    let valor = parseValorBR(c[iVal]);
    if (!data || !Number.isFinite(valor)) continue;
    const desc = c[iDesc] || '';
    if (semAcento(desc).toUpperCase().replace(/\s+/g, '').startsWith('SALDO')) continue;
    const tipo = semAcento(c[iTipo] || '').toUpperCase();
    if (valor > 0 && /DEB|SAIDA/.test(tipo)) valor = -valor;
    if (valor < 0 && /CRED|ENTRADA/.test(tipo)) valor = -valor;
    linhas.push(novaLinha({ data, descricao: desc, documento: (iDoc >= 0 && c[iDoc]) || (iCod >= 0 ? c[iCod] : ''), valor, saldo: iSaldo >= 0 ? parseValorBR(c[iSaldo]) : NaN }));
  }
  return finalizarLeitura(linhas);
};

// ── OFX ─────────────────────────────────────────────────────────────────
export const lerOfx = (texto) => {
  const blocos = texto.split(/<STMTTRN>/i).slice(1);
  const tag = (b, t) => { const m = b.match(new RegExp('<' + t + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
  const linhas = blocos.map(b => {
    const dt = tag(b, 'DTPOSTED').match(/^(\d{4})(\d{2})(\d{2})/);
    return novaLinha({
      data: dt ? iso(dt[1], dt[2], dt[3]) : null,
      valor: parseFloat(tag(b, 'TRNAMT').replace(',', '.')),
      documento: tag(b, 'FITID') || tag(b, 'CHECKNUM'),
      descricao: tag(b, 'MEMO') || tag(b, 'NAME'),
    });
  });
  if (!linhas.length) throw new Error('Nenhum lançamento encontrado no OFX.');
  return finalizarLeitura(linhas);
};

// ── Banco do Brasil (XLSX) ──────────────────────────────────────────────
export const linhasBB = (matriz, serialParaData) => {
  const h = matriz.findIndex(r => r && r.some(c => nomeCol(c) === 'data') && r.some(c => nomeCol(c) === 'valor'));
  if (h < 0) throw new Error('Não encontrei o cabeçalho (Data, Lançamento, Valor) na planilha.');
  const cab = matriz[h].map(nomeCol);
  const col = (...n) => cab.findIndex(c => n.includes(c));
  const iData = col('data'), iLanc = col('lancamento', 'historico'), iDet = col('detalhes'), iDoc = col('ndocumento', 'documento'), iVal = col('valor'), iTipo = col('tipolancamento', 'tipo');
  const linhas = [];
  for (const r of matriz.slice(h + 1)) {
    if (!r) continue;
    const bruta = r[iData];
    const data = typeof bruta === 'number' ? serialParaData(bruta) : parseDataBR(bruta);
    let valor = parseValorBR(r[iVal]);
    const lanc = String(r[iLanc] ?? '').trim();
    const norm = semAcento(lanc).toLowerCase().replace(/\s+/g, '');
    if (!data || !Number.isFinite(valor) || norm.startsWith('saldo')) continue;
    const tipo = semAcento(r[iTipo] ?? '').toUpperCase();
    if (valor > 0 && tipo.includes('SAIDA')) valor = -valor;
    if (valor < 0 && tipo.includes('ENTRADA')) valor = -valor;
    const det = String(r[iDet] ?? '').trim();
    const rende = norm.startsWith('bbrendefacil');
    linhas.push(novaLinha({
      data, valor, documento: r[iDoc], descricao: det ? `${lanc} - ${det}` : lanc,
      ignorar: rende, motivoIgnorar: rende ? 'Aplicação/resgate automático (BB Rende Fácil)' : '',
    }));
  }
  return finalizarLeitura(linhas);
};

const lerXlsxBB = async (buffer) => {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const matriz = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const serialParaData = (n) => { const p = XLSX.SSF.parse_date_code(n); return p ? iso(p.y, p.m, p.d) : null; };
  return linhasBB(matriz, serialParaData);
};

// ── Sicoob (PDF do Sisbr) ───────────────────────────────────────────────
export const linhasSicoob = (textoLinhas) => {
  let ini = null, fim = null;
  for (const l of textoLinhas) {
    const m = l.match(/PER[IÍ]ODO:\s*(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (m) { ini = parseDataBR(m[1]); fim = parseDataBR(m[2]); break; }
  }
  if (!fim) throw new Error('Não encontrei o período do extrato no PDF do Sicoob.');
  const anoFim = Number(fim.slice(0, 4)), mesFim = Number(fim.slice(5, 7));
  const dataCompleta = (dd, mm) => iso(mm > mesFim ? anoFim - 1 : anoFim, mm, dd);

  const linhas = [];
  let dentro = false, atual = null;
  for (const l of textoLinhas) {
    if (/HIST[OÓ]RICO DE MOVIMENTA/i.test(l)) { dentro = true; atual = null; continue; }
    if (/^(RESUMO|LAN[CÇ]AMENTOS FUTUROS)/i.test(l)) { dentro = false; atual = null; continue; }
    if (!dentro || /^DATA\s+HIST/i.test(l)) continue;
    const m = l.match(/^(\d{2})\/(\d{2})\s+(.+?)\s+([\d.]+,\d{2})\s*([DC])$/);
    if (m) {
      const desc = m[3];
      if (/^SALDO/i.test(semAcento(desc))) { atual = null; continue; }
      const v = parseValorBR(m[4]);
      atual = novaLinha({ data: dataCompleta(m[1], Number(m[2])), descricao: desc, documento: '', valor: m[5] === 'D' ? -v : v });
      linhas.push(atual);
      continue;
    }
    if (/^\d{2}\/\d{2}\s/.test(l)) { atual = null; continue; } // saldo bloqueado e afins
    const doc = l.match(/^DOC\.?:?\s*(.*)$/i);
    if (doc && atual) { atual.documento = doc[1].trim(); continue; }
    if (atual && !/^\d+\s+EXTRATOS/i.test(l)) atual.descricao = `${atual.descricao} ${l}`.replace(/\s+/g, ' ').trim();
  }
  const r = finalizarLeitura(linhas);
  r.periodoArquivo = { ini: ini || r.periodoArquivo.ini, fim };
  return r;
};

// Texto do PDF → linhas (agrupa os pedaços pela altura da página)
export const textoPdfEmLinhas = (paginas) => {
  const saida = [];
  for (const itens of paginas) {
    const lista = itens.filter(i => i.str && i.str.trim() !== '').map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5] }));
    lista.sort((a, b) => (b.y - a.y) || (a.x - b.x));
    let linha = [], yAtual = null;
    const fecha = () => { if (linha.length) saida.push(linha.sort((a, b) => a.x - b.x).map(i => i.s.trim()).join(' ').replace(/\s+/g, ' ').trim()); linha = []; };
    for (const it of lista) {
      if (yAtual !== null && Math.abs(it.y - yAtual) > 2.5) fecha();
      yAtual = it.y; linha.push(it);
    }
    fecha();
  }
  return saida;
};

const lerPdfSicoob = async (buffer) => {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const paginas = [];
  for (let p = 1; p <= doc.numPages; p++) paginas.push((await (await doc.getPage(p)).getTextContent()).items);
  return linhasSicoob(textoPdfEmLinhas(paginas));
};

// ── ponto de entrada ────────────────────────────────────────────────────
export const lerExtrato = async (bancoId, arquivo) => {
  const nome = (arquivo.name || '').toLowerCase();
  const buffer = await arquivo.arrayBuffer();
  let r;
  if (nome.endsWith('.ofx')) r = lerOfx(decodificarTexto(buffer));
  else if (nome.endsWith('.pdf')) {
    if (bancoId !== 'sicoob') throw new Error('Leitura de PDF disponível só para o Sicoob. Use CSV, XLSX ou OFX neste banco.');
    r = await lerPdfSicoob(buffer);
  } else if (nome.endsWith('.xlsx') || nome.endsWith('.xls')) r = await lerXlsxBB(buffer);
  else if (nome.endsWith('.csv') || nome.endsWith('.txt')) r = lerCsv(decodificarTexto(buffer));
  else throw new Error('Formato não reconhecido. Use CSV, XLSX, PDF (Sicoob) ou OFX.');
  if (!r.linhas.length) throw new Error('Nenhum lançamento encontrado no arquivo.');
  return r;
};

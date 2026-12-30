// Preenche modelos .docx sem biblioteca externa. Um .docx é um ZIP com arquivos XML; os campos, como {paciente},
// são trocados no texto, no cabeçalho e no rodapé. Todo o resto do arquivo passa intacto.

const INVALIDO = 'Este arquivo não é um documento .docx válido.';
const COM_TEXTO = /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/;

const passar = async (bytes, fluxo) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(fluxo)).arrayBuffer());

function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0);
  }
  return ~c >>> 0;
}

// ---------- ZIP ----------

// Devolve [{ nome, metodo, crc, tamanho, dados }], com `dados` ainda comprimidos.
function lerZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fim = bytes.length - 22;
  while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error(INVALIDO);
  const entradas = [];
  for (let i = 0, p = v.getUint32(fim + 16, true); i < v.getUint16(fim + 10, true); i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error(INVALIDO);
    const comprimido = v.getUint32(p + 20, true), nome = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    entradas.push({
      nome: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nome)), metodo: v.getUint16(p + 10, true),
      crc: v.getUint32(p + 16, true), tamanho: v.getUint32(p + 24, true), dados: bytes.subarray(inicio, inicio + comprimido),
    });
    p += 46 + nome + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return entradas;
}

function escreverZip(entradas) {
  const partes = [], indice = [];
  let posicao = 0;
  for (const e of entradas) {
    const nome = new TextEncoder().encode(e.nome);
    // Trecho comum aos dois cabeçalhos: versão, UTF-8, método, data fixa (1980-01-01), CRC e tamanhos.
    const comum = new DataView(new ArrayBuffer(26));
    [20, 0x0800, e.metodo, 0, 0x21].forEach((n, i) => comum.setUint16(i * 2, n, true));
    [e.crc, e.dados.length, e.tamanho].forEach((n, i) => comum.setUint32(10 + i * 4, n, true));
    comum.setUint16(22, nome.length, true);
    const central = new DataView(new ArrayBuffer(14)); // comentário, disco, atributos e posição
    central.setUint32(10, posicao, true);
    partes.push(new Uint8Array([0x50, 0x4b, 3, 4]), comum, nome, e.dados);
    indice.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), comum, central, nome);
    posicao += 30 + nome.length + e.dados.length;
  }
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, entradas.length, true);
  fim.setUint16(10, entradas.length, true);
  fim.setUint32(12, indice.reduce((t, p) => t + p.byteLength, 0), true);
  fim.setUint32(16, posicao, true);
  return [...partes, ...indice, fim];
}

// ---------- texto ----------

const seguro = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

// O Word costuma partir um campo em vários trechos <w:t>: junta o texto do parágrafo para achar o campo
// e põe o valor no trecho em que ele começa, que mantém a formatação.
export function trocarCampos(xml, campos) {
  return xml.split(/(<\/w:p>|<w:p[ >])/).map(paragrafo => {
    if (!paragrafo.includes('{')) return paragrafo;
    const textos = [...paragrafo.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m => m[1]);
    const trocas = [...textos.join('').matchAll(/\{(\w+)\}/g)].filter(m => Object.hasOwn(campos, m[1]));
    if (!trocas.length) return paragrafo;
    let i = 0, inicio = 0;
    return paragrafo.replace(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g, () => {
      const texto = textos[i++], fim = inicio + texto.length;
      let novo = '', p = inicio;
      for (const m of trocas) {
        const de = m.index, ate = de + m[0].length;
        if (ate <= inicio || de >= fim) continue;
        if (de >= inicio) novo += texto.slice(p - inicio, de - inicio) + seguro(campos[m[1]]);
        p = Math.min(ate, fim);
      }
      novo += texto.slice(p - inicio);
      inicio = fim;
      return `<w:t xml:space="preserve">${novo}</w:t>`;
    });
  }).join('');
}

// ---------- .docx ----------

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

async function abrir(blob) {
  const entradas = lerZip(new Uint8Array(await blob.arrayBuffer()));
  if (!entradas.some(e => e.nome === 'word/document.xml')) throw new Error(INVALIDO);
  return entradas;
}

export async function conferirDocx(blob) {
  try {
    await abrir(blob);
  } catch {
    throw new Error(INVALIDO); // inclui arquivo cortado, em que a leitura sai dos limites
  }
}

export async function preencherDocx(blob, campos) {
  const entradas = await abrir(blob);
  for (const e of entradas) if (COM_TEXTO.test(e.nome)) {
    const antes = new TextDecoder().decode(e.metodo ? await passar(e.dados, new DecompressionStream('deflate-raw')) : e.dados);
    const depois = trocarCampos(antes, campos);
    if (depois === antes) continue;
    const bytes = new TextEncoder().encode(depois);
    Object.assign(e, { metodo: 8, crc: crc32(bytes), tamanho: bytes.length, dados: await passar(bytes, new CompressionStream('deflate-raw')) });
  }
  return new Blob(escreverZip(entradas), { type: DOCX });
}

// O modelo dela fica junto dos dados, em texto: assim vai para os outros aparelhos e para a cópia de segurança.
export async function paraTexto(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const deTexto = t => new Blob([Uint8Array.from(atob(t), c => c.charCodeAt(0))], { type: DOCX });

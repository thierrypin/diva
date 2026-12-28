// Junta a versão deste aparelho com a versão que está no Drive.
//
// `alteradoEm` cresce a cada alteração de um registro. `_base` só existe no aparelho, enquanto houver
// alteração ainda não enviada: é a última versão sincronizada (null = o Drive nunca viu este registro).

const TEXTOS = ['anotacoes', 'observacoes'];

export const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const pendente = r => '_base' in r;
export const semBase = ({ _base, ...r }) => r;

// Texto clínico alterado nos dois lados nunca é descartado: fica um abaixo do outro.
function juntarTextos(novo, antigo) {
  if (!antigo || novo?.includes(antigo)) return novo;
  if (!novo || antigo.includes(novo)) return antigo;
  return `${novo}\n\n[Versão de outro aparelho]\n${antigo}`;
}

export function mesclar(local, remoto) {
  if (!local) return remoto;
  if (!remoto) return pendente(local) ? local : { ...local, _base: null };
  const base = local._base;
  if (!pendente(local)) return remoto.alteradoEm >= local.alteradoEm ? remoto : { ...local, _base: remoto };
  if (base && base.alteradoEm === remoto.alteradoEm) return local;

  // Alterado nos dois lados desde a última sincronização: decide campo a campo.
  const meu = semBase(local);
  const meuMaisNovo = meu.alteradoEm > remoto.alteradoEm;
  if (!meu.excluido !== !remoto.excluido) return meuMaisNovo ? { ...meu, _base: remoto } : remoto;
  const junto = {};
  for (const k of new Set([...Object.keys(meu), ...Object.keys(remoto)])) {
    const a = meu[k], b = remoto[k];
    if (igual(a, b) || (base && igual(b, base[k]))) junto[k] = a;
    else if (base ? igual(a, base[k]) : a === undefined) junto[k] = b;
    else if (!base && b === undefined) junto[k] = a;
    else if (TEXTOS.includes(k)) junto[k] = meuMaisNovo ? juntarTextos(a, b) : juntarTextos(b, a);
    else junto[k] = meuMaisNovo ? a : b;
  }
  junto.alteradoEm = remoto.alteradoEm;
  if (Object.keys(junto).every(k => igual(junto[k], remoto[k]))) return remoto;
  junto.alteradoEm = Math.max(meu.alteradoEm, remoto.alteradoEm) + 1;
  return { ...junto, _base: remoto };
}

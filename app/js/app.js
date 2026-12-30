// Instâncias únicas do app e o que as telas compartilham.
import { abrirDisco, criarDados } from './dados.js';
import { criarGoogle } from './google.js';
import { criarSincronia } from './sincronia.js';
import { conferirDocx, deTexto, paraTexto, preencherDocx } from './docx.js';
import { camposDoModelo, dataLonga, efetiva, ehCobrada, ehFalta, emailConvidado, hoje, hora, linkWhatsApp, preencher, primeiroNome, serieDaSessao, somaMinutos, agora, temOriginal } from './modelo.js';

export let disco, dados, google, sinc;

export async function iniciar() {
  disco = await abrirDisco();
  dados = await criarDados(disco, { canal: new BroadcastChannel('diva') });
  google = await criarGoogle(disco);
  sinc = criarSincronia({ dados, disco, google, exclusivo: f => navigator.locks.request('diva-sincronia', f) });
}

export const enderecoDoApp = () => location.origin + location.pathname.replace(/index\.html$/, '');

// Sessão com os valores do cadastro aplicados e o paciente junto.
export function completa(s) {
  const paciente = dados.pega('pacientes', s.pacienteId);
  const recusada = s.recusada ?? serieDaSessao(dados.lista('series'), s.id)?.recusada;
  return { ...efetiva(s, paciente, dados.config()), paciente, recusada: !!recusada && !!emailConvidado(paciente) };
}

export const sessoes = (filtro = () => true) => dados.lista('sessoes').filter(filtro).map(completa)
  .filter(s => s.paciente).sort((a, b) => a.inicio.localeCompare(b.inicio));

export const pacientes = () => dados.lista('pacientes').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

export const terminou = s => somaMinutos(s.inicio, s.duracao) <= agora();
export const semRegistro = () => sessoes(s => s.status === 'agendada' && s.inicio < agora()).filter(terminou);

// Ao registrar, preço, duração e modalidade deixam de acompanhar o cadastro: valem os do dia.
export function registrar(s, status) {
  const congelar = ehCobrada({ status }) || ehFalta({ status });
  return dados.salvar('sessoes', {
    id: s.id, status, ...(congelar ? { preco: s.preco, duracao: s.duracao, modalidade: s.modalidade } : {}),
  });
}

export const lembrete = s => linkWhatsApp(s.paciente.telefone, preencher(dados.config().msgLembrete, {
  nome: primeiroNome(s.paciente), data: dataLonga(s.inicio), hora: hora(s.inicio), link: s.modalidade === 'online' ? s.link : '',
}));

export const notaDaSessao = id => dados.lista('notas').find(n => n.status !== 'cancelada' && n.sessoes.includes(id));

export async function anexar(pacienteId, tipo, arquivos, extras = {}) {
  for (const a of arquivos) {
    const id = crypto.randomUUID();
    await disco.gravarArquivo(id, a); // primeiro o conteúdo: o registro nunca aponta para um arquivo que não existe
    await dados.salvar('documentos', { id, pacienteId, tipo, nome: a.name, tamanho: a.size, criadoEm: Date.now(), ...extras });
  }
}

// ---------- modelos de documentos ----------

// O modelo dela ou, se não houver, o original. null: tipo sem modelo.
export async function arquivoDoModelo(tipo) {
  const meu = dados.pega('modelos', tipo)?.arquivo;
  if (meu) return deTexto(meu.conteudo);
  if (!temOriginal(tipo)) return null;
  const r = await fetch(`modelos/${tipo}.docx`);
  if (!r.ok) throw new Error('Não foi possível abrir o modelo original.');
  return r.blob();
}

export async function modeloPreenchido(tipo, paciente) {
  const modelo = await arquivoDoModelo(tipo);
  return modelo && preencherDocx(modelo, camposDoModelo(paciente, dados.config(), hoje()));
}

export async function guardarModelo(tipo, arquivo) {
  if (arquivo.size > 2e6) throw new Error('O modelo pode ter até 2 MB. Diminua as imagens e tente de novo.');
  await conferirDocx(arquivo);
  await dados.salvar('modelos', { id: tipo, arquivo: { nome: arquivo.name, conteudo: await paraTexto(arquivo) } });
}

export async function excluirDocumento(d) {
  await dados.excluir('documentos', d.id, { lixeira: d.driveId });
  await disco.gravarArquivo(d.id, undefined);
}

export async function excluirPaciente(p) {
  for (const s of dados.lista('sessoes')) if (s.pacienteId === p.id) await dados.excluirSessao(s.id);
  for (const n of dados.lista('notas')) if (n.pacienteId === p.id) await dados.excluir('notas', n.id);
  for (const d of dados.lista('documentos')) if (d.pacienteId === p.id) await excluirDocumento(d);
  await dados.excluir('pacientes', p.id, { lixeira: p.pastaId });
}

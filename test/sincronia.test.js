import test from 'node:test';
import assert from 'node:assert/strict';
import { COLECOES, CONFIG_PADRAO } from '../app/js/modelo.js';
import { mesclar } from '../app/js/mescla.js';
import { criarDados } from '../app/js/dados.js';
import { criarGoogle } from '../app/js/google.js';
import { criarSincronia } from '../app/js/sincronia.js';
import { criarGoogleFalso } from './google-falso.js';

function discoMemoria() {
  const cols = Object.fromEntries(COLECOES.map(c => [c, new Map()])), local = new Map(), arquivos = new Map();
  const por = (m, k, v) => v === undefined ? m.delete(k) : m.set(k, structuredClone(v));
  return {
    tudo: async c => structuredClone([...cols[c].values()]),
    gravar: async (c, rs) => rs.forEach(r => por(cols[c], r.id, r)),
    local: async k => structuredClone(local.get(k)),
    gravarLocal: async (k, v) => { por(local, k, v); },
    arquivo: async id => arquivos.get(id),
    idsArquivos: async () => [...arquivos.keys()],
    gravarArquivo: async (id, b) => { b === undefined ? arquivos.delete(id) : arquivos.set(id, b); },
  };
}

// Um aparelho (celular, computador) ligado à conta falsa. O relógio só anda quando o teste manda.
async function aparelho(conta, tempo, disco = discoMemoria()) {
  if (conta && !await disco.local('google')) await disco.gravarLocal('google', { clientId: 'c', clientSecret: 's', refreshToken: conta.refreshToken });
  const dados = await criarDados(disco, { relogio: () => tempo.agora });
  const google = await criarGoogle(disco, { buscar: conta.buscar, esperar: async () => {} });
  const sinc = criarSincronia({ dados, disco, google, relogio: () => tempo.agora, fuso: 'America/Sao_Paulo' });
  return {
    dados, disco, google, sinc,
    async sincronizar() { await sinc.sincronizar(); assert.equal(sinc.estado.erro, null); },
  };
}
const novoTempo = () => ({ agora: new Date('2026-12-28T09:00').getTime(), passa(min = 1) { this.agora += min * 6e4; } });
const maria = (extra = {}) => ({
  id: 'maria', nome: 'Maria da Silva', situacao: 'ativo', preco: 180, modalidade: 'online',
  horarios: [{ id: 'hmaria', dia: 1, hora: '14:00', cada: 1, desde: '2026-12-28' }], ...extra,
});
const daAgenda = conta => [...[...conta.agendas.values()].at(-1).eventos.values()];
const confirmados = conta => daAgenda(conta).filter(e => e.status !== 'cancelled');

async function doisAparelhos() {
  const conta = criarGoogleFalso(), tempo = novoTempo();
  const pc = await aparelho(conta, tempo);
  await pc.dados.salvar('pacientes', maria());
  await pc.sincronizar();
  tempo.passa();
  const celular = await aparelho(conta, tempo);
  await celular.sincronizar();
  tempo.passa();
  return { conta, tempo, pc, celular };
}
const S = 'hmaria20270104'; // segunda-feira seguinte

test('segundo aparelho recebe tudo, sem duplicar sessões nem eventos', async () => {
  const { conta, pc, celular } = await doisAparelhos();
  assert.equal(celular.dados.pega('pacientes', 'maria').nome, 'Maria da Silva');
  assert.equal(celular.dados.lista('sessoes').length, 9);
  assert.equal(confirmados(conta).length, 9);
  assert.match(celular.dados.pega('sessoes', S).link, /^https:\/\/meet\.google\.com\//);
  assert.equal(celular.dados.pega('sessoes', S).link, pc.dados.pega('sessoes', S).link);
  assert.equal(conta.agendas.size, 1);
  assert.equal(daAgenda(conta).find(e => e.id === S).summary, 'Maria S.');
  assert.equal(pc.sinc.temPendencias(), false);
  assert.deepEqual([...conta.arquivos.values()].map(f => f.name).sort(), ['Dados do aplicativo', 'Divã', 'Pacientes',
    'Cópias de segurança', '2026-12-28.json', 'cadastros.json', 'sessoes-2026-12.json', 'sessoes-2027-01.json', 'sessoes-2027-02.json'].sort());
});

test('sincronizar sem novidade não grava nada', async () => {
  const { conta, celular } = await doisAparelhos();
  conta.pedidos.length = 0;
  await celular.sincronizar();
  assert.deepEqual(conta.pedidos.filter(p => !p.startsWith('GET')), []);
  assert.ok(conta.pedidos.length <= 4, conta.pedidos.join('\n'));
});

test('edições de campos diferentes, em aparelhos diferentes, se somam', async () => {
  const { tempo, pc, celular } = await doisAparelhos();
  await pc.dados.salvar('sessoes', { id: S, status: 'realizada', preco: 180 });
  tempo.passa();
  await celular.dados.salvar('sessoes', { id: S, anotacoes: 'falou da mudança' });
  for (const a of [pc, celular, pc]) { tempo.passa(); await a.sincronizar(); }
  for (const a of [pc, celular]) {
    const s = a.dados.pega('sessoes', S);
    assert.equal(s.status, 'realizada');
    assert.equal(s.anotacoes, 'falou da mudança');
  }
});

test('anotação escrita nos dois aparelhos: as duas versões ficam', async () => {
  const { tempo, pc, celular } = await doisAparelhos();
  await pc.dados.salvar('sessoes', { id: S, anotacoes: 'texto do computador' });
  tempo.passa();
  await celular.dados.salvar('sessoes', { id: S, anotacoes: 'texto do celular' });
  for (const a of [pc, celular, pc]) { tempo.passa(); await a.sincronizar(); }
  const texto = pc.dados.pega('sessoes', S).anotacoes;
  assert.match(texto, /^texto do celular\n\n\[Versão de outro aparelho\]\ntexto do computador$/);
  assert.equal(celular.dados.pega('sessoes', S).anotacoes, texto);
});

test('envio simultâneo: o que foi sobrescrito volta sozinho', async () => {
  const { conta, tempo, pc, celular } = await doisAparelhos();
  await pc.dados.salvar('pacientes', maria({ id: 'joao', nome: 'João', horarios: [] }));
  await celular.dados.salvar('pacientes', maria({ id: 'ana', nome: 'Ana', horarios: [] }));
  await celular.dados.salvar('pacientes', { id: 'maria', preco: 250 });
  // O celular faz uma sincronização inteira entre o PC baixar os dados e enviar os dele.
  let intrometeu = false;
  conta.antes = async (metodo, url) => {
    if (!intrometeu && metodo === 'PATCH' && url.pathname.startsWith('/upload/')) { intrometeu = true; await celular.sincronizar(); }
  };
  await pc.sincronizar();
  conta.antes = null;
  assert.ok(intrometeu);
  for (const a of [celular, pc, celular]) { tempo.passa(); await a.sincronizar(); }
  for (const a of [pc, celular]) {
    assert.deepEqual(a.dados.lista('pacientes').map(p => p.nome).sort(), ['Ana', 'João', 'Maria da Silva']);
    assert.equal(a.dados.pega('pacientes', 'maria').preco, 250);
  }
});

test('sessão gerada nos dois aparelhos não atropela a edição feita à mão', async () => {
  const { tempo, pc, celular } = await doisAparelhos();
  tempo.passa(7 * 24 * 60);
  await pc.dados.atualizarSessoes();
  const nova = 'hmaria20270301';
  await pc.dados.salvar('sessoes', { id: nova, inicio: '2027-03-02T10:00', movida: true });
  await pc.sincronizar();
  tempo.passa();
  await celular.dados.atualizarSessoes(); // ainda sem saber da remarcação
  await celular.sincronizar();
  for (const a of [pc, celular]) assert.equal(a.dados.pega('sessoes', nova).inicio, '2027-03-02T10:00');
});

test('evento arrastado ou apagado na Google Agenda muda a sessão, sem eco', async () => {
  const { conta, tempo, pc, celular } = await doisAparelhos();
  const agenda = [...conta.agendas.values()][0], ev = agenda.eventos.get(S), outro = agenda.eventos.get('hmaria20270111');
  Object.assign(ev, { start: { dateTime: '2027-01-05T16:00:00' }, end: { dateTime: '2027-01-05T17:00:00' }, versao: ++agenda.versao });
  Object.assign(outro, { status: 'cancelled', versao: ++agenda.versao });
  await pc.sincronizar();
  const s = pc.dados.pega('sessoes', S);
  assert.equal(s.inicio, '2027-01-05T16:00');
  assert.equal(s.duracao, 60);
  assert.equal(pc.dados.pega('sessoes', outro.id).status, 'cancelada');
  const versao = agenda.versao;
  for (const a of [celular, pc, celular]) { tempo.passa(); await a.sincronizar(); }
  assert.equal(agenda.versao, versao, 'nenhum evento regravado');
  assert.equal(celular.dados.pega('sessoes', S).inicio, '2027-01-05T16:00');
});

test('cancelar retira o evento; reagendar traz de volta', async () => {
  const { conta, tempo, pc } = await doisAparelhos();
  await pc.dados.salvar('sessoes', { id: S, status: 'cancelada' });
  await pc.sincronizar();
  assert.equal(daAgenda(conta).find(e => e.id === S).status, 'cancelled');
  tempo.passa();
  await pc.dados.salvar('sessoes', { id: S, status: 'agendada', inicio: '2027-01-06T09:00', movida: true });
  await pc.sincronizar();
  const e = daAgenda(conta).find(x => x.id === S);
  assert.equal(e.status, 'confirmed');
  assert.equal(e.start.dateTime, '2027-01-06T09:00:00');
});

test('de online para presencial remove o Meet; de volta, gera outro', async () => {
  const { conta, tempo, pc } = await doisAparelhos();
  const antigo = pc.dados.pega('sessoes', S).link;
  await pc.dados.salvar('sessoes', { id: S, modalidade: 'presencial' });
  await pc.sincronizar();
  assert.equal(daAgenda(conta).find(e => e.id === S).hangoutLink, undefined);
  assert.equal(pc.dados.pega('sessoes', S).link, null);
  tempo.passa();
  await pc.dados.salvar('sessoes', { id: S, modalidade: 'online' });
  await pc.sincronizar();
  assert.ok(pc.dados.pega('sessoes', S).link && pc.dados.pega('sessoes', S).link !== antigo);
});

test('documento sobe para a pasta do paciente e, excluído, vai para a lixeira', async () => {
  const { conta, tempo, pc, celular } = await doisAparelhos();
  await pc.disco.gravarArquivo('doc1', new Blob(['%PDF'], { type: 'application/pdf' }));
  await pc.dados.salvar('documentos', { id: 'doc1', pacienteId: 'maria', tipo: 'anamnese', nome: 'entrevista.pdf' });
  await pc.sincronizar();
  const f = [...conta.arquivos.values()].find(x => x.name === 'Anamnese - entrevista.pdf');
  assert.equal(conta.arquivos.get(f.parents[0]).name, 'Maria da Silva');
  assert.equal(f.bytes.toString(), '%PDF');
  assert.deepEqual(await pc.disco.idsArquivos(), []);
  await celular.sincronizar();
  const d = celular.dados.pega('documentos', 'doc1');
  assert.ok(d.enviado && d.driveId === f.id);
  tempo.passa();
  await celular.dados.excluir('documentos', 'doc1', { lixeira: f.id });
  await celular.sincronizar();
  assert.equal(conta.arquivos.get(f.id).trashed, true);
});

test('envio interrompido de documento continua no mesmo arquivo', async () => {
  const { conta, pc } = await doisAparelhos();
  await pc.disco.gravarArquivo('doc1', new Blob(['conteúdo'], { type: 'text/plain' }));
  await pc.dados.salvar('documentos', { id: 'doc1', pacienteId: 'maria', tipo: 'outro', nome: 'a.txt' });
  conta.antes = (m, url) => m === 'PATCH' && url.pathname.startsWith('/upload/') && !conta.arquivos.get(url.pathname.split('/').at(-1)).name.endsWith('.json') ? 403 : 0;
  await pc.sinc.sincronizar();
  assert.equal(pc.sinc.estado.fase, 'erro');
  conta.antes = null;
  await pc.sincronizar();
  const copias = [...conta.arquivos.values()].filter(f => f.name === 'a.txt');
  assert.equal(copias.length, 1);
  assert.equal(copias[0].bytes.toString(), 'conteúdo');
});

test('busca do Drive atrasada não duplica pastas nem arquivos', async () => {
  const conta = criarGoogleFalso(), tempo = novoTempo(), pc = await aparelho(conta, tempo);
  await pc.dados.salvar('pacientes', maria());
  await pc.sincronizar();
  const total = conta.arquivos.size;
  for (const id of conta.arquivos.keys()) conta.invisiveis.add(id);
  tempo.passa();
  await pc.dados.salvar('pacientes', { id: 'maria', preco: 200 });
  await pc.sincronizar();
  assert.equal(conta.arquivos.size, total);
});

test('dois aparelhos conectados pela primeira vez ao mesmo tempo convergem', async () => {
  const conta = criarGoogleFalso(), tempo = novoTempo();
  const pc = await aparelho(conta, tempo), celular = await aparelho(conta, tempo);
  await pc.dados.salvar('pacientes', maria());
  await celular.dados.salvar('pacientes', maria({ id: 'ana', nome: 'Ana', horarios: [] }));
  await pc.sincronizar();
  const doPc = [...conta.arquivos.keys()];
  doPc.forEach(id => conta.invisiveis.add(id)); // o celular ainda não enxerga o que o PC criou
  await celular.sincronizar();
  conta.invisiveis.clear();
  for (const a of [celular, pc, celular]) { tempo.passa(); await a.sincronizar(); }
  for (const a of [pc, celular]) assert.deepEqual(a.dados.lista('pacientes').map(p => p.nome).sort(), ['Ana', 'Maria da Silva']);
});

test('arquivo de dados criado em dobro é unido em um só', async () => {
  const { conta, tempo, pc, celular } = await doisAparelhos();
  const novo = await aparelho(conta, tempo);
  await novo.dados.salvar('pacientes', maria({ id: 'ana', nome: 'Ana', horarios: [] }));
  const cadastros = () => [...conta.arquivos.values()].filter(f => f.name === 'cadastros.json' && !f.trashed);
  conta.invisiveis.add(cadastros()[0].id); // o aparelho novo ainda não enxerga o arquivo existente
  await novo.sincronizar();
  assert.equal(cadastros().length, 2);
  conta.invisiveis.clear();
  for (const a of [celular, novo, pc]) { tempo.passa(); await a.sincronizar(); }
  assert.equal(cadastros().length, 1);
  for (const a of [pc, celular, novo]) assert.deepEqual(a.dados.lista('pacientes').map(p => p.nome).sort(), ['Ana', 'Maria da Silva']);
});

test('pasta apagada no Drive: os dados deste aparelho são reenviados', async () => {
  const { conta, tempo, pc } = await doisAparelhos();
  [...conta.arquivos.values()].find(f => f.name === 'Divã').trashed = true;
  tempo.passa();
  await pc.sincronizar();
  const novo = await aparelho(conta, tempo);
  await novo.sincronizar();
  assert.equal(novo.dados.lista('pacientes').length, 1);
  assert.equal(novo.dados.lista('sessoes').length, 9);
});

test('cópia de segurança: uma por semana, e traz de volta o que foi excluído', async () => {
  const { conta, tempo, pc, celular } = await doisAparelhos();
  const copias = () => [...conta.arquivos.values()].filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f.name));
  await pc.dados.salvar('sessoes', { id: S, anotacoes: 'importante' });
  tempo.passa(6 * 24 * 60);
  for (const a of [pc, celular]) { await a.sincronizar(); tempo.passa(); }
  assert.deepEqual(copias().map(f => f.name), ['2026-12-28.json']);
  tempo.passa(24 * 60);
  for (const a of [pc, celular]) { await a.sincronizar(); tempo.passa(); }
  assert.deepEqual(copias().map(f => f.name), ['2026-12-28.json', '2027-01-04.json']);
  const copia = JSON.parse(copias().at(-1).bytes);

  // Cadastro excluído por engano em um aparelho e recuperado no outro.
  for (const s of pc.dados.lista('sessoes')) await pc.dados.excluirSessao(s.id);
  await pc.dados.excluir('pacientes', 'maria');
  for (const a of [pc, celular]) { await a.sincronizar(); tempo.passa(); }
  assert.equal(celular.dados.lista('sessoes').length, 0);
  assert.equal(confirmados(conta).length, 0);
  assert.equal(await celular.dados.recuperar(copia), copia.sessoes.length + 1);
  for (const a of [celular, pc]) { await a.sincronizar(); tempo.passa(); }
  for (const a of [pc, celular]) {
    assert.equal(a.dados.pega('pacientes', 'maria').nome, 'Maria da Silva');
    assert.equal(a.dados.pega('sessoes', S).anotacoes, 'importante');
    assert.equal(a.sinc.temPendencias(), false);
  }
  assert.equal(confirmados(conta).length, copia.sessoes.length);

  // O que continua no app não muda, e sessão retirada por mudança de horário não ressuscita.
  await pc.dados.salvar('pacientes', { id: 'maria', nome: 'Maria Souza', horarios: [] });
  await pc.dados.atualizarSessoes();
  assert.equal(await pc.dados.recuperar(copia), 0);
  assert.equal(pc.dados.pega('pacientes', 'maria').nome, 'Maria Souza');
  await assert.rejects(pc.dados.recuperar({ outro: 1 }), /não é uma cópia/);
});

test('agenda apagada no Google é recriada com as sessões', async () => {
  const { conta, tempo, pc } = await doisAparelhos();
  conta.agendas.clear();
  tempo.passa();
  await pc.sincronizar();
  assert.equal(conta.agendas.size, 1);
  assert.equal(confirmados(conta).length, 9);
  assert.ok(pc.dados.pega('sessoes', S).link);
});

test('posição vencida da agenda (410) recomeça a leitura', async () => {
  const { conta, pc } = await doisAparelhos();
  const salvo = await pc.disco.local('agenda');
  await pc.disco.gravarLocal('agenda', { ...salvo, syncToken: 'velho' });
  await pc.sincronizar();
  assert.match((await pc.disco.local('agenda')).syncToken, /^v\d+$/);
  assert.equal(confirmados(conta).length, 9);
});

test('falha na agenda não impede salvar os dados no Drive', async () => {
  const { conta, tempo, pc, celular } = await doisAparelhos();
  await pc.dados.salvar('sessoes', { id: S, anotacoes: 'importante', status: 'cancelada' });
  conta.antes = (m, url) => url.pathname.startsWith('/calendar/') ? 403 : 0;
  await pc.sinc.sincronizar();
  assert.equal(pc.sinc.estado.fase, 'erro');
  conta.antes = null;
  tempo.passa();
  await celular.sincronizar();
  assert.equal(celular.dados.pega('sessoes', S).anotacoes, 'importante');
});

test('token vencido é renovado; permissão revogada desconecta', async () => {
  const { conta, pc } = await doisAparelhos();
  conta.accessToken = 'token-2';
  await pc.sincronizar();
  Object.assign(conta, { accessToken: 'token-3', refreshToken: 'outro' });
  await pc.sinc.sincronizar();
  assert.equal(pc.sinc.estado.fase, 'erro');
  assert.equal(pc.google.conectado(), false);
});

test('login com outra conta só segue depois de apagar os dados da anterior', async () => {
  const conta = criarGoogleFalso(), disco = discoMemoria();
  const google = await criarGoogle(disco, { buscar: conta.buscar });
  const entrar = async (email, trocar) => {
    conta.email = email;
    await google.configurar({ clientId: 'c', clientSecret: 's' });
    const state = new URL(await google.enderecoLogin('https://app/')).searchParams.get('state');
    await google.concluirLogin(new URLSearchParams({ state, code: 'abc' }), 'https://app/', trocar);
  };
  const semPergunta = () => assert.fail('não era troca de conta');
  await entrar('teste@example.com', semPergunta);
  await google.desconectar();
  await entrar('teste@example.com', semPergunta);
  await google.desconectar();

  const contas = [];
  await assert.rejects(entrar('dela@example.com', async (...c) => { contas.push(c); return false; }), /continua com os dados de teste@example\.com/);
  assert.deepEqual(contas, [['teste@example.com', 'dela@example.com']]);
  assert.equal(google.conectado(), false);
  assert.equal((await disco.local('google')).refreshToken, null);

  await entrar('dela@example.com', async () => true);
  assert.equal(google.conectado(), true);
  assert.equal((await disco.local('google')).email, 'dela@example.com');
});

test('sem internet: nada se perde e o envio acontece depois', async () => {
  const { conta, tempo, pc, celular } = await doisAparelhos();
  const { buscar } = conta;
  await pc.dados.salvar('pacientes', { id: 'maria', observacoes: 'offline' });
  conta.antes = () => { throw new TypeError('Failed to fetch'); };
  await pc.sinc.sincronizar();
  assert.equal(pc.sinc.estado.fase, 'offline');
  assert.ok(pc.sinc.temPendencias());
  conta.antes = null;
  // Reabre o app: a pendência estava em disco.
  const reaberto = await aparelho({ ...conta, buscar }, tempo, pc.disco);
  await reaberto.sincronizar();
  await celular.sincronizar();
  assert.equal(celular.dados.pega('pacientes', 'maria').observacoes, 'offline');
});

test('dados de versão mais nova do app não são sobrescritos', async () => {
  const { conta, pc } = await doisAparelhos();
  const f = [...conta.arquivos.values()].find(x => x.name === 'cadastros.json');
  f.bytes = Buffer.from(JSON.stringify({ formato: 2 }));
  await pc.dados.salvar('pacientes', { id: 'maria', preco: 1 });
  await pc.sinc.sincronizar();
  assert.match(pc.sinc.estado.erro, /versão mais nova/);
  assert.equal(JSON.parse(f.bytes).formato, 2);
});

test('mescla: exclusão e edição concorrentes, vale a mais recente', () => {
  const base = { id: 'x', alteradoEm: 1, nome: 'A' };
  const excluido = { id: 'x', excluido: true, alteradoEm: 5 };
  assert.equal(mesclar({ ...base, nome: 'B', alteradoEm: 3, _base: base }, excluido).excluido, true);
  assert.equal(mesclar({ ...base, nome: 'B', alteradoEm: 9, _base: base }, excluido).nome, 'B');
  assert.ok(CONFIG_PADRAO);
});

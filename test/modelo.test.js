import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../app/js/modelo.js';

const paciente = (extra = {}) => ({
  id: 'p1', nome: 'Maria da Silva', situacao: 'ativo', preco: 180, modalidade: 'presencial',
  horarios: [{ id: 'h1', dia: 1, hora: '14:00', cada: 1, desde: '2026-12-01' }], ...extra,
});
const mapa = lista => new Map(lista.map(s => [s.id, s]));

test('feriados móveis seguem a Páscoa', () => {
  const nomes = ano => Object.fromEntries(m.feriados(ano).map(f => [f.nome, f.dia]));
  assert.equal(nomes(2026)['Sexta-feira Santa'], '2026-04-03');
  assert.equal(nomes(2026)['Corpus Christi'], '2026-06-04');
  assert.equal(nomes(2027)['Sexta-feira Santa'], '2027-03-26');
  assert.equal(nomes(2027)['Carnaval'], '2027-02-09');
  assert.equal(m.feriadoEm('2027-11-20').nome, 'Consciência Negra');
  assert.equal(m.feriadoEm('2027-11-21'), undefined);
});

test('CPF e CNPJ, inclusive o CNPJ com letras', () => {
  assert.ok(m.documentoValido('529.982.247-25'));
  assert.ok(!m.documentoValido('529.982.247-24'));
  assert.ok(!m.documentoValido('111.111.111-11'));
  assert.ok(m.documentoValido('11.222.333/0001-81'));
  assert.ok(!m.documentoValido('11.222.333/0001-82'));
  assert.ok(m.documentoValido('12.ABC.345/01DE-35'));
  assert.ok(!m.documentoValido(''));
  assert.equal(m.formatarDocumento('12abc34501de35'), '12.ABC.345/01DE-35');
});

test('valores digitados', () => {
  assert.equal(m.lerValor('R$ 1.250,50'), 1250.5);
  assert.equal(m.lerValor('180'), 180);
  assert.equal(m.lerValor('180.5'), 180.5);
  assert.equal(m.lerValor('1.250'), 1250);
  assert.equal(m.lerValor(''), null);
  assert.equal(m.somar([0.1, 0.2, 180]), 180.3);
});

test('link do WhatsApp normaliza o telefone e codifica o texto', () => {
  assert.equal(m.linkWhatsApp('(11) 98765-4321', 'Olá & até'), 'https://wa.me/5511987654321?text=Ol%C3%A1%20%26%20at%C3%A9');
  assert.equal(m.telefoneInternacional('55 11 98765-4321'), '5511987654321');
  assert.equal(m.telefoneInternacional('+351 912 345 678'), '351912345678');
  assert.equal(m.linkWhatsApp('98765-4321', 'x'), null);
});

test('sessões regulares: semanal, do mês corrente até oito semanas à frente', () => {
  const { criar } = m.planejarSessoes([paciente()], new Map(), '2026-12-28T09:00');
  assert.deepEqual(criar.slice(0, 2).map(s => s.inicio), ['2026-12-07T14:00', '2026-12-14T14:00']);
  assert.equal(criar.at(-1).inicio, '2027-02-22T14:00');
  assert.equal(criar[0].id, 'h120261207');
  assert.ok(criar.every(s => m.diaSemana(s.inicio.slice(0, 10)) === 1));
});

test('quinzenal mantém a paridade a partir da primeira data', () => {
  const p = paciente({ horarios: [{ id: 'h1', dia: 3, hora: '08:00', cada: 2, desde: '2026-10-05' }] });
  const { criar } = m.planejarSessoes([p], new Map(), '2026-12-28T09:00');
  assert.ok(criar.every(s => m.diasEntre('2026-10-07', s.inicio.slice(0, 10)) % 14 === 0));
  assert.equal(criar[0].inicio, '2026-12-02T08:00');
});

test('horário fixo com último dia', () => {
  const p = paciente({ horarios: [{ id: 'h1', dia: 1, hora: '14:00', cada: 1, desde: '2026-12-01', ate: '2027-01-11' }] });
  assert.equal(m.planejarSessoes([p], new Map(), '2026-12-28T09:00').criar.at(-1).inicio, '2027-01-11T14:00');
});

test('séries: uma por horário fixo, só para quem recebe convites', () => {
  const p = paciente({ convidar: true, email: 'maria@x.com' }), agora = '2026-12-28T15:00', series = [];
  assert.deepEqual(m.planejarSeries([{ ...p, convidar: false }], [], new Map(), agora).desejadas, []);
  const { desejadas: [r] } = m.planejarSeries([p], series, new Map(), agora);
  assert.equal(r.inicio, '2027-01-04T14:00', 'a de hoje já passou');
  assert.deepEqual(m.planejarSeries([p], [r], new Map(), '2027-02-01T09:00'), { desejadas: [r], encerrar: [] }, 'continua a mesma com o tempo');
  const tarde = { ...p, horarios: [{ ...p.horarios[0], hora: '16:00' }] }, plano = m.planejarSeries([tarde], [r], new Map(), agora);
  assert.deepEqual(plano.encerrar, [r]);
  assert.notEqual(plano.desejadas[0].id, r.id);
  assert.equal(m.ocorrenciaNaSerie(r, 'h120270111'), '2027-01-11T14:00');
  assert.equal(m.ocorrenciaNaSerie(r, 'h120261228'), null);
  assert.equal(m.ocorrenciaNaSerie({ ...r, cada: 2 }, 'h120270111'), null);
  assert.equal(m.ultimoDia(r, '2027-01-18T13:59'), '2027-01-11');
  assert.equal(m.ultimoDia(r, '2027-01-04T13:59'), null);
});

test('sessão existente não é recriada, nem a cancelada, nem a excluída à mão', () => {
  const plano0 = m.planejarSessoes([paciente()], new Map(), '2026-12-28T09:00').criar;
  plano0[5].status = 'cancelada';
  plano0[6] = { id: plano0[6].id, excluido: true, inicio: plano0[6].inicio };
  const plano = m.planejarSessoes([paciente()], mapa(plano0), '2026-12-28T09:00');
  assert.deepEqual(plano, { criar: [], retomar: [], mover: [], retirar: [] });
});

test('troca de horário só mexe no futuro', () => {
  const antes = paciente();
  const sessoes = mapa(m.planejarSessoes([antes], new Map(), '2026-12-28T09:00').criar);
  const passada = sessoes.get('h120261221'), remarcada = sessoes.get('h120270104');
  Object.assign(remarcada, { inicio: '2027-01-05T10:00', movida: true });

  const maisTarde = { ...antes, horarios: [{ ...antes.horarios[0], hora: '15:00' }] };
  maisTarde.horarios = m.ajustarHorarios(antes, maisTarde, '2026-12-28');
  const a = m.planejarSessoes([maisTarde], sessoes, '2026-12-28T09:00');
  assert.equal(a.criar.length + a.retirar.length, 0);
  assert.ok(a.mover.length > 0 && a.mover.every(s => s.inicio.endsWith('T15:00')));
  assert.ok(!a.mover.some(s => s.id === passada.id || s.id === remarcada.id));

  const quarta = { ...antes, horarios: [{ ...antes.horarios[0], dia: 3 }] };
  quarta.horarios = m.ajustarHorarios(antes, quarta, '2026-12-28');
  const b = m.planejarSessoes([quarta], sessoes, '2026-12-28T09:00');
  assert.equal(b.criar[0].inicio, '2026-12-30T14:00', 'não inventa quartas-feiras que já passaram');
  assert.ok(!b.retirar.includes(passada.id));
  assert.ok(b.retirar.includes('h120261228'));
});

test('pausar retira as sessões futuras e retomar as traz de volta', () => {
  const sessoes = mapa(m.planejarSessoes([paciente()], new Map(), '2026-12-28T09:00').criar);
  const { retirar } = m.planejarSessoes([paciente({ situacao: 'pausado' })], sessoes, '2026-12-28T09:00');
  assert.equal(retirar.length, 9);
  for (const id of retirar) sessoes.set(id, { id, excluido: true, auto: true, inicio: sessoes.get(id).inicio });
  const volta = m.planejarSessoes([paciente()], sessoes, '2026-12-28T09:00');
  assert.deepEqual(volta.retomar.map(s => s.id), retirar);
});

test('sessão futura com anotação nunca é retirada sozinha', () => {
  const sessoes = mapa(m.planejarSessoes([paciente()], new Map(), '2026-12-28T09:00').criar);
  sessoes.get('h120270104').anotacoes = 'tema para retomar';
  const { retirar } = m.planejarSessoes([paciente({ situacao: 'encerrado' })], sessoes, '2026-12-28T09:00');
  assert.ok(!retirar.includes('h120270104'));
});

test('conflito de horário considera a duração e ignora canceladas', () => {
  const s = (id, inicio, status = 'agendada') => ({ id, inicio, status, duracao: 50 });
  const lista = [s('a', '2026-12-28T14:00'), s('b', '2026-12-28T14:50'), s('c', '2026-12-28T14:10', 'cancelada')];
  assert.deepEqual(m.conflitos(lista, { id: 'x', inicio: '2026-12-28T14:30', duracao: 50 }).map(x => x.id), ['a', 'b']);
  assert.deepEqual(m.conflitos(lista, lista[0]), []);
});

test('evento da agenda respeita privacidade e link fixo', () => {
  const s = { id: 's', inicio: '2026-12-28T23:30', status: 'agendada' };
  const cfg = { ...m.CONFIG_PADRAO, endereco: 'Rua A, 1' };
  assert.deepEqual(m.eventoDaSessao(s, paciente(), cfg),
    { titulo: 'Maria S.', inicio: '2026-12-28T23:30', fim: '2026-12-29T00:20', local: 'Rua A, 1', meet: false, convidado: null });
  const convidada = paciente({ convidar: true, email: ' maria@x.com ' });
  assert.equal(m.eventoDaSessao({ ...s, status: 'faltaCobrada' }, convidada, cfg).titulo, 'Sessão - Maria S.', 'nem a falta cobrada');
  const ev = m.eventoDaSessao({ ...s, status: 'falta' }, convidada, cfg);
  assert.equal(ev.titulo, 'Sessão - Maria S.', 'o paciente não vê a falta');
  assert.equal(m.convidadoNa(m.assinatura(ev)), 'maria@x.com');
  assert.equal(m.eventoDaSessao(s, paciente({ modalidade: 'online' }), cfg).meet, true);
  assert.equal(m.eventoDaSessao(s, paciente({ modalidade: 'online', linkFixo: 'https://x' }), cfg).meet, false);
  assert.equal(m.eventoDaSessao({ ...s, status: 'cancelada' }, paciente(), cfg), null);
  assert.equal(m.nomeNaAgenda('Maria da Silva', 'iniciais'), 'M.S.');
});

test('mensagens', () => {
  const cfg = m.CONFIG_PADRAO;
  assert.equal(m.preencher(cfg.msgLembrete, { nome: 'Ana', data: 'segunda-feira, 28 de dezembro', hora: '14:00', link: '' }),
    'Olá, Ana! Lembrete da nossa sessão: segunda-feira, 28 de dezembro, às 14:00.');
  assert.equal(m.textoPeriodo('2026-12-25', '2026-12-25'), 'no dia 25/12');
  assert.equal(m.textoPeriodo('2026-12-30', '2027-01-12'), 'de 30/12 a 12/01');
});

test('notas: por mês ou por sessão, sem repetir sessão já usada', () => {
  const s = (id, dia, status = 'realizada') => ({ id, pacienteId: 'p1', inicio: `${dia}T14:00`, status, preco: 180 });
  const sessoes = [s('b', '2026-12-10'), s('a', '2026-12-03'), s('c', '2026-12-17', 'falta'), s('d', '2026-11-26')];
  const cfg = { ...m.CONFIG_PADRAO, profissional: 'Psi. Ana Souza', crp: '06/12345' };
  const livres = m.sessoesSemNota(sessoes, [], '2026-12');
  assert.deepEqual(livres.map(x => x.id), ['a', 'b']);
  assert.deepEqual(m.sessoesSemNota([...sessoes, s('e', '2026-12-18', 'faltaCobrada')], [], '2026-12').map(x => x.id), ['a', 'b', 'e'], 'falta só entra quando cobrada');
  assert.equal(m.sessoesSemNota([{ ...sessoes[0], preco: 0 }], [], '2026-12').length, 0, 'atendimento gratuito não gera nota');
  const [nota, ...resto] = m.montarNotas(paciente({ cobranca: 'mensal' }), livres, cfg);
  assert.equal(resto.length, 0);
  assert.equal(nota.valor, 360);
  assert.equal(nota.competencia, '2026-12-10');
  assert.equal(nota.descricao, 'Serviços de psicologia: 2 sessões em 03/12 e 10/12/2026. Psi. Ana Souza, CRP 06/12345.');
  assert.equal(m.montarNotas(paciente({ cobranca: 'sessao' }), livres, cfg).length, 2);
  assert.equal(m.sessoesSemNota(sessoes, [nota], '2026-12').length, 0);
  assert.equal(m.sessoesSemNota(sessoes, [{ ...nota, status: 'cancelada' }], '2026-12').length, 2);
});

test('cadastro para nota: aponta o que falta e usa os dados de quem paga', () => {
  assert.deepEqual(m.faltaParaNota(paciente()), ['CPF/CNPJ', 'CEP', 'número do endereço']);
  const p = paciente({ quemPaga: 'outro', pagadorNome: 'José', pagadorDocumento: '529.982.247-25', cep: '01001-000', numero: '10' });
  assert.deepEqual(m.faltaParaNota(p), []);
  assert.equal(m.tomador(p).documento, '52998224725');
});

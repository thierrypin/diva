// Convites: o horário fixo vira um evento recorrente com o paciente como convidado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ajustarHorarios } from '../app/js/modelo.js';
import { criarGoogleFalso } from './google-falso.js';
import { aparelho, confirmados, daAgenda, maria, novoTempo } from './aparelho.js';

const S = 'hmaria20270104';
const convidada = extra => maria({ convidar: true, email: 'maria@x.com', ...extra });

async function comConvite(extra) {
  const conta = criarGoogleFalso(), tempo = novoTempo(), pc = await aparelho(conta, tempo);
  await pc.dados.salvar('pacientes', convidada(extra));
  await pc.sincronizar();
  tempo.passa();
  const agenda = () => [...conta.agendas.values()].at(-1);
  return {
    conta, tempo, pc, agenda,
    serie: () => confirmados(conta).filter(e => e.recurrence).at(-1),
    ocorrencia: dia => daAgenda(conta).find(e => e.originalStartTime?.dateTime.startsWith(dia)),
    // Mudança feita direto na Google Agenda (ou resposta do paciente).
    mexer(id, mudancas) {
      const a = agenda();
      a.eventos.set(id, { ...a.eventos.get(id), ...mudancas, id, versao: ++a.versao });
    },
    async salvarPaciente(mudancas) {
      const antes = pc.dados.pega('pacientes', 'maria'), novo = { ...antes, ...mudancas };
      await pc.dados.salvar('pacientes', { id: 'maria', ...mudancas, horarios: ajustarHorarios(antes, novo, '2026-12-28') });
      await pc.dados.atualizarSessoes();
      await pc.sincronizar();
      tempo.passa();
    },
    async semEco() {
      const { versao } = agenda(), enviados = conta.emails.length, celular = await aparelho(conta, tempo);
      for (const a of [pc, celular, pc, celular]) { tempo.passa(); await a.sincronizar(); }
      assert.equal(agenda().versao, versao, 'nenhum evento regravado');
      assert.equal(conta.emails.length, enviados, 'nenhum e-mail repetido');
      assert.deepEqual(celular.dados.lista('sessoes').map(s => [s.id, s.inicio, s.status]).sort(), pc.dados.lista('sessoes').map(s => [s.id, s.inicio, s.status]).sort());
      return celular;
    },
  };
}

test('horário fixo com convite: um evento recorrente e um e-mail só', async () => {
  const { conta, pc, serie, semEco } = await comConvite();
  assert.equal(confirmados(conta).length, 1);
  const e = serie();
  assert.equal(e.summary, 'Sessão - Maria S.');
  assert.deepEqual(e.recurrence, ['RRULE:FREQ=WEEKLY;INTERVAL=1']);
  assert.deepEqual(e.attendees, [{ email: 'maria@x.com' }]);
  assert.equal(conta.emails.length, 1);
  assert.ok(pc.dados.lista('sessoes').every(s => s.link === e.hangoutLink), 'mesmo Meet em todas');
  await semEco();
});

test('sem convite, ninguém é avisado; sessão avulsa com convite é um evento único', async () => {
  const { conta, pc, tempo } = await comConvite({ convidar: false });
  assert.equal(confirmados(conta).length, 9);
  assert.deepEqual(conta.emails, []);
  await pc.dados.salvar('pacientes', maria({ id: 'ana', nome: 'Ana', horarios: [], convidar: true, email: 'ana@x.com' }));
  await pc.dados.salvar('sessoes', { id: 'avulsa000020261230', pacienteId: 'ana', inicio: '2026-12-30T10:00', status: 'agendada' });
  await pc.dados.salvar('sessoes', { id: 'avulsa000020261222', pacienteId: 'ana', inicio: '2026-12-22T10:00', status: 'realizada' });
  await pc.sincronizar();
  assert.deepEqual(conta.emails, ['POST avulsa000020261230']);
  assert.equal(daAgenda(conta).find(e => e.id === 'avulsa000020261222').attendees, undefined, 'sessão passada não gera convite');
  tempo.passa();
  await pc.dados.salvar('sessoes', { id: 'avulsa000020261230', status: 'cancelada' });
  await pc.sincronizar();
  assert.equal(conta.emails.length, 2);
});

test('remarcar, cancelar e reagendar mexem só naquela ocorrência', async () => {
  const { conta, tempo, pc, ocorrencia, semEco } = await comConvite();
  await pc.dados.salvar('sessoes', { id: S, inicio: '2027-01-05T10:00', movida: true });
  await pc.dados.salvar('sessoes', { id: 'hmaria20270111', status: 'cancelada' });
  await pc.sincronizar();
  assert.equal(ocorrencia('2027-01-04').start.dateTime, '2027-01-05T10:00:00');
  assert.equal(ocorrencia('2027-01-11').status, 'cancelled');
  assert.equal(conta.emails.length, 3);
  assert.equal(daAgenda(conta).length, 3);
  tempo.passa();
  await semEco();
  await pc.dados.salvar('sessoes', { id: 'hmaria20270111', status: 'agendada' });
  await pc.sincronizar();
  assert.equal(ocorrencia('2027-01-11').status, 'confirmed');
  await semEco();
});

test('registrar falta não avisa nem altera o evento do paciente', async () => {
  const { conta, pc, agenda } = await comConvite();
  const { versao } = agenda();
  await pc.dados.salvar('sessoes', { id: 'hmaria20261228', status: 'falta' });
  await pc.sincronizar();
  assert.equal(agenda().versao, versao);
  assert.equal(conta.emails.length, 1);
});

test('trocar a hora encerra a série e começa outra; o que estava alterado continua', async () => {
  const { conta, tempo, pc, serie, salvarPaciente, semEco } = await comConvite();
  await pc.dados.salvar('sessoes', { id: S, inicio: '2027-01-05T10:00', movida: true });
  await pc.dados.salvar('sessoes', { id: 'hmaria20270111', status: 'cancelada' });
  await pc.sincronizar();
  tempo.passa(7 * 60); // 16h: a sessão de hoje já aconteceu
  const antiga = serie().id;
  await salvarPaciente({ horarios: [{ ...maria().horarios[0], hora: '15:00' }] });
  const nova = serie();
  assert.notEqual(nova.id, antiga);
  assert.equal(nova.start.dateTime, '2027-01-04T15:00:00');
  assert.match(daAgenda(conta).find(e => e.id === antiga).recurrence[0], /UNTIL=20261228T19\d\d00Z/);
  const doPaciente = daAgenda(conta).filter(e => e.originalStartTime);
  assert.deepEqual(doPaciente.filter(e => e.status !== 'cancelled').map(e => [e.recurringEventId, e.start.dateTime]), [[nova.id, '2027-01-05T10:00:00']]);
  assert.ok(doPaciente.some(e => e.recurringEventId === nova.id && e.status === 'cancelled'));
  await semEco();
});

test('pausar encerra a série; retomar cria outra', async () => {
  const { conta, tempo, serie, salvarPaciente, semEco } = await comConvite();
  tempo.passa(7 * 60);
  await salvarPaciente({ situacao: 'pausado' });
  assert.match(serie().recurrence[0], /UNTIL/);
  assert.equal(conta.emails.length, 2);
  await semEco();
  await salvarPaciente({ situacao: 'ativo' });
  assert.doesNotMatch(serie().recurrence[0], /UNTIL/);
  assert.equal(serie().start.dateTime, '2027-01-04T14:00:00');
  await semEco();
});

test('desligar os convites volta aos eventos separados, sem convidado', async () => {
  const { conta, pc, salvarPaciente, semEco } = await comConvite();
  const link = pc.dados.pega('sessoes', S).link;
  await salvarPaciente({ convidar: false });
  assert.equal(confirmados(conta).length, 9);
  assert.ok(confirmados(conta).every(e => !e.recurrence && !e.attendees?.length));
  assert.ok(pc.dados.pega('sessoes', S).link && pc.dados.pega('sessoes', S).link !== link);
  await semEco();
  await salvarPaciente({ convidar: true });
  assert.equal(confirmados(conta).length, 1);
  await semEco();
});

test('excluir o paciente retira tudo da agenda', async () => {
  const { conta, tempo, pc, semEco } = await comConvite();
  tempo.passa(7 * 60);
  for (const s of pc.dados.lista('sessoes')) await pc.dados.excluirSessao(s.id);
  await pc.dados.excluir('pacientes', 'maria');
  await pc.sincronizar();
  assert.equal(confirmados(conta).length, 0);
  await semEco();
});

test('na Google Agenda: arrastar ou apagar uma ocorrência, mesmo distante', async () => {
  const { tempo, pc, serie, mexer, semEco } = await comConvite();
  const { id } = serie(), base = { ...serie(), recurrence: undefined, recurringEventId: id };
  mexer(`${id}_20270104T170000Z`, { ...base, originalStartTime: { dateTime: '2027-01-04T14:00:00' },
    start: { dateTime: '2027-01-05T16:00:00' }, end: { dateTime: '2027-01-05T17:00:00' } });
  mexer(`${id}_20270329T170000Z`, { status: 'cancelled', recurringEventId: id, originalStartTime: { dateTime: '2027-03-29T14:00:00' } });
  await pc.sincronizar();
  assert.equal(pc.dados.pega('sessoes', S).inicio, '2027-01-05T16:00');
  assert.equal(pc.dados.pega('sessoes', S).duracao, 60);
  assert.equal(pc.dados.pega('sessoes', 'hmaria20270329').status, 'cancelada');
  tempo.passa();
  await semEco();
});

test('na Google Agenda: apagar todos encerra o horário fixo, sem convidar de novo', async () => {
  const { conta, pc, serie, mexer, semEco } = await comConvite();
  mexer(serie().id, { status: 'cancelled' });
  await pc.sincronizar();
  assert.deepEqual(pc.dados.pega('pacientes', 'maria').horarios, []);
  assert.equal(pc.dados.lista('sessoes').length, 0);
  assert.equal(confirmados(conta).length, 0);
  assert.equal(conta.emails.length, 1);
  await semEco();
});

test('na Google Agenda: apagar este e os seguintes define o último dia', async () => {
  const { conta, pc, serie, mexer, semEco } = await comConvite();
  mexer(serie().id, { recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20270118T165959Z'] });
  await pc.sincronizar();
  assert.equal(pc.dados.pega('pacientes', 'maria').horarios[0].ate, '2027-01-11');
  assert.deepEqual(pc.dados.lista('sessoes').map(s => s.id).sort(), ['hmaria20261228', S, 'hmaria20270111']);
  assert.equal(conta.emails.length, 1);
  await semEco();
});

test('na Google Agenda: mover todos muda o horário fixo', async () => {
  const { conta, pc, serie, mexer, semEco } = await comConvite();
  mexer(serie().id, { start: { dateTime: '2026-12-29T15:00:00' }, end: { dateTime: '2026-12-29T15:50:00' } });
  await pc.sincronizar();
  const [h] = pc.dados.pega('pacientes', 'maria').horarios;
  assert.deepEqual([h.dia, h.hora, h.desde], [2, '15:00', '2026-12-29']);
  assert.ok(pc.dados.lista('sessoes').every(s => s.inicio.endsWith('T15:00')));
  assert.equal(confirmados(conta).length, 1);
  assert.equal(conta.emails.length, 1);
  await semEco();
});

test('na Google Agenda: mover este e os seguintes divide o horário fixo em dois', async () => {
  const { conta, pc, serie, mexer, semEco } = await comConvite();
  const antiga = { ...serie() };
  mexer(antiga.id, { recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20270111T165959Z'] });
  mexer(`${antiga.id}_R20270113T130000`, { ...antiga, start: { dateTime: '2027-01-13T10:00:00' }, end: { dateTime: '2027-01-13T10:50:00' } });
  await pc.sincronizar();
  const inicios = pc.dados.lista('sessoes').map(s => s.inicio).sort();
  assert.deepEqual(inicios.slice(0, 4), ['2026-12-28T14:00', '2027-01-04T14:00', '2027-01-13T10:00', '2027-01-20T10:00']);
  assert.equal(confirmados(conta).length, 2);
  assert.equal(conta.emails.length, 1);
  await semEco();
});

test('recusa do paciente aparece no app, sem cancelar; remarcar pergunta de novo', async () => {
  const { tempo, pc, serie, mexer, ocorrencia, semEco } = await comConvite();
  const { id } = serie(), attendees = [{ email: 'maria@x.com', responseStatus: 'declined' }];
  mexer(`${id}_20270104T170000Z`, { ...serie(), recurrence: undefined, recurringEventId: id, attendees,
    originalStartTime: { dateTime: '2027-01-04T14:00:00' }, start: { dateTime: '2027-01-04T14:00:00' }, end: { dateTime: '2027-01-04T14:50:00' } });
  await pc.sincronizar();
  assert.equal(pc.dados.pega('sessoes', S).recusada, true);
  assert.equal(pc.dados.pega('sessoes', S).status, 'agendada');
  await semEco();
  await pc.dados.salvar('sessoes', { id: S, inicio: '2027-01-05T10:00', movida: true });
  await pc.sincronizar();
  assert.deepEqual(ocorrencia('2027-01-04').attendees, [{ email: 'maria@x.com' }]);
  assert.equal(pc.dados.pega('sessoes', S).recusada, false);
  tempo.passa();
  mexer(id, { attendees });
  await pc.sincronizar();
  assert.equal(pc.dados.lista('series')[0].recusada, true);
  await semEco();
});

test('trocar o e-mail ou a duração altera a mesma série', async () => {
  const { conta, serie, salvarPaciente, semEco } = await comConvite();
  const { id } = serie();
  await salvarPaciente({ email: 'outra@x.com', duracao: 60 });
  assert.equal(serie().id, id);
  assert.deepEqual(serie().attendees, [{ email: 'outra@x.com' }]);
  assert.equal(serie().end.dateTime, '2026-12-28T15:00:00');
  assert.equal(conta.emails.length, 2);
  await semEco();
});

test('e-mail recusado pelo Google não trava os outros pacientes', async () => {
  const conta = criarGoogleFalso(), pc = await aparelho(conta, novoTempo());
  await pc.dados.salvar('pacientes', convidada({ email: 'errado' }));
  await pc.dados.salvar('pacientes', maria({ id: 'ana', nome: 'Ana', horarios: [{ ...maria().horarios[0], id: 'hana' }] }));
  await pc.sinc.sincronizar();
  assert.equal(pc.sinc.estado.fase, 'erro');
  assert.equal(confirmados(conta).length, 9);
});

test('dois aparelhos criando ao mesmo tempo fazem uma série só', async () => {
  const conta = criarGoogleFalso(), tempo = novoTempo();
  const pc = await aparelho(conta, tempo), celular = await aparelho(conta, tempo);
  await pc.dados.salvar('pacientes', convidada());
  let intrometeu = false;
  conta.antes = async (metodo, url) => {
    if (!intrometeu && metodo === 'POST' && url.pathname.endsWith('/events')) { intrometeu = true; await celular.sincronizar(); }
  };
  await pc.sincronizar();
  conta.antes = null;
  for (const a of [celular, pc, celular]) { tempo.passa(); await a.sincronizar(); }
  assert.equal(confirmados(conta).length, 1);
});

test('agenda apagada no Google: a série é recriada', async () => {
  const { conta, pc, semEco } = await comConvite();
  conta.agendas.clear();
  await pc.sincronizar();
  assert.equal(confirmados(conta).length, 1);
  assert.ok(pc.dados.lista('sessoes').every(s => s.link === confirmados(conta)[0].hangoutLink));
  await semEco();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_PADRAO } from '../app/js/modelo.js';
import { prontuarios } from '../app/js/prontuario.js';
import { criarGoogleFalso } from './google-falso.js';
import { aparelho, maria, novoTempo } from './aparelho.js';

const DIA = 24 * 60;
const docs = conta => [...conta.arquivos.values()].filter(f => f.name.startsWith('Prontuário'));
const doAno = (conta, ano) => docs(conta).find(f => f.name.startsWith(`Prontuário ${ano}`));
const envios = conta => conta.pedidos.filter(p => docs(conta).some(f => p === `PATCH /upload/drive/v3/files/${f.id}`)).length;

async function preparar() {
  const conta = criarGoogleFalso(), tempo = novoTempo(), pc = await aparelho(conta, tempo);
  await pc.dados.salvar('pacientes', maria());
  await pc.dados.salvar('sessoes', { id: 'avulsa20261221', pacienteId: 'maria', inicio: '2026-12-21T14:00', status: 'realizada', anotacoes: 'primeira conversa' });
  await pc.sincronizar();
  return { conta, tempo, pc };
}

test('conteúdo: separa por ano, protege o texto e omite sessão futura', () => {
  const p = maria({ cpf: '52998224725', observacoes: 'linha 1\nlinha <2>' });
  const s = (inicio, extra) => ({ id: inicio, pacienteId: 'maria', inicio, status: 'realizada', ...extra });
  const colecoes = {
    sessoes: [s('2027-01-04T14:00', { anotacoes: 'a & b' }), s('2026-12-28T14:00', { status: 'agendada' }), s('2027-03-01T14:00', { status: 'agendada' }),
      s('2027-01-05T10:00', { pacienteId: 'outro', anotacoes: 'de outra pessoa' })],
    documentos: [{ pacienteId: 'maria', tipo: 'relatorio', nome: 'laudo.pdf', driveId: 'd1', criadoEm: new Date('2026-12-29T10:00').getTime() }],
    notas: [{ pacienteId: 'maria', status: 'emitida', numero: '7', valor: 180, competencia: '2027-01-04' }],
  };
  const [velho, novo, ...resto] = prontuarios(p, colecoes, { ...CONFIG_PADRAO, profissional: 'Ana', crp: '06/1' }, '2027-02-01T09:00');
  assert.equal(resto.length, 0);
  assert.deepEqual([velho.ano, novo.ano], ['2026', '2027']);
  assert.match(velho.html, /28\/12\/2026, às 14:00<\/h3><p><i>Sem registro</);
  assert.match(velho.html, /id=d1">laudo\.pdf/);
  assert.match(novo.html, /linha 1<br>linha &lt;2&gt;/);
  assert.match(novo.html, /a &amp; b/);
  assert.match(novo.html, /nº 7/);
  assert.match(novo.html, /529\.982\.247-25/);
  assert.doesNotMatch(novo.html, /01\/03\/2027|de outra pessoa|laudo/);
});

test('atualiza uma vez por dia, no mesmo documento, e só se algo mudou', async () => {
  const { conta, tempo, pc } = await preparar();
  const [f] = docs(conta);
  assert.equal(docs(conta).length, 1);
  assert.equal(conta.arquivos.get(f.parents[0]).name, 'Maria da Silva');
  assert.equal(f.mimeType, 'application/vnd.google-apps.document');
  assert.match(f.bytes.toString(), /primeira conversa/);

  await pc.dados.salvar('sessoes', { id: 'avulsa20261221', anotacoes: 'texto corrigido' });
  await pc.sincronizar();
  assert.equal(envios(conta), 1);
  tempo.passa(DIA);
  await pc.sincronizar();
  assert.equal(envios(conta), 2);
  assert.match(f.bytes.toString(), /texto corrigido/);
  tempo.passa(DIA);
  await pc.sincronizar();
  assert.equal(envios(conta), 2);
  assert.equal(docs(conta).length, 1);
  assert.equal(pc.sinc.temPendencias(), false);
});

test('ano encerrado não muda com o cadastro, só com os próprios registros', async () => {
  const { conta, tempo, pc } = await preparar();
  tempo.passa(10 * DIA);
  await pc.sincronizar();
  assert.equal(docs(conta).length, 2);
  await pc.dados.salvar('pacientes', { id: 'maria', nome: 'Maria Souza', observacoes: 'mudou de cidade' });
  tempo.passa(DIA);
  await pc.sincronizar();
  assert.equal(doAno(conta, 2027).name, 'Prontuário 2027 - Maria Souza');
  assert.match(doAno(conta, 2027).bytes.toString(), /mudou de cidade/);
  assert.equal(doAno(conta, 2026).name, 'Prontuário 2026 - Maria da Silva');
  await pc.dados.salvar('sessoes', { id: 'avulsa20261221', anotacoes: 'complemento tardio' });
  tempo.passa(DIA);
  await pc.sincronizar();
  assert.match(doAno(conta, 2026).bytes.toString(), /complemento tardio/);
});

test('envio interrompido continua no mesmo documento; documento apagado é refeito', async () => {
  const conta = criarGoogleFalso(), tempo = novoTempo(), pc = await aparelho(conta, tempo);
  await pc.dados.salvar('pacientes', maria());
  conta.antes = (metodo, url) => docs(conta).some(f => url.pathname === `/upload/drive/v3/files/${f.id}`) && 403;
  await pc.sinc.sincronizar();
  assert.ok(pc.sinc.estado.erro);
  conta.antes = null;
  await pc.sincronizar();
  assert.equal(docs(conta).length, 1);
  assert.match(docs(conta)[0].bytes.toString(), /Maria da Silva/);

  docs(conta)[0].trashed = true;
  await pc.dados.salvar('pacientes', { id: 'maria', observacoes: 'nova' });
  tempo.passa(DIA);
  await pc.sincronizar();
  assert.equal(docs(conta).filter(f => !f.trashed).length, 1);
});

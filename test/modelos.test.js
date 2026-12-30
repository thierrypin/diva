import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CAMPOS_MODELO, CONFIG_PADRAO, TIPOS_DOCUMENTO, camposDoModelo, nomeDoTipo, temOriginal, tiposDeDocumento } from '../app/js/modelo.js';
import { conferirDocx, deTexto, paraTexto, preencherDocx, trocarCampos } from '../app/js/docx.js';
import { criarGoogleFalso } from './google-falso.js';
import { aparelho, maria, novoTempo } from './aparelho.js';

const pasta = new URL('../app/modelos/', import.meta.url);
const original = tipo => new Blob([readFileSync(new URL(`${tipo}.docx`, pasta))]);
const texto = xml => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m => m[1]).join('');

test('campos: valor no texto, campo partido em trechos, caracteres especiais e campo desconhecido', () => {
  const t = (...partes) => `<w:p>${partes.map(x => `<w:r><w:t>${x}</w:t></w:r>`).join('')}</w:p>`;
  const trocar = (...partes) => texto(trocarCampos(t(...partes), { paciente: 'Ana & <Bia>', crp: '06/1' }));
  assert.equal(trocar('Eu, {paciente}, CRP {crp}.'), 'Eu, Ana &amp; &lt;Bia&gt;, CRP 06/1.');
  assert.equal(trocar('Eu, {', 'pac', 'iente}, CRP {c', 'rp}.'), 'Eu, Ana &amp; &lt;Bia&gt;, CRP 06/1.');
  assert.equal(trocar('{outro} {crp'), '{outro} {crp');
  assert.equal(texto(trocarCampos(t('{pac') + t('iente}'), { paciente: 'x' })), '{paciente}'); // não junta parágrafos
});

test('cada tipo com original tem arquivo, e o arquivo só usa campos que existem', async () => {
  assert.deepEqual(readdirSync(pasta).sort(), Object.keys(TIPOS_DOCUMENTO).filter(temOriginal).map(t => `${t}.docx`).sort());
  const campos = Object.fromEntries(Object.keys(CAMPOS_MODELO).map(k => [k, `<${k}>`]));
  for (const nome of readdirSync(pasta)) {
    const cheio = await preencherDocx(original(nome.replace('.docx', '')), campos);
    await conferirDocx(cheio);
    const { document, header } = await partes(cheio);
    assert.match(header, /&lt;profissional&gt;/, nome);
    assert.doesNotMatch(texto(document) + texto(header), /\{\w+\}/, nome);
  }
});

async function partes(blob) {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const arquivo = `${mkdtempSync('/tmp/diva-')}/a.docx`;
  writeFileSync(arquivo, Buffer.from(await blob.arrayBuffer()));
  const ler = p => execFileSync('unzip', ['-p', arquivo, p]).toString();
  return { document: ler('word/document.xml'), header: ler('word/header1.xml') };
}

test('dados do cadastro: idade antes e depois do aniversário, e espaço para o que falta', () => {
  const p = maria({ nascimento: '1990-06-15', cpf: '52998224725' });
  const c = camposDoModelo(p, { ...CONFIG_PADRAO, municipio: 'Campinas' }, '2026-06-14');
  assert.deepEqual([c.idade, c.cpf, c.duracao, c.municipio, c.crp, c.data], ['35', '529.982.247-25', '50', 'Campinas', '__________', '14 de junho de 2026']);
  assert.equal(camposDoModelo(p, CONFIG_PADRAO, '2026-06-15').idade, '36');
  assert.equal(camposDoModelo(maria(), CONFIG_PADRAO, '2026-06-15').idade, '__________');
});

test('arquivo que não é .docx é recusado', async () => {
  await assert.rejects(conferirDocx(new Blob(['oi'])), /não é um documento \.docx/);
  await assert.rejects(conferirDocx(original('laudo').slice(0, 5000)), /não é um documento \.docx/);
});

test('modelo dela chega ao outro aparelho em arquivo próprio; tipo excluído mantém o nome', async () => {
  const conta = criarGoogleFalso(), tempo = novoTempo(), pc = await aparelho(conta, tempo), celular = await aparelho(conta, tempo);
  await pc.dados.salvar('modelos', { id: 'plano', nome: 'Plano terapêutico', arquivo: { nome: 'p.docx', conteudo: await paraTexto(original('laudo')) } });
  await pc.sincronizar();
  await celular.sincronizar();
  assert.ok([...conta.arquivos.values()].some(f => f.name === 'modelos.json'));
  const { arquivo } = celular.dados.pega('modelos', 'plano');
  assert.deepEqual(await deTexto(arquivo.conteudo).arrayBuffer(), await original('laudo').arrayBuffer());
  assert.equal(tiposDeDocumento(celular.dados.lista('modelos')).plano, 'Plano terapêutico');

  tempo.passa();
  await celular.dados.excluir('modelos', 'plano', { nome: 'Plano terapêutico' });
  await celular.sincronizar();
  await pc.sincronizar();
  assert.equal(tiposDeDocumento(pc.dados.lista('modelos')).plano, undefined);
  assert.equal(nomeDoTipo('plano', [...pc.dados.mapa('modelos').values()]), 'Plano terapêutico');
});

test('Google Docs: recebe o modelo; se o envio falha, não sobra documento em branco', async () => {
  const conta = criarGoogleFalso(), pc = await aparelho(conta, novoTempo());
  await pc.dados.salvar('pacientes', maria());
  await pc.sincronizar();
  const id = await pc.sinc.criarDocumentoGoogle('maria', 'Laudo', original('laudo'));
  assert.equal(conta.arquivos.get(id).mimeType, 'application/vnd.google-apps.document');
  assert.deepEqual(conta.arquivos.get(id).bytes, readFileSync(new URL('laudo.docx', pasta)));
  conta.antes = (metodo, url) => url.pathname.startsWith('/upload/') && 403;
  await assert.rejects(pc.sinc.criarDocumentoGoogle('maria', 'Outro laudo', original('laudo')));
  assert.equal([...conta.arquivos.values()].find(f => f.name === 'Outro laudo').trashed, true);
});

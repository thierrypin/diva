import { Cabecalho, Campo, Icone, baixarArquivo, html, recado, useState } from '../ui.js';
import { arquivoDoModelo, dados, guardarModelo } from '../app.js';
import { CAMPOS_MODELO, TIPOS_DOCUMENTO, novoId, temOriginal, tiposDeDocumento } from '../modelo.js';

export function Modelos() {
  const [nome, setNome] = useState('');
  const { outro, ...tipos } = tiposDeDocumento(dados.lista('modelos')); // "Outro" é para o que não se repete

  const criar = async e => {
    e.preventDefault();
    const novo = nome.trim();
    if (Object.values({ ...tipos, outro }).some(n => n.toLowerCase() === novo.toLowerCase())) return recado('Já existe um tipo com esse nome.');
    await dados.salvar('modelos', { id: novoId(), nome: novo });
    setNome('');
    recado(`${novo}: tipo criado. Se quiser, envie um modelo para ele.`);
  };
  const enviar = async (tipo, arquivo) => {
    try {
      await guardarModelo(tipo, arquivo);
      recado(`${tipos[tipo]}: modelo atualizado`);
    } catch (e) {
      recado(e.message);
    }
  };
  const baixar = async tipo => {
    try {
      baixarArquivo(await arquivoDoModelo(tipo), `Modelo - ${tipos[tipo]}.docx`);
    } catch (e) {
      recado(e.message);
    }
  };
  const tirarModelo = tipo => confirm(temOriginal(tipo) ? `Voltar ao modelo original de "${tipos[tipo]}"? O seu será apagado.`
    : `Tirar o modelo de "${tipos[tipo]}"? Os documentos novos vão abrir em branco.`) && dados.salvar('modelos', { id: tipo, arquivo: null });
  const excluir = tipo => confirm(`Excluir o tipo "${tipos[tipo]}" e o modelo dele? Os documentos já criados continuam.`)
    && dados.excluir('modelos', tipo, { nome: tipos[tipo] });

  return html`
    <${Cabecalho} titulo="Modelos de documentos" voltarPara="ajustes" />
    <p class="dica">Cada tipo de documento pode ter um modelo. Ele abre já preenchido com os dados do paciente em "Escrever no Google Docs".
      Para mudar um modelo: baixe, edite no Word, no LibreOffice ou no Google Docs, salve como .docx e envie de volta.</p>
    <ul class="lista">${Object.entries(tipos).map(([tipo, rotulo]) => {
      const meu = dados.pega('modelos', tipo)?.arquivo;
      return html`
        <li key=${tipo} class="documento">
          <${Icone} n="documento" />
          <span class="quem"><b>${rotulo}</b><small>${meu ? `Seu modelo: ${meu.nome}` : temOriginal(tipo) ? 'Modelo original' : 'Sem modelo: abre em branco'}</small></span>
          ${meu && html`<button class="so-icone" title=${temOriginal(tipo) ? 'Voltar ao original' : 'Tirar o modelo'}
            aria-label="${temOriginal(tipo) ? 'Voltar ao original' : 'Tirar o modelo'}: ${rotulo}" onClick=${() => tirarModelo(tipo)}><${Icone} n="desfazer" /></button>`}
          ${(meu || temOriginal(tipo)) && html`<button class="so-icone" title="Baixar modelo" aria-label="Baixar modelo: ${rotulo}" onClick=${() => baixar(tipo)}><${Icone} n="baixar" /></button>`}
          <label class="so-icone" title="Enviar meu modelo"><${Icone} n="enviar" />
            <input type="file" accept=".docx" class="escondido" aria-label="Enviar meu modelo: ${rotulo}"
              onChange=${async e => { const [a] = e.target.files; e.target.value = ''; if (a) await enviar(tipo, a); }} /></label>
          ${!(tipo in TIPOS_DOCUMENTO) && html`<button class="so-icone" title="Excluir tipo" aria-label="Excluir tipo: ${rotulo}" onClick=${() => excluir(tipo)}><${Icone} n="lixeira" /></button>`}
        </li>`;
    })}</ul>
    <form class="cartao" onSubmit=${criar}><h2>Novo tipo de documento</h2>
      <${Campo} rotulo="Nome"><input required maxlength="60" pattern=".*\\S.*" autocomplete="off" placeholder="Autorização, plano terapêutico…" value=${nome} onInput=${e => setNome(e.target.value)} /><//>
      <button class="botao"><${Icone} n="mais" />Criar tipo</button>
    </form>
    <section class="cartao"><h2>Campos que o app preenche</h2>
      <p class="dica">Escreva no modelo exatamente assim, com as chaves. O que faltar no cadastro vira um espaço para preencher.</p>
      <ul class="campos">${Object.entries(CAMPOS_MODELO).map(([k, d]) => html`<li key=${k}><code>{${k}}</code> ${d}</li>`)}</ul>
    </section>
    <p class="dica">Os modelos originais seguem a estrutura da Resolução CFP nº 6/2019 para declaração, atestado, relatório e laudo.
      Leia e adapte antes de usar; o contrato merece a revisão de um advogado.</p>`;
}

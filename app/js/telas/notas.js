import { Alerta, Cabecalho, Campo, Externo, Icone, Vazio, copiar, html, recado, useForm } from '../ui.js';
import { anexar, completa, dados, pacientes, semRegistro, sessoes } from '../app.js';
import {
  STATUS, dataCheia, dataCurta, descricaoNota, ehCobrada, ehFalta, faltaParaNota, formatarDocumento, hoje, hora, lerValor, mesLongo, montarNotas, numero, reais,
  sessoesSemNota, somaMeses, somar, tomador,
} from '../modelo.js';
import { BotaoArquivo, ListaDocumentos } from './pacientes.js';

const EMISSOR = 'https://www.nfse.gov.br/EmissorNacional';
const SITUACAO = { preparada: 'A emitir', emitida: 'Emitida', cancelada: 'Cancelada' };
const quantas = n => n === 1 ? '1 sessão' : `${n} sessões`;

export function Notas({ mes = hoje().slice(0, 7) }) {
  const cfg = dados.config(), todas = dados.lista('notas');
  const livres = sessoesSemNota(sessoes(), todas, mes);
  const semNota = pacientes().map(p => ({ p, lista: livres.filter(s => s.pacienteId === p.id) })).filter(x => x.lista.length);
  const notas = todas.filter(n => n.mes === mes).map(n => ({ ...n, p: dados.pega('pacientes', n.pacienteId) })).filter(n => n.p)
    .sort((a, b) => a.p.nome.localeCompare(b.p.nome, 'pt-BR') || a.competencia.localeCompare(b.competencia));
  const emitidas = notas.filter(n => n.status === 'emitida');
  const pendentes = semRegistro().filter(s => s.inicio.startsWith(mes)).length;
  const faltaCfg = [['profissional', 'nome'], ['crp', 'CRP'], ['municipio', 'município']].filter(([k]) => !cfg[k]).map(([, r]) => r);
  const preparar = async itens => {
    for (const { p, lista } of itens) for (const n of montarNotas(p, lista, cfg)) await dados.salvar('notas', n);
  };
  return html`
    <${Cabecalho} titulo="Notas fiscais">
      <div class="passos">
        <a class="so-icone" href="#/notas/${somaMeses(mes, -1)}" aria-label="Mês anterior"><${Icone} n="anterior" /></a>
        <b>${mesLongo(mes)}</b>
        <a class="so-icone" href="#/notas/${somaMeses(mes, 1)}" aria-label="Próximo mês"><${Icone} n="proximo" /></a>
      </div>
    <//>
    ${faltaCfg.length > 0 && html`<${Alerta}>Para preparar notas, preencha em <a href="#/ajustes">Ajustes</a>: ${faltaCfg.join(', ')}.<//>`}
    ${pendentes > 0 && html`<${Alerta}>${quantas(pendentes)} deste mês sem registro. Só entram em nota as marcadas como realizadas ou falta cobrada. <a href="#/agenda">Ver na agenda</a><//>`}
    ${semNota.length > 0 && html`
      <section><h2>Sessões a cobrar sem nota</h2>
        <ul class="lista">${semNota.map(({ p, lista }) => {
          const falta = faltaParaNota(p);
          return html`<li key=${p.id} class="documento">
            <span class="quem"><b>${p.nome}</b><small>${quantas(lista.length)} · ${reais(somar(lista.map(s => s.preco)))}</small>
              ${falta.length > 0 && html`<small><a href="#/paciente/${p.id}/cadastro">Falta ${falta.join(', ')}</a></small>`}</span>
            <button class="botao" disabled=${faltaCfg.length > 0} onClick=${() => preparar([{ p, lista }])}>Preparar</button></li>`;
        })}</ul>
        ${semNota.length > 1 && html`<button class="botao principal" disabled=${faltaCfg.length > 0} onClick=${() => preparar(semNota)}>Preparar todas</button>`}
      </section>`}
    ${notas.length > 0 && html`
      <section><h2>Notas de ${mesLongo(mes)}</h2>
        <ul class="lista">${notas.map(n => html`<li key=${n.id}><a href="#/nota/${n.id}">
          <span class="quem"><b>${n.p.nome}</b><small><em class="nota-${n.status}">${SITUACAO[n.status]}</em>${n.numero && ` nº ${n.numero}`} · ${quantas(n.sessoes.length)}</small></span>
          <span class="valor">${reais(n.valor)}</span></a></li>`)}</ul>
        <p class="total">Emitido no mês: <b>${reais(somar(emitidas.map(n => n.valor)))}</b> em ${emitidas.length === 1 ? '1 nota' : `${emitidas.length} notas`}</p>
      </section>`}
    ${!semNota.length && !notas.length && html`<${Vazio}>Nenhuma sessão a cobrar em ${mesLongo(mes)}.<//>`}`;
}

export function Nota({ id }) {
  const n = dados.pega('notas', id), p = n && dados.pega('pacientes', n.pacienteId);
  if (!p) return html`<${Cabecalho} titulo="Nota fiscal" voltarPara="notas" /><${Vazio}>Esta nota não existe mais.<//>`;
  const documentos = dados.lista('documentos').filter(d => d.notaId === id);
  const excluir = async () => {
    if (!confirm('Descartar esta nota? As sessões voltam para a lista de sessões sem nota.')) return;
    location.replace(`#/notas/${n.mes}`);
    await dados.excluir('notas', id);
  };
  const cancelar = () => confirm('Marcar como cancelada? O cancelamento de verdade é feito no Emissor Nacional; aqui, as sessões ficam livres para uma nova nota.')
    && dados.salvar('notas', { id, status: 'cancelada' });
  return html`
    <${Cabecalho} titulo=${p.nome} voltarPara="notas/${n.mes}"><a class="botao" href="#/paciente/${p.id}/cadastro">Cadastro</a><//>
    <p class="subtitulo"><em class="nota-${n.status}">${SITUACAO[n.status]}</em>${n.numero && ` nº ${n.numero}`} · ${mesLongo(n.mes)} · ${reais(n.valor)}</p>
    ${n.status === 'preparada' && html`<${Preparada} n=${n} p=${p} />`}
    ${n.status !== 'preparada' && html`<p class="cartao">${n.descricao}</p>`}
    ${(documentos.length > 0 || n.status === 'emitida') && html`
      <section><h2>Arquivos da nota</h2>
        ${documentos.length > 0 && html`<${ListaDocumentos} documentos=${documentos} />`}
        <${BotaoArquivo} aoEscolher=${a => anexar(p.id, 'nota', a, { notaId: id })}>Anexar PDF ou XML<//>
      </section>`}
    ${n.status === 'preparada' && html`<button class="botao perigo" onClick=${excluir}><${Icone} n="lixeira" />Descartar nota</button>`}
    ${n.status === 'emitida' && html`<button class="botao perigo" onClick=${cancelar}>Nota cancelada no emissor</button>`}`;
}

function Preparada({ n, p }) {
  const cfg = dados.config(), t = tomador(p), falta = faltaParaNota(p);
  const faltaReforma = n.competencia >= '2027' && !(cfg.cst && cfg.classTrib && cfg.indicadorOperacao);
  const f = useForm({ numero: '' });
  const outras = new Set(dados.lista('notas').filter(x => x.id !== n.id && x.status !== 'cancelada').flatMap(x => x.sessoes));
  const candidatas = sessoes(s => s.pacienteId === p.id && s.inicio.startsWith(n.mes) && (ehCobrada(s) || ehFalta(s)) && !outras.has(s.id));
  const mudar = m => dados.salvar('notas', { id: n.id, ...m });
  const escolher = ids => {
    const lista = ids.map(i => dados.pega('sessoes', i)).filter(Boolean).map(completa).sort((a, b) => a.inicio.localeCompare(b.inicio));
    if (lista.length) mudar({ sessoes: lista.map(s => s.id), valor: somar(lista.map(s => s.preco)), descricao: descricaoNota(lista, cfg), competencia: lista.at(-1).inicio.slice(0, 10) });
    else recado('A nota precisa de pelo menos uma sessão.');
  };
  // Mesma ordem e mesmos nomes das telas do Emissor Nacional (Guia do Emissor Público Nacional Web, v1.4).
  const passos = {
    '1. Pessoas': [
      ['Data de Competência', dataCheia(n.competencia)], ['CPF/CNPJ do tomador', formatarDocumento(t.documento)], ['Nome', t.nome],
      ['Telefone', t.telefone], ['E-mail', t.email], ['CEP', p.cep], ['Número', p.numero], ['Complemento', p.complemento],
    ],
    '2. Serviço': [
      ['Município da prestação', cfg.municipio], ['Código de Tributação Nacional', cfg.codigoServico], ['Item da NBS', cfg.nbs],
      ['CST', cfg.cst], ['cClassTrib', cfg.classTrib], ['Código indicador da operação', cfg.indicadorOperacao], ['Descrição do Serviço', n.descricao],
    ],
    '3. Valores': [['Valor do serviço prestado', numero(n.valor)]],
  };
  const emitida = async e => {
    e.preventDefault();
    f.salvo();
    await mudar({ status: 'emitida', numero: f.v.numero.trim() });
    recado('Nota registrada. Agora anexe o PDF e o XML.');
  };
  return html`
    ${falta.length > 0 && html`<${Alerta}>Falta no <a href="#/paciente/${p.id}/cadastro">cadastro</a>: ${falta.join(', ')}.<//>`}
    ${faltaReforma && html`<${Alerta}>Em 2027 o emissor também pede CST, cClassTrib e indicador da operação (IBS e CBS). Peça os valores à contabilidade e preencha em <a href="#/ajustes">Ajustes</a>.<//>`}
    <section class="cartao">
      <h2>O que entra na nota</h2>
      ${candidatas.map(s => html`<label key=${s.id} class="marcar">
        <input type="checkbox" checked=${n.sessoes.includes(s.id)}
          onChange=${e => { const marcada = e.target.checked; e.target.checked = n.sessoes.includes(s.id); escolher(marcada ? [...n.sessoes, s.id] : n.sessoes.filter(i => i !== s.id)); }} />
        <span>${dataCurta(s.inicio)} às ${hora(s.inicio)} · ${reais(s.preco)}${ehFalta(s) ? ` · ${STATUS[s.status]}` : ''}</span></label>`)}
      <div class="grade">
        <${Campo} rotulo="Competência"><input type="date" value=${n.competencia} onChange=${e => e.target.value && mudar({ competencia: e.target.value })} /><//>
        <${Campo} rotulo="Valor (R$)"><input inputmode="decimal" value=${numero(n.valor)} onChange=${e => mudar({ valor: lerValor(e.target.value) ?? 0 })} /><//>
        <${Campo} rotulo="Descrição" classe="larga"><textarea rows="3" value=${n.descricao} onChange=${e => mudar({ descricao: e.target.value })}></textarea><//>
      </div>
    </section>
    <section class="cartao">
      <h2>Emitir</h2>
      <p>Abra o emissor, escolha "Emissão Completa" e copie os campos na ordem. Toque em um campo para copiar.</p>
      <${Externo} class="botao principal" href=${EMISSOR}><${Icone} n="abrir" />Abrir Emissor Nacional<//>
      ${Object.entries(passos).map(([titulo, campos]) => html`
        <h3 key=${titulo}>${titulo}</h3>
        <ul class="copiaveis">${campos.filter(([, valor]) => valor).map(([rotulo, valor]) => html`
          <li key=${rotulo}><button onClick=${() => copiar(valor, `Copiado: ${rotulo}`)}><small>${rotulo}</small><span>${valor}</span><${Icone} n="copiar" t="16" /></button></li>`)}</ul>`)}
    </section>
    <form class="cartao" onSubmit=${emitida}>
      <h2>Depois de emitir</h2>
      <${Campo} rotulo="Número da NFS-e"><input required inputmode="numeric" ...${f.liga('numero')} /><//>
      <button class="botao principal">Marcar como emitida</button>
    </form>`;
}

import { Abas, Cabecalho, Campo, Externo, Icone, Opcoes, Segmentos, Vazio, baixarArquivo, html, linkDrive, recado, useForm, useState } from '../ui.js';
import { anexar, dados, disco, excluirDocumento, excluirPaciente, google, modeloPreenchido, pacientes, sessoes, sinc } from '../app.js';
import {
  DIAS_SEMANA, MODALIDADES, SITUACOES, agora, ajustarHorarios, dataCheia, documentoValido, formatarDocumento, hoje,
  lerValor, linkWhatsApp, nomeDoTipo, novoId, numero, reais, soDocumento, telefoneInternacional, temOriginal, tiposDeDocumento,
} from '../modelo.js';
import { Cartao } from './agenda.js';

const horariosDe = p => (p.horarios ?? []).filter(h => !h.ate || h.ate >= hoje()).map(h => `${DIAS_SEMANA[h.dia]} ${h.hora}${+h.cada === 2 ? ' (quinzenal)' : ''}`).join(', ');
const semAcento = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function Pacientes() {
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState('ativo');
  const [modalidade, setModalidade] = useState('todos');
  const todos = pacientes();
  const achados = todos.filter(p => busca ? semAcento(p.nome).includes(semAcento(busca)) : situacao === 'todas' || p.situacao === situacao);
  const da = m => achados.filter(p => m === 'todos' || (p.modalidade ?? 'presencial') === m);
  const lista = da(modalidade);
  const contagens = Object.fromEntries(Object.entries({ todos: 'Todos', online: MODALIDADES.online, presencial: MODALIDADES.presencial })
    .map(([m, rotulo]) => [m, `${rotulo} (${da(m).length})`]));
  return html`
    <${Cabecalho} titulo="Pacientes"><a class="botao principal" href="#/paciente/novo"><${Icone} n="mais" />Paciente</a><//>
    <div class="filtros">
      <label class="busca"><${Icone} n="busca" t="18" /><input type="search" placeholder="Buscar por nome" aria-label="Buscar por nome"
        value=${busca} onInput=${e => setBusca(e.target.value)} /></label>
      <select aria-label="Situação" value=${situacao} onInput=${e => setSituacao(e.target.value)}><${Opcoes} de=${{ ...SITUACOES, todas: 'Todas' }} /></select>
    </div>
    ${todos.length > 0 && html`<${Segmentos} rotulo="Modalidade" opcoes=${contagens} valor=${modalidade} aoEscolher=${setModalidade} />`}
    ${lista.length ? html`<ul class="lista">${lista.map(p => html`
      <li key=${p.id}><a href="#/paciente/${p.id}/sessoes">
        <span class="quem"><b>${p.nome}</b><small><${Icone} n=${p.modalidade} t="14" />${horariosDe(p) || 'Sem horário fixo'}</small></span>
        <span class="valor">${reais(p.preco)}</span>
      </a></li>`)}</ul>`
    : html`<${Vazio}>${achados.length ? `Nenhum paciente ${MODALIDADES[modalidade].toLowerCase()} ${busca ? 'com esse nome' : situacao === 'todas' ? 'cadastrado' : 'nesta situação'}.`
      : busca ? 'Ninguém com esse nome.' : todos.length ? 'Ninguém nesta situação.' : html`Nenhum paciente ainda. <a href="#/paciente/novo">Cadastre o primeiro</a>.`}<//>`}`;
}

export function Paciente({ id, aba = 'sessoes' }) {
  if (id === 'novo') return html`<${Cabecalho} titulo="Novo paciente" voltarPara="pacientes" /><${Cadastro} />`;
  const p = dados.pega('pacientes', id);
  if (!p) return html`<${Cabecalho} titulo="Paciente" voltarPara="pacientes" /><${Vazio}>Este cadastro não existe mais.<//>`;
  const whats = linkWhatsApp(p.telefone, '');
  return html`
    <${Cabecalho} titulo=${p.nome} voltarPara="pacientes">
      ${whats && html`<${Externo} class="botao" href=${whats.split('?')[0]}><${Icone} n="conversa" />WhatsApp<//>`}
      <a class="botao principal" href="#/nova-sessao/${hoje()}/${id}"><${Icone} n="mais" />Sessão</a>
    <//>
    <p class="subtitulo">${[SITUACOES[p.situacao], horariosDe(p), reais(p.preco)].filter(Boolean).join(' · ')}</p>
    <${Abas} base="paciente/${id}" atual=${aba} abas=${[['sessoes', 'Sessões'], ['documentos', 'Documentos'], ['cadastro', 'Cadastro']]} />
    ${aba === 'sessoes' && html`<${Historico} p=${p} />`}
    ${aba === 'documentos' && html`<${Documentos} p=${p} />`}
    ${aba === 'cadastro' && html`<${Cadastro} key=${id} p=${p} />`}`;
}

function Historico({ p }) {
  const todas = sessoes(s => s.pacienteId === p.id), agoraMesmo = agora();
  const proximas = todas.filter(s => s.inicio >= agoraMesmo), passadas = todas.filter(s => s.inicio < agoraMesmo).reverse();
  return html`
    <section><h2>Próximas</h2>
      ${proximas.length ? proximas.slice(0, 4).map(s => html`<${Cartao} key=${s.id} s=${s} semNome />`) : html`<${Vazio}>Nenhuma sessão agendada.<//>`}
    </section>
    <section><h2>Histórico</h2>
      ${passadas.length ? passadas.map(s => html`
        <div key=${s.id} class="passada">
          <${Cartao} s=${s} semNome />
          ${s.anotacoes && html`<p class="trecho">${s.anotacoes}</p>`}
        </div>`) : html`<${Vazio}>Nenhuma sessão até agora.<//>`}
    </section>`;
}

// ---------- documentos ----------

const tamanho = n => n >= 1e6 ? `${numero(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`;

export function ListaDocumentos({ documentos }) {
  const modelos = [...dados.mapa('modelos').values()];
  // Ainda não está no Drive: baixa a cópia deste aparelho. Não abre no navegador porque um arquivo
  // recebido de terceiros (HTML, por exemplo) rodaria no mesmo endereço do app, com acesso aos dados.
  const baixar = async d => {
    const blob = await disco.arquivo(d.id);
    if (!blob) return recado('O arquivo ainda está no outro aparelho. Abra o app nele para concluir o envio.');
    baixarArquivo(blob, d.nome);
  };
  const excluir = d => confirm(`Excluir "${d.nome}"? Se já estiver no Drive, vai para a lixeira e pode ser recuperado por 30 dias.`) && excluirDocumento(d);
  return html`<ul class="lista">${documentos.map(d => html`
    <li key=${d.id} class="documento">
      <${Icone} n="documento" />
      <span class="quem"><b>${d.nome}</b><small>${[nomeDoTipo(d.tipo, modelos), dataCheia(hoje(new Date(d.criadoEm))),
        d.tamanho && tamanho(d.tamanho), !d.enviado && 'aguardando envio para o Drive'].filter(Boolean).join(' · ')}</small></span>
      ${d.enviado ? html`<${Externo} class="so-icone" href=${linkDrive(d.driveId)} aria-label="Abrir ${d.nome}"><${Icone} n="abrir" /><//>`
        : html`<button class="so-icone" onClick=${() => baixar(d)} aria-label="Baixar ${d.nome}"><${Icone} n="baixar" /></button>`}
      <button class="so-icone" onClick=${() => excluir(d)} aria-label="Excluir ${d.nome}"><${Icone} n="lixeira" /></button>
    </li>`)}</ul>`;
}

export const BotaoArquivo = ({ aoEscolher, children }) => html`
  <label class="botao"><${Icone} n="enviar" />${children}
    <input type="file" multiple class="escondido" onChange=${async e => { const a = [...e.target.files]; e.target.value = ''; if (a.length) await aoEscolher(a); }} />
  </label>`;

function Documentos({ p }) {
  const [tipo, setTipo] = useState('anamnese');
  const [criando, setCriando] = useState(false);
  const documentos = dados.lista('documentos').filter(d => d.pacienteId === p.id).sort((a, b) => b.criadoEm - a.criadoEm);
  const tipos = tiposDeDocumento(dados.lista('modelos')), escolhido = tipo in tipos ? tipo : 'outro';
  const comModelo = temOriginal(escolhido) || !!dados.pega('modelos', escolhido)?.arquivo;
  const nome = `${tipos[escolhido]} - ${p.nome} - ${dataCheia(hoje()).replaceAll('/', '-')}`;
  async function baixarModelo() {
    try {
      baixarArquivo(await modeloPreenchido(escolhido, p), `${nome}.docx`);
    } catch (e) {
      recado(`Não foi possível baixar o modelo: ${e.message}`);
    }
  }
  async function criarNoDocs() {
    if (!google.conectado()) return recado('Para criar no Google Docs, conecte a conta Google em Ajustes.');
    setCriando(true);
    try {
      const driveId = await sinc.criarDocumentoGoogle(p.id, nome, await modeloPreenchido(escolhido, p));
      await dados.salvar('documentos', { id: crypto.randomUUID(), pacienteId: p.id, tipo: escolhido, nome, criadoEm: Date.now(), driveId, enviado: true });
      const abrir = () => window.open(linkDrive(driveId), '_blank');
      if (!abrir()) recado('Documento criado.', { acao: 'Abrir', aoClicar: abrir }); // a criação demorou e o navegador barrou a janela
    } catch (e) {
      recado(`Não foi possível criar o documento: ${e.message}`);
    }
    setCriando(false);
  }
  return html`
    <div class="filtros">
      <select aria-label="Tipo do documento" value=${escolhido} onInput=${e => setTipo(e.target.value)}><${Opcoes} de=${tipos} /></select>
      <${BotaoArquivo} aoEscolher=${a => anexar(p.id, escolhido, a)}>Enviar arquivo<//>
      <button class="botao" disabled=${criando} onClick=${criarNoDocs}><${Icone} n="editar" />${criando ? 'Criando…' : 'Escrever no Google Docs'}</button>
      ${comModelo && html`<button class="botao" onClick=${baixarModelo}><${Icone} n="baixar" />Baixar modelo</button>`}
    </div>
    <p class="dica">${comModelo ? 'O modelo já vem com os dados do cadastro. Para escrever no computador, baixe o modelo e depois use "Enviar arquivo".'
      : 'Este tipo não tem modelo: o Google Docs abre em branco.'} <a href="#/modelos">Modelos de documentos</a></p>
    ${documentos.length ? html`<${ListaDocumentos} documentos=${documentos} />`
      : html`<${Vazio}>Anamnese, relatórios e outros arquivos ficam aqui e na pasta do paciente no Google Drive.<//>`}`;
}

// ---------- cadastro ----------

function Horarios({ f }) {
  const mudar = (id, m) => f.mudar({ horarios: f.v.horarios.map(h => h.id === id ? { ...h, ...m } : h) });
  return html`
    ${f.v.horarios.map(h => html`
      <div key=${h.id} class="horario">
        <${Campo} rotulo="Dia"><select value=${h.dia} onInput=${e => mudar(h.id, { dia: +e.target.value })}>
          ${[1, 2, 3, 4, 5, 6, 0].map(d => html`<option key=${d} value=${d}>${DIAS_SEMANA[d]}</option>`)}</select><//>
        <${Campo} rotulo="Hora"><input type="time" required value=${h.hora} onInput=${e => mudar(h.id, { hora: e.target.value })} /><//>
        <${Campo} rotulo="Frequência"><select value=${h.cada} onInput=${e => mudar(h.id, { cada: +e.target.value })}>
          <option value="1">Toda semana</option><option value="2">A cada 2 semanas</option></select><//>
        <${Campo} rotulo="A partir de"><input type="date" required min="2000-01-01" value=${h.desde} onInput=${e => mudar(h.id, { desde: e.target.value })} /><//>
        <${Campo} rotulo="Até (opcional)"><input type="date" value=${h.ate ?? ''} onInput=${e => mudar(h.id, { ate: e.target.value || null })} /><//>
        <button type="button" class="so-icone" aria-label="Remover horário" onClick=${() => f.mudar({ horarios: f.v.horarios.filter(x => x.id !== h.id) })}><${Icone} n="lixeira" /></button>
      </div>`)}
    <button type="button" class="botao" onClick=${() => f.mudar({ horarios: [...f.v.horarios, { id: novoId(12), dia: 1, hora: '', cada: 1, desde: hoje() }] })}>
      <${Icone} n="mais" />Horário fixo</button>`;
}

function Cadastro({ p }) {
  const f = useForm({
    situacao: 'ativo', modalidade: 'presencial', cobranca: 'mensal', quemPaga: 'paciente', horarios: [], ...p,
    preco: numero(p?.preco), cpf: formatarDocumento(p?.cpf), pagadorDocumento: formatarDocumento(p?.pagadorDocumento),
  });
  const { v } = f;
  const documentoErrado = t => t && !documentoValido(t) && 'Número inválido';

  async function buscarCep(e) {
    const cep = e.target.value.replace(/\D/g, '');
    if (cep.length !== 8) return;
    try {
      const r = await (await fetch(`https://viacep.com.br/ws/${cep}/json/`)).json();
      if (r.erro) return recado('CEP não encontrado.');
      f.mudar({ cep: r.cep, logradouro: r.logradouro, bairro: r.bairro, cidade: r.localidade, uf: r.uf });
    } catch { /* sem internet: ela preenche à mão */ }
  }

  async function salvar(e) {
    e.preventDefault();
    const id = p?.id ?? novoId();
    const novo = { ...(p ? f.mudancas : v), id };
    const converter = { nome: t => t.trim(), email: t => t.trim(), preco: t => lerValor(t) ?? 0, duracao: t => +t || null, cpf: soDocumento, pagadorDocumento: soDocumento };
    for (const k in converter) if (k in novo) novo[k] = converter[k](novo[k]);
    if (novo.horarios || novo.situacao) novo.horarios = ajustarHorarios(p, { ...p, ...novo }, hoje());
    f.salvo();
    await dados.salvar('pacientes', novo);
    await dados.atualizarSessoes();
    recado('Cadastro salvo');
    location.replace(`#/paciente/${id}/sessoes`);
  }

  async function excluir() {
    const n = sessoes(s => s.pacienteId === p.id && s.status !== 'agendada').length;
    if (!confirm(`Excluir ${p.nome} com ${n === 1 ? '1 sessão registrada' : `${n} sessões registradas`} e todos os documentos?\n\n`
      + 'O CFP exige guardar os registros por pelo menos 5 anos. Para quem parou o atendimento, use a situação "Encerrado".')) return;
    location.replace('#/pacientes');
    await excluirPaciente(p);
    recado(`${p.nome}: cadastro excluído`);
  }

  return html`
    <form onSubmit=${salvar}>
      <section class="cartao"><h2>Informações gerais</h2>
        <div class="grade">
          <${Campo} rotulo="Nome completo" classe="larga"><input required autocomplete="off" ...${f.liga('nome')} /><//>
          <${Campo} rotulo="Como chamar nas mensagens" dica="Vazio: primeiro nome"><input autocomplete="off" ...${f.liga('tratamento')} /><//>
          <${Campo} rotulo="Situação"><select ...${f.liga('situacao')}><${Opcoes} de=${SITUACOES} /></select><//>
          <${Campo} rotulo="WhatsApp para avisos" erro=${v.telefone && !telefoneInternacional(v.telefone) && 'Inclua o DDD'}>
            <input type="tel" autocomplete="off" placeholder="(11) 98765-4321" ...${f.liga('telefone')} /><//>
          <${Campo} rotulo="E-mail"><input type="email" required=${!!v.convidar} autocomplete="off" ...${f.liga('email')} /><//>
          <${Campo} rotulo="CPF" erro=${documentoErrado(v.cpf)}><input inputmode="numeric" autocomplete="off" ...${f.liga('cpf')} /><//>
          <${Campo} rotulo="Nascimento"><input type="date" ...${f.liga('nascimento')} /><//>
          <${Campo} rotulo="Responsável ou emergência"><input autocomplete="off" ...${f.liga('contatoNome')} /><//>
          <${Campo} rotulo="Telefone do contato"><input type="tel" autocomplete="off" ...${f.liga('contatoTelefone')} /><//>
          <${Campo} rotulo="Observações" classe="larga"><textarea rows="3" ...${f.liga('observacoes')}></textarea><//>
        </div>
      </section>

      <section class="cartao"><h2>Atendimento</h2>
        <div class="grade">
          <${Campo} rotulo="Modalidade"><select ...${f.liga('modalidade')}><${Opcoes} de=${MODALIDADES} /></select><//>
          <${Campo} rotulo="Valor da sessão (R$)"><input required inputmode="decimal" ...${f.liga('preco')} /><//>
          <${Campo} rotulo="Nota fiscal"><select ...${f.liga('cobranca')}><${Opcoes} de=${{ mensal: 'Uma por mês', sessao: 'Uma por sessão' }} /></select><//>
          <${Campo} rotulo="Duração (min)"><input type="number" min="5" max="480" step="5" placeholder=${dados.config().duracao} ...${f.liga('duracao')} /><//>
          ${v.modalidade === 'online' && html`<${Campo} rotulo="Link fixo de atendimento" classe="larga" dica="Vazio: um link novo do Google Meet para cada sessão">
            <input type="url" placeholder="https://" ...${f.liga('linkFixo')} /><//>`}
        </div>
        <label class="marcar">
          <input type="checkbox" checked=${!!v.convidar} onChange=${e => f.mudar({ convidar: e.target.checked })} />
          <span>Enviar convites para a agenda do paciente
            <small class="dica">Vão para o e-mail do cadastro, com data, hora e local ou link. Remarcações e cancelamentos também avisam o paciente. Combine antes: outras pessoas podem ver a agenda dele.</small></span></label>
        <${Horarios} f=${f} />
      </section>

      <section class="cartao"><h2>Dados para a nota fiscal</h2>
        <div class="grade">
          <${Campo} rotulo="Nota em nome de"><select ...${f.liga('quemPaga')}>
            <${Opcoes} de=${{ paciente: 'Paciente', outro: 'Outra pessoa ou empresa' }} /></select><//>
          ${v.quemPaga === 'outro' && html`
            <${Campo} rotulo="Nome ou razão social"><input required autocomplete="off" ...${f.liga('pagadorNome')} /><//>
            <${Campo} rotulo="CPF ou CNPJ" erro=${documentoErrado(v.pagadorDocumento)}><input autocomplete="off" ...${f.liga('pagadorDocumento')} /><//>
            <${Campo} rotulo="E-mail"><input type="email" autocomplete="off" ...${f.liga('pagadorEmail')} /><//>
            <${Campo} rotulo="Telefone"><input type="tel" autocomplete="off" ...${f.liga('pagadorTelefone')} /><//>`}
          <${Campo} rotulo="CEP" dica="Preenche o endereço"><input inputmode="numeric" autocomplete="off" name="cep" value=${v.cep ?? ''}
            onInput=${e => { f.mudar({ cep: e.target.value }); buscarCep(e); }} /><//>
          <${Campo} rotulo="Rua" classe="larga"><input autocomplete="off" ...${f.liga('logradouro')} /><//>
          <${Campo} rotulo="Número"><input autocomplete="off" ...${f.liga('numero')} /><//>
          <${Campo} rotulo="Complemento"><input autocomplete="off" ...${f.liga('complemento')} /><//>
          <${Campo} rotulo="Bairro"><input autocomplete="off" ...${f.liga('bairro')} /><//>
          <${Campo} rotulo="Cidade"><input autocomplete="off" ...${f.liga('cidade')} /><//>
          <${Campo} rotulo="UF"><input maxlength="2" autocomplete="off" ...${f.liga('uf')} /><//>
        </div>
      </section>
      <div class="salvar"><button class="botao principal">Salvar cadastro</button></div>
    </form>
    ${p && html`<button class="botao perigo" onClick=${excluir}><${Icone} n="lixeira" />Excluir paciente</button>`}`;
}

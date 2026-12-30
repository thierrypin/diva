import {
  Alerta, Cabecalho, Campo, Externo, Icone, Opcoes, Segmentos, Vazio, copiar, html, recado, sair, useEffect, useForm, useRef, useState,
} from '../ui.js';
import { completa, dados, google, lembrete, notaDaSessao, pacientes, registrar, semRegistro, sessoes, sinc, terminou } from '../app.js';
import {
  MODALIDADES, STATUS, conflitos, dataCurta, dataLonga, diaSemana, feriadoEm, hoje, hora, idSessao, lerValor, mesLongo,
  numero, somaDias, somaMinutos,
} from '../modelo.js';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function Agenda({ dia = hoje() }) {
  const inicio = somaDias(dia, -((diaSemana(dia) + 6) % 7)); // semana de segunda a domingo
  const semana = sessoes(s => s.inicio >= inicio && s.inicio < somaDias(inicio, 7));
  const pendentes = semRegistro();
  const mes = mesLongo(dia.slice(0, 7));
  return html`
    <${Cabecalho} titulo=${mes[0].toUpperCase() + mes.slice(1)}>
      <div class="passos">
        <a class="so-icone" href="#/agenda/${somaDias(dia, -7)}" aria-label="Semana anterior"><${Icone} n="anterior" /></a>
        <a class="botao" href="#/agenda/${hoje()}">Hoje</a>
        <a class="so-icone" href="#/agenda/${somaDias(dia, 7)}" aria-label="Próxima semana"><${Icone} n="proximo" /></a>
      </div>
      <a class="botao principal" href="#/nova-sessao/${dia}"><${Icone} n="mais" />Sessão</a>
    <//>
    ${!google.conectado() && html`<${Alerta}>Os dados estão só neste aparelho. <a href="#/ajustes">Conecte a conta Google</a> para guardar na nuvem, usar em outros aparelhos e gerar links de atendimento.<//>`}
    ${!dados.lista('pacientes').length && html`<${Vazio}>Nenhum paciente ainda. <a href="#/paciente/novo">Cadastre o primeiro</a> e as sessões dele aparecem aqui.<//>`}
    ${pendentes.length > 0 && html`
      <details class="pendentes">
        <summary>${pendentes.length === 1 ? '1 sessão passada sem registro' : `${pendentes.length} sessões passadas sem registro`}</summary>
        ${pendentes.map(s => html`<${Cartao} key=${s.id} s=${s} comData />`)}
      </details>`}
    <div class="semana">
      ${Array.from({ length: 7 }, (_, i) => somaDias(inicio, i)).map(d => {
        const doDia = semana.filter(s => s.inicio.startsWith(d)), feriado = feriadoEm(d);
        return html`
          <section key=${d} class="dia ${d === dia ? 'escolhido' : ''} ${d === hoje() ? 'hoje' : ''}">
            <a class="dia-titulo" href="#/agenda/${d}" aria-label=${dataLonga(d)} aria-current=${d === dia ? 'date' : undefined}>
              <span>${DIAS[diaSemana(d)]}</span><b>${+d.slice(8)}</b><i class=${doDia.some(s => s.status !== 'cancelada') ? 'tem' : ''}></i>
            </a>
            <div class="dia-corpo">
              <h2>${dataLonga(d)}</h2>
              ${feriado && html`<a class="feriado" href="#/novo-aviso/${d}">${feriado.nome}${feriado.facultativo ? ' (facultativo)' : ''}</a>`}
              ${doDia.map(s => html`<${Cartao} key=${s.id} s=${s} conflito=${conflitos(doDia, s).length > 0} />`)}
              ${!doDia.length && html`<p class="livre">Sem sessões</p>`}
            </div>
          </section>`;
      })}
    </div>`;
}

export function Cartao({ s, comData, semNome, conflito }) {
  return html`
    <article class="sessao ${s.status}">
      <a href="#/sessao/${s.id}">
        <time>${comData && html`<span>${dataCurta(s.inicio)}</span>`}${hora(s.inicio)}</time>
        <span class="quem">
          <b>${semNome ? dataLonga(s.inicio) : s.paciente.nome}</b>
          <small>
            <${Icone} n=${s.modalidade} t="14" />${MODALIDADES[s.modalidade]}
            ${s.status !== 'agendada' && html`<em>${STATUS[s.status]}</em>`}
            ${s.recusada && s.status === 'agendada' && html`<em class="conflito">Paciente recusou</em>`}
            ${conflito && s.status !== 'cancelada' && html`<em class="conflito">Conflito de horário</em>`}
          </small>
        </span>
      </a>
      ${s.status === 'agendada' && terminou(s) && html`
        <div class="registro">
          <button onClick=${() => registrar(s, 'realizada')}><${Icone} n="certo" t="16" />Realizada</button>
          <button onClick=${() => registrar(s, 'faltaCobrada')}>${STATUS.faltaCobrada}</button>
          <button onClick=${() => registrar(s, 'falta')}>${STATUS.falta}</button>
        </div>`}
    </article>`;
}

export function Sessao({ id }) {
  const registro = dados.pega('sessoes', id);
  const s = registro && completa(registro);
  if (!s?.paciente) return html`<${Cabecalho} titulo="Sessão" voltarPara="agenda" /><${Vazio}>Esta sessão não existe mais.<//>`;
  const nota = notaDaSessao(id);
  const excluir = async () => {
    if (!confirm('Excluir esta sessão e as anotações dela? Para manter o histórico, use "Cancelada".')) return;
    const dia = s.inicio.slice(0, 10);
    sair(`agenda/${dia}`);
    await dados.excluirSessao(id);
  };
  return html`
    <${Cabecalho} titulo=${s.paciente.nome} voltarPara="agenda/${s.inicio.slice(0, 10)}">
      <a class="botao" href="#/paciente/${s.pacienteId}/sessoes">Histórico</a>
    <//>
    <p class="subtitulo">${dataLonga(s.inicio)}, ${hora(s.inicio)} às ${hora(somaMinutos(s.inicio, s.duracao))}</p>
    <${Segmentos} rotulo="Situação da sessão" opcoes=${STATUS} valor=${s.status} aoEscolher=${k => registrar(s, k)} />
    ${nota && html`<p class="dica">Incluída na <a href="#/nota/${nota.id}">nota de ${mesLongo(nota.mes)}</a>.</p>`}
    ${s.recusada && s.status === 'agendada' && html`<${Alerta}>O paciente recusou o convite desta sessão na agenda dele. Aqui ela continua marcada: confirme com ele e, se for o caso, remarque ou cancele.<//>`}
    ${s.status === 'agendada' && html`<${Contato} s=${s} />`}
    <${Anotacoes} key=${id} s=${registro} />
    <${Detalhes} key=${JSON.stringify(paraForm(s))} s=${s} registro=${registro} />
    <button class="botao perigo" onClick=${excluir}><${Icone} n="lixeira" />Excluir sessão</button>`;
}

function Contato({ s }) {
  const [gerando, setGerando] = useState(false);
  const online = s.modalidade === 'online', whats = lembrete(s);
  async function gerar() {
    if (!google.conectado()) return recado('Para gerar o link, conecte a conta Google em Ajustes.');
    setGerando(true);
    await dados.salvar('sessoes', { id: s.id, evento: null }); // força o envio desta sessão para a agenda
    await sinc.sincronizar();
    setGerando(false);
    if (!dados.pega('sessoes', s.id).link) recado(sinc.estado.erro ?? 'O Google ainda está preparando o link. Tente de novo em instantes.');
  }
  return html`
    <section class="cartao">
      ${online && html`<h2>Atendimento online</h2>`}
      ${online && s.link && html`<p class="link"><${Externo} href=${s.link}>${s.link}<//></p>`}
      <div class="botoes">
        ${online && s.link && html`<${Externo} class="botao principal" href=${s.link}><${Icone} n="online" />Entrar<//>`}
        ${online && s.link && html`<button class="botao" onClick=${() => copiar(s.link, 'Link copiado')}><${Icone} n="copiar" />Copiar link</button>`}
        ${online && !s.link && html`<button class="botao principal" disabled=${gerando} onClick=${gerar}><${Icone} n="online" />${gerando ? 'Gerando…' : 'Gerar link'}</button>`}
        ${(!online || s.link) && whats && html`<${Externo} class="botao" href=${whats}><${Icone} n="conversa" />${online ? 'Enviar link por WhatsApp' : 'Lembrar por WhatsApp'}<//>`}
      </div>
      ${!whats && html`<p class="dica">Sem telefone válido no cadastro para enviar por WhatsApp.</p>`}
    </section>`;
}

// Salva sozinho enquanto ela escreve, e também ao sair da tela ou trocar de aplicativo.
function Anotacoes({ s }) {
  const [rascunho, setRascunho] = useState(null); // null: nada a gravar
  const ref = useRef();
  ref.current = rascunho;
  const gravar = async () => {
    const texto = ref.current;
    if (texto === null) return;
    await dados.salvar('sessoes', { id: s.id, anotacoes: texto });
    setRascunho(r => r === texto ? null : r);
  };
  useEffect(() => {
    if (rascunho === null) return;
    const t = setTimeout(gravar, 800);
    return () => clearTimeout(t);
  }, [rascunho]);
  useEffect(() => {
    document.addEventListener('visibilitychange', gravar);
    addEventListener('pagehide', gravar);
    return () => {
      gravar();
      document.removeEventListener('visibilitychange', gravar);
      removeEventListener('pagehide', gravar);
    };
  }, []);
  return html`
    <section class="anotacoes">
      <${Campo} rotulo="Anotações da sessão" dica=${rascunho === null ? 'Salvo automaticamente' : 'Salvando…'}>
        <textarea rows="10" value=${rascunho ?? s.anotacoes ?? ''} onInput=${e => setRascunho(e.target.value)}></textarea>
      <//>
    </section>`;
}

function CamposSessao({ f, id }) {
  const { dia, hora: h, duracao } = f.v;
  const choques = dia && h && +duracao > 0
    ? conflitos(sessoes(s => s.inicio.startsWith(dia)), { id, inicio: `${dia}T${h}`, duracao: +duracao }) : [];
  const feriado = dia && feriadoEm(dia);
  return html`
    <div class="grade">
      <${Campo} rotulo="Data" dica=${feriado && `Feriado: ${feriado.nome}`}><input type="date" required min="2000-01-01" ...${f.liga('dia')} /><//>
      <${Campo} rotulo="Hora"><input type="time" required ...${f.liga('hora')} /><//>
      <${Campo} rotulo="Duração (min)"><input type="number" required min="5" max="480" step="5" inputmode="numeric" ...${f.liga('duracao')} /><//>
      <${Campo} rotulo="Modalidade"><select ...${f.liga('modalidade')}><${Opcoes} de=${MODALIDADES} /></select><//>
      <${Campo} rotulo="Valor (R$)"><input inputmode="decimal" ...${f.liga('preco')} /><//>
    </div>
    ${choques.length > 0 && html`<${Alerta}>Mesmo horário de ${choques.map(c => `${c.paciente.nome} (${hora(c.inicio)})`).join(', ')}.<//>`}`;
}

const paraForm = s => ({ dia: s.inicio.slice(0, 10), hora: hora(s.inicio), duracao: s.duracao, modalidade: s.modalidade, preco: numero(s.preco) });

function Detalhes({ s, registro }) {
  const f = useForm(paraForm(s));
  const salvar = async e => {
    e.preventDefault();
    const inicio = `${f.v.dia}T${f.v.hora}`, mudou = inicio !== s.inicio;
    // Só grava o que difere: o resto continua acompanhando o cadastro do paciente.
    const se = (k, novo) => novo === s[k] ? registro[k] : novo;
    f.salvo();
    await dados.salvar('sessoes', {
      id: s.id, inicio, movida: registro.movida || mudou,
      duracao: se('duracao', +f.v.duracao), modalidade: se('modalidade', f.v.modalidade), preco: se('preco', lerValor(f.v.preco) ?? 0),
      status: mudou && s.status === 'cancelada' ? 'agendada' : s.status,
    });
    recado(mudou ? 'Sessão remarcada' : 'Sessão atualizada');
  };
  return html`
    <form class="cartao" onSubmit=${salvar}>
      <h2>Data, valor e modalidade</h2>
      <${CamposSessao} f=${f} id=${s.id} />
      <button class="botao principal" disabled=${!f.sujo}>Salvar alterações</button>
    </form>`;
}

export function NovaSessao({ dia = hoje(), paciente: inicial }) {
  const ativos = pacientes().filter(p => p.situacao !== 'encerrado' || p.id === inicial);
  const padrao = p => p ? { duracao: p.duracao ?? dados.config().duracao, modalidade: p.modalidade, preco: numero(p.preco) } : {};
  const f = useForm({ paciente: inicial ?? '', dia, hora: '', duracao: dados.config().duracao, modalidade: 'presencial', preco: '',
    ...padrao(dados.pega('pacientes', inicial)) });
  const salvar = async e => {
    e.preventDefault();
    const id = idSessao(f.v.dia);
    f.salvo();
    await dados.salvar('sessoes', {
      id, pacienteId: f.v.paciente, inicio: `${f.v.dia}T${f.v.hora}`, status: 'agendada',
      duracao: +f.v.duracao, modalidade: f.v.modalidade, preco: lerValor(f.v.preco) ?? 0,
    });
    location.replace(`#/sessao/${id}`);
  };
  if (!ativos.length) return html`<${Cabecalho} titulo="Nova sessão" voltarPara="agenda" /><${Vazio}>Primeiro <a href="#/paciente/novo">cadastre um paciente</a>.<//>`;
  return html`
    <${Cabecalho} titulo="Nova sessão" voltarPara="agenda" />
    <form class="cartao" onSubmit=${salvar}>
      <${Campo} rotulo="Paciente">
        <select required name="paciente" value=${f.v.paciente}
          onInput=${e => f.mudar({ paciente: e.target.value, ...padrao(dados.pega('pacientes', e.target.value)) })}>
          <option value="" disabled>Escolha</option>
          ${ativos.map(p => html`<option key=${p.id} value=${p.id}>${p.nome}</option>`)}
        </select>
      <//>
      <${CamposSessao} f=${f} />
      <button class="botao principal">Agendar</button>
    </form>`;
}

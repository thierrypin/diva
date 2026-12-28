import { Alerta, Cabecalho, Campo, Externo, Icone, Opcoes, Vazio, html, recado, useForm, useState } from '../ui.js';
import { dados, pacientes, registrar, sessoes } from '../app.js';
import {
  dataCheia, dataLonga, descreveSessao, feriadoEm, feriados, hoje, linkWhatsApp, novoId, preencher, primeiroNome, somaDias, textoPeriodo,
} from '../modelo.js';

const TIPOS = { ferias: 'Férias', feriado: 'Feriado ou folga', outro: 'Outro assunto' };
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export function Avisos() {
  const avisos = dados.lista('avisos').sort((a, b) => b.criadoEm - a.criadoEm);
  const dia = hoje(), limite = somaDias(dia, 60), ano = +dia.slice(0, 4);
  const proximos = [...feriados(ano), ...feriados(ano + 1)].filter(f => f.dia >= dia && f.dia <= limite);
  return html`
    <${Cabecalho} titulo="Avisos"><a class="botao principal" href="#/novo-aviso"><${Icone} n="mais" />Aviso</a><//>
    <section><h2>Próximos feriados</h2>
      ${proximos.length ? html`<ul class="lista">${proximos.map(f => {
        const n = sessoes(s => s.status === 'agendada' && s.inicio.startsWith(f.dia)).length;
        return html`<li key=${f.dia}><a href="#/novo-aviso/${f.dia}">
          <span class="quem"><b>${f.nome}</b><small>${dataLonga(f.dia)}${f.facultativo ? ' · facultativo' : ''}</small></span>
          <span class="valor">${n ? plural(n, 'sessão', 'sessões') : 'sem sessões'}</span></a></li>`;
      })}</ul>` : html`<${Vazio}>Nenhum feriado nacional nos próximos 60 dias.<//>`}
      <p class="dica">Feriados estaduais e municipais não aparecem aqui: crie o aviso e escolha a data.</p>
    </section>
    <section><h2>Avisos criados</h2>
      ${avisos.length ? html`<ul class="lista">${avisos.map(a => {
        const enviados = a.destinatarios.filter(d => d.enviadoEm).length;
        return html`<li key=${a.id}><a href="#/aviso/${a.id}">
          <span class="quem"><b>${a.titulo}</b><small>criado em ${dataCheia(hoje(new Date(a.criadoEm)))}</small></span>
          <span class="valor">${enviados} de ${a.destinatarios.length}</span></a></li>`;
      })}</ul>` : html`<${Vazio}>Nenhum aviso ainda.<//>`}
    </section>`;
}

export function NovoAviso({ dia }) {
  const cfg = dados.config(), feriado = dia && feriadoEm(dia);
  const modelos = { ferias: cfg.msgFerias, feriado: cfg.msgFeriado, outro: 'Olá, {nome}! ' };
  const tipo0 = dia ? 'feriado' : 'ferias';
  const f = useForm({ tipo: tipo0, de: dia ?? '', ate: dia ?? '', motivo: feriado?.nome ?? '', texto: modelos[tipo0], quem: 'periodo', cancelar: true });
  const [fora, setFora] = useState(new Set()); // desmarcados
  const { v } = f, comPeriodo = v.tipo !== 'outro', ate = v.ate || v.de;

  const doPeriodo = comPeriodo && v.de ? sessoes(s => s.status === 'agendada' && s.inicio >= v.de && s.inicio < somaDias(ate, 1)) : [];
  const possiveis = pacientes().filter(p => comPeriodo && v.quem === 'periodo' ? doPeriodo.some(s => s.pacienteId === p.id) : p.situacao === 'ativo');
  const escolhidos = possiveis.filter(p => !fora.has(p.id));
  const aCancelar = v.cancelar ? doPeriodo.filter(s => escolhidos.some(p => p.id === s.pacienteId)) : [];

  const mensagem = p => {
    const proxima = sessoes(s => s.pacienteId === p.id && s.status === 'agendada' && s.inicio >= somaDias(comPeriodo && ate ? ate : hoje(), 1))[0];
    return preencher(v.texto, {
      nome: primeiroNome(p), motivo: v.motivo, periodo: v.de && textoPeriodo(v.de, ate), proxima: proxima ? descreveSessao(proxima) : 'a combinar',
    });
  };

  const criar = async e => {
    e.preventDefault();
    if (!escolhidos.length) return recado('Escolha pelo menos um paciente.');
    const id = novoId();
    const titulo = comPeriodo ? `${v.tipo === 'ferias' ? 'Férias' : v.motivo || 'Folga'} · ${textoPeriodo(v.de, ate).replace('no dia ', '')}` : v.motivo || 'Aviso';
    f.salvo();
    await dados.salvar('avisos', { id, titulo, criadoEm: Date.now(),
      destinatarios: escolhidos.map(p => ({ pacienteId: p.id, texto: mensagem(p), enviadoEm: null })) });
    for (const s of aCancelar) await registrar(s, 'cancelada');
    location.replace(`#/aviso/${id}`);
  };

  return html`
    <${Cabecalho} titulo="Novo aviso" voltarPara="avisos" />
    <form onSubmit=${criar}>
      <section class="cartao">
        <div class="grade">
          <${Campo} rotulo="Assunto"><select value=${v.tipo} onInput=${e => f.mudar({ tipo: e.target.value, texto: modelos[e.target.value] })}><${Opcoes} de=${TIPOS} /></select><//>
          ${comPeriodo && html`
            <${Campo} rotulo="De"><input type="date" required min="2000-01-01" ...${f.liga('de')} /><//>
            <${Campo} rotulo="Até" dica="Vazio: só um dia"><input type="date" min=${v.de} ...${f.liga('ate')} /><//>`}
          ${v.tipo !== 'ferias' && html`<${Campo} rotulo=${comPeriodo ? 'Motivo' : 'Título, só para você'}><input required ...${f.liga('motivo')} /><//>`}
        </div>
        <${Campo} rotulo="Mensagem" dica=${`Trocados para cada paciente: {nome} {proxima}${comPeriodo ? ' {periodo} {motivo}' : ''}`}><textarea rows="5" required ...${f.liga('texto')}></textarea><//>
        ${escolhidos[0] && html`<p class="balao">${mensagem(escolhidos[0])}</p>`}
      </section>
      <section class="cartao">
        <h2>Quem recebe</h2>
        ${comPeriodo && html`<${Campo} rotulo="Mostrar"><select ...${f.liga('quem')}>
          <${Opcoes} de=${{ periodo: 'Quem tem sessão no período', todos: 'Todos em atendimento' }} /></select><//>`}
        ${possiveis.length ? html`<ul class="lista">${possiveis.map(p => html`
          <li key=${p.id}><label class="marcar">
            <input type="checkbox" checked=${!fora.has(p.id)} onChange=${e => setFora(a => { const n = new Set(a); e.target.checked ? n.delete(p.id) : n.add(p.id); return n; })} />
            <span class="quem"><b>${p.nome}</b>${!linkWhatsApp(p.telefone, '') && html`<small>sem telefone válido</small>`}</span></label></li>`)}</ul>`
        : html`<${Vazio}>${comPeriodo ? v.de ? 'Ninguém tem sessão nesse período.' : 'Escolha as datas.' : 'Nenhum paciente em atendimento.'}<//>`}
        ${doPeriodo.length > 0 && html`<label class="marcar">
          <input type="checkbox" checked=${v.cancelar} onChange=${e => f.mudar({ cancelar: e.target.checked })} />
          <span>Cancelar as sessões desse período (${plural(aCancelar.length, 'sessão', 'sessões')}), aqui e na Google Agenda</span></label>`}
      </section>
      <div class="salvar"><button class="botao principal">Preparar ${plural(escolhidos.length, 'mensagem', 'mensagens')}</button></div>
    </form>`;
}

// Fila de envio: o WhatsApp abre com a mensagem pronta e ela só toca em enviar.
export function Aviso({ id }) {
  const a = dados.pega('avisos', id);
  if (!a) return html`<${Cabecalho} titulo="Aviso" voltarPara="avisos" /><${Vazio}>Este aviso não existe mais.<//>`;
  const linhas = a.destinatarios.map(d => {
    const p = dados.pega('pacientes', d.pacienteId);
    return { ...d, nome: p?.nome ?? 'Paciente excluído', link: p && linkWhatsApp(p.telefone, d.texto) };
  });
  const marcar = (pacienteId, enviadoEm) => dados.salvar('avisos', { id,
    destinatarios: dados.pega('avisos', id).destinatarios.map(d => d.pacienteId === pacienteId ? { ...d, enviadoEm } : d) });
  // Só marca depois que o navegador já abriu este link; antes, a tela trocaria o destinatário sob o dedo dela.
  const abriu = d => setTimeout(() => marcar(d.pacienteId, Date.now()), 300);
  const proximo = linhas.find(d => !d.enviadoEm && d.link), enviados = linhas.filter(d => d.enviadoEm).length;
  const excluir = async () => {
    if (!confirm('Excluir este aviso da lista? As sessões canceladas continuam canceladas.')) return;
    location.replace('#/avisos');
    await dados.excluir('avisos', id);
  };
  return html`
    <${Cabecalho} titulo=${a.titulo} voltarPara="avisos" />
    <p class="subtitulo">${enviados} de ${linhas.length} enviados</p>
    ${proximo ? html`<${Externo} key=${proximo.pacienteId} class="botao principal grande" href=${proximo.link} onClick=${() => abriu(proximo)}>
        <${Icone} n="conversa" />Enviar para ${proximo.nome}<//>
      <p class="dica">Abre o WhatsApp com a mensagem pronta. Depois de enviar, volte aqui para o próximo.</p>`
    : html`<p class="pronto"><${Icone} n="certo" />Todas as mensagens foram abertas no WhatsApp.</p>`}
    ${linhas.some(d => !d.link) && html`<${Alerta}>Quem está sem telefone válido precisa ser avisado de outra forma.<//>`}
    <ul class="lista">${linhas.map(d => html`
      <li key=${d.pacienteId} class="documento">
        <${Icone} n=${d.enviadoEm ? 'certo' : 'conversa'} />
        <span class="quem"><b>${d.nome}</b><small>${d.enviadoEm ? 'enviado' : d.link ? 'a enviar' : 'sem telefone válido'}</small></span>
        ${d.enviadoEm && html`<button class="so-icone" onClick=${() => marcar(d.pacienteId, null)} aria-label="Marcar ${d.nome} como não enviado"><${Icone} n="desfazer" /></button>`}
        ${d.link && html`<${Externo} class="so-icone" href=${d.link} onClick=${() => abriu(d)} aria-label="Abrir WhatsApp de ${d.nome}"><${Icone} n="abrir" /><//>`}
      </li>`)}</ul>
    <button class="botao perigo" onClick=${excluir}><${Icone} n="lixeira" />Excluir aviso</button>`;
}

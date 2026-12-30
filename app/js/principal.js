import { render, useLayoutEffect } from './vendor/preact.js';
import { Icone, Recado, guarda, html, recado, useState } from './ui.js';
import { dados, disco, enderecoDoApp, google, iniciar, sinc } from './app.js';
import { Agenda, NovaSessao, Sessao } from './telas/agenda.js';
import { Paciente, Pacientes } from './telas/pacientes.js';
import { Aviso, Avisos, NovoAviso } from './telas/avisos.js';
import { Nota, Notas } from './telas/notas.js';
import { Ajustes } from './telas/ajustes.js';
import { Modelos } from './telas/modelos.js';

// rota → [tela, nomes dos parâmetros, item do menu]
const ROTAS = {
  agenda: [Agenda, ['dia'], 'agenda'], sessao: [Sessao, ['id'], 'agenda'], 'nova-sessao': [NovaSessao, ['dia', 'paciente'], 'agenda'],
  pacientes: [Pacientes, [], 'pacientes'], paciente: [Paciente, ['id', 'aba'], 'pacientes'],
  avisos: [Avisos, [], 'avisos'], 'novo-aviso': [NovoAviso, ['dia'], 'avisos'], aviso: [Aviso, ['id'], 'avisos'],
  notas: [Notas, ['mes'], 'notas'], nota: [Nota, ['id'], 'notas'],
  ajustes: [Ajustes, [], 'ajustes'], modelos: [Modelos, [], 'ajustes'],
};
const MENU = { agenda: 'Agenda', pacientes: 'Pacientes', avisos: 'Avisos', notas: 'Notas', ajustes: 'Ajustes' };

function App() {
  const [, redesenhar] = useState(0);
  const [rota, setRota] = useState(location.hash);
  // useLayoutEffect: começa a ouvir junto com o primeiro desenho. Com useEffect, o que mudasse logo ao abrir passaria batido.
  useLayoutEffect(() => {
    const atualizar = () => redesenhar(n => n + 1);
    const parar = [dados.ouvir(atualizar), sinc.ouvir(atualizar)];
    let atual = location.hash;
    const mudou = () => {
      if (location.hash === atual) return;
      if (guarda.sujo && !confirm('Há alterações não salvas. Sair sem salvar?')) { location.hash = atual; return; }
      guarda.sujo = false;
      atual = location.hash;
      setRota(atual);
      scrollTo(0, 0);
    };
    addEventListener('hashchange', mudou);
    return () => { parar.forEach(f => f()); removeEventListener('hashchange', mudou); };
  }, []);

  const [nome, ...partes] = rota.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const [Tela, parametros, menu] = ROTAS[nome] ?? ROTAS.agenda;
  const props = Object.fromEntries(parametros.map((k, i) => [k, partes[i] || undefined]));
  return html`
    <nav class="menu">
      <span class="marca"><img src="icones/icone.svg" alt="" width="28" height="28" />Divã</span>
      ${Object.entries(MENU).map(([k, rotulo]) => html`
        <a key=${k} href="#/${k}" aria-current=${k === menu ? 'page' : undefined}><${Icone} n=${k} t="22" /><span>${rotulo}</span></a>`)}
      <${Situacao} />
    </nav>
    <main><${Tela} key=${rota.split('/').slice(0, 3).join('/')} ...${props} /></main>
    <${Recado} />`;
}

// Mostra se o que ela escreveu já está na nuvem.
function Situacao() {
  if (!google.conectado()) return null;
  const { fase, erro } = sinc.estado;
  const [icone, texto] = fase === 'sincronizando' ? ['sincronizando', 'Sincronizando']
    : fase === 'erro' ? ['alerta', 'Erro ao sincronizar'] : fase === 'offline' ? ['sem-nuvem', 'Sem internet']
    : sinc.temPendencias() ? ['nuvem', 'A enviar'] : ['nuvem', 'Tudo salvo'];
  return html`<button class="situacao ${fase}" title=${erro ?? texto} onClick=${() => erro ? recado(erro) : sinc.sincronizar()}><${Icone} n=${icone} t="18" /><span>${texto}</span></button>`;
}

// Sincroniza ao abrir, ao voltar para o app, quando a internet volta, logo depois de cada alteração e a cada 5 minutos.
function manterSincronizado() {
  let espera;
  dados.ouvir(() => {
    if (!sinc.temPendencias()) return;
    clearTimeout(espera);
    espera = setTimeout(() => sinc.sincronizar(), 3000);
  });
  const agora = async () => {
    if (document.visibilityState !== 'visible') return;
    await dados.atualizarSessoes();
    await sinc.sincronizar();
  };
  document.addEventListener('visibilitychange', agora);
  addEventListener('online', agora);
  setInterval(agora, 5 * 60e3);
  return agora();
}

async function instalar() {
  if (!('serviceWorker' in navigator) || location.hostname === 'localhost') return; // localhost: desenvolvimento, sem cache
  const jaControlava = !!navigator.serviceWorker.controller;
  const registro = await navigator.serviceWorker.register('sw.js');
  const oferecer = () => registro.waiting && jaControlava
    && recado('Há uma versão nova do Divã.', { acao: 'Atualizar', aoClicar: () => registro.waiting.postMessage('atualizar') });
  registro.addEventListener('updatefound', () => registro.installing.addEventListener('statechange', oferecer));
  navigator.serviceWorker.addEventListener('controllerchange', () => jaControlava && location.reload());
  oferecer();
}

const outrasAbas = new BroadcastChannel('diva-conta');
outrasAbas.onmessage = () => location.reload(); // a conta foi trocada em outra aba: o que está na memória desta não vale mais

// Dados de uma conta nunca vão para o Drive de outra: antes de trocar, apaga a cópia deste aparelho.
async function apagarParaTrocar(antes, depois) {
  const naoEnviado = sinc.temPendencias() || (await disco.idsArquivos()).length > 0;
  if (!confirm(`Este aparelho guarda os dados de ${antes}. Entrar com ${depois} apaga essa cópia. No Google Drive de ${antes}, tudo continua.`
    + `${naoEnviado ? '\n\nATENÇÃO: há alterações que ainda não foram para o Drive. Elas serão perdidas.' : ''}\n\nTrocar de conta?`)) return false;
  await disco.limpar();
  return true;
}

async function retornoDoGoogle() {
  const parametros = new URLSearchParams(location.search);
  if (!parametros.has('state')) return;
  history.replaceState(null, '', `${enderecoDoApp()}#/ajustes`);
  let trocou = false;
  try {
    await google.concluirLogin(parametros, enderecoDoApp(), async (...contas) => (trocou = await apagarParaTrocar(...contas)));
  } catch (e) {
    return recado(e.message, { acao: 'Entendi', aoClicar() {} });
  }
  if (trocou) {
    outrasAbas.postMessage('recarregar');
    location.reload();
    await new Promise(() => {}); // nada mais roda aqui: a memória ainda tem os dados da conta anterior
  }
  recado('Conta Google conectada');
}

async function comecar() {
  await iniciar();
  addEventListener('unhandledrejection', e => recado(`Algo deu errado: ${e.reason?.message ?? e.reason}`));
  addEventListener('beforeunload', e => guarda.sujo && e.preventDefault());
  // Link criado em "Conectar outro aparelho".
  const convite = /^#\/conectar\/(.+)$/.exec(location.hash);
  let conviteRuim = false;
  if (convite) {
    history.replaceState(null, '', '#/ajustes');
    try {
      const [clientId, clientSecret] = JSON.parse(atob(convite[1]));
      await google.configurar({ clientId, clientSecret });
    } catch {
      conviteRuim = true;
    }
  }
  const chegando = retornoDoGoogle();
  render(html`<${App} />`, document.getElementById('app'));
  if (conviteRuim) recado('O link de conexão veio incompleto. Copie de novo no outro aparelho.');
  navigator.storage?.persist?.(); // pede ao navegador para não descartar os dados deste aparelho
  await chegando;
  instalar();
  await manterSincronizado();
}

comecar().catch(e => {
  document.getElementById('app').textContent = `O Divã não conseguiu abrir: ${e.message}`;
  throw e;
});

import { Alerta, Cabecalho, Campo, Icone, Opcoes, copiar, html, recado, useForm, useState } from '../ui.js';
import { dados, enderecoDoApp, google, sinc } from '../app.js';
import { BotaoArquivo } from './pacientes.js';

export function Ajustes() {
  const cfg = dados.config();
  const f = useForm(cfg);
  const salvar = async e => {
    e.preventDefault();
    const m = { ...f.mudancas };
    if (m.duracao) m.duracao = +m.duracao;
    f.salvo();
    await dados.salvarConfig(m);
    recado('Ajustes salvos');
  };
  return html`
    <${Cabecalho} titulo="Ajustes" />
    <${ContaGoogle} />
    <section class="cartao"><h2>Modelos de documentos</h2>
      <p>Anamnese, contrato, relatório, laudo e outros. Troque os que vêm prontos pelos seus ou crie tipos novos.</p>
      <a class="botao" href="#/modelos"><${Icone} n="documento" />Ver modelos</a>
    </section>
    <form onSubmit=${salvar}>
      <section class="cartao"><h2>Consultório</h2>
        <div class="grade">
          <${Campo} rotulo="Nome profissional" classe="larga"><input ...${f.liga('profissional')} /><//>
          <${Campo} rotulo="CRP"><input placeholder="06/12345" ...${f.liga('crp')} /><//>
          <${Campo} rotulo="Endereço de atendimento" classe="larga" dica="Aparece nas sessões presenciais na Google Agenda"><input ...${f.liga('endereco')} /><//>
          <${Campo} rotulo="Duração padrão (min)"><input type="number" required min="5" max="480" step="5" ...${f.liga('duracao')} /><//>
          <${Campo} rotulo="Nome do paciente na agenda" dica="O que aparece nas notificações do celular"><select ...${f.liga('nomeNaAgenda')}>
            <${Opcoes} de=${{ curto: 'Maria S.', iniciais: 'M.S.', completo: 'Maria da Silva' }} /></select><//>
        </div>
      </section>
      <section class="cartao"><h2>Nota fiscal</h2>
        <div class="grade">
          <${Campo} rotulo="Município da prestação"><input ...${f.liga('municipio')} /><//>
          <${Campo} rotulo="Código do serviço" dica="Tributação nacional 04.16.01: Psicologia"><input ...${f.liga('codigoServico')} /><//>
          <${Campo} rotulo="NBS" dica="1.2301.98.00: Serviços de psicologia"><input ...${f.liga('nbs')} /><//>
          <${Campo} rotulo="CST"><input ...${f.liga('cst')} /><//>
          <${Campo} rotulo="cClassTrib"><input ...${f.liga('classTrib')} /><//>
          <${Campo} rotulo="Indicador da operação"><input ...${f.liga('indicadorOperacao')} /><//>
          <${Campo} rotulo="Descrição do serviço" classe="larga" dica="Trocados em cada nota: {sessoes} {datas} {profissional} {crp}"><textarea rows="2" ...${f.liga('descricaoNota')}></textarea><//>
        </div>
        <p class="dica">CST, cClassTrib e indicador da operação passam a ser pedidos pelo emissor em 2027 (IBS e CBS). Pergunte os valores à contabilidade.</p>
      </section>
      <section class="cartao"><h2>Mensagens</h2>
        <${Campo} rotulo="Lembrete de sessão" dica="{nome} {data} {hora} {link}"><textarea rows="3" ...${f.liga('msgLembrete')}></textarea><//>
        <${Campo} rotulo="Férias" dica="{nome} {periodo} {proxima}"><textarea rows="3" ...${f.liga('msgFerias')}></textarea><//>
        <${Campo} rotulo="Feriado ou folga" dica="{nome} {periodo} {motivo} {proxima}"><textarea rows="3" ...${f.liga('msgFeriado')}></textarea><//>
      </section>
      <div class="salvar"><button class="botao principal">Salvar ajustes</button></div>
    </form>`;
}

function ContaGoogle() {
  const cred = google.credenciais();
  const [v, setV] = useState({ clientId: cred.clientId ?? '', clientSecret: cred.clientSecret ?? '' });
  const liga = k => ({ value: v[k], onInput: e => setV(a => ({ ...a, [k]: e.target.value })) });
  const conectar = async e => {
    e.preventDefault();
    await google.configurar(v);
    location.assign(await google.enderecoLogin(enderecoDoApp()));
  };
  const outroAparelho = () => copiar(
    `${enderecoDoApp()}#/conectar/${btoa(JSON.stringify([cred.clientId, cred.clientSecret])).replaceAll('=', '')}`,
    'Link copiado. Abra no outro aparelho e toque em Conectar.');
  const sair = async () => {
    if (sinc.temPendencias() && !confirm('Há alterações que ainda não foram para o Google. Desconectar mesmo assim?')) return;
    await google.desconectar();
    location.reload();
  };
  const recuperar = async arquivos => {
    if (!confirm('Trazer de volta o que está nesta cópia e foi excluído depois dela? O que continua no app não muda.')) return;
    try {
      let n = 0;
      for (const a of arquivos) n += await dados.recuperar(JSON.parse(await a.text()));
      recado(!n ? 'Nada a recuperar: tudo o que está na cópia continua no app.' : n === 1 ? '1 registro recuperado' : `${n} registros recuperados`);
    } catch (e) {
      recado(e instanceof SyntaxError ? 'Este arquivo não é uma cópia do Divã.' : e.message);
    }
  };
  const { fase, erro, ultima } = sinc.estado;
  if (google.conectado()) return html`
    <section class="cartao"><h2>Conta Google</h2>
      <p><${Icone} n="nuvem" t="18" /> Conectada${cred.email ? html` como <b>${cred.email}</b>` : ''}.
        ${fase === 'sincronizando' ? ' Sincronizando…' : ultima ? ` Última sincronização às ${new Date(ultima).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : ''}</p>
      ${erro && html`<${Alerta}>${erro}<//>`}
      <div class="botoes">
        <button class="botao" disabled=${fase === 'sincronizando'} onClick=${() => sinc.sincronizar()}><${Icone} n="sincronizando" />Sincronizar agora</button>
        <button class="botao" onClick=${outroAparelho}><${Icone} n="copiar" />Conectar outro aparelho</button>
        <${BotaoArquivo} aoEscolher=${recuperar}>Recuperar de uma cópia<//>
        <button class="botao perigo" onClick=${sair}>Desconectar</button>
      </div>
      <p class="dica">Toda semana uma cópia completa dos dados vai para a pasta "Cópias de segurança", no Drive.
        A pasta de cada paciente tem um prontuário por ano, em Google Docs, atualizado uma vez por dia em que o app é usado.</p>
    </section>`;
  return html`
    <form class="cartao" onSubmit=${conectar}><h2>Conta Google</h2>
      <p>Guarda os dados no Google Drive, mostra as sessões na Google Agenda e gera os links do Meet. O passo a passo para obter os dois códigos está no arquivo README do projeto.</p>
      <div class="grade">
        <${Campo} rotulo="Client ID" classe="larga"><input required autocomplete="off" spellcheck="false" ...${liga('clientId')} /><//>
        <${Campo} rotulo="Client secret" classe="larga"><input required type="password" autocomplete="off" ...${liga('clientSecret')} /><//>
      </div>
      ${cred.email && html`<p class="dica">Este aparelho guarda os dados de <b>${cred.email}</b>.</p>`}
      <p class="dica">Endereço de retorno para cadastrar no Google: <button type="button" class="texto" onClick=${() => copiar(enderecoDoApp())}>${enderecoDoApp()}</button></p>
      <button class="botao principal">Conectar com o Google</button>
    </form>`;
}

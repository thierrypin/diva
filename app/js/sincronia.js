// Sincronização com o Google Drive (dados e documentos) e com a Google Agenda (sessões).
//
// No Drive:
//   Divã/Dados do aplicativo/cadastros.json         pacientes, notas, avisos, lista de documentos, ajustes
//   Divã/Dados do aplicativo/sessoes-AAAA-MM.json   sessões, um arquivo por mês
//   Divã/Dados do aplicativo/modelos.json           tipos e modelos de documentos: à parte porque são grandes e mudam pouco
//   Divã/Pacientes/<nome>/...                       documentos, que também podem ser abertos direto no Drive
//   Divã/Pacientes/<nome>/Prontuário AAAA - <nome>  Google Docs com tudo daquele ano, para ler sem o app
//   Divã/Cópias de segurança/AAAA-MM-DD.json        cópia completa semanal, que o app nunca mais altera
//
// Cada sincronização baixa o que mudou, junta registro a registro (mescla.js) e só então envia. Se dois aparelhos
// enviarem no mesmo instante, o que ficou de fora é percebido e reenviado na sincronização seguinte.
import {
  COLECOES, agora, assinatura, convidadoNa, diaSemana, diasEntre, efetiva, emailConvidado, eventoDaSessao, hoje, hora,
  minutosEntre, nomeDoTipo, ocorrenciaNaSerie, planejarSeries, serieDaSessao, somaDias, ultimoDia,
} from './modelo.js';
import { igual, pendente, semBase } from './mescla.js';
import { prontuarios } from './prontuario.js';

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const ENVIO = 'https://www.googleapis.com/upload/drive/v3/files';
const AGENDAS = 'https://www.googleapis.com/calendar/v3/calendars';
const PASTA = 'application/vnd.google-apps.folder';
const FORMATO = 1; // versão do conteúdo dos arquivos de dados

const arquivoDe = (c, id) => c === 'sessoes' ? `sessoes-${id.slice(-8, -4)}-${id.slice(-4, -2)}.json`
  : c === 'modelos' ? 'modelos.json' : 'cadastros.json';

export function criarSincronia({ dados, disco, google, relogio = Date.now, fuso = Intl.DateTimeFormat().resolvedOptions().timeZone,
  exclusivo = f => f() }) {
  const g = (...a) => google.api(...a);
  const diaAtual = () => hoje(new Date(relogio()));
  const estado = { fase: 'parado', erro: null, ultima: null };
  const ouvintes = new Set();
  const mudarEstado = m => { Object.assign(estado, m); ouvintes.forEach(f => f()); };

  // ---------- pastas ----------

  async function acharPastas() {
    const papeis = { raiz: 'Divã', dados: 'Dados do aplicativo', pacientes: 'Pacientes', copias: 'Cópias de segurança' };
    const conhecidas = await disco.local('pastas') ?? {};
    const { files } = await g('GET', DRIVE, { query: {
      q: `trashed=false and (${Object.keys(papeis).map(p => `appProperties has { key='diva' and value='${p}' }`).join(' or ')})`,
      fields: 'files(id,createdTime,appProperties)', pageSize: 100,
    } });
    const pastas = {};
    for (const [papel, nome] of Object.entries(papeis)) {
      const achadas = files.filter(f => f.appProperties.diva === papel);
      const id = conhecidas[papel];
      // Pasta recém-criada pode demorar a aparecer na busca: confere direto pelo id.
      if (id && !achadas.some(f => f.id === id)) {
        const f = await existente(id, 'id,createdTime,trashed');
        if (f) achadas.push(f);
      }
      // Dois aparelhos podem ter criado a pasta ao mesmo tempo: ambos passam a usar a mais antiga.
      achadas.sort((a, b) => a.createdTime.localeCompare(b.createdTime));
      pastas[papel] = achadas[0]?.id ?? (await g('POST', DRIVE, { query: { fields: 'id' }, json: {
        name: nome, mimeType: PASTA, appProperties: { diva: papel }, ...(papel === 'raiz' ? {} : { parents: [pastas.raiz] }),
      } })).id;
    }
    await disco.gravarLocal('pastas', pastas);
    return pastas;
  }

  async function existente(id, fields) {
    try {
      const f = await g('GET', `${DRIVE}/${id}`, { query: { fields } });
      return f.trashed ? null : f;
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  // ---------- dados ----------

  // Devolve os arquivos que estão no Drive: Map nome → [{ id, md5Checksum }], o principal primeiro.
  async function baixarDados(pastas) {
    const conhecidos = await disco.local('arquivos') ?? {};
    const { files } = await g('GET', DRIVE, { query: {
      q: `'${pastas.dados}' in parents and trashed=false`, orderBy: 'createdTime',
      fields: 'files(id,name,md5Checksum)', pageSize: 1000,
    } });
    const remotos = new Map();
    for (const f of files) remotos.set(f.name, [...remotos.get(f.name) ?? [], f]);
    for (const [nome, { id }] of Object.entries(conhecidos)) {
      if (remotos.has(nome)) continue;
      const f = await existente(id, 'id,name,md5Checksum,parents,trashed');
      if (f?.parents?.includes(pastas.dados)) remotos.set(nome, [f]);
    }

    const vistos = {};
    for (const [nome, copias] of remotos) {
      const igualAoConhecido = copias.length === 1 && copias[0].id === conhecidos[nome]?.id && copias[0].md5Checksum === conhecidos[nome].md5;
      if (igualAoConhecido) { vistos[nome] = conhecidos[nome]; continue; }
      const noDrive = new Set();
      for (const copia of copias) {
        const conteudo = await g('GET', `${DRIVE}/${copia.id}`, { query: { alt: 'media' } });
        if (!conteudo) continue; // arquivo criado, mas o envio do conteúdo foi interrompido
        if (!(conteudo.formato <= FORMATO)) throw new Error('Os dados no Drive são de uma versão mais nova do app. Atualize este aparelho.');
        for (const c of COLECOES) if (conteudo[c]) {
          await dados.receber(c, conteudo[c]);
          for (const r of conteudo[c]) noDrive.add(c + r.id);
        }
      }
      await marcarAusentes(nome, noDrive);
      if (copias.length === 1) vistos[nome] = { id: copias[0].id, md5: copias[0].md5Checksum };
    }
    for (const nome of locais()) if (!remotos.has(nome)) await marcarAusentes(nome, new Set());
    await disco.gravarLocal('arquivos', vistos);
    return remotos;
  }

  const registros = function* (nome) {
    for (const c of COLECOES) for (const r of dados.mapa(c).values()) if (arquivoDe(c, r.id) === nome) yield [c, r];
  };
  const locais = () => new Set(COLECOES.flatMap(c => [...dados.mapa(c).keys()].map(id => arquivoDe(c, id))));

  async function marcarAusentes(nome, noDrive) {
    const faltam = {};
    for (const [c, r] of registros(nome)) if (!pendente(r) && !noDrive.has(c + r.id)) (faltam[c] ??= []).push(r);
    for (const c in faltam) await dados.reenviar(c, faltam[c]);
  }

  async function enviarDados(pastas, remotos) {
    const enviar = new Set();
    for (const c of COLECOES) for (const r of dados.mapa(c).values()) if (pendente(r)) enviar.add(arquivoDe(c, r.id));
    for (const [nome, copias] of remotos) if (copias.length > 1) enviar.add(nome);
    for (const nome of enviar) {
      const conteudo = { formato: FORMATO }, enviados = {};
      for (const [c, r] of registros(nome)) {
        (enviados[c] ??= []).push(r);
        (conteudo[c] ??= []).push(semBase(r));
      }
      const [principal, ...copias] = remotos.get(nome) ?? [];
      const id = principal?.id ?? (await g('POST', DRIVE, { query: { fields: 'id' },
        json: { name: nome, parents: [pastas.dados], mimeType: 'application/json' } })).id;
      const { md5Checksum } = await g('PATCH', `${ENVIO}/${id}`, {
        query: { uploadType: 'media', fields: 'md5Checksum' },
        corpo: new Blob([JSON.stringify(conteudo)], { type: 'application/json' }),
      });
      for (const copia of copias) await g('PATCH', `${DRIVE}/${copia.id}`, { json: { trashed: true } });
      remotos.set(nome, [{ id, md5Checksum }]);
      await disco.gravarLocal('arquivos', { ...await disco.local('arquivos'), [nome]: { id, md5: md5Checksum } });
      for (const c in enviados) await dados.confirmar(c, enviados[c]);
    }
  }

  // Uma cópia por semana protege de exclusão por engano e de defeito do próprio app, que a sincronização espalharia para todo lado.
  async function copiarDados(pastas) {
    const dia = diaAtual(), { copiaEm } = dados.config();
    if ((copiaEm && diasEntre(copiaEm, dia) < 7) || !dados.lista('pacientes').length) return;
    const conteudo = { formato: FORMATO, ...Object.fromEntries(COLECOES.map(c => [c, dados.lista(c).map(semBase)])) };
    const { id } = await g('POST', DRIVE, { query: { fields: 'id' },
      json: { name: `${dia}.json`, parents: [pastas.copias], mimeType: 'application/json' } });
    await g('PATCH', `${ENVIO}/${id}`, { query: { uploadType: 'media', fields: 'id' },
      corpo: new Blob([JSON.stringify(conteudo)], { type: 'application/json' }) });
    await dados.salvarConfig({ copiaEm: dia });
  }

  // ---------- documentos ----------

  async function pastaDoPaciente(pastas, pacienteId) {
    const p = dados.pega('pacientes', pacienteId);
    if (p.pastaId && await existente(p.pastaId, 'trashed')) {
      if (p.pastaNome !== p.nome) {
        await g('PATCH', `${DRIVE}/${p.pastaId}`, { json: { name: p.nome } });
        await dados.salvar('pacientes', { id: p.id, pastaNome: p.nome });
      }
      return p.pastaId;
    }
    const { id } = await g('POST', DRIVE, { query: { fields: 'id' }, json: { name: p.nome, mimeType: PASTA, parents: [pastas.pacientes] } });
    await dados.salvar('pacientes', { id: p.id, pastaId: id, pastaNome: p.nome });
    return id;
  }

  const todosModelos = () => [...dados.mapa('modelos').values()];

  async function sincronizarDocumentos(pastas) {
    for (const id of await disco.idsArquivos()) {
      const d = dados.pega('documentos', id);
      if (d && dados.pega('pacientes', d.pacienteId)) {
        const blob = await disco.arquivo(id);
        let { driveId } = d;
        if (!driveId) {
          const pasta = await pastaDoPaciente(pastas, d.pacienteId);
          const nome = d.tipo === 'outro' ? d.nome : `${nomeDoTipo(d.tipo, todosModelos())} - ${d.nome}`;
          driveId = (await g('POST', DRIVE, { query: { fields: 'id' }, json: { name: nome, parents: [pasta] } })).id;
          await dados.salvar('documentos', { id, driveId });
        }
        await g('PATCH', `${ENVIO}/${driveId}`, { query: { uploadType: 'media', fields: 'id' }, corpo: blob });
        await dados.salvar('documentos', { id, enviado: true });
      }
      await disco.gravarArquivo(id, undefined);
    }
    // Excluídos no app vão para a lixeira do Drive, de onde podem ser recuperados por 30 dias.
    for (const c of ['documentos', 'pacientes']) for (const r of [...dados.mapa(c).values()]) {
      if (!r.excluido || !r.lixeira) continue;
      try {
        await g('PATCH', `${DRIVE}/${r.lixeira}`, { json: { trashed: true } });
      } catch (e) {
        if (e.status !== 404) throw e;
      }
      await dados.salvar(c, { id: r.id, lixeira: null });
    }
  }

  // ---------- prontuários ----------

  const resumo = async texto => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))),
    b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);

  // No máximo uma vez por dia, e só os documentos cujo conteúdo mudou.
  // `prontuarios`, no paciente, guarda por ano o id do documento e o resumo do que foi enviado.
  async function atualizarProntuarios(pastas) {
    const dia = diaAtual();
    if (dados.config().prontuariosEm === dia) return;
    const erros = [];
    for (const { id } of dados.lista('pacientes')) {
      try {
        await enviarProntuarios(pastas, id);
      } catch (e) {
        if (!e.status) throw e; // sem internet ou sem login: não adianta tentar os outros
        erros.push(e);
      }
    }
    if (erros.length) throw erros[0];
    await dados.salvarConfig({ prontuariosEm: dia });
  }

  async function enviarProntuarios(pastas, pacienteId) {
    const paciente = () => dados.pega('pacientes', pacienteId);
    if (!paciente()) return; // excluído enquanto os outros eram enviados
    const colecoes = { sessoes: dados.lista('sessoes'), documentos: dados.lista('documentos'), notas: dados.lista('notas'), modelos: todosModelos() };
    for (const { ano, nome, html, chave } of prontuarios(paciente(), colecoes, dados.config(), agoraMesmo())) {
      const novo = await resumo(chave), atual = paciente()?.prontuarios?.[ano];
      if (atual?.resumo === novo) continue;
      const guardar = async m => {
        if (paciente()) await dados.salvar('pacientes', { id: pacienteId, prontuarios: { ...paciente().prontuarios, [ano]: m } });
      };
      const pasta = paciente() && await pastaDoPaciente(pastas, pacienteId);
      if (!pasta) return;
      let id = atual && await existente(atual.id, 'trashed') ? atual.id : null;
      if (!id) {
        id = (await g('POST', DRIVE, { query: { fields: 'id' },
          json: { name: nome, parents: [pasta], mimeType: 'application/vnd.google-apps.document' } })).id;
        await guardar({ id, resumo: null }); // envio interrompido continua no mesmo documento
      } else await g('PATCH', `${DRIVE}/${id}`, { json: { name: nome } });
      await g('PATCH', `${ENVIO}/${id}`, { query: { uploadType: 'media', fields: 'id' }, corpo: new Blob([html], { type: 'text/html' }) });
      await guardar({ id, resumo: novo });
    }
  }

  // ---------- agenda ----------
  //
  // Sessão comum: um evento próprio, com o id da sessão. A assinatura do que foi enviado fica em `evento`.
  // Sessão de uma série (ver modelo.js): uma ocorrência do evento recorrente. Enquanto segue o padrão da série não guarda
  // nada; quando difere, `ocorrencia` = { serie, id, evento } diz o que foi enviado para aquela ocorrência.

  const evento = s => eventoDaSessao(s, dados.pega('pacientes', s.pacienteId), dados.config());
  const agoraMesmo = () => agora(new Date(relogio()));
  const caminho = (agenda, id) => `${AGENDAS}/${encodeURIComponent(agenda.id)}/events${id ? `/${encodeURIComponent(id)}` : ''}`;
  const serieDe = s => serieDaSessao(dados.lista('series'), s.id);
  const mudaramDeLado = e => [404, 410].includes(e.status);

  // A Google Agenda usa instantes com fuso; o app, o horário local do consultório.
  const local = (instante, zona) => new Intl.DateTimeFormat('sv-SE', { timeZone: zona, dateStyle: 'short', timeStyle: 'short' })
    .format(new Date(instante)).replace(' ', 'T');
  function instanteUTC(inicio, zona) {
    const palpite = Date.parse(`${inicio}Z`);
    return new Date(2 * palpite - Date.parse(`${local(palpite, zona)}Z`)).toISOString().replace(/[-:]|\.\d+/g, '');
  }

  async function agendaDoApp() {
    const { agendaId, fuso: fusoSalvo } = dados.config();
    if (agendaId) return { id: agendaId, fuso: fusoSalvo };
    const { id } = await g('POST', AGENDAS, { json: { summary: 'Divã · Sessões', timeZone: fuso } });
    // Agenda nova está vazia: todas as sessões precisam ser colocadas nela.
    for (const s of [...dados.mapa('sessoes').values()])
      if (s.evento || s.ocorrencia || s.link) await dados.salvar('sessoes', { id: s.id, evento: null, ocorrencia: null, link: null });
    for (const r of dados.lista('series')) await dados.salvar('series', { id: r.id, fim: r.inicio });
    await dados.salvarConfig({ agendaId: id, fuso });
    return { id, fuso };
  }

  async function lerAgenda(agenda) {
    async function ler(filtro) {
      const eventos = [];
      let r = {};
      do {
        // Sem singleEvents: vêm as séries e só as ocorrências alteradas, não cada repetição.
        r = await g('GET', caminho(agenda), { query: {
          maxResults: 2500, showDeleted: true, timeZone: agenda.fuso, ...filtro, pageToken: r.nextPageToken,
        } });
        eventos.push(...r.items ?? []);
      } while (r.nextPageToken);
      return { eventos, posicao: { id: agenda.id, syncToken: r.nextSyncToken } };
    }
    const salvo = await disco.local('posicaoAgenda');
    if (salvo?.id === agenda.id && salvo.syncToken) {
      try {
        return await ler({ syncToken: salvo.syncToken }); // só o que mudou desde a última leitura
      } catch (e) {
        if (e.status !== 410) throw e; // 410: posição vencida, lê tudo de novo
      }
    }
    return ler({ timeMin: `${somaDias(diaAtual(), -60)}T00:00:00Z` });
  }

  // ----- da Google Agenda para o app -----

  const recusou = e => e.attendees?.find(a => !a.organizer)?.responseStatus === 'declined';

  // O que está na ocorrência, até onde o app sabe, e o link dela.
  function situacaoNaSerie(r, s) {
    if (s.ocorrencia?.serie === r.id) return { enviado: s.ocorrencia.evento, link: s.link };
    const padrao = evento({ pacienteId: r.pacienteId, inicio: ocorrenciaNaSerie(r, s.id), status: 'agendada' });
    return { enviado: assinatura(padrao), link: padrao?.meet ? r.link : null };
  }

  // Mudanças feitas por ela direto na Google Agenda (arrastar ou apagar um evento) voltam para o app, e também a resposta do paciente.
  async function aplicarMudancasDaAgenda(eventos, zona) {
    let mudou = false;
    for (const e of eventos) if (!e.recurringEventId && await aplicarNaSerie(e, zona)) mudou = true;
    if (mudou) await dados.atualizarSessoes();
    for (const e of eventos) {
      if (e.recurringEventId) await aplicarNaOcorrencia(e, zona);
      else await aplicarNaSessao(dados.pega('sessoes', e.id), e);
    }
  }

  async function aplicarNaOcorrencia(e, zona) {
    const r = dados.pega('series', e.recurringEventId);
    if (!r || !e.originalStartTime?.dateTime) return;
    const original = local(e.originalStartTime.dateTime, zona), id = r.horarioId + original.slice(0, 10).replaceAll('-', '');
    if (ocorrenciaNaSerie(r, id) !== original || serieDe({ id })?.id !== r.id) return;
    // Pode ser uma ocorrência distante, cuja sessão ainda não foi gerada.
    const s = dados.mapa('sessoes').get(id) ?? { id, pacienteId: r.pacienteId, horarioId: r.horarioId, inicio: original, status: 'agendada' };
    if (!s.excluido) await aplicarNaSessao(s, e, r);
  }

  async function aplicarNaSessao(s, e, r) {
    if (!s) return;
    const enviado = r ? situacaoNaSerie(r, s).enviado : s.evento;
    const semPendencia = igual(enviado, assinatura(evento(s)));
    const guardar = sig => r ? { ocorrencia: { serie: r.id, id: e.id, evento: sig } } : { evento: sig };
    // Sessão distante ainda não gerada: grava inteira.
    const salvar = m => dados.salvar('sessoes', dados.pega('sessoes', s.id) ? { id: s.id, ...m } : { ...s, ...m });
    if (e.status === 'cancelled') {
      if (semPendencia && s.status === 'agendada') await salvar({ status: 'cancelada', ...guardar(null) });
      return;
    }
    if (!e.start?.dateTime) return;
    const atual = efetiva(s, dados.pega('pacientes', s.pacienteId), dados.config());
    const inicio = e.start.dateTime.slice(0, 16);
    const duracao = minutosEntre(inicio, e.end.dateTime.slice(0, 16));
    const mudancas = {};
    if (semPendencia && enviado) {
      if (inicio !== s.inicio) Object.assign(mudancas, { inicio, movida: true });
      if (duracao !== atual.duracao) mudancas.duracao = duracao;
      if (Object.keys(mudancas).length) Object.assign(mudancas, guardar(assinatura(evento({ ...s, ...mudancas }))));
    }
    const linkAtual = r ? situacaoNaSerie(r, s).link : s.link;
    if (e.hangoutLink && e.hangoutLink !== linkAtual && evento(s)?.meet) Object.assign(mudancas, { link: e.hangoutLink }, r && !mudancas.ocorrencia && guardar(enviado));
    if (recusou(e) !== !!(s.recusada ?? r?.recusada)) mudancas.recusada = recusou(e);
    if (Object.keys(mudancas).length) await salvar(mudancas);
  }

  // Evento recorrente alterado por ela com "todos os eventos" ou "este e os seguintes". Devolve se mexeu nos horários fixos.
  async function aplicarNaSerie(e, zona) {
    const r = dados.pega('series', e.id), horarioId = r?.horarioId ?? e.extendedProperties?.private?.horario;
    const p = horarioId && dados.lista('pacientes').find(x => x.horarios?.some(h => h.id === horarioId));
    if (!p || r?.fim) return false;
    const h = p.horarios.find(x => x.id === horarioId);
    const trocar = novos => dados.salvar('pacientes', { id: p.id, horarios: p.horarios.flatMap(x => x.id === h.id ? novos : [x]) });

    if (r) { // só se não houver mudança do app ainda por enviar, que prevalece
      const { desejadas } = planejarSeries([p], dados.lista('series'), dados.mapa('sessoes'), agoraMesmo());
      const desejada = desejadas.find(d => d.id === r.id);
      if (!desejada || assinaturaDaSerie(desejada) !== r.evento) return false;
    }
    if (e.status === 'cancelled') {
      if (!r) return false;
      const ate = somaDias(diaAtual(), -1);
      await dados.salvar('series', { id: r.id, fim: agoraMesmo() });
      await trocar(h.desde > ate ? [] : [{ ...h, ate }]);
      return true;
    }
    if (!e.start?.dateTime || !e.recurrence) return false;

    const inicio = e.start.dateTime.slice(0, 16), dia = inicio.slice(0, 10);
    const semana = { dia: diaSemana(dia), hora: hora(inicio) };
    const [, limite] = /UNTIL=(\w+)/.exec(e.recurrence.join('\n')) ?? [];
    const ateDe = serie => {
      if (!limite) return null;
      const [, a, m, d, hh = '23', mm = '59'] = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d))?/.exec(limite);
      const texto = `${a}-${m}-${d}T${hh}:${mm}`;
      return ultimoDia(serie, limite.endsWith('Z') ? local(`${texto}Z`, zona) : texto) ?? somaDias(serie.inicio.slice(0, 10), -1);
    };

    if (!r) {
      // "Este e os seguintes": o Google encerra a série antiga e cria outra. Aqui, vira outro horário fixo do mesmo paciente.
      if (!emailConvidado(p)) return false;
      const novo = { ...h, ...semana, id: `${h.id}r${dia.replaceAll('-', '')}`, desde: dia };
      if (p.horarios.some(x => x.id === novo.id)) return false;
      const serie = { id: e.id, pacienteId: p.id, horarioId: novo.id, inicio, cada: +h.cada || 1 };
      serie.ate = novo.ate = ateDe(serie);
      await trocar([h, novo]);
      await dados.salvar('series', { ...serie, link: e.hangoutLink, evento: assinaturaDaSerie(serie) });
      return true;
    }

    const serie = { ...r, inicio, ate: ateDe({ ...r, inicio }) };
    const duracao = minutosEntre(inicio, e.end.dateTime.slice(0, 16));
    const mudouInicio = inicio !== r.inicio;
    const mudouAte = serie.ate !== (r.ate && ultimoDia(r, `${r.ate}T23:59`));
    const mudouDuracao = duracao !== efetiva({}, p, dados.config()).duracao;
    if (!mudouAte) serie.ate = r.ate;
    if (mudouInicio || mudouAte)
      await trocar([{ ...h, ...semana, ate: serie.ate, ...(mudouInicio && { desde: dia > diaAtual() ? dia : diaAlinhado(serie) }) }]);
    if (mudouDuracao) await dados.salvar('pacientes', { id: p.id, duracao });
    const link = e.hangoutLink && evento({ pacienteId: p.id, inicio, status: 'agendada' })?.meet ? e.hangoutLink : r.link;
    await dados.salvar('series', { id: r.id, inicio, ate: serie.ate, link, recusada: recusou(e) || (r.recusada ? false : r.recusada),
      evento: assinaturaDaSerie(serie) });
    // As ocorrências alteradas eram relativas ao horário antigo.
    if (mudouInicio) for (const s of [...dados.mapa('sessoes').values()])
      if (s.ocorrencia?.serie === r.id) await dados.salvar('sessoes', { id: s.id, ocorrencia: null });
    return mudouInicio || mudouAte;
  }

  // Primeiro dia da série de hoje em diante: mantém a alternância das semanas em horário quinzenal.
  function diaAlinhado(serie) {
    const passo = 7 * serie.cada, ultimo = ultimoDia(serie, `${diaAtual()}T00:00`);
    return ultimo ? somaDias(ultimo, passo) : serie.inicio.slice(0, 10);
  }

  // ----- do app para a Google Agenda -----

  const avisar = (convidado, inicio) => convidado ? { sendUpdates: inicio >= agoraMesmo() ? 'all' : 'none' } : {};

  function corpoDoEvento(agenda, ev, { id, link, antes, convidar = true, recusada }) {
    const corpo = {
      summary: ev.titulo, location: ev.local, status: 'confirmed',
      start: { dateTime: `${ev.inicio}:00`, timeZone: agenda.fuso },
      end: { dateTime: `${ev.fim}:00`, timeZone: agenda.fuso },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
    };
    if (ev.meet && !link) corpo.conferenceData = { createRequest: {
      requestId: `${id}-${relogio()}`.slice(-64), conferenceSolutionKey: { type: 'hangoutsMeet' },
    } };
    if (!ev.meet && link) corpo.conferenceData = null;
    // Reenviar a lista apaga a resposta do paciente: só quando o convidado muda ou, se ele recusou, para perguntar de novo.
    if (convidar && (ev.convidado !== convidadoNa(antes) || (ev.convidado && recusada)))
      Object.assign(corpo, { attendees: ev.convidado ? [{ email: ev.convidado }] : [], guestsCanInviteOthers: false,
        visibility: ev.convidado ? 'private' : 'default' });
    return corpo;
  }

  const query = { conferenceDataVersion: 1 };

  // Cria ou altera, conforme o que já existe do outro lado.
  function gravarEvento(agenda, id, corpo, jaEnviado, aviso) {
    const criar = () => g('POST', caminho(agenda), { query: { ...query, ...aviso }, json: { ...corpo, id } });
    const alterar = () => g('PATCH', caminho(agenda, id), { query: { ...query, ...aviso }, json: corpo });
    return jaEnviado
      ? alterar().catch(e => { if (e.status === 404) return criar(); throw e; })
      : criar().catch(e => { if (e.status === 409) return alterar(); throw e; }); // já existe: outro aparelho criou, ou foi apagado
  }
  const apagarEvento = (agenda, id, aviso) => g('DELETE', caminho(agenda, id), { query: aviso })
    .catch(e => { if (!mudaramDeLado(e)) throw e; });

  async function enviarSessao(agenda, s) {
    const ev = evento(s), aviso = avisar(ev?.convidado ?? convidadoNa(s.evento), s.inicio);
    if (!ev) {
      await apagarEvento(agenda, s.id, aviso);
      return dados.salvar('sessoes', { id: s.id, evento: null });
    }
    const daSerie = dados.lista('series').some(r => r.link && r.link === s.link); // saiu de uma série: precisa de link próprio
    const link = daSerie ? null : s.link;
    const corpo = corpoDoEvento(agenda, ev, { id: s.id, link, antes: s.evento, convidar: s.inicio >= agoraMesmo(), recusada: s.recusada });
    const r = await gravarEvento(agenda, s.id, corpo, s.evento, aviso);
    return dados.salvar('sessoes', { id: s.id, evento: assinatura(ev), ocorrencia: null, link: ev.meet ? r.hangoutLink ?? link : null,
      ...(corpo.attendees && s.recusada ? { recusada: false } : {}) });
  }

  // Uma sessão que faz parte de uma série e está diferente do que a série tem naquele dia.
  async function enviarOcorrencia(agenda, r, s, ids) {
    if (s.evento) { // antes era um evento próprio
      await apagarEvento(agenda, s.id, avisar(convidadoNa(s.evento), s.inicio));
      await dados.salvar('sessoes', { id: s.id, evento: null });
    }
    const ev = evento(s), { enviado, link } = situacaoNaSerie(r, s);
    if (igual(enviado, assinatura(ev))) return dados.salvar('sessoes', { id: s.id, link });
    const original = ocorrenciaNaSerie(r, s.id);
    const id = s.ocorrencia?.serie === r.id ? s.ocorrencia.id : (await ids(r)).get(original);
    const guardar = m => dados.salvar('sessoes', { id: s.id, ocorrencia: { serie: r.id, id: id ?? null, evento: assinatura(ev) }, ...m });
    if (!id) {
      if (!ev || r.fim) return guardar(); // a ocorrência não existe mais do outro lado
      throw Object.assign(new Error(`A sessão de ${original.slice(0, 10)} não foi encontrada na Google Agenda.`), { status: 400 });
    }
    const aviso = avisar(ev?.convidado ?? convidadoNa(enviado), s.inicio > original ? s.inicio : original);
    const futura = s.inicio >= agoraMesmo();
    const corpo = ev ? corpoDoEvento(agenda, ev, { id, link, antes: enviado, convidar: futura, recusada: s.recusada ?? r.recusada })
      : { status: 'cancelled' };
    try {
      const resposta = await g('PATCH', caminho(agenda, id), { query: { ...query, ...aviso }, json: corpo });
      return await guardar({ link: ev?.meet ? resposta.hangoutLink ?? link : null, ...(corpo.attendees ? { recusada: false } : {}) });
    } catch (e) {
      if (mudaramDeLado(e) && (!ev || r.fim)) return guardar();
      throw e;
    }
  }

  // Ids das ocorrências de uma série, por início original. O formato do id não é documentado, então são consultados.
  function consultaDeOcorrencias(agenda) {
    const lidas = new Map();
    const ler = async r => {
      const { items = [] } = await g('GET', `${caminho(agenda, r.id)}/instances`, { query: {
        showDeleted: true, maxResults: 2500, timeZone: agenda.fuso,
        timeMin: `${somaDias(diaAtual(), -60)}T00:00:00Z`, timeMax: `${somaDias(diaAtual(), 90)}T00:00:00Z`,
      } }).catch(e => { if (mudaramDeLado(e) && r.fim) return {}; throw e; });
      return new Map(items.map(e => [local(e.originalStartTime.dateTime, agenda.fuso), e.id]));
    };
    return r => {
      if (!lidas.has(r.id)) lidas.set(r.id, ler(r));
      return lidas.get(r.id);
    };
  }

  const eventoDaSerie = r => evento({ pacienteId: r.pacienteId, inicio: r.inicio, status: 'agendada' });
  const assinaturaDaSerie = r => assinatura({ ...eventoDaSerie(r), cada: r.cada, ate: r.ate ?? null });
  const regra = (r, limite) => [`RRULE:FREQ=WEEKLY;INTERVAL=${r.cada}${limite ? `;UNTIL=${limite}` : ''}`];

  async function enviarSerie(agenda, d) {
    const r = dados.pega('series', d.id), sig = assinaturaDaSerie(d);
    if (r?.evento === sig && !r.fim) return;
    const ev = eventoDaSerie(d);
    const corpo = {
      ...corpoDoEvento(agenda, ev, { id: d.id, link: r?.link, antes: r?.evento }),
      recurrence: regra(d, d.ate && instanteUTC(`${d.ate}T23:59`, agenda.fuso)),
      extendedProperties: { private: { horario: d.horarioId } }, // o Google copia ao dividir a série em duas
    };
    const resposta = await gravarEvento(agenda, d.id, corpo, r?.evento, { sendUpdates: 'all' });
    await dados.salvar('series', { ...d, fim: null, evento: sig, link: ev.meet ? resposta.hangoutLink ?? r?.link : null });
  }

  async function encerrarSerie(agenda, r) {
    const momento = agoraMesmo(), aviso = { sendUpdates: 'all' };
    const manterPassado = r.inicio < momento && dados.pega('pacientes', r.pacienteId);
    if (manterPassado) await g('PATCH', caminho(agenda, r.id), { query: aviso, json: { recurrence: regra(r, instanteUTC(momento, agenda.fuso)) } })
      .catch(e => { if (!mudaramDeLado(e)) throw e; });
    else await apagarEvento(agenda, r.id, aviso);
    const fim = manterPassado ? momento : r.inicio;
    // Ocorrência remarcada pode sobreviver ao fim da série.
    for (const s of [...dados.mapa('sessoes').values()]) {
      if (s.ocorrencia?.serie !== r.id || ocorrenciaNaSerie({ ...r, fim }, s.id)) continue;
      if (s.ocorrencia.evento && s.ocorrencia.id) await apagarEvento(agenda, s.ocorrencia.id, aviso);
      await dados.salvar('sessoes', { id: s.id, ocorrencia: null, link: null, recusada: null });
    }
    await dados.salvar('series', { id: r.id, fim });
  }

  async function sincronizarAgenda() {
    let agenda = await agendaDoApp(), leitura;
    try {
      leitura = await lerAgenda(agenda);
    } catch (e) {
      if (e.status !== 404) throw e;
      await dados.salvarConfig({ agendaId: null }); // ela apagou a agenda no Google: cria outra
      agenda = await agendaDoApp();
      leitura = await lerAgenda(agenda);
    }
    await aplicarMudancasDaAgenda(leitura.eventos, agenda.fuso);
    await disco.gravarLocal('posicaoAgenda', leitura.posicao);

    const erros = [];
    // 400 é problema de um evento só: segue com os outros. Qualquer outro erro interrompe.
    const tentar = async f => { if (erros.every(e => e.status === 400)) await f().catch(e => erros.push(e)); };

    const { desejadas, encerrar } = planejarSeries(dados.lista('pacientes'), dados.lista('series'), dados.mapa('sessoes'), agoraMesmo());
    const parados = new Set(); // sem a série certa, as sessões do paciente sairiam como eventos soltos: ficam para a próxima vez
    for (const [r, f] of [...encerrar.map(r => [r, encerrarSerie]), ...desejadas.map(d => [d, enviarSerie])]) {
      const antes = erros.length;
      await tentar(() => f(agenda, r));
      if (erros.length > antes) parados.add(r.pacienteId);
    }
    if (erros.some(e => e.status !== 400)) throw erros.find(e => e.status !== 400);

    const desde = somaDias(diaAtual(), -30), ids = consultaDeOcorrencias(agenda);
    const pendencia = s => {
      const r = serieDe(s), ev = assinatura(evento(s));
      if (!r) return !igual(s.evento, ev) && (() => enviarSessao(agenda, s));
      const { enviado, link } = situacaoNaSerie(r, s);
      const mudou = s.evento || !igual(enviado, ev) || (ev && !igual(s.link, link));
      return mudou && (() => enviarOcorrencia(agenda, r, s, ids));
    };
    const fila = [...dados.mapa('sessoes').values()].filter(s => s.inicio >= desde && !parados.has(s.pacienteId))
      .sort((a, b) => a.inicio.localeCompare(b.inicio)).map(pendencia).filter(Boolean);
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (fila.length && erros.every(e => e.status === 400)) await tentar(fila.shift());
    }));
    if (erros.length) throw erros[0];
  }

  // ---------- ciclo ----------

  async function ciclo() {
    const pastas = await acharPastas();
    const remotos = await baixarDados(pastas);
    await dados.atualizarSessoes();
    await enviarDados(pastas, remotos); // dados primeiro: agenda e documentos podem demorar
    const erros = [];
    for (const etapa of [() => sincronizarDocumentos(pastas), sincronizarAgenda, () => copiarDados(pastas),
      () => atualizarProntuarios(pastas)]) await etapa().catch(e => erros.push(e));
    await enviarDados(pastas, remotos);
    if (erros.length) throw erros[0];
  }

  let emCurso, repetir = false;

  return {
    estado,
    ouvir(f) { ouvintes.add(f); return () => ouvintes.delete(f); },

    // Uma sincronização por vez; pedido feito durante outra roda logo em seguida.
    sincronizar() {
      if (!google.conectado()) return Promise.resolve();
      if (emCurso) { repetir = true; return emCurso; }
      emCurso = (async () => {
        mudarEstado({ fase: 'sincronizando', erro: null });
        try {
          do { repetir = false; await exclusivo(ciclo); } while (repetir);
          mudarEstado({ fase: 'ok', ultima: relogio() });
        } catch (e) {
          mudarEstado({ fase: e.motivo === 'offline' ? 'offline' : 'erro', erro: e.message });
        } finally {
          emCurso = null;
        }
      })();
      return emCurso;
    },
    temPendencias: () => COLECOES.some(c => [...dados.mapa(c).values()].some(pendente)),

    // Documento novo do Google Docs, já dentro da pasta do paciente. `modelo`: .docx que o Google converte; sem ele, abre em branco.
    async criarDocumentoGoogle(pacienteId, nome, modelo) {
      const pasta = await pastaDoPaciente(await acharPastas(), pacienteId);
      const { id } = await g('POST', DRIVE, { query: { fields: 'id' }, json: {
        name: nome, parents: [pasta], mimeType: 'application/vnd.google-apps.document',
      } });
      if (modelo) try {
        await g('PATCH', `${ENVIO}/${id}`, { query: { uploadType: 'media', fields: 'id' }, corpo: modelo });
      } catch (e) {
        await g('PATCH', `${DRIVE}/${id}`, { json: { trashed: true } }).catch(() => {}); // não deixa um documento em branco para trás
        throw e;
      }
      return id;
    },
  };
}

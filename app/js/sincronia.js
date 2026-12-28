// Sincronização com o Google Drive (dados e documentos) e com a Google Agenda (sessões).
//
// No Drive:
//   Divã/Dados do aplicativo/cadastros.json         pacientes, notas, avisos, lista de documentos, ajustes
//   Divã/Dados do aplicativo/sessoes-AAAA-MM.json   sessões, um arquivo por mês
//   Divã/Pacientes/<nome>/...                       documentos, que também podem ser abertos direto no Drive
//   Divã/Cópias de segurança/AAAA-MM-DD.json        cópia completa semanal, que o app nunca mais altera
//
// Cada sincronização baixa o que mudou, junta registro a registro (mescla.js) e só então envia. Se dois aparelhos
// enviarem no mesmo instante, o que ficou de fora é percebido e reenviado na sincronização seguinte.
import { COLECOES, TIPOS_DOCUMENTO, assinatura, diasEntre, efetiva, eventoDaSessao, hoje, minutosEntre, somaDias } from './modelo.js';
import { igual, pendente, semBase } from './mescla.js';

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const ENVIO = 'https://www.googleapis.com/upload/drive/v3/files';
const AGENDAS = 'https://www.googleapis.com/calendar/v3/calendars';
const PASTA = 'application/vnd.google-apps.folder';
const FORMATO = 1; // versão do conteúdo dos arquivos de dados

const arquivoDe = (c, id) => c === 'sessoes' ? `sessoes-${id.slice(-8, -4)}-${id.slice(-4, -2)}.json` : 'cadastros.json';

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

  async function sincronizarDocumentos(pastas) {
    for (const id of await disco.idsArquivos()) {
      const d = dados.pega('documentos', id);
      if (d && dados.pega('pacientes', d.pacienteId)) {
        const blob = await disco.arquivo(id);
        let { driveId } = d;
        if (!driveId) {
          const pasta = await pastaDoPaciente(pastas, d.pacienteId);
          const nome = d.tipo === 'outro' ? d.nome : `${TIPOS_DOCUMENTO[d.tipo]} - ${d.nome}`;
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

  // ---------- agenda ----------

  const evento = s => eventoDaSessao(s, dados.pega('pacientes', s.pacienteId), dados.config());

  async function agendaDoApp() {
    const { agendaId, fuso: fusoSalvo } = dados.config();
    if (agendaId) return { id: agendaId, fuso: fusoSalvo };
    const { id } = await g('POST', AGENDAS, { json: { summary: 'Divã · Sessões', timeZone: fuso } });
    // Agenda nova está vazia: todas as sessões precisam ser colocadas nela.
    for (const s of [...dados.mapa('sessoes').values()]) if (s.evento) await dados.salvar('sessoes', { id: s.id, evento: null, link: null });
    await dados.salvarConfig({ agendaId: id, fuso });
    return { id, fuso };
  }

  async function lerAgenda(agenda) {
    async function ler(filtro) {
      const eventos = [];
      let r = {};
      do {
        r = await g('GET', `${AGENDAS}/${encodeURIComponent(agenda.id)}/events`, { query: {
          maxResults: 2500, singleEvents: true, showDeleted: true, timeZone: agenda.fuso, ...filtro, pageToken: r.nextPageToken,
        } });
        eventos.push(...r.items ?? []);
      } while (r.nextPageToken);
      return { eventos, posicao: { id: agenda.id, syncToken: r.nextSyncToken } };
    }
    const salvo = await disco.local('agenda');
    if (salvo?.id === agenda.id && salvo.syncToken) {
      try {
        return await ler({ syncToken: salvo.syncToken }); // só o que mudou desde a última leitura
      } catch (e) {
        if (e.status !== 410) throw e; // 410: posição vencida, lê tudo de novo
      }
    }
    return ler({ timeMin: `${somaDias(diaAtual(), -60)}T00:00:00Z` });
  }

  // Mudanças feitas por ela direto na Google Agenda (arrastar ou apagar um evento) voltam para o app.
  async function aplicarMudancasDaAgenda(eventos) {
    for (const e of eventos) {
      const s = dados.pega('sessoes', e.id);
      if (!s) continue;
      const semPendencia = igual(s.evento, assinatura(evento(s)));
      if (e.status === 'cancelled') {
        if (semPendencia && s.status === 'agendada') await dados.salvar('sessoes', { id: s.id, status: 'cancelada', evento: null });
        continue;
      }
      if (!e.start?.dateTime) continue;
      const atual = efetiva(s, dados.pega('pacientes', s.pacienteId), dados.config());
      const inicio = e.start.dateTime.slice(0, 16);
      const duracao = minutosEntre(inicio, e.end.dateTime.slice(0, 16));
      const mudancas = {};
      if (semPendencia && s.evento) {
        if (inicio !== s.inicio) Object.assign(mudancas, { inicio, movida: true });
        if (duracao !== atual.duracao) mudancas.duracao = duracao;
        if (Object.keys(mudancas).length) mudancas.evento = assinatura(evento({ ...s, ...mudancas }));
      }
      if (e.hangoutLink && e.hangoutLink !== s.link && evento(s)?.meet) mudancas.link = e.hangoutLink;
      if (Object.keys(mudancas).length) await dados.salvar('sessoes', { id: s.id, ...mudancas });
    }
  }

  async function enviarSessao(agenda, s) {
    const eventos = `${AGENDAS}/${encodeURIComponent(agenda.id)}/events`;
    const ev = evento(s);
    if (!ev) {
      try {
        await g('DELETE', `${eventos}/${s.id}`);
      } catch (e) {
        if (e.status !== 404 && e.status !== 410) throw e;
      }
      return dados.salvar('sessoes', { id: s.id, evento: null });
    }
    const corpo = {
      summary: ev.titulo, location: ev.local, status: 'confirmed',
      start: { dateTime: `${ev.inicio}:00`, timeZone: agenda.fuso },
      end: { dateTime: `${ev.fim}:00`, timeZone: agenda.fuso },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
    };
    if (ev.meet && !s.link) corpo.conferenceData = { createRequest: {
      requestId: `${s.id}-${relogio()}`, conferenceSolutionKey: { type: 'hangoutsMeet' },
    } };
    if (!ev.meet && s.link) corpo.conferenceData = null;
    const query = { conferenceDataVersion: 1 };
    const criar = () => g('POST', eventos, { query, json: { ...corpo, id: s.id } });
    const alterar = () => g('PATCH', `${eventos}/${s.id}`, { query, json: corpo });
    const r = s.evento
      ? await alterar().catch(e => { if (e.status === 404) return criar(); throw e; })
      : await criar().catch(e => { if (e.status === 409) return alterar(); throw e; }); // já existe: outro aparelho criou, ou foi apagado
    return dados.salvar('sessoes', { id: s.id, evento: assinatura(ev), link: ev.meet ? r.hangoutLink ?? s.link : null });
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
    await aplicarMudancasDaAgenda(leitura.eventos);
    await disco.gravarLocal('agenda', leitura.posicao);

    const desde = somaDias(diaAtual(), -30);
    const fila = [...dados.mapa('sessoes').values()]
      .filter(s => s.inicio >= desde && !igual(s.evento, assinatura(evento(s))))
      .sort((a, b) => a.inicio.localeCompare(b.inicio));
    const erros = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
      // 400 é problema de uma sessão só: segue com as outras. Qualquer outro erro interrompe.
      while (fila.length && erros.every(e => e.status === 400)) await enviarSessao(agenda, fila.shift()).catch(e => erros.push(e));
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
    for (const etapa of [() => sincronizarDocumentos(pastas), sincronizarAgenda, () => copiarDados(pastas)]) await etapa().catch(e => erros.push(e));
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

    // Documento novo do Google Docs, já dentro da pasta do paciente.
    async criarDocumentoGoogle(pacienteId, nome) {
      const pasta = await pastaDoPaciente(await acharPastas(), pacienteId);
      return (await g('POST', DRIVE, { query: { fields: 'id' }, json: {
        name: nome, parents: [pasta], mimeType: 'application/vnd.google-apps.document',
      } })).id;
    },
  };
}

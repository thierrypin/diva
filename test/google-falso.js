// Imitação em memória das partes do Google Drive e do Google Agenda que o app usa.
// Serve de `fetch` nos testes: vários "aparelhos" podem apontar para a mesma conta.
import { createHash } from 'node:crypto';

const md5 = bytes => createHash('md5').update(bytes).digest('hex');
const vazio = Buffer.alloc(0);

export function criarGoogleFalso() {
  let relogio = Date.parse('2026-12-01T00:00:00Z'), serie = 0;
  const arquivos = new Map(), agendas = new Map();
  const conta = {
    arquivos, agendas,
    pedidos: [],            // 'METODO caminho' de tudo que foi chamado
    invisiveis: new Set(),  // ids que a busca do Drive ainda não mostra (demora real do índice)
    antes: null,            // (metodo, url) => status de erro a devolver, ou nada
    accessToken: 'token-1', refreshToken: 'refresh-1', email: 'psi@example.com',

    async buscar(endereco, { method = 'GET', headers = {}, body } = {}) {
      const url = new URL(endereco);
      const caminho = decodeURIComponent(url.pathname);
      conta.pedidos.push(`${method} ${caminho}`);
      const falha = await conta.antes?.(method, url);
      if (falha) return erro(falha, 'injetado');
      if (url.hostname === 'oauth2.googleapis.com') return login(new URLSearchParams(body));
      if (headers.Authorization !== `Bearer ${conta.accessToken}`) return erro(401, 'authError');
      const json = () => JSON.parse(body);
      let r;
      if (caminho === '/drive/v3/about') return ok({ user: { emailAddress: conta.email } });
      if (caminho === '/drive/v3/files') return method === 'POST' ? criarArquivo(json()) : listarArquivos(url.searchParams);
      if ((r = /^\/drive\/v3\/files\/(.+)$/.exec(caminho))) return arquivo(method, r[1], url.searchParams, json);
      if ((r = /^\/upload\/drive\/v3\/files\/(.+)$/.exec(caminho))) return conteudo(r[1], body);
      if (caminho === '/calendar/v3/calendars') return criarAgenda(json());
      if ((r = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/(.+))?$/.exec(caminho)))
        return eventos(method, r[1], r[2], url.searchParams, json);
      return erro(400, `não imitado: ${method} ${caminho}`);
    },
  };

  const instante = () => new Date(relogio += 1000).toISOString();
  const ok = corpo => new Response(corpo === undefined ? null : JSON.stringify(corpo), { status: corpo === undefined ? 204 : 200 });
  const erro = (status, reason) => new Response(JSON.stringify({ error: { message: reason, errors: [{ reason }] } }), { status });

  function login(p) {
    if (p.get('grant_type') === 'refresh_token' && p.get('refresh_token') !== conta.refreshToken)
      return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    return ok({
      access_token: conta.accessToken, refresh_token: conta.refreshToken, expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/drive.file',
    });
  }

  // ----- Drive -----
  const naLixeira = f => !!f && (f.trashed || (f.parents ?? []).some(p => naLixeira(arquivos.get(p))));
  const ver = f => ({ ...f, bytes: undefined, trashed: naLixeira(f), md5Checksum: f.mimeType?.includes('google-apps') ? undefined : md5(f.bytes) });

  function criarArquivo(dados) {
    for (const p of dados.parents ?? []) if (!arquivos.has(p)) return erro(404, 'notFound');
    const f = { id: `arq${++serie}`, createdTime: instante(), bytes: vazio, trashed: false, ...dados };
    arquivos.set(f.id, f);
    return ok(ver(f));
  }
  function listarArquivos(p) {
    const q = p.get('q');
    if (!q.includes('trashed=false')) return erro(400, 'consulta sem trashed=false');
    const pai = /'([^']+)' in parents/.exec(q)?.[1];
    const papeis = [...q.matchAll(/key='diva' and value='(\w+)'/g)].map(m => m[1]);
    const files = [...arquivos.values()].filter(f => !naLixeira(f) && !conta.invisiveis.has(f.id)
      && (pai ? f.parents?.includes(pai) : papeis.includes(f.appProperties?.diva)));
    return ok({ files: files.sort((a, b) => a.createdTime.localeCompare(b.createdTime)).map(ver) });
  }
  function arquivo(metodo, id, p, json) {
    const f = arquivos.get(id);
    if (!f) return erro(404, 'notFound');
    if (metodo === 'PATCH') Object.assign(f, json());
    else if (p.get('alt') === 'media') return new Response(f.bytes);
    return ok(ver(f));
  }
  async function conteudo(id, corpo) {
    const f = arquivos.get(id);
    if (!f) return erro(404, 'notFound');
    f.bytes = Buffer.from(await new Response(corpo).arrayBuffer());
    if (corpo.type) f.mimeType = corpo.type;
    return ok(ver(f));
  }

  // ----- Agenda -----
  function criarAgenda(dados) {
    const id = `agenda${++serie}@group.calendar.google.com`;
    agendas.set(id, { ...dados, id, eventos: new Map(), versao: 0 });
    return ok({ ...dados, id });
  }
  function eventos(metodo, agendaId, id, p, json) {
    const agenda = agendas.get(agendaId);
    if (!agenda) return erro(404, 'notFound');
    const gravar = (e, dados) => {
      const { conferenceData, ...resto } = dados;
      Object.assign(e, resto, { versao: ++agenda.versao, updated: instante() });
      if (p.get('conferenceDataVersion') === '1' && conferenceData !== undefined)
        e.hangoutLink = conferenceData?.createRequest ? `https://meet.google.com/m${++serie}` : undefined;
      return ok(e);
    };
    if (metodo === 'POST') {
      const dados = json();
      if (!/^[a-v0-9]{5,1024}$/.test(dados.id)) return erro(400, 'invalid');
      if (agenda.eventos.has(dados.id)) return erro(409, 'duplicate');
      agenda.eventos.set(dados.id, { id: dados.id });
      return gravar(agenda.eventos.get(dados.id), dados);
    }
    if (metodo === 'GET') {
      const desde = p.get('syncToken');
      if (desde && !/^v\d+$/.test(desde)) return erro(410, 'fullSyncRequired');
      const inicio = Number(p.get('pageToken') ?? 0), porPagina = 40;
      const itens = [...agenda.eventos.values()].filter(e => desde ? e.versao > +desde.slice(1) : true)
        .filter(e => e.status !== 'cancelled' || desde || p.get('showDeleted') === 'true');
      const fim = inicio + porPagina;
      return ok({
        items: itens.slice(inicio, fim).map(e => e.status === 'cancelled' ? { id: e.id, status: e.status } : {
          ...e, start: { dateTime: `${e.start.dateTime}-03:00` }, end: { dateTime: `${e.end.dateTime}-03:00` },
        }),
        ...(fim < itens.length ? { nextPageToken: String(fim) } : { nextSyncToken: `v${agenda.versao}` }),
      });
    }
    const e = agenda.eventos.get(id);
    if (!e) return erro(404, 'notFound');
    if (metodo === 'PATCH') return gravar(e, json());
    if (e.status === 'cancelled') return erro(410, 'deleted');
    Object.assign(e, { status: 'cancelled', versao: ++agenda.versao, updated: instante() });
    return ok(undefined);
  }

  return conta;
}

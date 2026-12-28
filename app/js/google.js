// Acesso à conta Google dela: login e chamadas às APIs do Drive e da Agenda.
//
// Login: "authorization code" com PKCE, direto do navegador. O Client ID e o Client secret são de um projeto
// Google criado na conta dela (modo pessoal: só essa conta consegue autorizar) e ficam apenas em cada aparelho,
// nunca no código publicado. Com isso o aparelho recebe um refresh token e não precisa pedir login de novo.

const ESCOPOS = [
  'https://www.googleapis.com/auth/drive.file',           // só arquivos criados por este app
  'https://www.googleapis.com/auth/calendar.app.created', // só a agenda criada por este app
];
const TOKEN = 'https://oauth2.googleapis.com/token';

export class ErroGoogle extends Error {
  constructor(status, motivo, mensagem) {
    super(mensagem || motivo || `Erro ${status}`);
    this.status = status;
    this.motivo = motivo;
  }
}

const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const aleatorio = n => base64url(crypto.getRandomValues(new Uint8Array(n)));

export async function criarGoogle(disco, { buscar = (...a) => fetch(...a), esperar = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let cred = await disco.local('google') ?? {};
  let renovando;

  async function guardar(mudancas) {
    cred = { ...cred, ...mudancas };
    await disco.gravarLocal('google', cred);
  }

  async function chamar(url, opcoes) {
    try {
      return await buscar(url, opcoes);
    } catch {
      throw new ErroGoogle(0, 'offline', 'Sem conexão com a internet.');
    }
  }

  async function pedirToken(parametros) {
    const r = await chamar(TOKEN, {
      method: 'POST',
      body: new URLSearchParams({ client_id: cred.clientId, client_secret: cred.clientSecret, ...parametros }),
    });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new ErroGoogle(r.status, corpo.error, corpo.error_description);
    return corpo;
  }

  async function renovar() {
    try {
      const t = await pedirToken({ grant_type: 'refresh_token', refresh_token: cred.refreshToken });
      await guardar({ accessToken: t.access_token, expiraEm: Date.now() + (t.expires_in - 60) * 1000 });
    } catch (e) {
      // Permissão revogada ou vencida: precisa entrar de novo.
      if (e.motivo === 'invalid_grant') await guardar({ refreshToken: null, accessToken: null });
      throw e;
    }
  }

  // Conta em que ela acabou de entrar. Usa o token novo direto: nada é guardado antes de saber de quem é.
  async function emailDe(accessToken) {
    const r = await chamar('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: `Bearer ${accessToken}` } });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new ErroGoogle(r.status, corpo.error?.status, corpo.error?.message);
    return corpo.user.emailAddress;
  }

  async function token(forcar) {
    if (forcar || !cred.accessToken || Date.now() >= cred.expiraEm) {
      renovando ??= renovar().finally(() => { renovando = null; });
      await renovando;
    }
    return cred.accessToken;
  }

  return {
    conectado: () => !!cred.refreshToken,
    credenciais: () => cred,
    configurar: ({ clientId, clientSecret }) => guardar({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
    desconectar: () => guardar({ refreshToken: null, accessToken: null }), // email fica: diz de quem são os dados deste aparelho

    async enderecoLogin(retorno) {
      const verificador = aleatorio(48), estado = aleatorio(16);
      await guardar({ verificador, estado });
      const desafio = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificador));
      return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: cred.clientId, redirect_uri: retorno, response_type: 'code', scope: ESCOPOS.join(' '),
        access_type: 'offline', prompt: 'consent', state: estado,
        code_challenge: base64url(desafio), code_challenge_method: 'S256',
      })}`;
    },

    // trocar(antes, depois): chamada quando a conta não é a dona dos dados deste aparelho. Só segue se devolver true.
    async concluirLogin(parametros, retorno, trocar) {
      if (parametros.get('error')) throw new Error('Login no Google cancelado.');
      if (!cred.estado || parametros.get('state') !== cred.estado) throw new Error('Retorno de login inválido. Tente conectar de novo.');
      const t = await pedirToken({
        grant_type: 'authorization_code', code: parametros.get('code'), code_verifier: cred.verificador, redirect_uri: retorno,
      });
      if (!ESCOPOS.every(e => t.scope.split(' ').includes(e)))
        throw new Error('Faltou marcar uma das permissões (Drive ou Agenda) na tela do Google. Conecte de novo e marque as duas.');
      const email = await emailDe(t.access_token);
      if (cred.email && cred.email !== email && !await trocar(cred.email, email))
        throw new Error(`Nada mudou: este aparelho continua com os dados de ${cred.email}.`);
      await guardar({
        refreshToken: t.refresh_token, accessToken: t.access_token, expiraEm: Date.now() + (t.expires_in - 60) * 1000,
        estado: null, verificador: null, email,
      });
    },

    // json: corpo em JSON. corpo: conteúdo bruto (arquivo). como: 'json' ou 'blob' na resposta.
    async api(metodo, endereco, { query = {}, json, corpo, como = 'json' } = {}) {
      const url = new URL(endereco);
      for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, v);
      let recusado = false;
      for (let tentativa = 0; ; tentativa++) {
        const headers = { Authorization: `Bearer ${await token(recusado)}` };
        if (json) headers['Content-Type'] = 'application/json';
        const r = await chamar(url.href, { method: metodo, headers, body: json ? JSON.stringify(json) : corpo });
        if (r.ok) {
          if (como === 'blob') return r.blob();
          const texto = await r.text();
          return texto ? JSON.parse(texto) : null;
        }
        const { error: erro } = await r.json().catch(() => ({}));
        const motivo = erro?.errors?.[0]?.reason ?? erro?.status;
        if (r.status === 401 && !recusado) { recusado = true; continue; }
        const ocupado = r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(motivo);
        if (!ocupado || tentativa >= 5) throw new ErroGoogle(r.status, motivo, erro?.message);
        await esperar(2 ** tentativa * 500 * (1 + Math.random()));
      }
    },
  };
}

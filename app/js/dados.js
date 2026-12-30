// Dados do consultório: cópia em memória, gravada em disco (IndexedDB) a cada alteração.
import { COLECOES, CONFIG_PADRAO, planejarSessoes, agora } from './modelo.js';
import { igual, mesclar, pendente, semBase } from './mescla.js';

export async function criarDados(disco, { relogio = Date.now, canal } = {}) {
  const mapas = {};
  for (const c of COLECOES) mapas[c] = new Map((await disco.tudo(c)).map(r => [r.id, r]));
  const ouvintes = new Set();
  const notificar = () => ouvintes.forEach(f => f());

  // Outra aba aberta gravou: acompanha, para não sobrescrever com dados velhos.
  if (canal) canal.onmessage = ({ data: { c, registros } }) => {
    for (const r of registros) mapas[c].set(r.id, r);
    notificar();
  };

  async function gravar(c, registros) {
    if (!registros.length) return;
    for (const r of registros) mapas[c].set(r.id, r);
    notificar();
    await disco.gravar(c, registros);
    canal?.postMessage({ c, registros });
  }

  function alterar(c, id, montar) {
    const atual = mapas[c].get(id);
    const limpo = atual && semBase(atual);
    const novo = montar(limpo);
    novo.alteradoEm = Math.max(relogio(), (atual?.alteradoEm ?? 0) + 1);
    novo._base = !atual ? null : pendente(atual) ? atual._base : limpo;
    return gravar(c, [novo]);
  }

  const dados = {
    ouvir(f) { ouvintes.add(f); return () => ouvintes.delete(f); },
    mapa: c => mapas[c],
    lista: c => [...mapas[c].values()].filter(r => !r.excluido),
    pega(c, id) { const r = mapas[c].get(id); return r && !r.excluido ? r : undefined; },
    config: () => ({ ...CONFIG_PADRAO, ...mapas.config.get('geral') }),

    async salvar(c, mudancas) {
      const limpas = Object.fromEntries(Object.entries(mudancas).map(([k, v]) => [k, v ?? null]));
      const atual = mapas[c].get(mudancas.id);
      if (atual && Object.keys(limpas).every(k => igual(limpas[k], atual[k]))) return;
      await alterar(c, mudancas.id, velho => ({ ...velho, ...limpas }));
    },
    salvarConfig: mudancas => dados.salvar('config', { id: 'geral', ...mudancas }),

    // Exclusão deixa só uma marca, para o registro não voltar vindo de outro aparelho.
    async excluir(c, id, extras = {}) {
      if (dados.pega(c, id)) await alterar(c, id, () => ({ id, excluido: true, ...extras }));
    },

    // Mantém na agenda as sessões dos horários fixos das próximas semanas.
    async atualizarSessoes() {
      const { criar, retomar, mover, retirar } = planejarSessoes(dados.lista('pacientes'), mapas.sessoes, agora(new Date(relogio())));
      // alteradoEm mínimo: qualquer edição feita à mão em outro aparelho prevalece sobre a sessão gerada.
      await gravar('sessoes', criar.map(s => ({ ...s, alteradoEm: 1, _base: null })));
      for (const s of retomar) await dados.salvar('sessoes', { ...s, excluido: false, auto: null });
      for (const s of mover) await dados.salvar('sessoes', s);
      for (const id of retirar) await dados.excluirSessao(id, { auto: true });
    },
    excluirSessao(id, extras) {
      const { inicio, evento, ocorrencia } = mapas.sessoes.get(id);
      return dados.excluir('sessoes', id, { inicio, evento: evento ?? null, ocorrencia: ocorrencia ?? null, ...extras });
    },

    // Traz de volta o que está em um arquivo de dados do Drive (a cópia semanal ou os do dia a dia) e não está mais no app.
    // Não mexe no que continua no app.
    async recuperar(copia) {
      if (!copia?.formato) throw new Error('Este arquivo não é uma cópia do Divã.');
      let n = 0;
      for (const c of COLECOES) for (const r of (c !== 'series' && copia[c]) || []) { // séries são refeitas a partir dos horários fixos
        const atual = mapas[c].get(r.id);
        if (atual && (!atual.excluido || atual.auto)) continue; // auto: sessão retirada porque o horário fixo mudou
        await dados.salvar(c, { ...r, excluido: false, lixeira: null, ...(c === 'sessoes' ? { evento: null, ocorrencia: null, link: null } : {}) });
        n++;
      }
      return n;
    },

    // ----- usados pela sincronização -----
    receber: (c, remotos) => gravar(c, remotos.map(r => mesclar(mapas[c].get(r.id), r))),
    reenviar: (c, registros) => gravar(c, registros.map(r => mesclar(r, undefined))),
    confirmar: (c, enviados) => gravar(c, enviados
      .filter(e => mapas[c].get(e.id)?.alteradoEm === e.alteradoEm).map(semBase)),
  };
  return dados;
}

// Banco do navegador. `local` guarda o que é só deste aparelho (credenciais, posição da sincronização)
// e `arquivos`, os documentos que ainda não subiram para o Drive.
export function abrirDisco(nome = 'diva') {
  const pedido = indexedDB.open(nome, 3);
  pedido.onupgradeneeded = () => {
    const criar = (nome, opcoes) => pedido.result.objectStoreNames.contains(nome) || pedido.result.createObjectStore(nome, opcoes);
    for (const c of COLECOES) criar(c, { keyPath: 'id' });
    criar('local');
    criar('arquivos');
  };
  const promessa = p => new Promise((ok, erro) => { p.onsuccess = () => ok(p.result); p.onerror = () => erro(p.error); });
  return promessa(pedido).then(banco => {
    const loja = (c, modo = 'readonly') => banco.transaction(c, modo).objectStore(c);
    const escrever = (c, f) => new Promise((ok, erro) => {
      const s = loja(c, 'readwrite');
      f(s);
      s.transaction.oncomplete = () => ok();
      s.transaction.onabort = s.transaction.onerror = () => erro(s.transaction.error);
    });
    return {
      tudo: c => promessa(loja(c).getAll()),
      gravar: (c, registros) => escrever(c, s => registros.forEach(r => s.put(r))),
      local: k => promessa(loja('local').get(k)),
      gravarLocal: (k, v) => escrever('local', s => v === undefined ? s.delete(k) : s.put(v, k)),
      arquivo: id => promessa(loja('arquivos').get(id)),
      idsArquivos: () => promessa(loja('arquivos').getAllKeys()),
      gravarArquivo: (id, blob) => escrever('arquivos', s => blob === undefined ? s.delete(id) : s.put(blob, id)),
      limpar: () => new Promise((ok, erro) => {
        const t = banco.transaction([...COLECOES, 'local', 'arquivos'], 'readwrite');
        for (const nome of t.objectStoreNames) t.objectStore(nome).clear();
        t.oncomplete = () => ok();
        t.onabort = t.onerror = () => erro(t.error);
      }),
    };
  });
}

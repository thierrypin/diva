// O que os testes de sincronização compartilham: aparelhos em memória ligados à conta Google falsa.
import assert from 'node:assert/strict';
import { COLECOES } from '../app/js/modelo.js';
import { criarDados } from '../app/js/dados.js';
import { criarGoogle } from '../app/js/google.js';
import { criarSincronia } from '../app/js/sincronia.js';

export function discoMemoria() {
  const cols = Object.fromEntries(COLECOES.map(c => [c, new Map()])), local = new Map(), arquivos = new Map();
  const por = (m, k, v) => v === undefined ? m.delete(k) : m.set(k, structuredClone(v));
  return {
    tudo: async c => structuredClone([...cols[c].values()]),
    gravar: async (c, rs) => rs.forEach(r => por(cols[c], r.id, r)),
    local: async k => structuredClone(local.get(k)),
    gravarLocal: async (k, v) => { por(local, k, v); },
    arquivo: async id => arquivos.get(id),
    idsArquivos: async () => [...arquivos.keys()],
    gravarArquivo: async (id, b) => { b === undefined ? arquivos.delete(id) : arquivos.set(id, b); },
  };
}

// Um aparelho (celular, computador) ligado à conta falsa. O relógio só anda quando o teste manda.
export async function aparelho(conta, tempo, disco = discoMemoria()) {
  if (conta && !await disco.local('google')) await disco.gravarLocal('google', { clientId: 'c', clientSecret: 's', refreshToken: conta.refreshToken });
  const dados = await criarDados(disco, { relogio: () => tempo.agora });
  const google = await criarGoogle(disco, { buscar: conta.buscar, esperar: async () => {} });
  const sinc = criarSincronia({ dados, disco, google, relogio: () => tempo.agora, fuso: 'America/Sao_Paulo' });
  return {
    dados, disco, google, sinc,
    async sincronizar() { await sinc.sincronizar(); assert.equal(sinc.estado.erro, null); },
  };
}
export const novoTempo = () => ({ agora: new Date('2026-12-28T09:00').getTime(), passa(min = 1) { this.agora += min * 6e4; } });
export const maria = (extra = {}) => ({
  id: 'maria', nome: 'Maria da Silva', situacao: 'ativo', preco: 180, modalidade: 'online',
  horarios: [{ id: 'hmaria', dia: 1, hora: '14:00', cada: 1, desde: '2026-12-28' }], ...extra,
});
export const daAgenda = conta => [...[...conta.agendas.values()].at(-1).eventos.values()];
export const confirmados = conta => daAgenda(conta).filter(e => e.status !== 'cancelled');

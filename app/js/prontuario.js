// Prontuário legível sem o app: um documento por paciente e por ano, em HTML, que o Google converte para Google Docs.
// Só funções puras, como em modelo.js.
import {
  MODALIDADES, SITUACOES, STATUS, TIPOS_DOCUMENTO, dataCheia, efetiva, formatarDocumento, hoje, hora, reais,
} from './modelo.js';

const seguro = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const paragrafo = t => `<p>${seguro(t).replace(/\r?\n/g, '<br>')}</p>`;
const lista = itens => `<ul>${itens.map(i => `<li>${i}</li>`).join('')}</ul>`;
const secao = (titulo, corpo) => corpo && `<h2>${titulo}</h2>${corpo}`;
const porData = (a, b) => a.data.localeCompare(b.data);

// O que aconteceu com o paciente, em ordem. Sessão futura só entra se já tiver anotação.
function registrosDe(p, { sessoes, documentos, notas }, agora) {
  const dele = r => r.pacienteId === p.id;
  return {
    sessoes: sessoes.filter(s => dele(s) && (s.inicio < agora || s.anotacoes)).map(s => ({ ...s, data: s.inicio })).sort(porData),
    documentos: documentos.filter(dele).map(d => ({ ...d, data: hoje(new Date(d.criadoEm ?? d.alteradoEm)) })).sort(porData),
    notas: notas.filter(n => dele(n) && n.status !== 'preparada').map(n => ({ ...n, data: n.competencia })).sort(porData),
  };
}

function cadastro(p) {
  const endereco = [p.logradouro, p.numero, p.complemento, p.bairro, p.cidade, p.uf, p.cep].filter(Boolean).join(', ');
  const campos = {
    Situação: SITUACOES[p.situacao], Nascimento: p.nascimento && dataCheia(p.nascimento), CPF: formatarDocumento(p.cpf),
    Telefone: p.telefone, 'E-mail': p.email, Endereço: endereco,
    'Responsável ou emergência': [p.contatoNome, p.contatoTelefone].filter(Boolean).join(', '),
    ...(p.quemPaga === 'outro' && { 'Nota em nome de': [p.pagadorNome, formatarDocumento(p.pagadorDocumento)].filter(Boolean).join(', ') }),
  };
  return lista(Object.entries(campos).filter(([, v]) => v).map(([k, v]) => `<b>${k}:</b> ${seguro(v)}`))
    + (p.observacoes ? `<h3>Observações</h3>${paragrafo(p.observacoes)}` : '');
}

function sessao(s, p, config, agora) {
  const { modalidade, duracao } = efetiva(s, p, config);
  const situacao = s.status === 'agendada' && s.inicio < agora ? 'Sem registro' : STATUS[s.status];
  // Só a sessão realizada tem modalidade e duração próprias; nas outras, elas mudariam junto com o cadastro.
  const detalhes = [situacao, ...(s.status === 'realizada' ? [MODALIDADES[modalidade], `${duracao} min`] : [])].join(' · ');
  return `<h3>${dataCheia(s.inicio)}, às ${hora(s.inicio)}</h3><p><i>${detalhes}</i></p>${s.anotacoes ? paragrafo(s.anotacoes) : ''}`;
}

const documento = d => {
  const nome = seguro(d.nome);
  return `${dataCheia(d.data)} · ${TIPOS_DOCUMENTO[d.tipo]}: ${d.driveId ? `<a href="https://drive.google.com/open?id=${seguro(d.driveId)}">${nome}</a>` : nome}`;
};
const nota = n => `${dataCheia(n.data)} · ${n.numero ? `nº ${seguro(n.numero)} · ` : ''}${reais(n.valor)}${n.status === 'cancelada' ? ' · Cancelada' : ''}`;

// Devolve [{ ano, nome, html, chave }], do ano mais antigo ao mais novo. O documento só precisa ser regravado quando `chave` muda.
// Mudança no cadastro só conta para o ano mais recente: os anteriores ficam com o cadastro da época.
export function prontuarios(p, colecoes, config, agora) {
  const registros = registrosDe(p, colecoes, agora);
  const anos = new Set([...Object.values(registros).flat().map(r => r.data.slice(0, 4)), ...Object.keys(p.prontuarios ?? {})]);
  if (!anos.size) anos.add(agora.slice(0, 4));
  return [...anos].sort().map((ano, i, todos) => {
    const doAno = c => registros[c].filter(r => r.data.startsWith(ano));
    const sessoes = doAno('sessoes'), documentos = doAno('documentos'), notas = doAno('notas');
    const corpo = secao('Sessões', sessoes.map(s => sessao(s, p, config, agora)).join('') || '<p>Nenhuma sessão neste ano.</p>')
      + secao('Documentos', documentos.length && lista(documentos.map(documento)) || '')
      + secao('Notas fiscais', notas.length && lista(notas.map(nota)) || '');
    const psicologa = [config.profissional, config.crp && `CRP ${config.crp}`].filter(Boolean).join(', ');
    const topo = `<h1>Prontuário ${ano}: ${seguro(p.nome)}</h1>${psicologa && paragrafo(psicologa)}${secao('Cadastro', cadastro(p))}`;
    return {
      ano,
      nome: `Prontuário ${ano} - ${p.nome}`,
      chave: i === todos.length - 1 ? topo + corpo : corpo,
      html: `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${topo}${corpo}<hr><p><i>Atualizado pelo Divã em ${dataCheia(agora)}. `
        + 'Não edite aqui: o app regrava este documento. Faça as mudanças no Divã.</i></p></body></html>',
    };
  });
}

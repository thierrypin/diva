// Regras do consultório. Só funções puras: nada de tela, rede ou armazenamento.
//
// Convenções de data (texto, no horário local do consultório, sem fuso):
//   dia    = 'AAAA-MM-DD'
//   inicio = 'AAAA-MM-DDTHH:MM'

export const COLECOES = ['pacientes', 'sessoes', 'series', 'documentos', 'notas', 'avisos', 'config', 'modelos'];

// 'falta' é a não cobrada: assim as faltas registradas antes de existir a cobrada continuam fora das notas.
export const STATUS = {
  agendada: 'Agendada', realizada: 'Realizada', cancelada: 'Cancelada', faltaCobrada: 'Falta cobrada', falta: 'Falta não cobrada',
};
export const ehFalta = s => s.status === 'falta' || s.status === 'faltaCobrada';
export const ehCobrada = s => s.status === 'realizada' || s.status === 'faltaCobrada';
export const SITUACOES = { ativo: 'Em atendimento', pausado: 'Pausado', encerrado: 'Encerrado' };
export const MODALIDADES = { presencial: 'Presencial', online: 'Online' };
export const TIPOS_DOCUMENTO = {
  anamnese: 'Anamnese', contrato: 'Contrato', declaracao: 'Declaração', atestado: 'Atestado', relatorio: 'Relatório', laudo: 'Laudo',
  encaminhamento: 'Encaminhamento', protocolo: 'Protocolo de entrega', nota: 'Nota fiscal', outro: 'Outro',
};
export const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export const CONFIG_PADRAO = {
  profissional: '', crp: '', municipio: '', endereco: '',
  duracao: 50, nomeNaAgenda: 'curto',
  codigoServico: '04.16.01', nbs: '1.2301.98.00', cst: '', classTrib: '', indicadorOperacao: '',
  msgLembrete: 'Olá, {nome}! Lembrete da nossa sessão: {data}, às {hora}.\n{link}',
  msgFerias: 'Olá, {nome}! Estarei de férias {periodo} e não haverá atendimento nesse período. '
    + 'Nossa próxima sessão: {proxima}. Qualquer dúvida, me escreva por aqui.',
  msgFeriado: 'Olá, {nome}! Não haverá atendimento {periodo} ({motivo}). Nossa próxima sessão: {proxima}.',
  descricaoNota: 'Serviços de psicologia: {sessoes} em {datas}. {profissional}, CRP {crp}.',
};

// ---------- identificadores ----------

// Alfabeto base32hex: o mesmo exigido pelo Google Agenda, para o id da sessão servir também de id do evento.
export function novoId(tamanho = 16) {
  const bytes = crypto.getRandomValues(new Uint8Array(tamanho));
  return Array.from(bytes, b => '0123456789abcdefghijklmnopqrstuv'[b & 31]).join('');
}

// Todo id de sessão termina em AAAAMMDD: decide em qual arquivo mensal ela é guardada, mesmo se remarcada.
export const idSessao = (dia, horarioId = novoId(12)) => horarioId + dia.replaceAll('-', '');

// ---------- datas ----------

const p2 = n => String(n).padStart(2, '0');
const utc = dia => Date.parse(`${dia}T00:00Z`);

export const agora = (d = new Date()) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const hoje = d => agora(d).slice(0, 10);
export const somaDias = (dia, n) => new Date(utc(dia) + n * 864e5).toISOString().slice(0, 10);
export const diasEntre = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const diaSemana = dia => new Date(utc(dia)).getUTCDay();
export const somaMinutos = (inicio, n) => new Date(Date.parse(`${inicio}Z`) + n * 6e4).toISOString().slice(0, 16);
export const minutosEntre = (a, b) => (Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 6e4;
export const somaMeses = (mes, n) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);

const formato = opcoes => {
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', ...opcoes });
  return data => f.format(utc(data.slice(0, 10)));
};
export const dataCurta = formato({ day: '2-digit', month: '2-digit' });
export const dataCheia = formato({ day: '2-digit', month: '2-digit', year: 'numeric' });
export const dataExtenso = formato({ day: 'numeric', month: 'long', year: 'numeric' });
export const dataLonga = formato({ weekday: 'long', day: 'numeric', month: 'long' });
const mesAno = formato({ month: 'long', year: 'numeric' });
export const mesLongo = mes => mesAno(`${mes}-01`);
export const hora = inicio => inicio.slice(11, 16);

export const juntar = itens => itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens.at(-1)}`;

// ---------- feriados ----------

export function feriados(ano) {
  // Domingo de Páscoa pelo algoritmo de Meeus/Jones/Butcher.
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7;
  const x = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const pascoa = `${ano}-${p2(Math.floor(x / 31))}-${p2(x % 31 + 1)}`;
  return [
    { dia: `${ano}-01-01`, nome: 'Ano Novo' },
    { dia: somaDias(pascoa, -48), nome: 'Carnaval', facultativo: true },
    { dia: somaDias(pascoa, -47), nome: 'Carnaval', facultativo: true },
    { dia: somaDias(pascoa, -2), nome: 'Sexta-feira Santa' },
    { dia: `${ano}-04-21`, nome: 'Tiradentes' },
    { dia: `${ano}-05-01`, nome: 'Dia do Trabalho' },
    { dia: somaDias(pascoa, 60), nome: 'Corpus Christi', facultativo: true },
    { dia: `${ano}-09-07`, nome: 'Independência' },
    { dia: `${ano}-10-12`, nome: 'Nossa Senhora Aparecida' },
    { dia: `${ano}-11-02`, nome: 'Finados' },
    { dia: `${ano}-11-15`, nome: 'Proclamação da República' },
    { dia: `${ano}-11-20`, nome: 'Consciência Negra' },
    { dia: `${ano}-12-25`, nome: 'Natal' },
  ].sort((x, y) => x.dia.localeCompare(y.dia));
}

export const feriadoEm = dia => feriados(+dia.slice(0, 4)).find(f => f.dia === dia);

// ---------- pacientes ----------

export const primeiroNome = p => p.tratamento || p.nome.trim().split(/\s+/)[0];

// Quando dia, hora ou frequência mudam, o horário novo vale de hoje em diante; as sessões passadas ficam como estavam.
export function ajustarHorarios(antes, depois, dia) {
  const reativado = antes && antes.situacao !== 'ativo' && depois.situacao === 'ativo';
  return depois.horarios.map(h => {
    const velho = antes?.horarios?.find(x => x.id === h.id);
    const mudou = velho && ['dia', 'hora', 'cada'].some(k => String(velho[k]) !== String(h[k])) && velho.desde === h.desde;
    return (mudou || (reativado && velho)) && h.desde < dia ? { ...h, desde: dia } : h;
  });
}

// ---------- sessões ----------

// Sessão só guarda o que difere do cadastro; o resto acompanha o paciente até ela ser realizada.
export const efetiva = (sessao, paciente, config = CONFIG_PADRAO) => ({
  ...sessao,
  duracao: sessao.duracao ?? paciente?.duracao ?? config.duracao,
  modalidade: sessao.modalidade ?? paciente?.modalidade ?? 'presencial',
  preco: sessao.preco ?? paciente?.preco ?? 0,
  link: paciente?.linkFixo || sessao.link || '',
});

const passoDe = h => 7 * (h.cada || 1);
const primeiroDia = h => somaDias(h.desde, (h.dia - diaSemana(h.desde) + 7) % 7);
// Primeiro dia da repetição que não é anterior a `minimo`.
const naGrade = (dia, passo, minimo) => dia < minimo ? somaDias(dia, Math.ceil(diasEntre(dia, minimo) / passo) * passo) : dia;

// Compara a agenda com os horários fixos e diz o que criar, mover e retirar.
// O id de cada sessão regular sai do horário + data, então dois aparelhos geram exatamente a mesma sessão.
export function planejarSessoes(pacientes, sessoes, agora, semanas = 8) {
  const dia0 = agora.slice(0, 10);
  const minimo = `${dia0.slice(0, 7)}-01`;
  const limite = somaDias(dia0, semanas * 7);
  const esperadas = new Map();
  for (const p of pacientes) {
    if (p.excluido || p.situacao !== 'ativo') continue;
    for (const h of p.horarios ?? []) {
      const passo = passoDe(h);
      const ultimo = h.ate && h.ate < limite ? h.ate : limite;
      for (let dia = naGrade(primeiroDia(h), passo, minimo); dia <= ultimo; dia = somaDias(dia, passo)) {
        const id = idSessao(dia, h.id);
        esperadas.set(id, { id, pacienteId: p.id, horarioId: h.id, inicio: `${dia}T${h.hora}`, status: 'agendada' });
      }
    }
  }
  const criar = [], retomar = [], mover = [], retirar = [];
  for (const [id, nova] of esperadas) {
    const s = sessoes.get(id);
    if (!s) criar.push(nova);
    else if (s.excluido && s.auto) retomar.push(nova);
    else if (!s.excluido && s.status === 'agendada' && !s.movida && s.inicio >= agora && s.inicio !== nova.inicio)
      mover.push({ id, inicio: nova.inicio });
  }
  for (const s of sessoes.values()) {
    const futura = s.horarioId && !s.excluido && s.status === 'agendada' && s.inicio >= agora;
    if (futura && !s.anotacoes && !esperadas.has(s.id) && s.inicio.slice(0, 10) <= limite) retirar.push(s.id);
  }
  return { criar, retomar, mover, retirar };
}

// Sessões que ocupam o mesmo horário. Recebe sessões já passadas por efetiva().
export function conflitos(sessoes, { id, inicio, duracao }) {
  const fim = somaMinutos(inicio, duracao);
  return sessoes.filter(s => s.id !== id && s.status !== 'cancelada'
    && s.inicio < fim && somaMinutos(s.inicio, s.duracao) > inicio);
}

// ---------- Google Agenda ----------

export function nomeNaAgenda(nome, modo) {
  const partes = nome.trim().split(/\s+/);
  if (modo === 'completo' || partes.length === 1) return nome.trim();
  if (modo === 'iniciais') return partes.filter(p => /^\p{Lu}/u.test(p)).map(p => `${p[0]}.`).join('') || `${nome[0]}.`;
  return `${partes[0]} ${partes.at(-1)[0]}.`;
}

// O que precisa aparecer no evento, ou null se a sessão não deve estar na agenda.
export function eventoDaSessao(sessao, paciente, config) {
  if (sessao.excluido || !paciente || sessao.status === 'cancelada') return null;
  const s = efetiva(sessao, paciente, config);
  const nome = nomeNaAgenda(paciente.nome, config.nomeNaAgenda), convidado = emailConvidado(paciente);
  return {
    // O convidado vê o mesmo título: neutro, e sem dizer que houve falta.
    titulo: convidado ? `Sessão - ${nome}` : nome + (ehFalta(s) ? ' (falta)' : ''),
    inicio: s.inicio,
    fim: somaMinutos(s.inicio, s.duracao),
    local: s.modalidade === 'online' ? paciente.linkFixo || '' : config.endereco || '',
    meet: s.modalidade === 'online' && !paciente.linkFixo,
    convidado,
  };
}

export const assinatura = evento => evento && JSON.stringify(Object.values(evento));
export const convidadoNa = assinatura => assinatura ? JSON.parse(assinatura)[5] : null;

// ---------- séries: horário fixo de paciente que recebe convites ----------
//
// Um evento recorrente na Google Agenda, para o paciente receber um convite só. As sessões continuam sendo registros
// separados no app; cada uma corresponde à ocorrência do seu dia original. Mudou dia, hora ou frequência: a série
// é encerrada e outra começa.
//   serie = { id, pacienteId, horarioId, inicio, cada, ate, fim, evento, link, recusada }
//   ate: último dia, definido no horário fixo. fim: momento em que a série foi encerrada pelo app.

export const emailConvidado = p => p?.convidar && p.email?.trim() || null;

// Primeira ocorrência que ainda não passou. Pula a sessão que já aconteceu adiantada ou em outra hora.
function proximaOcorrencia(inicio, passo, horarioId, sessoes, agora) {
  const h = hora(inicio);
  let dia = naGrade(inicio.slice(0, 10), passo, agora.slice(0, 10));
  const passou = () => {
    const s = sessoes.get(idSessao(dia, horarioId));
    return `${dia}T${h}` < agora || (s && !s.excluido && s.inicio < agora);
  };
  while (passou()) dia = somaDias(dia, passo);
  return `${dia}T${h}`;
}

export function planejarSeries(pacientes, series, sessoes, agora) {
  const desejadas = [];
  for (const p of pacientes) {
    if (p.excluido || p.situacao !== 'ativo' || !emailConvidado(p)) continue;
    for (const h of p.horarios ?? []) {
      const doHorario = series.filter(r => r.horarioId === h.id), passo = passoDe(h);
      const proxima = proximaOcorrencia(`${primeiroDia(h)}T${h.hora}`, passo, h.id, sessoes, agora);
      const atual = doHorario.filter(r => !r.fim && r.cada === passo / 7
        && proximaOcorrencia(r.inicio, passo, h.id, sessoes, agora) === proxima).sort((a, b) => a.id.localeCompare(b.id))[0];
      const inicio = atual?.inicio ?? proxima;
      if (h.ate && inicio.slice(0, 10) > h.ate) continue;
      // Id previsível: dois aparelhos criam a mesma série, não duas.
      desejadas.push({ id: atual?.id ?? `serie${h.id}n${doHorario.length}`, pacienteId: p.id, horarioId: h.id, inicio, cada: passo / 7, ate: h.ate || null });
    }
  }
  return { desejadas, encerrar: series.filter(r => !r.fim && !desejadas.some(d => d.id === r.id)) };
}

// Início original, na série, da sessão com este id; null se a série não passa por esse dia.
export function ocorrenciaNaSerie(serie, sessaoId) {
  if (sessaoId.slice(0, -8) !== serie.horarioId) return null;
  const dia = sessaoId.slice(-8).replace(/(....)(..)(..)/, '$1-$2-$3'), original = `${dia}T${hora(serie.inicio)}`;
  const dentro = original >= serie.inicio && (!serie.fim || original < serie.fim) && (!serie.ate || dia <= serie.ate)
    && diasEntre(serie.inicio.slice(0, 10), dia) % passoDe(serie) === 0;
  return dentro ? original : null;
}
export const serieDaSessao = (series, sessaoId) => series.filter(r => ocorrenciaNaSerie(r, sessaoId))
  .sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id.localeCompare(b.id))[0];

// Último dia da série que começa até o momento `limite`, ou null.
export function ultimoDia(serie, limite) {
  const passo = passoDe(serie), dias = diasEntre(serie.inicio.slice(0, 10), limite.slice(0, 10));
  let dia = somaDias(serie.inicio.slice(0, 10), Math.floor(dias / passo) * passo);
  if (`${dia}T${hora(serie.inicio)}` > limite) dia = somaDias(dia, -passo);
  return `${dia}T${hora(serie.inicio)}` >= serie.inicio ? dia : null;
}

// ---------- mensagens ----------

export function preencher(modelo, dados) {
  return modelo.replace(/\{(\w+)\}/g, (tudo, k) => dados[k] ?? tudo).replace(/[ \t]+\n/g, '\n').trim();
}

export const descreveSessao = s => `${dataLonga(s.inicio)}, às ${hora(s.inicio)}`;

export const textoPeriodo = (de, ate) =>
  !ate || de === ate ? `no dia ${dataCurta(de)}` : `de ${dataCurta(de)} a ${dataCurta(ate)}`;

export function telefoneInternacional(texto) {
  const n = String(texto ?? '').replace(/\D/g, '');
  if (String(texto ?? '').trim().startsWith('+')) return n.length >= 8 ? n : null;
  if (n.length === 10 || n.length === 11) return `55${n}`;
  return /^55\d{10,11}$/.test(n) ? n : null;
}

export function linkWhatsApp(telefone, texto) {
  const n = telefoneInternacional(telefone);
  return n && `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

// ---------- valores e documentos ----------

export const reais = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const numero = n => n == null || n === '' ? ''
  : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const somar = valores => Math.round(valores.reduce((t, v) => t + (v || 0), 0) * 100) / 100;

export function lerValor(texto) {
  let t = String(texto ?? '').replace(/[^\d,.]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replaceAll('.', '').replace(',', '.');
  else if (/\.\d{3}$/.test(t)) t = t.replaceAll('.', '');
  return Number.isFinite(+t) ? Math.round(+t * 100) / 100 : null;
}

export const soDocumento = s => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

export function documentoValido(s) {
  const d = soDocumento(s);
  if (/^(.)\1*$/.test(d)) return false;
  if (/^\d{11}$/.test(d)) {
    return [9, 10].every(n => {
      let soma = 0;
      for (let i = 0; i < n; i++) soma += d[i] * (n + 1 - i);
      return (soma * 10 % 11) % 10 === +d[n];
    });
  }
  // Desde julho/2026 o CNPJ aceita letras nas 12 primeiras posições (valor = código ASCII − 48).
  if (/^[0-9A-Z]{12}\d{2}$/.test(d)) {
    return [12, 13].every(n => {
      let soma = 0;
      for (let i = n - 1, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += (d.charCodeAt(i) - 48) * peso;
      return (soma % 11 < 2 ? 0 : 11 - soma % 11) === +d[n];
    });
  }
  return false;
}

export function formatarDocumento(s) {
  const d = soDocumento(s);
  if (d.length === 11) return d.replace(/(...)(...)(...)(..)/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(..)(...)(...)(....)(..)/, '$1.$2.$3/$4-$5');
  return s ?? '';
}

// ---------- modelos de documentos ----------
//
// Um registro em `modelos` é um tipo criado por ela ({ id, nome, arquivo }) ou o modelo dela para um tipo que já vem no app
// (id = chave de TIPOS_DOCUMENTO). `arquivo` = { nome, conteudo }. Sem ele, vale o original de app/modelos/, se houver.

export const temOriginal = tipo => Object.hasOwn(TIPOS_DOCUMENTO, tipo) && !['nota', 'outro'].includes(tipo);

// Tipos para escolher em um documento novo. Nota fiscal fica de fora: é anexada na tela da nota.
export function tiposDeDocumento(modelos) {
  const { nota, outro, ...fixos } = TIPOS_DOCUMENTO;
  const criados = modelos.filter(m => !m.excluido && m.nome && !Object.hasOwn(TIPOS_DOCUMENTO, m.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return { ...fixos, ...Object.fromEntries(criados.map(m => [m.id, m.nome])), outro };
}

// `modelos` com os excluídos junto: documento antigo continua com o nome do tipo.
export const nomeDoTipo = (tipo, modelos = []) => TIPOS_DOCUMENTO[tipo] ?? modelos.find(m => m.id === tipo)?.nome ?? 'Documento';

export const CAMPOS_MODELO = {
  paciente: 'nome completo', cpf: 'CPF do paciente', nascimento: 'data de nascimento', idade: 'idade em anos', telefone: 'telefone do paciente',
  email: 'e-mail do paciente', endereco: 'endereço do paciente', responsavel: 'responsável ou emergência', telefone_responsavel: 'telefone do contato',
  modalidade: 'presencial ou online', valor: 'valor da sessão', duracao: 'duração da sessão, em minutos',
  profissional: 'seu nome profissional', crp: 'seu CRP', endereco_consultorio: 'endereço de atendimento', municipio: 'município da prestação', data: 'data de hoje, por extenso',
};

export const enderecoDe = p => [p.logradouro, p.numero, p.complemento, p.bairro, p.cidade, p.uf, p.cep].filter(Boolean).join(', ');

export function camposDoModelo(p, config, dia) {
  const idade = p.nascimento && +dia.slice(0, 4) - +p.nascimento.slice(0, 4) - (dia.slice(5) < p.nascimento.slice(5) ? 1 : 0);
  const valores = {
    paciente: p.nome, cpf: formatarDocumento(p.cpf), nascimento: p.nascimento && dataCheia(p.nascimento), idade, telefone: p.telefone,
    email: p.email, endereco: enderecoDe(p), responsavel: p.contatoNome, telefone_responsavel: p.contatoTelefone,
    modalidade: MODALIDADES[p.modalidade]?.toLowerCase(), valor: p.preco ? reais(p.preco) : '', duracao: p.duracao || config.duracao,
    profissional: config.profissional, crp: config.crp, endereco_consultorio: config.endereco, municipio: config.municipio, data: dataExtenso(dia),
  };
  return Object.fromEntries(Object.keys(CAMPOS_MODELO).map(k => [k, String(valores[k] ?? '').trim() || '__________']));
}

// ---------- nota fiscal ----------

export function tomador(p) {
  const outro = p.quemPaga === 'outro';
  return {
    nome: (outro ? p.pagadorNome : p.nome) || '',
    documento: soDocumento(outro ? p.pagadorDocumento : p.cpf),
    email: (outro ? p.pagadorEmail : p.email) || '',
    telefone: (outro ? p.pagadorTelefone : p.telefone) || '',
  };
}

export function faltaParaNota(p) {
  const t = tomador(p), falta = [];
  if (!t.nome) falta.push('nome');
  if (!t.documento) falta.push('CPF/CNPJ');
  else if (!documentoValido(t.documento)) falta.push('CPF/CNPJ válido');
  if (!p.cep) falta.push('CEP');
  if (!p.numero) falta.push('número do endereço');
  return falta;
}

export function descricaoNota(sessoes, config) {
  const dias = sessoes.map(s => s.inicio.slice(0, 10)).sort();
  const ano = dias.at(-1)?.slice(0, 4);
  return preencher(config.descricaoNota, {
    sessoes: `${dias.length} ${dias.length === 1 ? 'sessão' : 'sessões'}`,
    datas: `${juntar(dias.map(dataCurta))}/${ano}`,
    profissional: config.profissional,
    crp: config.crp,
  });
}

// Sessões realizadas e faltas cobradas do mês que ainda não estão em nenhuma nota. Atendimento gratuito não gera nota.
export function sessoesSemNota(sessoes, notas, mes) {
  const usadas = new Set(notas.filter(n => n.status !== 'cancelada').flatMap(n => n.sessoes));
  return sessoes.filter(s => ehCobrada(s) && s.preco !== 0 && s.inicio.startsWith(mes) && !usadas.has(s.id))
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
}

// Uma nota por mês ou uma por sessão, conforme a cobrança combinada com o paciente.
export function montarNotas(paciente, sessoes, config) {
  const grupos = paciente.cobranca === 'sessao' ? sessoes.map(s => [s]) : [sessoes];
  return grupos.filter(g => g.length).map(g => ({
    id: novoId(),
    pacienteId: paciente.id,
    mes: g[0].inicio.slice(0, 7),
    sessoes: g.map(s => s.id),
    valor: somar(g.map(s => s.preco)),
    descricao: descricaoNota(g, config),
    competencia: g.at(-1).inicio.slice(0, 10),
    status: 'preparada',
  }));
}

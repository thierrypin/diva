// Peças de tela usadas em todo o app.
import { html, useEffect, useState } from './vendor/preact.js';
import { ICONES } from './icones.js';
import { google } from './app.js';

export { html, useEffect, useState };
export { useRef } from './vendor/preact.js';

export const Icone = ({ n, t = 20 }) => html`
  <svg class="icone" width=${t} height=${t} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONES[n] }} />`;

// ---------- navegação ----------

export const guarda = { sujo: false }; // sujo: formulário com alteração não salva

// Volta para a tela anterior; se não houver (app aberto por um atalho), vai para a indicada.
export function sair(padrao) {
  if (window.navigation?.canGoBack) history.back(); else location.replace(`#/${padrao}`);
}

export const Cabecalho = ({ titulo, voltarPara, children }) => html`
  <header class="cabecalho">
    ${voltarPara && html`<a class="so-icone" href="#/${voltarPara}" onClick=${e => { e.preventDefault(); sair(voltarPara); }} aria-label="Voltar"><${Icone} n="anterior" t="24" /></a>`}
    <h1>${titulo}</h1>
    <div class="acoes">${children}</div>
  </header>`;

export const Abas = ({ abas, atual, base }) => html`
  <nav class="abas">${abas.map(([k, rotulo]) => html`
    <a key=${k} href="#/${base}/${k}" aria-current=${k === atual ? 'page' : undefined}
      onClick=${e => { e.preventDefault(); location.replace(e.currentTarget.href); }}>${rotulo}</a>`)}</nav>`; // replace: "voltar" sai do paciente, não passa aba por aba

// ---------- formulários ----------

export const Campo = ({ rotulo, dica, erro, classe = '', children }) => html`
  <label class="campo ${classe}">
    <span class="rotulo">${rotulo}</span>
    ${children}
    ${erro ? html`<span class="dica erro">${erro}</span>` : dica && html`<span class="dica">${dica}</span>`}
  </label>`;

export const Opcoes = ({ de }) => Object.entries(de).map(([k, rotulo]) => html`<option key=${k} value=${k}>${rotulo}</option>`);

export const Segmentos = ({ opcoes, valor, aoEscolher, rotulo }) => html`
  <div class="segmentos" role="group" aria-label=${rotulo}>${Object.entries(opcoes).map(([k, texto]) => html`
    <button type="button" key=${k} aria-pressed=${k === valor} class=${k} onClick=${() => aoEscolher(k)}>${texto}</button>`)}
  </div>`;

export function useForm(inicial) {
  const [v, setV] = useState(inicial);
  const [mudancas, setMudancas] = useState({}); // só o que ela alterou: gravar o resto desfaria o que chegou de outro aparelho
  const sujo = Object.keys(mudancas).length > 0;
  useEffect(() => { guarda.sujo = sujo; return () => { guarda.sujo = false; }; }, [sujo]);
  const mudar = m => { setV(a => ({ ...a, ...m })); setMudancas(a => ({ ...a, ...m })); };
  return {
    v, sujo, mudar, mudancas,
    liga: k => ({ name: k, value: v[k] ?? '', onInput: e => mudar({ [k]: e.target.value }) }),
    salvo() { guarda.sujo = false; setMudancas({}); },
  };
}

// ---------- recados rápidos ----------

let mostrar = () => {};
export const recado = (texto, { acao, aoClicar } = {}) => mostrar({ texto, acao, aoClicar });

export function Recado() {
  const [r, setR] = useState(null);
  mostrar = setR;
  useEffect(() => {
    if (!r || r.acao) return;
    const t = setTimeout(() => setR(null), 4000);
    return () => clearTimeout(t);
  }, [r]);
  return html`<div class="recado" role="status">${r && html`<div>
    <span>${r.texto}</span>
    ${r.acao && html`<button onClick=${() => { setR(null); r.aoClicar(); }}>${r.acao}</button>`}
    ${r.acao && html`<button class="so-icone" onClick=${() => setR(null)} aria-label="Fechar"><${Icone} n="fechar" t="18" /></button>`}
  </div>`}</div>`;
}

export async function copiar(texto, oQue = 'Copiado') {
  try {
    await navigator.clipboard.writeText(texto);
    recado(oQue);
  } catch {
    recado('Não foi possível copiar. Selecione o texto e copie à mão.');
  }
}

// ---------- diversos ----------

export function baixarArquivo(blob, nome) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
}

export const Vazio = ({ children }) => html`<p class="vazio">${children}</p>`;
export const Alerta = ({ children }) => html`<div class="alerta"><${Icone} n="alerta" /><div>${children}</div></div>`;
export const linkDrive = id => `https://drive.google.com/open?id=${id}&authuser=${encodeURIComponent(google.credenciais().email ?? '')}`;
export const Externo = ({ children, ...p }) => html`<a target="_blank" rel="noopener noreferrer" ...${p}>${children}</a>`;

// Guarda o app inteiro no aparelho: abre na hora e funciona sem internet.
// A publicação troca __VERSAO__ pelo código do commit; versão nova baixa tudo de novo, de uma vez.
const CACHE = 'diva-__VERSAO__';
const ARQUIVOS = [
  './', 'estilo.css', 'manifest.webmanifest',
  'icones/icone.svg', 'icones/icone-192.png', 'icones/icone-512.png', 'icones/icone-recorte.png',
  'js/principal.js', 'js/app.js', 'js/dados.js', 'js/docx.js', 'js/google.js', 'js/icones.js', 'js/mescla.js', 'js/modelo.js', 'js/prontuario.js', 'js/sincronia.js', 'js/ui.js',
  'js/telas/agenda.js', 'js/telas/ajustes.js', 'js/telas/avisos.js', 'js/telas/modelos.js', 'js/telas/notas.js', 'js/telas/pacientes.js',
  'js/vendor/preact.js',
  'modelos/anamnese.docx', 'modelos/atestado.docx', 'modelos/contrato.docx', 'modelos/declaracao.docx',
  'modelos/encaminhamento.docx', 'modelos/laudo.docx', 'modelos/protocolo.docx', 'modelos/relatorio.docx',
];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: 'reload' }))))));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const nome of await caches.keys()) if (nome.startsWith('diva-') && nome !== CACHE) await caches.delete(nome);
  await self.clients.claim();
})()));

self.addEventListener('message', e => { if (e.data === 'atualizar') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r ?? fetch(e.request)));
});

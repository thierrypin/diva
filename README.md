# Divã

Aplicativo para o consultório de uma psicóloga: pacientes, sessões, documentos, avisos por WhatsApp e notas fiscais. Funciona no Android, no Windows e no Linux, com ou sem internet. Os dados ficam no aparelho e no Google Drive dela; não há servidor nem mensalidade.

## Experimentar

Precisa de Python 3 e de um navegador:

```bash
npm start        # ou: python3 -m http.server 8000 --bind localhost --directory app
```

Abra <http://localhost:8000>. Sem conta Google conectada, tudo fica só naquele navegador.

## Colocar em uso

### 1. Publicar

O app é a pasta `app/`, só com arquivos estáticos. O código não contém dados de pacientes nem senhas, então o repositório pode ser público.

1. Crie um repositório público no GitHub e envie este projeto para a branch `main`.
2. Em *Settings › Pages*, escolha *Source: GitHub Actions*.
3. Se a primeira execução falhou por ter vindo antes do passo 2, abra-a na aba *Actions* e use *Re-run jobs*, no canto superior direito.

O endereço será `https://USUARIO.github.io/REPOSITORIO/`.

> **Atenção:** todos os sites publicados em `USUARIO.github.io` compartilham o armazenamento do navegador. Se você já publica outros projetos ali, crie uma organização gratuita no GitHub só para o Divã.

Outra hospedagem HTTPS também serve. Nesse caso, a cada publicação troque `__VERSAO__` em `app/sw.js` por um texto novo; sem isso, os aparelhos continuam na versão antiga.

### 2. Criar o acesso ao Google

Faça uma vez só, **com a conta Google dela aberta no navegador**. No modo pessoal, só a conta que cria o acesso consegue usá-lo.

O objetivo deste passo é obter dois códigos, que identificam o app perante o Google e serão colados no Divã no passo 3:

- **Client ID** (*ID do cliente*): termina em `.apps.googleusercontent.com`.
- **Client secret** (*Chave secreta do cliente*): funciona como uma senha. Não o publique nem o envie a outras pessoas.

O console do Google pode aparecer em português ou em inglês.

1. Abra <https://console.cloud.google.com/auth/overview/personal>.
2. Em *Application type*, escolha *Web application*.
3. Em *Authorized redirect URIs*, coloque o endereço publicado, com a barra no final. O app mostra o endereço exato em *Ajustes*. Para testar também no seu computador, acrescente `http://localhost:8000/`.
4. Aceite os termos e clique em *Continue*. O Google mostra os dois códigos: copie ambos e guarde-os em lugar seguro. O *Client secret* só aparece inteiro essa vez.
5. Abra cada um destes links e clique no botão de ativar: [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) e [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com). Antes de clicar, confira no seletor do topo da página se o projeto é o mesmo dos passos anteriores.

**O que o passo 5 faz:** só permite que esse projeto use os serviços Drive e Agenda. Não há nada para selecionar, e nenhum dado é liberado. O acesso aos dados é autorizado no passo 3, na tela de login do Google, e vale só para os arquivos e a agenda do próprio app.

**Se você perdeu os códigos:** abra <https://console.cloud.google.com/auth/clients> e clique no item do app. O *Client ID* está nessa página. O *Client secret* aparece censurado (`****`) e não dá para recuperá-lo: adicione uma chave secreta nova ali mesmo e copie-a na hora.

Todos os aparelhos dela usam esses mesmos dois códigos. Não crie outro projeto depois: o Google só mostra ao app os arquivos criados pelo projeto original.

**Para testar antes com outra conta:** faça este passo nela, com pacientes inventados. O endereço publicado serve para as duas contas, mas o acesso não: na conta dela, repita o passo do zero. Se as duas forem usadas no mesmo navegador, o app pede confirmação e apaga a cópia local da primeira, para não misturar os dados. Para limpar a conta de teste, apague a pasta `Divã` no Drive, a agenda `Divã · Sessões` e o projeto no Google Cloud.

### 3. Conectar

1. No endereço publicado, abra *Ajustes*, cole o *Client ID* e o *Client secret* obtidos no passo 2 nos campos de mesmo nome e toque em *Conectar com o Google*.
2. Na tela do Google, marque as **duas** permissões (Drive e Agenda).
3. Para conferir, abra o [Google Agenda](https://calendar.google.com) com a mesma conta: a agenda `Divã · Sessões` deve aparecer na lista. Se não aparecer, confira se as duas APIs do passo 2 foram ativadas no projeto certo.
4. De volta ao app, preencha *Consultório* e *Nota fiscal*.

### 4. Instalar

- **Android:** no Chrome, menu ⋮ › *Adicionar à tela inicial* › *Instalar*.
- **Windows e Linux:** no Chrome ou no Edge, ícone de instalar no canto direito da barra de endereço.

### 5. Outros aparelhos

No aparelho já conectado, *Ajustes › Conectar outro aparelho* copia um link. Abra esse link no outro aparelho e toque em *Conectar com o Google*. O link contém o Client secret; sozinho ele não abre os dados, porque ainda exige entrar na conta dela, mas apague a mensagem depois de usar.

## Onde ficam os dados

| Lugar | O que guarda |
| --- | --- |
| Drive, `Divã/Pacientes/<nome>/` | Documentos de cada paciente, que também abrem direto no Drive |
| Drive, `Divã/Pacientes/<nome>/Prontuário <ano>` | Cadastro, sessões, anotações, lista de documentos e notas daquele ano, em Google Docs |
| Drive, `Divã/Dados do aplicativo/` | Cadastros, sessões, anotações, avisos, notas e modelos de documentos. Não edite à mão |
| Drive, `Divã/Cópias de segurança/` | Uma cópia completa dos dados por semana. As antigas podem ser apagadas |
| Google Agenda, `Divã · Sessões` | Sessões. Arrastar ou apagar um evento ali muda a sessão no app |
| Agenda do paciente | Só se os convites estiverem ligados no cadastro dele: data, hora e local ou link |
| Cada aparelho | Cópia completa de tudo, menos dos documentos já enviados |

**Ler os dados sem o app:** abra no Drive a pasta do paciente e o `Prontuário` do ano desejado. O app o atualiza uma vez por dia, na primeira sincronização, então o que foi escrito depois aparece no próximo dia de uso. Não edite esse documento, porque o app o regrava. Ele contém as anotações clínicas: não compartilhe a pasta do paciente. Quando o ano vira, o documento anterior guarda o cadastro da época e só muda se um registro daquele ano for alterado.

**Guardar por 5 anos ou mais:** uma vez por mês, baixe a pasta `Divã` inteira do Drive e guarde-a em um disco externo criptografado. Assim os dados não dependem só da conta Google.

**Recuperar algo excluído:** baixe do Drive a cópia de segurança mais recente e escolha esse arquivo em *Ajustes › Recuperar de uma cópia*. Volta só o que foi excluído depois da cópia; o que continua no app não muda. Documentos excluídos ficam 30 dias na lixeira do Drive e são restaurados por lá.

**Alteração em dois aparelhos ao mesmo tempo:** o app junta campo por campo. Anotação clínica nunca é descartada: as duas versões ficam no texto.

## Modelos de documentos

Em *Ajustes › Modelos de documentos*. Já vêm prontos: anamnese, contrato, declaração, atestado, relatório, laudo, encaminhamento e protocolo de entrega. Todos podem ser trocados.

- **Usar:** na aba *Documentos* do paciente, escolha o tipo. *Escrever no Google Docs* abre o modelo já com os dados do cadastro. *Baixar modelo* traz o mesmo arquivo em `.docx`, para editar no computador e devolver com *Enviar arquivo*.
- **Trocar:** baixe o modelo, edite, salve como `.docx` (até 2 MB) e envie de volta na tela de modelos. A seta de desfazer volta ao original.
- **Criar um tipo:** dê um nome e, se quiser, envie um modelo. Sem modelo, o Google Docs abre em branco.
- **Campos:** textos como `{paciente}` e `{data}` são preenchidos pelo app. A lista está na tela de modelos. O que falta no cadastro vira um espaço em branco sublinhado.
- **Textos entre colchetes** nos modelos originais são orientações: substitua ou apague antes de entregar o documento.

Declaração, atestado, relatório e laudo seguem a estrutura da Resolução CFP nº 6/2019. Confira se ela continua em vigor, e peça a um advogado para revisar o contrato.

## Convites para o paciente

No cadastro do paciente, *Atendimento › Enviar convites para a agenda do paciente*. Vem desligado; combine antes com ele, porque outras pessoas podem ver a agenda dele.

- O horário fixo vira um evento recorrente, com um convite só. Sessão avulsa é um convite à parte.
- O título é neutro ("Sessão - Maria S.") e segue *Ajustes › Nome do paciente na agenda*. Anotações, valor e falta não aparecem.
- Remarcar ou cancelar uma sessão avisa o paciente por e-mail. Trocar dia, hora ou frequência do horário fixo encerra a série e envia outro convite.
- Se ele recusar, a sessão continua marcada e o app mostra "Paciente recusou".
- O convite sai da conta Google dela, e o paciente pode ver esse e-mail.
- Na Google Agenda, "este evento", "este e os seguintes" e "todos os eventos" também valem no app. Os dois últimos mudam o horário fixo.

## Segurança

São dados de saúde, sigilosos. O mínimo recomendado:

- Verificação em duas etapas na conta Google dela.
- Senha ou biometria para desbloquear o celular e o computador, e disco criptografado no computador. A cópia local não tem senha própria.
- Aparelho perdido: apague-o à distância, no Android em <https://android.com/find>. Depois, em <https://myaccount.google.com/connections>, remova o acesso do app e reconecte os outros aparelhos.

Ao remover o acesso, o Google pode deixar de mostrar ao app os arquivos antigos. Nesse caso, ele cria outra pasta `Divã` e outra agenda e reenvia tudo a partir de um aparelho que ainda tenha os dados. Não apague a pasta antiga: os documentos continuam nela. Se nenhum aparelho tiver os dados, baixe os arquivos de `Dados do aplicativo` e escolha todos em *Ajustes › Recuperar de uma cópia*.

O app só enxerga os arquivos e a agenda que ele mesmo criou. O resto do Drive e da Agenda dela continua invisível para ele.

## Limites conhecidos

- **O que entra na nota:** sessões *Realizada* e *Falta cobrada*. *Falta não cobrada* fica de fora, mas pode ser incluída à mão na nota preparada.
- **Nota fiscal:** o app prepara a nota e mostra os campos na ordem do [Emissor Nacional](https://www.nfse.gov.br/EmissorNacional), para copiar com um toque; a emissão é feita lá. Emitir sozinho exigiria certificado digital e-CNPJ e um servidor, ou um serviço pago. Se o município dela usa outro emissor, os campos são quase os mesmos.
- **Códigos fiscais:** os valores que já vêm em *Ajustes* (serviço 04.16.01 e NBS 1.2301.98.00) precisam ser confirmados com a contabilidade, assim como CST, cClassTrib e indicador da operação, pedidos a partir de 2027.
- **WhatsApp:** o app abre cada conversa com a mensagem pronta e ela toca em enviar. Disparo automático só com a API oficial, que é paga e exige servidor; robôs não oficiais podem levar ao bloqueio do número.
- **Feriados:** só os nacionais. Estaduais e municipais são digitados no aviso.

## Desenvolvimento

Sem etapa de compilação e sem dependências para instalar. `npm test` precisa do Node 22 ou mais novo.

| Arquivo | Papel |
| --- | --- |
| `app/js/modelo.js` | Regras do consultório: datas, horários fixos, notas, mensagens |
| `app/js/dados.js` | Dados em memória e no navegador (IndexedDB) |
| `app/js/mescla.js` | Junção das versões de dois aparelhos |
| `app/js/sincronia.js`, `google.js` | Google Drive, Google Agenda e login |
| `app/js/prontuario.js` | Texto do prontuário anual de cada paciente |
| `app/js/docx.js`, `app/modelos/` | Preenchimento dos modelos `.docx` e os modelos originais |
| `app/js/telas/` | Telas, com Preact e htm (cópia em `app/js/vendor/`) |
| `app/sw.js` | Funcionamento sem internet. Arquivo novo em `app/` precisa entrar na lista dele; um teste confere |
| `test/google-falso.js`, `aparelho.js` | Imitação do Google e aparelhos em memória usados nos testes |

Em `localhost` o modo sem internet fica desligado, para as alterações aparecerem ao recarregar.

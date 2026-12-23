# Widget Pipeelo — Canal do Site

Widget de chat embutível estilo Intercom Messenger: bolha flutuante + painel de conversa em iframe, pelo qual o visitante anônimo de um site conversa com a empresa (IA e atendentes) via pipeline real da Pipeelo. Contrato do projeto em [`widget.md`](./widget.md); contrato da API em `Projects/api/docs/website-channel.md`.

## Snippet (o que o cliente cola no site)

```html
<script>
  (function (w, d) {
    w.Pipeelo = w.Pipeelo || function () { (w.Pipeelo.q = w.Pipeelo.q || []).push(arguments) };
    var s = d.createElement('script'); s.async = true;
    s.src = 'https://widget.pipeelo.com/v1/loader.js?id={identifier}';
    d.head.appendChild(s);
  })(window, document);
</script>
```

`{identifier}` = uuid do registro `website_channels` (CRUD autenticado do dashboard). Comandos funcionam antes do script carregar (fila drenada pelo loader):

```js
Pipeelo('open');   // abre o painel
Pipeelo('close');  // fecha
Pipeelo('toggle'); // alterna
```

## Permissões no site (microfone, câmera e localização)

O painel roda em iframe de **outra origem**, então microfone, câmera e localização só chegam nele se o site que embute delegar a permissão. O loader já faz a parte dele (`allow="…; microphone; camera; geolocation"` no iframe), mas o cabeçalho `Permissions-Policy` do site tem a palavra final — e quando ele veta, a permissão concedida no navegador não adianta: `getUserMedia` devolve `NotAllowedError`, o painel mostra "Este site não liberou o microfone para o chat." e escreve o motivo no console.

| `Permissions-Policy` do site | Grava áudio? |
|---|---|
| ausente (padrão) | sim — o allowlist padrão `self` permite delegar via `allow` |
| `microphone=*` | sim |
| `microphone=(self "https://widget.pipeelo.com")` | sim |
| `microphone=(self)` | **não** — `self` declarado não delega para outra origem |
| `microphone=()` | **não** |

Quem já publica `Permissions-Policy` (plugin de segurança de WordPress, Transform Rule da Cloudflare, `next.config.js`, middleware de headers) precisa incluir a origem do widget na lista. Sem cabeçalho nenhum, funciona.

**Câmera e localização seguem a mesma tabela**, trocando `microphone` por `camera` ou `geolocation` (a câmera do desktop é a webcam via `getUserMedia`; no celular o painel usa a câmera nativa pelo `<input capture>`, que não depende de `Permissions-Policy`). Uma diferença importa: pela spec da Geolocation API o bloqueio por cabeçalho chega no callback de erro como `PERMISSION_DENIED` — o mesmo código da recusa do visitante. O painel só separa os dois onde `document.featurePolicy` existe (Chromium); no Safari e no Firefox todo bloqueio vira "Permita o acesso à localização para enviar." e o `console.warn` sai com o estado `unknown`.

Outros motivos para o mic falhar, todos fora do alcance do widget:

- **Site em HTTP**: sem contexto seguro o navegador não expõe `mediaDevices` — o botão de mic nem aparece (o composer fica com o botão de enviar clássico).
- **Site dentro de outro iframe** (page builder, preview, portal): a delegação precisa existir em **todos** os níveis; o iframe de fora também precisa de `allow="microphone; camera; geolocation"`.
- **Visitante negou o pedido**: o navegador guarda o "não" para a origem do widget dentro daquele site — mensagem "Permita o acesso ao microfone para gravar.". No Chrome o bloqueio aparece no cadeado do site, atribuído à origem do widget, não ao site.
- **Navegador embutido de app** (Instagram, Facebook) e WebView sem tratamento de permissão: veja o embed em app abaixo.

Sempre que o mic falha, o painel escreve **um** `console.warn` com o diagnóstico pronto — a `DOMException` crua, se o contexto é seguro, se está em iframe e o estado da `Permissions-Policy` (`allowed`/`blocked`/`unknown` — o Safari não expõe a API). O Chrome ainda loga por conta própria `Permissions policy violation: microphone is not allowed in this document.` quando o bloqueio é de política.

Para diagnosticar um site real sem DevTools do lado do cliente, [`scripts/mic-check.js`](./scripts/mic-check.js) é um snippet autocontido: **abra o chat primeiro** (o iframe precisa existir) e cole no console da página — ou salve como favorito com `javascript:` na frente e toque nele no celular, que o resultado sai num `alert`. Ele lê o cabeçalho da própria página, o `allow` do iframe, a permissão do navegador, roda um `getUserMedia` de teste e fecha com o veredito: cabeçalho do site, loader velho em cache, iframe externo, HTTPS ausente ou "nada bloqueia pelo site".

## Embed em app (tela cheia)

Canal com `display_mode: 'fullscreen'` na config: o chat **é** a página — o loader abre o painel no boot ocupando a viewport inteira, sem bolha, sem teaser e sem fechar (`Pipeelo('close')` vira no-op). Feito para WebView de app nativo (chat in-app). O painel aplica a **densidade mobile** (texto 16px, alvos de toque de 44–48px, safe areas de notch/home indicator) — a mesma usada em qualquer dispositivo de toque.

Página wrapper mínima que o app carrega na WebView:

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
    <title>Chat</title>
  </head>
  <body>
    <script>
      (function (w, d) {
        w.Pipeelo = w.Pipeelo || function () { (w.Pipeelo.q = w.Pipeelo.q || []).push(arguments) };
        var s = d.createElement('script'); s.async = true;
        s.src = 'https://widget.pipeelo.com/v1/loader.js?id={identifier}';
        d.head.appendChild(s);
      })(window, document);
    </script>
  </body>
</html>
```

- **A `<meta viewport>` acima é obrigatória**: sem ela o iOS usa o viewport legado de 980px e tudo renderiza ~2.6× menor. O loader injeta essa meta como rede de segurança quando não existe nenhuma (nunca sobrescreve a do autor). `viewport-fit=cover` habilita as safe areas (`env(safe-area-inset-*)`); `interactive-widget=resizes-content` faz o teclado do Android redimensionar o layout (Chromium ≥ 108; o iOS ignora — lá o loader compensa via `visualViewport`).
- **Teclado**: com o campo focado, um toque curto na lista de mensagens ou no cabeçalho fecha o teclado — e esse toque **não vale como clique** (igual ao WhatsApp: o primeiro toque só dispensa o teclado, não seleciona botão de opção nem abre link). Arrastar para rolar, toque longo (seleção de texto) e qualquer toque dentro do composer mantêm o foco; com mouse nada muda. Vale onde o chat ocupa a tela inteira — `display_mode: fullscreen` e painel em aba própria (link/push) —, nunca no widget flutuante. O iOS não dispensa o teclado quando se toca fora do campo (o Chrome dispensa), então quem faz isso é o `blur()` de `src/panel/lib/keyboard.ts`. Enquanto o campo está focado o composer também **deixa de reservar a safe area de baixo**: `env(safe-area-inset-bottom)` não muda quando o teclado sobe (e o Safari propaga o valor para dentro do iframe), então os 34px do indicador de home viravam uma faixa vazia entre o campo e as teclas.
- **Barra "< > Concluído" acima do teclado (iOS)**: é a barra de acessórios do próprio Safari/WKWebView, não é DOM — nenhuma página consegue tirá-la. No Safari ela fica. Em app nativo dá para esconder: Capacitor `Keyboard.setAccessoryBarVisible({ isVisible: false })`, react-native-webview `hideKeyboardAccessoryView`, ou, em WKWebView puro, devolver `nil` no `inputAccessoryView` da `WKContentView` (subclasse criada em runtime — o mesmo truque do plugin do Capacitor).
- **iOS (WKWebView)**: `webView.scrollView.contentInsetAdjustmentBehavior = .never` (senão o sistema soma os insets duas vezes) e, para sensação nativa, `webView.scrollView.bounces = false`.
- **Android (WebView)**: activity edge-to-edge (padrão com target SDK 35+) e `android:windowSoftInputMode="adjustResize"` para o teclado. Para as mensagens de voz: permissão `RECORD_AUDIO` no manifesto **e** `WebChromeClient.onPermissionRequest` concedendo `RESOURCE_AUDIO_CAPTURE` — sem isso o WebView nega o microfone em silêncio. A câmera no WebView usa o `<input capture>` nativo: precisa de `CAMERA` no manifesto e de um `WebChromeClient.onShowFileChooser` que abra a câmera. Para a localização: `ACCESS_FINE_LOCATION` no manifesto, `WebSettings.setGeolocationEnabled(true)` **e** `WebChromeClient.onGeolocationPermissionsShowPrompt` concedendo — sem isso o WebView nega com `PERMISSION_DENIED` e o painel acusa bloqueio do site.
- **iOS (WKWebView) e voz**: `WKUIDelegate.webView(_:requestMediaCapturePermissionFor:…)` respondendo `.grant` (iOS 15+) e `NSMicrophoneUsageDescription` no Info.plist; para a câmera nativa do `<input capture>`, `NSCameraUsageDescription`. Para a localização, `NSLocationWhenInUseUsageDescription` e o app já com a autorização concedida.

## Anatomia

| Peça | Onde roda | Código | Artefato |
|---|---|---|---|
| **Loader** | página host do cliente | `src/loader/` (zero deps, < 7 kB gz — o build falha se estourar) | `dist/v1/loader.js` (nome fixo) |
| **Painel** | iframe `{origin}/v1/` | `src/panel/` (Preact + pusher-js) | `dist/v1/index.html` + assets hasheados |
| **Protocolo** | postMessage entre os dois | `src/shared/protocol.ts` | — |

O loader: cunha/guarda o **token de sessão** (uuid v4) no `localStorage` da página host (padrão da indústria — storage de iframe de terceiro é efêmero no Safari), renderiza a bolha, injeta o iframe (parâmetros via **fragment**, que não vaza em Referer), faz a ponte de abrir/fechar, badge de não-lidas e cartão teaser. O painel: config, uma linha do tempo só por cursor (`GET /history` sem `chat_id` cruza todos os atendimentos; o bloco `chats` da resposta diz qual está aberto e traz protocolo/encerramento), socket Soketi (canal público `website-channel.{identifier}.{external_id}`, eventos `website-channel.message`, `.typing`, `.attendant-status` e `.chat-closed`), envio otimista com reconciliação por `message_id` — e, enquanto o POST não respondeu, o item do servidor absorve o otimista gêmeo por conteúdo, arquivo pelo nome (dedupe do eco at-least-once, que chega antes da resposta sempre que o caminho de volta é lento) — e refetch do histórico na reconexão (histórico é a fonte de verdade).

Comportamentos-chave:

- **Nada é criado no servidor até a primeira mensagem** — o token só é cunhado no primeiro open.
- **Visitante recorrente** (token existente): o iframe nasce escondido no load para manter o socket vivo — badge funciona sem abrir o painel.
- **Atendimentos na mesma tela**: o painel busca `GET /history` **sem `chat_id`** — a linha do tempo inteira do visitante, 30 por página, cursor para trás; cada página traz `chats` (protocolo, `ended_at`) dos atendimentos presentes. Ao abrir só o atendimento **aberto** aparece (a âncora); o que veio de atendimentos anteriores fica escondido atrás de "Ver atendimentos anteriores", que só revela o que já está em memória (nunca faz request); daí em diante rolar ao topo busca a próxima página. Sem atendimento aberto: welcome + botão. Cada atendimento encerrado termina numa pílula "Atendimento encerrado · data" + protocolo; o composer nunca some — digitar depois do encerramento abre atendimento novo no servidor. O `chat-closed` do socket (com `protocol`) põe a pílula na hora; encerramento sem evento é detectado quando o `POST` responde com outro `chat_id` (pílula local + um refetch para trazer data e protocolo). Encerramento é monotônico no cliente: um refetch atrasado nunca reabre. Com `customer_can_close` na config, o cabeçalho mostra "Encerrar" enquanto há atendimento aberto: o visitante confirma numa folha e o atendimento fecha na hora (`POST /website-channel/close`), com a mesma pílula do encerramento pelo atendente; com mensagem ainda enviando, o Encerrar espera.
- **Não-lidas**: marco `lastread` persistido no host via loader; painel conta `from === 'company'` mais novas que o marco. Resposta que chega **ao vivo** (socket ou refetch de reconexão) com o painel fechado, a aba escondida ou — no painel em aba própria, com mouse — a janela sem foco toca um som curto (WebAudio, no painel — exige que a página já tenha tido um gesto do visitante), prefixa `(N) ` no título da aba do host e mostra a prévia no teaser ao lado da bolha; o título espelha o badge e zera ao abrir o painel. A mesma marca vai para a API (`POST /website-channel/read`) enquanto o painel está visível e, no painel em aba própria com mouse, com a janela em foco (voltar para a janela marca na hora) — é o que diz ao servidor que a resposta foi vista.
- **Aviso de retorno (push)**: só no painel em aba própria (tela cheia aberta pelo link) e quando a config traz `push_public_key`. Depois da primeira resposta da empresa aparece a faixa "Te aviso quando a resposta chegar?"; "Ativar" pede a permissão nativa e registra a inscrição na API (`POST /website-channel/push`), "Agora não" some de vez. Com a permissão já dada, cada abertura garante a inscrição e só a reenvia se o `endpoint` mudou. O service worker (`public/sw.js`, escopo `/v1/`) mostra a notificação — com o `icon` do payload (o logo do canal) quando vem — e, no toque, foca a aba da conversa ou abre o link. Dentro de iframe, no navegador do WhatsApp ou no iPhone sem web app instalado não há push — o servidor cai para o WhatsApp, se o tenant ligou.
- **Digitando** (`website-channel.typing`: `chat_id` e, com a identidade ligada no canal, `author` e `expires_in`): bolha com três pontos no fim do thread. O servidor emite com debounce de 5s (atendente via dashboard e IA no início da geração) e não existe evento de "parou" — o painel expira a exibição sozinho em `expires_in` segundos (30 para a IA, 8 para uma pessoa; teto de 30) ou, sem o campo, em 8s, e a esconde na hora quando chega mensagem da empresa (só o atendimento aberto emite). Com `author`, o rótulo de autor dos balões fica acima dos três pontos e o leitor de tela ouve "Lia está digitando…". O último evento vence: autor e prazo são os dele. **Esperando a IA**: quando o `POST message` ou o `POST open` responde `ai_replying: true`, a bolha aparece na hora, por conta própria, e o composer segura o envio — enviar, mic, clipe e câmera; o campo e a carinha seguem livres — até chegar mensagem da empresa (pelo socket ou trazida pela recarga do histórico ao reconectar), o atendimento ser encerrado ou passarem 30s; enquanto isso a bolha não expira em 8s. Com `show_ai` e `ai_name` na config, essa bolha sai com o rótulo da IA (o autor do `typing` do socket, quando vem, tem precedência); sem eles, só os três pontos. Se uma mensagem da empresa chegou antes de o `POST` responder, não segura. Arquivo escolhido ou foto tirada durante a espera para na confirmação com o Enviar travado. Sem o campo (API antiga), o `open` usa o `chat_id` no lugar dele.
- **Status do atendente** (opção `show_attendant_status` do canal, que exige `show_attendant`): segunda linha no cabeçalho, sob o nome do canal, com o atendente dono do atendimento aberto — "Ana · online", "Ana · em pausa" ou "Ana · ausente". A fonte é o `attendant` do bloco `chats` do `GET /history`; depois, o `author.status` da mensagem ou do digitando (só vem quando quem fala é o dono, então a troca de atendente aparece na primeira ação do novo) e o evento `website-channel.attendant-status`. O último que chegar vence, sem nenhuma requisição a mais. Some quando o atendimento encerra, quando a IA volta (mensagem dela identificada ou `ai_replying: true` no `POST message`) ou quando o histórico chega sem `attendant`; um histórico em voo não sobrescreve o status que chegou ao vivo durante a requisição, mesmo que repita o valor da tela; valor desconhecido também não mostra nada. Sem status, o cabeçalho é o de sempre. A linha é uma pílula branca com texto escuro, para dar contraste em qualquer `widget_color`; a bolinha é cheia para online e vazada para os outros, e o leitor de tela anuncia a troca sem interromper (`role="status"`). Entre a transferência e a primeira ação do novo atendente, o cabeçalho ainda mostra o anterior. Limites: visitante com 2 atendimentos abertos pode receber o status do atendente do outro (o evento não traz `chat_id`), e o evento que chega durante a primeira carga do histórico se perde — corrige no próximo evento, mensagem ou recarga.
- **Botões e menu** (mensagens `type: interactive`, com `items[{title, value, description?}]`): até 3 itens viram botões empilhados sob o balão; 4 ou mais viram "Ver opções", que abre um sheet no rodapé do painel — toque na linha envia. A seleção sai como texto normal (`text` = título) com `selected_value` no `POST message`; o balão interativo vira chip ✓ na hora e o servidor carimba a interativa, que volta assim no histórico. Opções só respondem no atendimento aberto (num encerrado ficam desabilitadas); mensagem sem `items` válidos degrada para texto.
- **Responder** (citação estilo WhatsApp): no desktop, a seta que aparece ao passar o mouse no balão; no toque, arrastar o balão para a direita — rolagem vertical, toque longo (seleção), o sheet de opções e o vídeo não disparam. Vale só para mensagem já entregue do atendimento aberto, a mesma regra das opções. A barra "respondendo a…" fica acima do campo (× ou Esc cancela) e vale para texto, arquivo, voz e localização (`reply_to_id` no `POST message`, reenviado no retry); se o atendimento fecha no meio, a barra some e nada sai citado. Enviar com a lista rolada para cima desce até a sua mensagem (vale para todo envio, como no WhatsApp). O balão mostra a citação que vem em `reply_to` no evento e no histórico: autor "Você" ou o nome do canal, mais o mesmo rótulo do teaser, sem miniatura. Tocar na citação rola até a original e pisca, quando ela está visível na conversa.
- **PIX** (mensagens `type: order_details`): card dentro do balão com `product_name`, `value` (centavos, formatado em BRL) e o código copia-e-cola com "Copiar código" — Clipboard API (o loader injeta o iframe com `allow="autoplay; clipboard-write; microphone; camera; geolocation"`) e fallback `execCommand`. QR code fica fora do escopo: quem quiser gera a partir do código.
- **Balões** (estilo WhatsApp, sem papel de parede): lista levemente tingida (`--pip-list-bg`), balão da empresa **branco** com sombra de 1px, o seu num **tom claro do accent** com texto escuro (no tema escuro, um tom escuro do accent com texto claro) — calculado em `src/panel/lib/bubble-color.ts` a partir do `widget_color`, com trava de luminância para accents pálidos e o mesmo auto-contraste do texto; a cor forte fica só no cabeçalho e nos botões. Com `widget_color`, links nos balões da empresa, o texto dos botões de opção e a zona de arrastar usam o accent quando ele dá 4,5:1 sobre o balão da empresa (`--pip-primary-text`); senão, texto escuro ou branco. Sem `widget_color`, o verde de sempre. Sem avatar por mensagem (quem é já está no cabeçalho, com o `logo`; a foto do atendente fica no rótulo de autor), rabinho no primeiro balão de cada sequência, horário **dentro** do balão — nos seus, com relógio enquanto envia e ✓ quando o servidor confirma — e chip de dia. **Autor** (só com `author` no payload, opção de identidade do canal): rótulo acima do primeiro balão de cada sequência, fora do balão — nome em negrito com a pílula "IA" (`ai`), "· Atendente" (`attendant`) ou só o nome (`company`, o nome do canal); a sequência também quebra quando o autor muda (tipo, nome ou foto, comparada sem a assinatura do link; dois atendentes de mesmo nome e sem foto continuam na mesma sequência), e o leitor de tela ouve "Lia (inteligência artificial)" no lugar da pílula. **Foto do atendente** (`author.avatar_url`, só no tipo `attendant`): círculo pequeno antes do nome, uma vez por sequência e também no digitando; sem o campo, com valor que não seja uma URL `https` ou se a imagem falhar (o link é temporário), mostra a inicial do nome no mesmo círculo. Tamanho fixo, então a imagem não empurra a lista ao chegar; é decorativa para o leitor de tela, e a falha dela não recarrega o histórico — a foto volta no próximo link que chegar. Quando o digitando troca de pessoa, a imagem é recriada (`key` pela URL), para a foto anterior não ficar ao lado do nome novo. `ai` e `company` seguem sem círculo. Leitor tolerante: `author` só vale em mensagem da empresa, com `type` conhecido e `name` não vazio; senão é ignorado e a tela fica a de antes. Geometria toda em tokens (`--pip-bubble-*`, `--pip-tail-*`, `--pip-meta-h` em `styles.css`); o rabinho usa a mesma variável do fundo do balão, então tema escuro e `widget_color` seguem sozinhos. `--pip-bubble-company` é a superfície cinza (pílula do composer, chips de hover), não o balão.
- **Formatação** (`src/panel/lib/format.ts` + `RichText`): o texto dos balões passa por um parser leve — `**negrito**` ou `*negrito*` (o simples é negrito como no dashboard, não itálico), `_itálico_`, `~riscado~`/`~~riscado~~`, `` `código` ``, `[rótulo](https://…)` e URLs soltas viram links, linhas `- `/`• `/`1. ` viram lista e `# Título` vira linha em negrito. Marcador simples exige fronteira de palavra e nada cruza linha (`R$ 10*2`, `snake_case` e e-mails ficam como estão); marcador sem par é literal — o parser nunca come texto. Renderizado por vnodes, sem `innerHTML`; com lista no balão o horário vai para baixo do texto. Mensagem só de emoji (até 3) aparece grande (`msg-bubble--emoji`); o teaser mostra o texto sem marcadores.
- **Emoji**: no desktop (`hover: hover` e `pointer: fine`) a carinha à esquerda do campo abre um seletor estilo WhatsApp Web (`EmojiPicker`): abas por categoria (Recentes primeiro, quando há) e grade; o clique insere na posição do cursor sem tirar o foco do campo, e o seletor fica aberto até Esc, clique fora ou outro overlay. A lista (`src/panel/lib/emoji-data.ts`, ~4 kB gz) só baixa na primeira abertura — chunk próprio via `import()` — e é gerada por `node scripts/build-emoji.mjs [emoji-test.txt]` a partir do `emoji-test.txt` da Unicode: só emojis até a versão 12.0 (2019), sem tons de pele e sem bandeiras, para não aparecer quadradinho vazio em Windows/Android antigos. Recentes em `localStorage` `pipeelo:emoji-recent` (`src/panel/lib/storage.ts`). No celular não há botão: o teclado nativo já tem emoji.
- **Áudio** (`type: audio`): o botão principal do composer é o **microfone** enquanto não há texto e vira "enviar" ao digitar. Toque para gravar; a barra mostra o timer e a onda ao vivo (um `AnalyserNode` no mesmo stream do microfone; desenho em `src/panel/lib/wave.ts`), a lixeira cancela e o botão envia (teto de 5 min: para e envia sozinho; menos de 0,7 s é descartado com aviso). `MediaRecorder` grava WebM/Opus (Chrome/Android) ou MP4/AAC (Safari e todo navegador do iOS — mesmo no Safari 18.4+, que também grava WebM: esse WebM o próprio Safari toca mudo) e o arquivo sobe direto no campo `audio` do multipart, junto de `peaks[]` (64 inteiros 0–100 medidos na gravação), sem passar por `classifyFile` (`src/panel/lib/voice.ts` + `src/panel/state/useVoiceRecorder.ts`). Exige contexto seguro e `allow="microphone"` no iframe (o loader injeta); sem suporte, o botão volta a ser o "enviar" clássico. Fechar o painel cancela a gravação e libera o microfone. Balões de áudio usam player próprio (`AudioMessage`): play/pause, onda em `<canvas>` a partir de `peaks` (barras neutras quando a mensagem não traz), seek na onda e duração — WebM gravado no browser não traz duração e o player a resolve com um seek único; só um áudio toca por vez. O `media_url` chega reassinado a cada emissão do socket e a cada `/history` (o áudio do visitante vem até 3×), e o player segura a fonte enquanto o visitante escuta: troca de URL nunca corta o áudio tocando — a nova é adotada no fim, ou na hora se a fonte falhar.
- **Localização** (`type: location`): "Localização" no menu de anexo lê a posição **uma vez** (`getCurrentPosition` com alta precisão, fix de até 1 min e teto de 20 s — nunca `watchPosition`) e envia `latitude`/`longitude` arredondadas em 6 casas no mesmo `POST message`, sem texto e sem arquivo. Enquanto busca, o composer mostra "Buscando sua localização…"; recusa, sinal ruim, timeout e bloqueio por cabeçalho têm recado próprio (`src/panel/lib/geo.ts`). Fechar o painel no meio do pedido descarta a leitura — nada é enviado sem toque do visitante. O balão é o mesmo cartão com "Ver no mapa" que já desenha a localização vinda do WhatsApp.
- **Anexos**: o clipe abre um sheet com **Fotos e vídeos**, **Documento**, **Áudio** e **Localização** (só onde o navegador oferece a API). As três primeiras opções só definem `accept` do mesmo `<input type="file">`; tipos e limites continuam em `src/panel/lib/files.ts`, iguais aos do servidor (o `.mov` do iPhone não passa). Localização não passa pelo input: é JSON. O arquivo escolhido **não sai na hora**: abre a tela de confirmação (`AttachPreview`) com a foto/vídeo ou o cartão do documento (nome e tamanho) e os botões Cancelar/Enviar — o foco vai para o Enviar (o teclado do celular fecha; no desktop Enter confirma e Esc cancela) e só ao confirmar o arquivo entra no envio otimista de sempre. Voz não passa por confirmação. No desktop também dá para **colar** (Ctrl+V — print ou imagem copiada; se a área de transferência traz texto junto, como numa cópia de planilha, o texto vence) e **arrastar** um arquivo para cima do chat (zona tracejada; um arquivo por vez) — os dois caem na mesma confirmação, e o `App` bloqueia o drop padrão do documento para o iframe nunca navegar para o arquivo (inclusive na tela do pré-chat). **Câmera** é um botão próprio no campo, ao lado do clipe (some enquanto há texto digitado, como no WhatsApp, para o campo não ficar apertado no celular): em dispositivo de toque abre a câmera nativa (`<input capture="environment">`, foto JPEG/PNG); no desktop abre a webcam dentro do painel (`CameraCapture`: `getUserMedia` com preview espelhado, obturador liberado quando o vídeo tem metadados, foto em JPEG via canvas **sem** espelho, trilhas paradas ao capturar/fechar/fechar o painel) — e a foto cai na mesma confirmação. O botão aparece no desktop sempre que há `getUserMedia` em contexto seguro; sem webcam ou com o site vetando `camera` na `Permissions-Policy`, o recado é o mesmo padrão do microfone (`src/panel/lib/camera.ts`, `console.warn` com a receita). Esc fecha só o overlay de cima (sheet, confirmação, câmera) — `src/panel/state/useEscape.ts` é uma pilha, e o Esc nunca chega ao `App`, que fecharia o painel.
- **Config do canal** (`GET /v1/website-channel/config/{id}`): `name`, `widget_color` (accent; o texto sobre ele é branco ou `#1A202C`, o de maior contraste; sem `widget_color`, gradiente da marca com texto branco, e o brilho da bolha segue a cor quando há), `welcome_message` (primeiro balão quando não há histórico) e — **leitor tolerante, campos em rollout no backend** — `theme` (`light` | `dark` | `auto`; ausente/null → light), `message_preview` (string; non-null → cartão teaser proativo ao lado da bolha fechada, dispensável e persistido; respostas ao vivo geram só badge), `display_mode` (`floating` | `fullscreen`; ausente → floating — ver "Embed em app"), `pre_chat_form` (`{fields:[...]}`; ausente/null → sem formulário — ver pré-chat abaixo), `launcher_image` (URL de imagem quadrada que preenche a bolha fechada, recortada em círculo; ausente/null → ícone de balão; imagem que falha ao carregar cai no ícone), `logo` (URL do logo da empresa, desenhado inteiro num círculo branco no cabeçalho e à esquerda do nome no teaser — com `widget_color`, o nome do teaser usa o accent quando dá leitura no cartão; no painel em aba própria, vira o ícone da aba e o nome do canal vira o título; ausente/null → inicial do nome; imagem que falha cai na inicial e some do teaser), `customer_can_close` (`true` → botão "Encerrar" no cabeçalho enquanto há atendimento aberto; ausente/null/false → sem botão) e `show_ai` + `ai_name` (só vêm com a IA identificada no canal: a bolha do `ai_replying` sai com o rótulo "`ai_name` + IA"; ausentes → só os três pontos, como antes).
- **Pré-chat** (spec em [`pre-chat.md`](./pre-chat.md)): com `pre_chat_form` na config, visitante de **primeira conversa** (histórico vazio) cuja identidade não cobre os `fields` exigidos vê um formulário no lugar do chat; ao enviar, os valores viram identidade (mesmo caminho do `setUser`) e saem no bloco `user` de todo envio. `setUser` parcial → o form pede só o que falta; `setUser` completo (mesmo tardio, com o form aberto) dispensa o form. O form pede qualquer um dos 13 campos do `setUser` (gênero numa lista). Cada campo passa pela régua de `src/panel/lib/user-fields.ts` — e-mail no formato que a API aceita, telefone brasileiro com DDD (ou estrangeiro com `+`), CPF/CNPJ com dígito verificador, alfanumérico incluso, gênero masculino/feminino, data de nascimento real entre 1900 e hoje e CEP com 8 dígitos; o resto é texto livre: valor fora da régua não conta como coberto (do site, segue no bloco `user` como veio), e valor válido sai normalizado (`+5562999990000`, documento e CEP sem máscara, `feminine`, `1990-03-05`). O form valida no envio, foca o primeiro campo inválido, tira o erro assim que o campo fica válido e formata telefone, documento, data e CEP ao sair do campo. Só o caminho de primeira conversa espera a config no landing — visitante recorrente não paga nada; erro de rede em config/histórico = **fail-open**, chat abre sem form. Durante o boot o composer segura o envio (não a digitação) para o gate não ser furado por quem digita rápido.
- **Dados no link** (painel direto, fora de iframe): os mesmos campos do `setUser` podem vir no `?` ou no `#` do link (`/v1/?id={id}#name=Maria&city=Goi%C3%A2nia`; com os dois, o `#` vence). Entram no espaço do formulário: só valor válido conta, placeholder é ignorado e o pré-chat pula o que o link já trouxe. Os valores vão codificados para URL (`encodeURIComponent`) — um `+` sem codificar vira espaço (`a+b@x.com` é descartado). Dentro de iframe o painel ignora esses campos: lá a identidade vem só do `setUser`.
- **Storage bloqueado** (Safari privado antigo, "block all cookies"): degrada para memória — widget funcional, sessão com vida útil da página.
- **Mobile** (≤ 640 px): painel fullscreen, teclado iOS compensado via `visualViewport`, scroll do host travado enquanto aberto. Em dispositivo de toque (e sempre na tela cheia) o painel aplica a **densidade mobile** — `data-density="mobile"` no `<html>` do iframe, tokens de tamanho no `styles.css`: texto/input 16px, alvos de 44–48px, safe areas.

## Rodando

```bash
yarn          # instalar
yarn dev      # dev server
```

- Demo dev (loader TS no ar + página host "hostil"): `http://localhost:5173/v1/dev/host.html?id={identifier}`
- Painel direto (standalone): `http://localhost:5173/v1/#id={identifier}&eid={uuid-qualquer}` — acrescente `&mode=fullscreen` para testar a UI de tela cheia/densidade mobile sem app

```bash
yarn build    # tsc + painel + loader IIFE + verificação de orçamento/artefato
yarn preview  # serve dist/ — demo prod-like: http://localhost:4173/v1/demo.html?id={identifier}
```

Env (todas opcionais — defaults de produção embutidos; ver `.env.example`): `VITE_API_URL`, `VITE_SOKETI_KEY/HOST/PORT/CLUSTER/TLS`.

## Deploy (Easypanel)

Hospedagem **estática** — só arquivos, sem servidor de aplicação. O Easypanel builda pelo `Dockerfile`: o primeiro estágio roda `yarn build` no Node 20, o segundo serve o `dist/` com nginx. O `nginx.conf` do repositório repete as regras de cache da tabela abaixo. O `vercel.json` continua no repositório e segue válido para quem quiser subir na Vercel; o Easypanel não o lê.

Serviço no painel: projeto `pipeelo`, serviço `widget`, source GitHub `pipeelo/widget` (ref `main`, path `/`), build `dockerfile`, porta 80.

O nginx serve `dist/` como raiz — os arquivos ficam sob `/v1/`:

- `https://<dominio>/v1/loader.js` (o script do snippet)
- `https://<dominio>/v1/` (o painel, dentro do iframe)
- `https://<dominio>/v1/demo.html?id={identifier}` (página de teste do build real)
- `https://<dominio>/healthz` (200 `ok`, para o proxy)

Não precisa de env vars: os defaults de produção (`api.pipeelo.com`, Soketi) estão embutidos no código. Para apontar outro ambiente, defina `VITE_API_URL` / `VITE_SOKETI_*` no env do serviço. O Easypanel injeta o env como `--build-arg`, e o `Dockerfile` grava um `.env.local` **só com as variáveis preenchidas**. Variável vazia não vira `.env.local`, porque o código usa `?? default` e `??` não cobre string vazia.

O widget é **domain-agnostic**: o loader deriva a URL do painel do próprio `src`, então funciona já no domínio `*.easypanel.host` (dá para testar antes de mexer no DNS). O snippet que o dashboard entrega ao cliente é que precisa apontar para o domínio final.

Cache (no `nginx.conf`, igual ao `vercel.json`):

| Caminho | Cache-Control |
|---|---|
| `/v1/loader.js` | `public, max-age=300, must-revalidate` (nome fixo — cache curto é o mecanismo de atualização) |
| `/v1/assets/*` | `public, max-age=31536000, immutable` (hasheados) |
| `/v1/` e `/v1/index.html` | `no-cache, must-revalidate` (a casca do painel referencia assets hasheados) |

**Não** adicionar `X-Frame-Options` nem CSP `frame-ancestors` restritivo: o painel roda em iframe em sites de terceiros — bloquear frame quebra o widget. O nginx não adiciona nenhum dos dois por padrão.

Versionamento: mudança incompatível de contrato = novo caminho (`/v2/`) no loader e no painel — embeds existentes continuam no `/v1/`.

## Decisões e limitações conhecidas

- **iframe, não Shadow DOM** — isolamento de CSS/JS nos dois sentidos em site desconhecido. O launcher/teaser (fora do iframe) usam só `system-ui` e classes `pipeelo-*`; um `!important` agressivo do host ainda pode afetá-los (aceito, como em toda a indústria).
- `from` do payload não distingue atendente humano de IA (ambos `company`): quem distingue é o `author`, que só vem com a opção de identidade ligada no canal — sem ele, o widget também não distingue. A citação (`reply_to`) não traz autor e segue com "Você" ou o nome do canal.
- 1 conexão Soketi por pageview de visitante recorrente (custo do badge). Se pesar em escala, a alternativa é polling do histórico para o badge.
- O pré-chat é gate de **UX, não segurança** — a API do canal é pública e quem quiser pula o formulário pelo DevTools. Identidade confiável é a verificação HMAC/JWT (spec em [`identidade.md`](./identidade.md)), evolução prevista fora deste escopo.
- O bundle do painel (~32 kB gz) é dominado pelo pusher-js — o `widget.md` prevê trocar por cliente enxuto do protocolo se pesar.

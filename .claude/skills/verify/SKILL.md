---
name: verify
description: Smoke E2E do widget num browser real — server same-origin com API fake + Chrome headless via CDP, emulação mobile/desktop, toque de verdade.
---

# Verificar o widget de ponta a ponta

Build/typecheck não exercita nada: o widget vive embutido numa página host,
com iframe, postMessage, media queries e toque. Verificar = abrir num Chrome
de verdade e dirigir por CDP.

## Receita (validada)

1. **Server same-origin** (Node ≥22, sem deps): serve `dist/` + página host
   fake com o snippet real (`<script async src="/v1/loader.js?id=…">`) + API
   fake em `/v1/website-channel/{config,history,message}/:id` (`/conversations`
   NÃO é chamada pelo painel — responder 410 pega regressão). Config decidida
   pelo id: contém "float" → floating, senão fullscreen; contém "dark" → theme
   dark; contém "prechat" → `pre_chat_form: {fields:['name','email']}`
   ("prechatall" → os 4 campos; "prechatphone" → name+phone; "prechatdoc" →
   name+document).
   `/history` é a fonte do landing e do gate do pré-chat: linha do tempo
   inteira (sem `chat_id`), DESC, com `per_page`/`cursor` de verdade (várias
   páginas) e o bloco `chats` (`chat_id`, `protocol`, `started_at`, `ended_at`)
   dos atendimentos presentes na página. Fixture útil: 2 atendimentos
   encerrados + 1 aberto com ~40 mensagens (página 1 cabe inteira no aberto);
   variantes por id — "short" (aberto curto: página 1 já cruza os antigos),
   "closed" (nada aberto), "empty" (visitante novo), "silentclose" (o POST
   responde `chat_id` novo sem evento). POST message → `201 {message_id,
   chat_id}` — `chat_id` novo quando o último atendimento está encerrado — e
   guardar as mensagens por `id|external_id` para o refetch mostrá-las. Expor
   `GET /__log` com TODAS as requests da API (kind, query, body: prova o mínimo
   de requests e o bloco `user` — multipart incluso, via `new Request(…).formData()`)
   e `POST /__reset`. Página host aceita
   `?setuser=full|partial|bademail|wa|badphone|placeholderdoc|foreign` para injetar
   `Pipeelo('setUser', …)` no snippet (`wa` = `556299990000`, `badphone` = celular
   sem o 9, `placeholderdoc` = `000.000.000-00`, `foreign` = `351912345678` + RG).
   Registrar as rotas da API ANTES do estático (ambos sob `/v1/`).
2. **Build apontando para o server**: `VITE_API_URL=http://127.0.0.1:<porta>/v1 npm run build`
   (a env vence o `.env.local`; `npm run build` puro restaura o build normal).
   `VITE_SOKETI_HOST=127.0.0.1 VITE_SOKETI_PORT=<porta fechada> VITE_SOKETI_TLS=false`
   evita abrir socket no Soketi de produção — sem nunca conectar, a faixa
   "reconectando" não aparece. Para dirigir eventos do socket (digitando,
   mensagem ao vivo), aponte `VITE_SOKETI_PORT` para a porta do próprio server
   com o Soketi fake do passo 7.
3. **Chrome headless**: `google-chrome --headless=new --no-sandbox --disable-gpu
   --no-first-run --user-data-dir=<tmp> --remote-debugging-port=9377
   --remote-allow-origins='*'
   --blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2`
   (sem `--remote-allow-origins` o WebSocket do Node leva 403; sem o
   `--blink-settings` o headless responde `pointer: none`/`hover: none` e o
   desktop não é desktop para o painel — `Emulation.setEmulatedMedia` não
   cobre `pointer`/`hover`).
4. **CDP cru** (Node tem `WebSocket` global): `PUT /json/new?url=about:blank`
   → conectar no `webSocketDebuggerUrl` → `Page.enable`, `Runtime.enable`,
   `Emulation.setDeviceMetricsOverride` (390×844 `mobile:true` p/ celular) +
   `Emulation.setTouchEmulationEnabled` (juntos ligam `pointer: coarse`) +
   `Emulation.setFocusEmulationEnabled` (senão focus não funciona em headless)
   → `Page.navigate`.
5. **Dirigir por toque**: `Input.dispatchTouchEvent` touchStart/touchEnd nas
   coordenadas do elemento (sintetiza pointerdown+click). O painel é
   same-origin no smoke → `iframe.contentDocument` acessível p/ rects e
   asserts. Texto: focar por toque + `Input.insertText`.
6. **Screenshots**: `Page.captureScreenshot` (dá pra Read como imagem).
7. **Soketi fake** (sem deps — o repo não tem `ws`): no mesmo server, tratar
   o `upgrade` em `/app/{key}` (o pusher-js conecta em
   `ws://host:porta/app/{key}?protocol=7…`): responder `101` com
   `Sec-WebSocket-Accept` = base64(sha1(key + GUID do RFC 6455)), ler frames
   do cliente (sempre mascarados; opcode 1 texto, 8 close, 9 ping) e escrever
   frames de texto sem máscara (`0x81` + tamanho 7/16/64 bits). Protocolo
   Pusher: ao conectar, `pusher:connection_established` com `data` string
   `{"socket_id","activity_timeout"}`; `pusher:subscribe` →
   `pusher_internal:subscription_succeeded` no mesmo `channel`;
   `pusher:ping` → `pusher:pong`. Eventos saem como
   `{event, channel, data: JSON.stringify(payload)}`. Expor
   `POST /__emit {id, event, data}` que manda para os canais
   `website-channel.{id}.*` inscritos (~60 linhas no total). O `/__log` ganha
   `ws-connect`/`ws-subscribe` — prova que o socket subiu sem request extra.

Script de referência da última rodada: server + cenários (mobile portrait com
teclado simulado, landscape, desktop) ficaram no scratchpad da sessão — se
não existirem mais, reescrever seguindo os passos acima (~150 linhas).

## O que dirigir

- Abrir por toque na bolha (warm-up: iframe já deve existir no pointerdown).
- Trava de scroll: `html.pipeelo-lock`, body `position:fixed`,
  `body.style.top === '-<scrollY>px'`; no fechar, tudo restaurado e
  `scrollY` de volta.
- Focar textarea por toque, digitar, enviar — foco DEVE continuar no textarea
  após enviar (keepFocus) e a bolha `.msg-row--mine` aparecer. Com a textarea
  vazia o botão principal é o **mic** (`aria-label="Gravar áudio"`) — só vira
  "Enviar mensagem" com texto; re-consultar o botão depois de enviar acha o mic.
- **Áudio**: Chrome com `--use-fake-device-for-media-stream
  --use-fake-ui-for-media-stream` (o device fake emite um tom real). Mic →
  `.composer-recording` com timer andando e altura do composer igual à de
  antes; enviar → `POST …/message` 201 (multipart `audio`) e balão
  `.msg-row--mine .msg-audio`; lixeira cancela; fechar o painel gravando
  cancela e para as trilhas; `Browser.setPermission microphone=denied` (sem o
  flag de fake UI) → toast "Permita o acesso ao microfone…"; `MediaRecorder`
  indefinido → botão enviar clássico. Embed same-origin NÃO prova o
  `allow="microphone"` do loader (filho same-origin já herda) — para provar,
  host em `localhost` e loader em `127.0.0.1` (`?loader=`).
- **Microfone cross-origin** (não reproduz em same-origin): host servindo
  `Permissions-Policy` — `microphone=()` e `microphone=(self)` bloqueiam o painel
  MESMO com `Browser.grantPermissions audioCapture`; `microphone=*` e
  `microphone=(self "<origem do painel>")` liberam. Bloqueado = toast "Este site
  não liberou o microfone…" + `console.warn` `[Pipeelo]`; negado pelo visitante
  (`Browser.setPermission` denied só na origem do painel) = toast "Permita o
  acesso…". Ler o painel por CDP exige a sessão do OOPIF (`Target.setAutoAttach`
  flatten + achar o alvo cujo `location.href` tem `/v1/`) — a URL que vem no
  `Target.attachedToTarget` ainda é `about:blank`.
- Fechar no X **com o campo focado** (caminho pointerdown) — e de novo com o
  "teclado" simulado aberto.
- **Teclado iOS simulado**: `Object.defineProperty(window,'visualViewport',
  {value: fake, configurable: true})` com `fake = new EventTarget()` +
  `height/offsetTop/…` ANTES de (re)abrir (o tracking captura o vv no open);
  disparar `new Event('resize')` → iframe deve espelhar `top/height` inline
  (`bottom:auto`, transform NUNCA) e limpar tudo quando o vv volta ao normal
  e no fechar.
- Landscape 844×390 → tela cheia + trava (`max-height:500px` na MOBILE_MEDIA).
- Desktop 1280×800 (mouse, `mobile:false`) → flutuante 400px, SEM trava,
  chevron fecha.
- **Pré-chat** (id com "prechat", visitante novo): form no lugar do composer
  com só os campos exigidos que faltam; submit vazio/email inválido → erros
  inline; submit válido → thread + welcome e o POST seguinte leva o bloco
  `user` (conferir no `/__log`). `setuser=full` → sem form; `setuser=partial`
  → form só com o que falta; `setuser=bademail` → form pede o e-mail (inválido
  não cobre); `Pipeelo('setUser', …)` completo COM o form aberto → dispensa
  sozinho; aba nova (token persistido, conversa existente) → sem form.
- **Validação do pré-chat** (id "prechatall"): envio vazio por toque → 4 erros
  (um texto por campo), foco no primeiro, nenhum POST, borda vermelha no campo
  focado; erro só some ao ficar válido (`maria@` mantém o mesmo texto);
  telefone/CNPJ formatados no `change` (tocar no campo seguinte); com
  gravador de `focusin`/`focusout`, envio que falha vai do campo direto ao
  primeiro inválido e o `BUTTON` nunca aparece; um toque só no enviar, depois
  de corrigir, abre a thread; o POST e o multipart (`DOM.setFileInputFiles`
  no `input[type=file]` do composer) levam `+55…` e documento sem máscara.
  Desktop: Enter com inválido não posta; clique segura o foco no campo.
  Autopreenchimento estilo Safari: atribuir `value` e disparar só `change`
  (Event do realm do iframe). `setuser`: `wa` sem form, `placeholderdoc` pede
  só o documento, `foreign` num canal sem form manda o valor como veio.
- **Segurança do gate vs. regressão de prod** (atrasar só `/history` no
  server fake dá o teste determinístico): canal COM política → composer
  segurado (envio+anexo `disabled`) durante o boot, até o form assumir; canal
  SEM política → composer liberado assim que a config chega, ANTES do
  histórico — canal sem pré-chat não pode pagar nada pelo gate.
- **Histórico contínuo**: boot com chat aberto longo → 30 `.msg-row`, sem
  `.older-chip`, `/__log` = config + history (nunca conversations);
  `messages.scrollTop = 0` → 1 history com `cursor`, chat aberto completo
  visível, `.older-chip` aparece e o passado fica escondido (sem
  `.closed-notice`); novo scroll ao topo NÃO busca; clique no chip → revela
  sem request, `.closed-notice` por atendimento encerrado (data + protocolo)
  fechando o bloco ANTES do `.day-label` seguinte, `.msg-option` `disabled`
  fora do aberto; posição de scroll preservada na prepend (medir o `top` de um
  balão no MESMO eval que zera o `scrollTop`, antes da página chegar) e peek
  de meia tela no reveal. Id "closed" → welcome + chip; enviar abre chat novo
  sem refetch e o balão fica visível. "silentclose" → etiqueta imediata +
  exatamente 1 refetch, com o protocolo do servidor na etiqueta.
- **Autor e digitando** (opção de identidade do canal): a mesma fixture em
  três ids — sem `author` (base), com `author` (`company` "Site Alfa", 3× `ai`
  "Lia" em 2 min, `attendant` "Ana" logo depois, imagem do "Bruno" como 1º do
  grupo, interativa da Lia, emoji só) e com `author` malformado (`type`
  desconhecido ou com maiúscula, `name` vazio/espaços/número, `null`, string,
  `[]`, e `author` numa mensagem do cliente). Config com `show_ai: true,
  ai_name: 'Lia'` só no id "com". Provas: print da base antes × depois
  idêntico byte a byte (e o malformado igual à base); um `.msg-author` por
  sequência, a sequência quebra na troca de autor; nome longo com
  reticências no celular. Pelo Soketi fake: `typing` da IA com
  `expires_in: 30` vivo aos 29,5s e fora aos 31s; pessoa com 8 fora aos 9s;
  sem `author` igual a hoje (8s); `expires_in` inválido = 8s e 300 = teto de
  30s; IA → pessoa = vale o último; mensagem da empresa apaga na hora.
  `POST message` com `ai_replying: true` e `show_ai` → bolha com "Lia IA" na
  hora; `typing` de pessoa por cima e, ao expirar, volta para a Lia. Leitor
  de tela via `Accessibility.getFullAXTree` com o `frameId` do iframe:
  "(inteligência artificial)" presente, a pílula "IA" e o "·" fora da árvore,
  `status` com "Lia está digitando…".
- **Status do atendente**: `attendant` no chat aberto do bloco `chats`, decidido
  pelo id ("-on", "-paused", "-away"; "-bad…" para valor desconhecido,
  maiúscula, número, nome vazio, string, `[]` e `null`). Provas: sem o campo =
  prints da base idênticos byte a byte; inválido = idem, comparando base × novo
  na MESMA ordem de abas (a partir da 2ª aba o token já existe e a borda do
  painel flutuante muda uns 40 px, com ou sem a mudança). Pelo Soketi fake:
  `attendant-status` troca os 3 valores sem request; `author.status` de outro
  dono em `message` e em `typing` troca o nome; colega sem `status`, autor
  `company` e `typing` de outro `chat_id` não mexem; mensagem `ai` limpa;
  `chat-closed` e POST com `chat_id` novo limpam; derrubar o socket com o
  histórico já sem `attendant` limpa com 1 history. Histórico lento (corpo
  montado na chegada do request e atraso de 1,5s só na resposta), em página
  antiga e em reconexão: evento, mensagem de outro dono ou da IA no meio
  ficam; sem nada no meio, vale a resposta. `show_ai` desligado: `POST message`
  com `ai_replying: true` limpa, a resposta `company` não traz de volta, e
  `false` mantém. Nome longo + "Encerrar" em
  390, 360 e 320 px: altura do cabeçalho igual à da base, status inteiro e
  reticências só no nome. Leitor de tela: `status` `polite`, sem o "·".
- **Foto do atendente** (`author.avatar_url`): a URL precisa ser `https`, então a
  imagem sai por `Fetch.enable` + `Fetch.fulfillRequest` no CDP (200, 403 e com
  atraso; a lista de URLs pedidas prova 1 download por foto). Provas: sem
  `author`, e com `company` mesmo trazendo `avatar_url`, prints da base
  idênticos byte a byte; valor inválido (`http:`, `data:`, `javascript:`,
  número, `null`, vazio, objeto, lista, caminho relativo, espaço antes) = print
  igual ao do atendente sem foto e nenhum download; 403 → inicial, sem novo
  `history`; imagem lenta não muda `scrollHeight`; no digitando, trocar de
  pessoa com a segunda foto lenta não mostra a anterior; nome longo em 390 px:
  círculo inteiro, reticências só no nome; leitor de tela sem a imagem e sem a
  inicial solta. Duas pessoas de mesmo nome em seguida: fotos diferentes = 2
  sequências, cada uma com a sua; mesma foto com assinatura nova = 1.
- **Foto da IA** (`author.avatar_url` no tipo `ai` e `ai_avatar_url` na config):
  mesma técnica da foto do atendente. Sem foto ou com valor inválido = print
  igual ao da IA sem o campo (sem círculo, sem inicial) e nenhum download; 403 →
  inicial com a pílula "IA". `POST message` com `ai_replying: true`: com
  `ai_avatar_url`, foto na bolha de espera sem baixar de novo; sem ele, só nome e
  pílula; `show_ai` desligado, só os pontos, mesmo com `ai_avatar_url`.
  Atendente e IA alternando (balões e digitando, IA com e sem foto): cada um com
  a sua, a IA nunca com a do atendente.
- **Boot frio com rede lenta** (latência percebida): perfil novo +
  `localStorage.clear()` + `Network.setCacheDisabled` +
  `Network.emulateNetworkConditions` (150ms/750kbps). Tap na bolha →
  `.pipeelo-on` + fundo opaco em <800ms, casca `#boot` visível no
  `contentDocument` antes do bundle, composer interativo ~1s, `#boot`
  removido após o render, chunk `socket-*` chegando DEPOIS do composer.

## Pegadinhas

- Medir tamanho do painel com `offsetWidth`, não `getBoundingClientRect()`
  (a entrada anima `scale(.96)` → rect dá 384 no meio da transição).
- Screenshot logo após abrir pode sair com o iframe "translúcido" — artefato
  do compositor headless no meio do fade; conferir `getComputedStyle(...).opacity`
  antes de acusar bug.
- Print comparável byte a byte (antes × depois): datas fixas na fixture (o
  chip "Hoje" muda), `prefers-reduced-motion: reduce` via
  `Emulation.setEmulatedMedia` (congela os três pontos), esperar
  `document.fonts.ready` e todas as `img` com `complete` antes de rolar ao
  fim — a imagem que carrega depois do pin aumenta o `scrollHeight` sem
  re-prender a lista, e o print sai em outra posição.
- `pkill -f`/`pgrep -f` com o padrão literal mata o PRÓPRIO shell (a linha de
  comando contém o padrão) — usar `pgrep -f 'serve[r]\.mjs'` (colchete).
- Cenários em paralelo: um id de canal por aba (o `/__emit` vai para todas as
  abas do mesmo id), um `Target.createBrowserContext` por aba e
  `caret-color: transparent` na textarea (o cursor piscando muda o print).
- Cada cenário em aba nova (`/json/new`); localStorage persiste entre abas →
  cenários seguintes exercitam o boot de visitante recorrente (iframe já no
  load), o que é desejável.
- URLs de cenário do painel precisam de query param distinto — mudar só o
  fragment é navegação same-document e o painel não re-boota.
- No boot o painel já mostra a thread com o composer desativado, antes de o
  landing decidir pelo form — esperar `.prechat` (ou a thread + folga), nunca
  `.prechat, .composer`.
- `preventDefault` no `pointerdown` não impede o foco de ir para o botão no
  toque (o Chrome sintetiza o `mousedown` a partir do gesto); no
  `mousedown`, impede — no toque e no mouse.

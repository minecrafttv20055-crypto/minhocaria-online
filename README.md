# Minhocaria Online

Jogo **somente online** de artilharia 2D por turnos para celular, inspirado no
que foi demonstrado no vídeo analisado (Worms W.M.D com amigos): **4 pessoas,
5 minhocas cada**, terreno destrutível, armas, veículos, construções
ocupáveis, água e morte súbita. Servidor autoritativo — a física roda no
servidor, o celular só envia comandos e desenha.

**Fora de escopo (decisão do Bruno):** sem campanha, sem IA/bots, sem modo
local no mesmo aparelho. Mapas são pré-prontos (6: tropical, rural e neve,
2 de cada), sem geração aleatória em tempo real.

## Rodar local

Requer Node.js ≥ 18.

```bash
npm install
npm start          # sobe em http://localhost:3000 (PORT muda a porta)
```

Abrir no celular na mesma rede Wi-Fi:

1. Descubra o IP do computador na rede local (ex.: `192.168.0.10` —
   no Linux: `hostname -I`; no Windows: `ipconfig`).
2. No celular, abra `http://192.168.0.10:3000` no Chrome, **deitado**
   (paisagem). Dá para instalar como app pelo menu do Chrome (PWA).
3. Um jogador cria a sala e passa o **código de 5 caracteres** para os
   outros 3, que entram pelo código. Todos apertam "Pronto" e o anfitrião
   inicia. Mínimo de 2 jogadores para começar; máximo de 4.

Se cair a conexão no meio, reabra a página: o token guardado no aparelho
reconecta na mesma sala/partida (após 120 s desconectado, a equipe abandona).

## Testar

```bash
npm test           # node --test tests/ (unitários da sim + integração)
npm run shots      # screenshots mobile paisagem em docs/screenshots/
```

- `tests/integration.test.js` sobe o servidor real e joga com 4 clientes
  simulados: criar/entrar por código, prontos, configurar mapa/esquema,
  iniciar (snapshot com 20 minhocas), turnos completos (mover, selecionar
  bazuca, atirar, turno passa), reconexão com token, código inválido, sala
  cheia — e imprime o tamanho médio das mensagens de snapshot.
- `tests/screenshots.mjs` usa **puppeteer** (devDependency; não vai para
  produção). Se faltar: `npm install --save-dev puppeteer`. Gera
  `lobby.png`, `partida-tropical.png`, `painel-armas.png`, `partida.png`
  (e `partida-neve.png` se der) em viewport 844×390, DPR 2, touch.
- Comparação visual com o vídeo: `QA_COMPARACAO_VIDEO.md` +
  referências em `docs/referencias/` (índice em `docs/referencias/INDICE.md`).

## Publicar (para jogar de qualquer lugar)

O servidor é um processo Node único com WebSocket; qualquer hospedagem que
rode Node/Docker serve. Arquivos prontos: `Dockerfile`, `render.yaml`,
`fly.toml`. **Nenhuma conta foi criada** — os passos abaixo são para quando o
Bruno decidir publicar (ele cria a conta e digita as senhas; nada é pago sem
autorização dele).

### Opção 1 — Render (plano free, mais simples)

1. Criar conta grátis em render.com (login com GitHub ou e-mail).
2. Subir este projeto para um repositório GitHub.
3. No Render: **New → Blueprint**, conectar o repositório — ele lê o
   `render.yaml` (web service free, `npm ci --omit=dev`, `npm start`,
   health check em `/healthz`).
4. Aguardar o deploy e abrir a URL `https://minhocaria-online.onrender.com`
   (o nome pode variar) no celular. Compartilhar o link com os amigos.
5. Limite do free: sem uso, o serviço **dorme** e a primeira visita demora
   ~30–60 s para acordar. Durante a partida, fica acordado.

### Opção 2 — Fly.io (Docker, região São Paulo)

1. Criar conta em fly.io e instalar o `flyctl` no computador.
2. Na pasta do projeto: `fly launch` (ele lê o `fly.toml`; confirme um nome
   de app único — troque `app = "minhocaria-online"` se já existir) e
   depois `fly deploy`.
3. Abrir `https://<nome-do-app>.fly.dev` no celular.
4. O Fly cobra por uso (máquina pequena sai barato, mas **não é grátis**
   como o Render free) — só com autorização do Bruno.

Em ambos: a plataforma injeta a variável `PORT` e o servidor escuta nela;
WebSocket funciona no mesmo endereço/porta do site (wss via HTTPS).

## Arquitetura

```text
shared/    simulação e dados compartilhados (servidor e cliente leem igual)
  constants.js  maps.js (6 mapas)  weapons.js (arsenal/esquemas)  sim.js
server/    server.js — HTTP estático + WebSocket + salas (única dep.: ws)
public/    cliente: HTML + Canvas 2D + JS vanilla, PWA paisagem, sem framework
tests/     sim.test.js · integration.test.js · screenshots.mjs
docs/      SPEC.md (protocolo completo) · referencias/ · screenshots/
```

- Servidor simula a partida a **30 Hz** (passo fixo) e manda **snapshot a
  15 Hz** + eventos imediatos (explosões, dano, mortes, turno). Cliente
  interpola entre snapshots; física nunca roda no celular (só partículas).
- Mundo de 2400×1350 unidades; terreno é máscara de células de 6 unidades
  (400×225 bytes) rasterizada igual nos dois lados a partir das formas dos
  mapas. Destruição = círculos removidos, transmitidos como eventos.
- Arte 100% vetorial/procedural em código (canvas), com terreno em cache
  offscreen — sem imagens pesadas para baixar.

## Protocolo (resumo)

JSON sobre WebSocket, campo `t`. Detalhes completos em `docs/SPEC.md`.

- Cliente → servidor: `create`, `join` (código), `rejoin` (token), `ready`,
  `config` (mapa/esquema, só anfitrião), `start`, `input` (mover/mirar/
  atirar/usar…), `rematch`, `leave`, `pong`.
- Servidor → cliente: `joined`, `lobby`, `error`, `start`, `snap` (15 Hz),
  `events`, `over` (resultados), `ping`.
- Só o jogador da vez tem inputs de ação aceitos; o servidor valida tudo.

## Limites de desempenho (critério de aceite)

- Snapshot médio **< 4 KiB** a 15 Hz (≈ < 60 KiB/s por cliente) — medido e
  impresso pelo teste de integração.
- Cliente: resolução interna adaptativa (teto 1280×720, DPR ≤ 1,5; cai se
  FPS < 45), partículas com pool e teto 160, terreno em cache com redesenho
  só da região destruída, pausa quando a aba está oculta.
- Servidor: Node ≥ 18, única dependência de runtime `ws`; imagem Docker
  `node:20-alpine` instalando só produção (`npm ci --omit=dev`).
- Saúde: `GET /healthz` para healthcheck de Docker/Render/Fly.

## Regras do projeto

- A cada passo: revisar e comparar com o vídeo, refazer o que não estiver
  igual, testar tudo — sem pressa. Checklist em `QA_COMPARACAO_VIDEO.md`.
- Só mudar/cortar o que não tiver necessidade ou pesar muito no celular
  mesmo otimizado, depois de tentar de tudo — e só com autorização do
  Bruno, registrada no QA. Nada silencioso.
- Sem emojis como ícones/arte: ícones e desenhos próprios.

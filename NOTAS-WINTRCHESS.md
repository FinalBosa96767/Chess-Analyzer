# Notas da investigação do WintrChess (bundles 174, 191, 497, 601, 676 e analysis)

- **A classificação roda no servidor.** O cliente envia a partida (árvore de lances) para
  `POST /api/analysis/analyse?brilliant=…&critical=…&theory=…` e recebe os rótulos prontos.
  O algoritmo de Brilliant/Critical/Theory NÃO está nos arquivos do navegador (e há sessão/captcha no fluxo).
- **Rótulos existentes:** brilliant, critical, best, excellent, okay, inaccuracy, mistake, blunder, theory, forced, risky.
- **NAGs de PGN usados por eles:** brilliant `$3` (!!), critical `$1` (!), inaccuracy `$6` (?!), mistake `$2` (?), blunder `$4` (??), risky `$5` (!?).
- **Critical exige 2+ linhas do motor** (a opção fica desativada com 1 linha) — mesma ideia do nosso Traiçoeiro (lance único que mantém a posição).
- **Fontes de avaliação:** Stockfish local e Lichess Cloud (`https://lichess.org/api/cloud-eval?fen=…&multiPv=N`, usando `pvs[].cp` ou `pvs[].mate`).
- **Importação:** API de partidas do Lichess (`/api/games/user/{usuário}?since=…&until=…&pgnInJson=true`, NDJSON).
- Nada disso foi copiado: o Chess Analyzer segue com critérios próprios.

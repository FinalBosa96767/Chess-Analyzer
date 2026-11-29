// play.js — jogar contra o Stockfish com nível selecionável e exportação de PGN.
const GLYPH = { k: "♚\uFE0E", q: "♛\uFE0E", r: "♜\uFE0E", b: "♝\uFE0E", n: "♞\uFE0E", p: "♟\uFE0E" };

// Elo: UCI_LimitStrength + UCI_Elo do Stockfish (faixa oficial 1320–3190, escala aproximada).
// Skill Level (0–20) para os níveis mais fracos. `ms` = tempo de pensar por lance.
export const LEVELS = [
  { id: "iniciante", name: "Iniciante", skill: 0, ms: 200 },
  { id: "facil", name: "Fácil", skill: 4, ms: 300 },
  { id: "e1350", name: "Casual · Elo ~1350", elo: 1350, ms: 500 },
  { id: "e1600", name: "Intermediário · Elo ~1600", elo: 1600, ms: 700 },
  { id: "e1900", name: "Clube · Elo ~1900", elo: 1900, ms: 900 },
  { id: "e2200", name: "Avançado · Elo ~2200", elo: 2200, ms: 1200 },
  { id: "e2500", name: "Mestre · Elo ~2500", elo: 2500, ms: 1500 },
  { id: "e2800", name: "Super GM · Elo ~2800", elo: 2800, ms: 2000 },
  { id: "max", name: "Máximo (sem limite)", ms: 3000 }
];

export function initPlay({ Chess, getEngineUrl }) {
  const $ = id => document.getElementById(id);
  let game = new Chess(), human = "w", flipped = false, selected = null;
  let busy = false, over = false, result = "*", token = 0, engine = null, cfgLevel = LEVELS[3], started = false;

  // ---------- navegação entre Análise e Jogar ----------
  const views = { analysis: $("top"), play: $("playView") };
  function showView(v) {
    for (const k of Object.keys(views)) views[k].hidden = k !== v;
    document.querySelectorAll("[data-view]").forEach(a => a.classList.toggle("active", a.dataset.view === v));
    $("viewToggleBtn").textContent = v === "play" ? "◧ Análise" : "♟ Jogar";
    if (v === "play" && !started) { started = true; newGame(); }
    window.scrollTo({ top: 0 });
  }
  document.querySelectorAll("a[data-view]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); showView(a.dataset.view); }));
  $("viewToggleBtn").onclick = () => showView(views.play.hidden ? "play" : "analysis");

  // ---------- configuração ----------
  $("playLevel").innerHTML = LEVELS.map(l => `<option value="${l.id}">${l.name}</option>`).join("");
  try {
    const saved = JSON.parse(localStorage.getItem("chessAnalyzerPlay") || "{}");
    if (LEVELS.some(l => l.id === saved.level)) $("playLevel").value = saved.level; else $("playLevel").value = "e1600";
    if (saved.color) $("playColor").value = saved.color;
  } catch { $("playLevel").value = "e1600"; }
  const chosenLevel = () => LEVELS.find(l => l.id === $("playLevel").value) || LEVELS[3];

  // ---------- motor (Worker próprio, independente da análise) ----------
  function onEngineLine(ev) {
    const line = String(ev.data);
    if (line.startsWith("bestmove") && engine?.resolve) {
      const r = engine.resolve; engine.resolve = null; r(line.split(/\s+/)[1]);
    }
  }
  function ensureEngine() {
    if (engine) return engine.ready;
    const url = getEngineUrl() || new URL("./stockfish-19-lite-single.js", import.meta.url).href;
    const w = new Worker(url);
    const eng = engine = { w, resolve: null, pending: null, ready: null };
    eng.ready = new Promise((resolve, reject) => {
      const fail = msg => { clearTimeout(t); if (engine === eng) engine = null; try { w.terminate(); } catch {} reject(new Error(msg)); };
      const t = setTimeout(() => fail("O Stockfish não respondeu."), 30000);
      w.onerror = e => fail(e.message || "Não foi possível iniciar o Stockfish.");
      w.onmessage = ev => {
        const line = String(ev.data);
        if (line === "uciok") { w.postMessage("setoption name Hash value 32"); w.postMessage("isready"); }
        else if (line === "readyok") { clearTimeout(t); w.onmessage = onEngineLine; resolve(); }
      };
      w.postMessage("uci");
    });
    return eng.ready;
  }
  function engineMove(fen, lv) {
    const p = new Promise(resolve => {
      engine.resolve = resolve;
      const w = engine.w;
      w.postMessage(`setoption name UCI_LimitStrength value ${lv.elo ? "true" : "false"}`);
      if (lv.elo) w.postMessage(`setoption name UCI_Elo value ${lv.elo}`);
      w.postMessage(`setoption name Skill Level value ${lv.skill ?? 20}`);
      w.postMessage("position fen " + fen);
      w.postMessage(`go movetime ${lv.ms}`);
    });
    engine.pending = p;
    return p;
  }
  async function halt() {
    token++;
    if (busy && engine?.pending) { engine.w.postMessage("stop"); await engine.pending.catch(() => {}); }
    busy = false;
  }

  // ---------- fluxo da partida ----------
  async function newGame() {
    if (game.history().length && !over && !confirm("Começar uma nova partida? A atual será perdida (copie o PGN antes, se quiser).")) return;
    await halt();
    cfgLevel = chosenLevel();
    let color = $("playColor").value;
    if (color === "r") color = Math.random() < 0.5 ? "w" : "b";
    human = color; flipped = human === "b";
    game = new Chess(); over = false; result = "*"; selected = null;
    $("playPromo").hidden = true;
    try { localStorage.setItem("chessAnalyzerPlay", JSON.stringify({ level: cfgLevel.id, color: $("playColor").value })); } catch {}
    if (engine) engine.w.postMessage("ucinewgame");
    render();
    engineTurn();
  }

  function finish(res, msg) { over = true; result = res; setStatus(msg); }
  function checkEnd() {
    if (game.isCheckmate()) {
      const winner = game.turn() === "w" ? "b" : "w";
      finish(winner === "w" ? "1-0" : "0-1", winner === human ? "Xeque-mate! Você venceu. 🎉" : "Xeque-mate. O Stockfish venceu.");
    } else if (game.isStalemate()) finish("1/2-1/2", "Empate por afogamento.");
    else if (game.isInsufficientMaterial()) finish("1/2-1/2", "Empate por material insuficiente.");
    else if (game.isThreefoldRepetition()) finish("1/2-1/2", "Empate por tripla repetição.");
    else if (game.isDraw()) finish("1/2-1/2", "Empate (regra dos 50 lances).");
    return over;
  }

  async function engineTurn() {
    if (over || game.turn() === human) return;
    const my = token;
    busy = true; selected = null; render();
    try {
      await ensureEngine();
      if (my !== token) return;
      const uci = await Promise.race([
        engineMove(game.fen(), cfgLevel),
        new Promise((_, rej) => setTimeout(() => rej(new Error("tempo esgotado")), cfgLevel.ms + 20000))
      ]);
      if (my !== token) return;
      if (!uci || uci === "(none)") throw new Error("o motor não devolveu um lance");
      game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      busy = false;
      checkEnd();
    } catch (e) {
      if (my === token) {
        busy = false;
        if (engine) { try { engine.w.terminate(); } catch {} engine = null; }
        setStatus("Erro no Stockfish: " + e.message + ". Toque em Desfazer ou Novo jogo para tentar de novo.");
      }
    }
    if (my === token) render();
  }

  function commit(from, to, promotion) {
    game.move({ from, to, promotion });
    selected = null; $("playPromo").hidden = true;
    checkEnd(); render();
    engineTurn();
  }
  function showPromo(from, to) {
    const box = $("playPromo"); box.innerHTML = "";
    for (const p of ["q", "r", "b", "n"]) {
      const b = document.createElement("button");
      b.type = "button"; b.className = `promo-btn piece-${human === "w" ? "white" : "black"}`;
      b.textContent = GLYPH[p]; b.setAttribute("aria-label", { q: "Dama", r: "Torre", b: "Bispo", n: "Cavalo" }[p]);
      b.onclick = () => commit(from, to, p);
      box.append(b);
    }
    const x = document.createElement("button");
    x.type = "button"; x.className = "promo-cancel"; x.textContent = "✕";
    x.onclick = () => { box.hidden = true; selected = null; render(); };
    box.append(x); box.hidden = false;
  }
  function onSquare(name) {
    if (over || busy || game.turn() !== human) return;
    const p = game.get(name);
    if (!selected) { if (p && p.color === human) { selected = name; render(); } return; }
    if (name === selected) { selected = null; render(); return; }
    if (p && p.color === human) { selected = name; render(); return; }
    const legal = game.moves({ square: selected, verbose: true }).filter(m => m.to === name);
    if (!legal.length) { selected = null; render(); return; }
    if (legal.some(m => m.promotion)) { showPromo(selected, name); return; }
    commit(selected, name);
  }

  // ---------- desenho ----------
  function setStatus(text) { $("playStatus").textContent = text; }
  function render() {
    const el = $("playBoard"); el.innerHTML = "";
    const hist = game.history({ verbose: true }), last = hist[hist.length - 1];
    const myTurn = !over && !busy && game.turn() === human;
    const hints = new Map((selected && myTurn ? game.moves({ square: selected, verbose: true }) : []).map(m => [m.to, m]));
    const check = game.isCheck() ? game.turn() : null;
    const order = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
    const board = game.board();
    order.forEach((r, ri) => order.forEach((f, ci) => {
      const name = "abcdefgh"[f] + (8 - r), p = board[r][f];
      const sq = document.createElement("div");
      sq.className = `square ${(f + r) % 2 === 0 ? "light" : "dark"}`;
      sq.dataset.square = name;
      sq.setAttribute("role", "button");
      sq.setAttribute("aria-label", p ? `${name}, ${{ p: "peão", n: "cavalo", b: "bispo", r: "torre", q: "dama", k: "rei" }[p.type]} ${p.color === "w" ? "branco" : "preto"}` : name);
      if (last && last.from === name) sq.classList.add("last-from");
      if (last && last.to === name) sq.classList.add("last-to");
      if (selected === name) sq.classList.add("selected");
      if (hints.has(name)) sq.classList.add(p || hints.get(name).flags.includes("e") ? "hint-capture" : "hint-move");
      if (check && p && p.type === "k" && p.color === check) sq.classList.add("in-check");
      if (p) {
        const s = document.createElement("span");
        s.className = `piece piece-${p.color === "w" ? "white" : "black"}`; s.textContent = GLYPH[p.type];
        sq.append(s);
      }
      if (ri === 7) { const i = document.createElement("i"); i.className = "coord-file"; i.textContent = "abcdefgh"[f]; sq.append(i); }
      if (ci === 0) { const i = document.createElement("i"); i.className = "coord-rank"; i.textContent = String(8 - r); sq.append(i); }
      sq.onclick = () => onSquare(name);
      el.append(sq);
    }));

    const youColor = human === "w" ? "brancas" : "pretas", sfColor = human === "w" ? "pretas" : "brancas";
    $("playOpp").textContent = `Stockfish · ${cfgLevel.name}`; $("playOppMeta").textContent = sfColor;
    $("playMe").textContent = "Você"; $("playMeMeta").textContent = youColor;
    $("playOppAvatar").textContent = "♚"; $("playMeAvatar").textContent = "♔";
    $("playOppAvatar").className = `player-avatar ${human === "w" ? "black-avatar" : "white-avatar"}`;
    $("playMeAvatar").className = `player-avatar ${human === "w" ? "white-avatar" : "black-avatar"}`;

    if (!over) setStatus(busy ? "Stockfish está pensando…" : `${game.isCheck() ? "Xeque! " : ""}Sua vez (${youColor}).`);
    const h = game.history();
    $("playMoves").innerHTML = h.length ? h.reduce((html, san, i) => html + (i % 2 === 0 ? `<span class="pm-no">${i / 2 + 1}.</span>` : "") + `<span>${san}</span>` + (i % 2 === 0 && i === h.length - 1 ? "<span></span>" : ""), "") : '<span class="empty">Os lances aparecerão aqui.</span>';
    $("playMoves").scrollTop = $("playMoves").scrollHeight;
    const has = h.length > 0;
    for (const id of ["playPgnCopy", "playPgnDownload", "playPgnAnalyze"]) $(id).disabled = !has;
    $("playUndo").disabled = !has; $("playResign").disabled = !has || over;
  }

  // ---------- PGN ----------
  function buildPgn() {
    const lv = cfgLevel, engName = `Stockfish (${lv.name})`, eng = lv.elo ? String(lv.elo) : "?";
    game.header(
      "Event", "Partida contra o Stockfish", "Site", "Chess Analyzer",
      "Date", new Date().toISOString().slice(0, 10).replace(/-/g, "."), "Round", "-",
      "White", human === "w" ? "Você" : engName, "Black", human === "w" ? engName : "Você",
      "Result", over ? result : "*",
      "WhiteElo", human === "w" ? "?" : eng, "BlackElo", human === "w" ? eng : "?", "TimeControl", "-"
    );
    return game.pgn();
  }
  $("playPgnCopy").onclick = async () => {
    const pgn = buildPgn();
    try { await navigator.clipboard.writeText(pgn); setStatus("PGN copiado."); }
    catch { window.prompt("Copie o PGN:", pgn); }
  };
  $("playPgnDownload").onclick = () => {
    const url = URL.createObjectURL(new Blob([buildPgn()], { type: "application/x-chess-pgn" }));
    const a = document.createElement("a");
    a.href = url; a.download = `partida-stockfish-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.pgn`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $("playPgnAnalyze").onclick = () => {
    $("pgnInput").value = buildPgn();
    showView("analysis");
    $("loadBtn").click();
    setTimeout(() => { if (!$("analyzeBtn").disabled) $("analyzeBtn").click(); }, 500);
  };

  // ---------- botões ----------
  $("playNew").onclick = newGame;
  $("playFlip").onclick = () => { flipped = !flipped; render(); };
  $("playUndo").onclick = async () => {
    await halt();
    if (!game.history().length) return;
    over = false; result = "*"; $("playPromo").hidden = true; selected = null;
    game.undo();
    if (game.turn() !== human && game.history().length) game.undo();
    render();
    engineTurn();
  };
  $("playResign").onclick = async () => {
    if (over || !confirm("Desistir da partida?")) return;
    await halt();
    finish(human === "w" ? "0-1" : "1-0", "Você desistiu."); render();
  };
}

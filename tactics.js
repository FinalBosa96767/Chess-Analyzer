// tactics.js — diagnóstico tático sem dependências (roda no navegador e no Node).
// Cada tática só é apontada quando a linha do motor confirma ganho de material ou mate.
const SV = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };   // valores para trocas (SEE)
const MV = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };     // valores de material
const NAME = { p: "peão", n: "cavalo", b: "bispo", r: "torre", q: "dama", k: "rei" };
const ART = { p: "o", n: "o", b: "o", r: "a", q: "a", k: "o" };
const the = t => `${ART[t]} ${NAME[t]}`;
const cap = s => s[0].toUpperCase() + s.slice(1);
const pts = g => `${g} ponto${g === 1 ? "" : "s"}`;
const opp = c => (c === "w" ? "b" : "w");
const col = ch => (ch === ch.toUpperCase() ? "w" : "b");
const typ = ch => ch.toLowerCase();
const file = i => i & 7, rank = i => i >> 3;
export const sqName = i => "abcdefgh"[i & 7] + ((i >> 3) + 1);
export const sqIdx = s => "abcdefgh".indexOf(s[0]) + 8 * (Number(s[1]) - 1);

const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KG = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]], DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

export function parseFen(fen) {
  const [rows, turn = "w"] = fen.split(" ");
  const b = Array(64).fill(null);
  rows.split("/").forEach((row, r) => {
    let f = 0;
    for (const ch of row) { if (/\d/.test(ch)) f += Number(ch); else { b[(7 - r) * 8 + f] = ch; f++; } }
  });
  return { b, turn };
}

// Casas atacadas pela peça em `s` (inclui casas com peças próprias, como "defesa").
export function attacksFrom(b, s) {
  const ch = b[s]; if (!ch) return [];
  const t = typ(ch), f = file(s), r = rank(s), out = [];
  const add = (ff, rr) => { if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) out.push(rr * 8 + ff); };
  if (t === "p") { const d = col(ch) === "w" ? 1 : -1; add(f - 1, r + d); add(f + 1, r + d); }
  else if (t === "n") KN.forEach(([a, d]) => add(f + a, r + d));
  else if (t === "k") KG.forEach(([a, d]) => add(f + a, r + d));
  else {
    const dirs = t === "r" ? ORTHO : t === "b" ? DIAG : [...ORTHO, ...DIAG];
    for (const [a, d] of dirs) {
      let ff = f + a, rr = r + d;
      while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const q = rr * 8 + ff; out.push(q); if (b[q]) break; ff += a; rr += d; }
    }
  }
  return out;
}

export const attackers = (b, to, c) => {
  const res = [];
  for (let s = 0; s < 64; s++) if (b[s] && col(b[s]) === c && attacksFrom(b, s).includes(to)) res.push(s);
  return res;
};

// Troca estática: saldo de material para quem captura em `to` com a peça de `from`.
export function see(b0, from, to) {
  const b = b0.slice(), attacker = b[from];
  const captured = b[to] ? SV[typ(b[to])] : 0;
  b[from] = null; b[to] = attacker;
  return captured - seeRec(b, to, opp(col(attacker)), SV[typ(attacker)]);
}
function seeRec(b, to, side, target) {
  let aSq = -1, av = 1e9;
  for (const s of attackers(b, to, side)) { const v = SV[typ(b[s])]; if (v < av) { av = v; aSq = s; } }
  if (aSq < 0) return 0;
  const piece = b[aSq], nb = b.slice();
  nb[aSq] = null; nb[to] = piece;
  return Math.max(0, target - seeRec(nb, to, opp(side), SV[typ(piece)]));
}

// Aplica um lance UCI (sem validar legalidade: vem do motor).
export function apply(pos, uci) {
  const b = pos.b.slice(), from = sqIdx(uci.slice(0, 2)), to = sqIdx(uci.slice(2, 4));
  const piece = b[from], c = col(piece), t = typ(piece);
  let captured = b[to];
  if (t === "p" && file(from) !== file(to) && !captured) { const q = rank(from) * 8 + file(to); captured = b[q]; b[q] = null; }
  b[from] = null; b[to] = piece;
  if (uci[4]) b[to] = c === "w" ? uci[4].toUpperCase() : uci[4];
  if (t === "k" && Math.abs(file(to) - file(from)) === 2) {
    const r = rank(from);
    if (file(to) > file(from)) { b[r * 8 + 5] = b[r * 8 + 7]; b[r * 8 + 7] = null; } else { b[r * 8 + 3] = b[r * 8]; b[r * 8] = null; }
  }
  return { pos: { b, turn: opp(c) }, from, to, piece, captured, color: c };
}

export function simulate(pos, pv, n) {
  let p = pos; const steps = [];
  for (const u of pv.slice(0, n)) { const s = apply(p, u); steps.push(s); p = s.pos; }
  return { pos: p, steps };
}

const mat = (b, c) => b.reduce((s, ch) => s + (ch ? (col(ch) === c ? 1 : -1) * MV[typ(ch)] : 0), 0);
const kingSq = (b, c) => b.findIndex(ch => ch === (c === "w" ? "K" : "k"));

// Ganho de material de `c` (que joga primeiro em `pv`) ao fim de até 6 plies.
function gainFor(pos, pv, c) {
  let n = Math.min(pv.length, 6);
  if (n % 2 === 1 && n > 1) n--;
  if (n >= 2) return mat(simulate(pos, pv, n).pos.b, c) - mat(pos.b, c);
  const M = apply(pos, pv[0]);
  return M.captured ? see(pos.b, M.from, M.to) : 0;
}

// Alvos de um garfo: a peça em `sq` ataca ≥2 alvos valiosos e não pode ser capturada com lucro.
export function forkTargets(b, sq, c) {
  const e = opp(c), att = attackers(b, sq, e);
  if (att.length) { const lva = att.reduce((m, s) => (SV[typ(b[s])] < SV[typ(b[m])] ? s : m)); if (see(b, lva, sq) > 0) return []; }
  const out = [];
  for (const s of attacksFrom(b, sq)) {
    const ch = b[s]; if (!ch || col(ch) !== e) continue;
    const t = typ(ch);
    if (t === "k" || (SV[t] >= 3 && see(b, sq, s) > 0)) out.push({ t, sq: s });
  }
  return out;
}

export function pinOrSkewer(b, sq, c) {
  const t = typ(b[sq]); if (!"brq".includes(t)) return null;
  const dirs = t === "r" ? ORTHO : t === "b" ? DIAG : [...ORTHO, ...DIAG];
  for (const [df, dr] of dirs) {
    const found = [];
    for (let f = file(sq) + df, r = rank(sq) + dr; f >= 0 && f < 8 && r >= 0 && r < 8 && found.length < 2; f += df, r += dr) {
      const s = r * 8 + f, ch = b[s];
      if (ch) { if (col(ch) === c) break; found.push({ t: typ(ch), sq: s }); }
    }
    if (found.length < 2) continue;
    const [A, B] = found;
    if (B.t === "k" && A.t !== "k") return { k: "cravada", a: A, b: B };
    if ((A.t === "k" || A.t === "q") && SV[B.t] >= 3 && SV[B.t] < SV[A.t]) return { k: "espetada", a: A, b: B };
    if (B.t !== "k" && SV[B.t] >= 5 && SV[B.t] > SV[A.t]) return { k: "cravada", a: A, b: B };
  }
  return null;
}

// Ataque descoberto: uma peça de longo alcance (que não se moveu) ganha um novo alvo.
export function discovered(b0, b1, from, c) {
  const e = opp(c);
  for (let s = 0; s < 64; s++) {
    const ch = b1[s];
    if (!ch || col(ch) !== c || s === from || !"brq".includes(typ(ch)) || b0[s] !== ch) continue;
    const before = new Set(attacksFrom(b0, s));
    for (const t of attacksFrom(b1, s)) {
      if (before.has(t) || !b1[t] || col(b1[t]) !== e) continue;
      const tt = typ(b1[t]);
      if (tt === "k" || (SV[tt] >= 3 && see(b1, s, t) > 0)) return { k: "descoberto", slider: typ(ch), sq: s, target: tt, tsq: t };
    }
  }
  return null;
}

export function tacticOf(pos, uci) {
  const M = apply(pos, uci), c = M.color, list = [];
  if (M.captured && see(pos.b, M.from, M.to) > 0) list.push({ k: "captura", t: typ(M.captured), sq: M.to });
  const f = forkTargets(M.pos.b, M.to, c);
  if (f.length >= 2) list.push({ k: "garfo", att: typ(M.piece), sq: M.to, targets: f });
  const d = discovered(pos.b, M.pos.b, M.from, c); if (d) list.push(d);
  const p = pinOrSkewer(M.pos.b, M.to, c); if (p) list.push(p);
  return { M, list };
}

// Padrão do mate no fim da linha (o lado `matedColor` leva o mate em `n`).
export function matePattern(pos, pv, n, matedColor) {
  const need = 2 * n - 1;
  if (pv.length < need) return "geral";
  const { pos: end, steps } = simulate(pos, pv, need), last = steps[steps.length - 1];
  const k = kingSq(end.b, matedColor); if (k < 0) return "geral";
  const nbrs = KG.map(([a, d]) => [file(k) + a, rank(k) + d]).filter(([f, r]) => f >= 0 && f < 8 && r >= 0 && r < 8).map(([f, r]) => r * 8 + f);
  const own = s => end.b[s] && col(end.b[s]) === matedColor;
  if (typ(last.piece) === "n" && nbrs.every(own)) return "sufocado";
  const home = matedColor === "w" ? 0 : 7;
  if (rank(k) === home && "rq".includes(typ(last.piece)) && rank(last.to) === home
      && nbrs.filter(s => rank(s) === (home === 0 ? 1 : 6)).every(own)) return "ultima-fileira";
  return "geral";
}

const THEME = { garfo: "Garfo", descoberto: "Ataque descoberto", cravada: "Cravada", espetada: "Espetada", captura: "Peça solta" };
const targets = ts => ts.map(x => `${the(x.t)} em ${sqName(x.sq)}`).join(" e ");
const HOW = {
  garfo: ["Antes de jogar, procure casas onde um cavalo ou a dama do adversário atacariam duas peças suas; afaste ou troque a peça perigosa e treine quebra-cabeças de garfo.",
          "Treine reconhecer garfos: lances em que uma só peça ataca duas ao mesmo tempo, sobretudo cavalos e damas."],
  descoberto: ["Antes de mover uma peça, veja se ela está na frente de uma torre, bispo ou dama adversária: ao sair, ela pode liberar um ataque.",
               "Procure peças suas alinhadas atrás de outra: mover a da frente com ameaça libera o ataque da de trás."],
  cravada: ["Evite deixar peças alinhadas com o rei ou a dama diante de bispos, torres ou damas adversárias; desfaça a cravada ou proteja a peça.",
            "Procure alinhar suas peças longas com o rei ou a dama adversária: peças cravadas não podem se defender bem."],
  espetada: ["Cuidado com rei ou dama alinhados com outra peça valiosa; saia da linha antes que seja forçado a se mover.",
             "Procure atacar o rei ou a dama quando há uma peça valiosa logo atrás da mesma linha."],
  captura: [null, "Antes de decidir, liste todas as capturas, xeques e ameaças (suas e do adversário): a melhor jogada costuma estar entre elas."]
};

function describe(it, sof, best, line, gain) {
  const g = sof ? `Linha: ${line} (−${pts(gain)}).` : `(+${pts(gain)})`;
  switch (it.k) {
    case "garfo": return sof ? `${cap(the(it.att))} do adversário em ${sqName(it.sq)} ataca ${targets(it.targets)} ao mesmo tempo (garfo). ${g}`
                            : `Havia um garfo: ${best} atacava ${targets(it.targets)} ao mesmo tempo ${g}`;
    case "descoberto": return sof ? `Ataque descoberto: ${the(it.slider)} do adversário em ${sqName(it.sq)} passou a atacar ${the(it.target)} em ${sqName(it.tsq)}. ${g}`
                                  : `Havia um ataque descoberto com ${best}: ${the(it.slider)} em ${sqName(it.sq)} passaria a atacar ${the(it.target)} em ${sqName(it.tsq)} ${g}`;
    case "cravada": return sof ? `Cravada: ${the(it.a.t)} em ${sqName(it.a.sq)} não pode se mover sem expor ${the(it.b.t)} em ${sqName(it.b.sq)}. ${g}`
                               : `Havia uma cravada com ${best}: ${the(it.a.t)} em ${sqName(it.a.sq)} não poderia se mover sem expor ${the(it.b.t)} em ${sqName(it.b.sq)} ${g}`;
    case "espetada": return sof ? `Espetada: ao se mover, ${the(it.a.t)} em ${sqName(it.a.sq)} deixa ${the(it.b.t)} em ${sqName(it.b.sq)} atacado logo atrás. ${g}`
                                : `Havia uma espetada com ${best}: ao se mover, ${the(it.a.t)} em ${sqName(it.a.sq)} deixaria ${the(it.b.t)} em ${sqName(it.b.sq)} atacado ${g}`;
    default: return `Você podia ganhar ${the(it.t)} em ${sqName(it.sq)} com ${best} ${g}`;
  }
}
const cause = (it, sof, text) => ({ area: "TÁTICA", theme: `${THEME[it.k]} · ${sof ? "sofrido" : "perdido"}`, why: text, how: HOW[it.k][sof ? 0 : 1] });

const FEAT = {
  roque: ["Roque", "o roque, que protege o rei e ativa a torre", "Role cedo para proteger o rei e conectar as torres."],
  troca: ["Trocas", "uma captura/troca que favorecia você", "Quando uma troca simplifica uma vantagem ou melhora sua estrutura, faça-a."],
  xeque: ["Iniciativa", "um xeque que ganhava tempo", "Verifique xeques e capturas antes de lances tranquilos."],
  desenvolver: ["Desenvolvimento", "desenvolver uma peça ainda parada", "Desenvolva todas as peças menores antes de iniciar ataques."],
  centro: ["Centro", "disputar o centro", "Dispute o centro com peões e peças antes de partir para os flancos."],
  melhorar: ["Plano", "melhorar a posição das suas peças", ""]
};
const PHASE = {
  abertura: ["ABERTURA", "Siga os princípios: controle o centro, desenvolva as peças, role cedo e evite mover a mesma peça duas vezes sem necessidade."],
  final: ["FINAIS", "Ative o rei, avance peões passados e procure trocas que favorecem você; revise finais básicos."],
  meio: ["MEIO-JOGO", "Melhore sua peça pior colocada, cuide do rei e compare 2 ou 3 lances candidatos antes de decidir."]
};

function positional(c, P0) {
  const pieces = P0.b.filter(ch => ch && !"pPkK".includes(ch)).length;
  const phase = pieces <= 6 ? "final" : c.ply < 20 ? "abertura" : "meio";
  let feat = "melhorar";
  if (c.bestUci) {
    const BM = apply(P0, c.bestUci), t = typ(BM.piece);
    if (t === "k" && Math.abs(file(BM.to) - file(BM.from)) === 2) feat = "roque";
    else if (BM.captured) feat = "troca";
    else if (attackers(BM.pos.b, kingSq(BM.pos.b, opp(BM.color)), BM.color).length) feat = "xeque";
    else if (t === "p" && [3, 4].includes(file(BM.to)) && [3, 4].includes(rank(BM.to))) feat = "centro";
    else if ("nb".includes(t) && rank(BM.from) === (BM.color === "w" ? 0 : 7)) feat = "desenvolver";
  }
  const [theme, whyFeat, howFeat] = FEAT[feat];
  const slipped = c.preWin >= 65 && c.postWin < c.preWin - 5;
  return {
    area: PHASE[phase][0], theme,
    why: `Seu lance reduziu a chance de vitória de ${Math.round(c.preWin)}% para ${Math.round(c.postWin)}%, sem perder material imediato.${c.bestSan ? ` O motor preferia ${c.bestSan}, ${whyFeat}.` : ""}${slipped ? " Você estava melhor e a vantagem escapou." : ""}`,
    how: `${howFeat ? howFeat + " " : ""}${PHASE[phase][1]}${slipped ? " Com vantagem, simplifique: troque peças e proteja o rei." : ""}`.trim()
  };
}

// c: { fenBefore, fenAfter, uci, color, pre, post, loss, preWin, postWin, isBest, bestUci, bestSan, ply, san(fen, pv, n) }
export function diagnose(c) {
  const me = c.color, e = opp(me), out = [];
  const P0 = parseFen(c.fenBefore), A = apply(P0, c.uci), P1 = A.pos;
  const rl = c.post?.lines?.[0], reply = c.post?.best;

  // 1) O que o adversário ganhou depois do lance
  if (rl?.pv?.length && reply) {
    const line = c.san(c.fenAfter, rl.pv, 4);
    if (rl.score?.type === "mate" && rl.score.value > 0) {
      const n = rl.score.value, pat = matePattern(P1, rl.pv, n, me);
      const label = { "ultima-fileira": "mate na última fileira (o rei não tinha casa de fuga)", sufocado: "mate sufocado (rei cercado pelas próprias peças)", geral: "mate" }[pat];
      out.push({
        area: "SEGURANÇA DO REI",
        theme: pat === "ultima-fileira" ? "Mate na última fileira" : pat === "sufocado" ? "Mate sufocado" : "Mate sofrido",
        why: `Seu lance permitiu um ${label} em ${n}: ${c.san(c.fenAfter, rl.pv, 2 * n - 1)}.`,
        how: pat === "ultima-fileira" ? "Crie uma casa de fuga para o rei (um lance de peão como h3 ou h6) e não deixe a última fileira sem defesa."
          : pat === "sufocado" ? "Cuidado com cavalos adversários perto de um rei cercado pelas próprias peças; abra espaço para ele."
          : "Antes de mover peças perto do rei, procure xeques e ameaças de mate do adversário e mantenha defensores por perto."
      });
    } else {
      const gain = gainFor(P1, rl.pv, e), R = apply(P1, reply);
      if (gain >= 1) {
        if (R.captured && see(P1.b, R.from, R.to) > 0) {
          const t = typ(R.captured), sq = sqName(R.to);
          const same = P0.b[R.from] === P1.b[R.from] && P0.b[R.to] === P1.b[R.to];
          if (R.to === A.to) out.push({ area: "TÁTICA", theme: "Peça em prise",
            why: `A casa ${sq} estava atacada: depois de ${line}, você perde ${pts(gain)} de material.`,
            how: "Antes de soltar a peça, conte atacantes e defensores da casa de destino. Se houver mais atacantes do que defensores, escolha outra casa." });
          else if (same && see(P0.b, R.from, R.to) > 0) out.push({ area: "TÁTICA", theme: "Ameaça ignorada",
            why: `O adversário já ameaçava capturar ${the(t)} em ${sq} e seu lance não resolveu a ameaça: ${line} (−${pts(gain)}).`,
            how: "A cada lance, antes de jogar, pergunte: o que meu adversário quer fazer agora? Procure capturas, xeques e ameaças dele." });
          else out.push({ area: "TÁTICA", theme: "Defesa abandonada",
            why: `${cap(the(t))} em ${sq} ficou sem proteção depois do seu lance: ${line} (−${pts(gain)}).`,
            how: "Antes de mover uma peça, veja quem ela protege ou bloqueia. Peças que defendem outras não deveriam sair sem motivo." });
        } else {
          const it = tacticOf(P1, reply).list.find(x => x.k !== "captura");
          out.push(it ? cause(it, true, describe(it, true, "", line, gain))
            : { area: "TÁTICA", theme: "Troca desfavorável",
                why: `A linha principal do motor mostra você perdendo ${pts(gain)} de material: ${line}.`,
                how: "Antes de iniciar uma troca ou captura, calcule até o fim quem captura por último e confira se não ficará com menos material." });
        }
      }
    }
  }

  // 2) O que o jogador deixou passar
  const pl = c.pre?.lines?.[0];
  if (!c.isBest && c.bestUci && pl?.pv?.length && c.loss >= 5) {
    if (pl.score?.type === "mate" && pl.score.value > 0) {
      const n = pl.score.value, pat = matePattern(P0, pl.pv, n, e);
      out.push({ area: "TÁTICA", theme: "Mate perdido",
        why: `Havia mate em ${n} com ${c.san(c.fenBefore, pl.pv, 2 * n - 1)}${pat === "ultima-fileira" ? " (mate na última fileira)" : pat === "sufocado" ? " (mate sufocado)" : ""}.`,
        how: "Procure sempre os xeques primeiro e treine padrões de mate: última fileira, sufocado e corredor." });
    } else {
      const gain = gainFor(P0, pl.pv, me);
      if (gain >= 1) {
        const order = ["captura", "garfo", "descoberto", "cravada", "espetada"];
        const list = tacticOf(P0, c.bestUci).list.sort((x, y) => order.indexOf(x.k) - order.indexOf(y.k));
        out.push(list.length ? cause(list[0], false, describe(list[0], false, c.bestSan, "", gain))
          : { area: "TÁTICA", theme: "Material · perdido",
              why: `Havia um ganho de ${pts(gain)} de material em ${c.san(c.fenBefore, pl.pv, 4)}.`,
              how: HOW.captura[1] });
      }
    }
  }

  return out.length ? out : [positional(c, P0)];
}

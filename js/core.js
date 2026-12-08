/*! Chess Game Reviewer: review core.
 * Move classification, accuracy, opening book, PGN helpers and a small UCI driver.
 * Browser: sets window.makeCore(Chess) (and window.Core if Chess is already loaded). Node: require('./core.js')(Chess).
 */
(function (root) {
  'use strict';

  function factory(Chess) {
    var VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    var ORDER = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
    var NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
    var MATE = 100000;
    var CLASSES = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder', 'forced'];
    var LABEL = {
      brilliant: 'Brilliant', great: 'Great', best: 'Best', excellent: 'Excellent', good: 'Good', book: 'Book',
      inaccuracy: 'Inaccuracy', mistake: 'Mistake', miss: 'Miss', blunder: 'Blunder', forced: 'Forced'
    };

    /* ---------- scores (all stored as centipawns from White's side; mates as +-(MATE - n)) ---------- */
    function toWhiteCp(type, v, stm) {
      var cp = type === 'mate' ? (v > 0 ? MATE - v : v < 0 ? -MATE - v : -MATE) : v;
      return stm === 'w' ? cp : -cp;
    }
    function isMate(cp) { return Math.abs(cp) > MATE - 1000; }
    function mateIn(cp) { return MATE - Math.abs(cp); }
    function winPct(cp) {
      if (isMate(cp)) return cp > 0 ? 100 : 0;
      var c = Math.max(-1000, Math.min(1000, cp));
      return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
    }
    function ep(cp, color) { var w = winPct(cp) / 100; return color === 'w' ? w : 1 - w; }
    function fmtEval(cp) {
      if (cp == null) return '';
      if (isMate(cp)) {
        var n = mateIn(cp);
        if (n === 0) return cp > 0 ? '1-0' : '0-1';
        return (cp > 0 ? 'M' : '-M') + n;
      }
      var p = cp / 100;
      if (Math.abs(p) < 0.05) return '0.0';
      return (p > 0 ? '+' : '−') + Math.abs(p).toFixed(Math.abs(p) >= 10 ? 0 : 1);
    }
    function moveAccuracy(before, after) {
      if (after >= before) return 100;
      var raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411;
      return Math.max(0, Math.min(100, raw + 1));
    }

    /* ---------- small chess helpers ---------- */
    function other(c) { return c === 'w' ? 'b' : 'w'; }
    function uciObj(u) { return { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.length > 4 ? u[4] : 'q' }; }
    function tryMove(c, u) { try { return c.move(uciObj(u)); } catch (e) { return null; } }
    function balance(c, color) {
      var b = c.board(), s = 0;
      for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
        var p = b[r][f];
        if (p) s += (p.color === color ? 1 : -1) * VAL[p.type];
      }
      return s;
    }
    function piecesOf(c, color) {
      var out = [], b = c.board();
      for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
        var p = b[r][f];
        if (p && p.color === color) out.push({ sq: p.square, type: p.type });
      }
      return out;
    }
    function pvSans(fen, pv, max) {
      var c = new Chess(fen), out = [];
      for (var i = 0; i < pv.length && i < max; i++) { var m = tryMove(c, pv[i]); if (!m) break; out.push(m.san); }
      return out;
    }

    /* Static exchange: what the side to move wins by capturing on sq with best play (>= 0). */
    function seeSquare(c, sq, depth) {
      if (depth > 10) return 0;
      var target = c.get(sq);
      if (!target) return 0;
      var att = c.attackers(sq, c.turn());
      if (!att.length) return 0;
      att.sort(function (a, b) { return ORDER[c.get(a).type] - ORDER[c.get(b).type]; });
      for (var i = 0; i < att.length; i++) {
        var mv;
        try { mv = c.move({ from: att[i], to: sq, promotion: 'q' }); } catch (e) { continue; }
        var gain = VAL[target.type] + (mv.promotion ? VAL[mv.promotion] - 1 : 0);
        var v = gain - seeSquare(c, sq, depth + 1);
        c.undo();
        return Math.max(0, v);
      }
      return 0;
    }

    /* What the opponent could win right now if it were their turn (null move). */
    function riskBefore(fen, sq) {
      var f = fen.split(' ');
      f[1] = f[1] === 'w' ? 'b' : 'w';
      f[3] = '-';
      var c;
      try { c = new Chess(f.join(' ')); } catch (e) { return 0; }
      return seeSquare(c, sq, 0);
    }

    /* Does the move give up material? Only material newly put at risk counts, so ignoring a
       piece that was already hanging is not a sacrifice. net = material put at risk minus what the move took. */
    function sacrifice(fen, uci) {
      var c = new Chess(fen), mover = c.turn();
      var mv = tryMove(c, uci);
      if (!mv) return { net: 0 };
      var gained = (mv.captured ? VAL[mv.captured] : 0) + (mv.promotion ? VAL[mv.promotion] - 1 : 0);
      var worst = 0, piece = null, sq = null;
      var mine = piecesOf(c, mover);
      for (var i = 0; i < mine.length; i++) {
        if (VAL[mine[i].type] < 3) continue;
        var l = seeSquare(c, mine[i].sq, 0);
        if (l > 0 && mine[i].sq !== mv.to) l -= riskBefore(fen, mine[i].sq);
        if (l > worst) { worst = l; piece = mine[i].type; sq = mine[i].sq; }
      }
      return { net: worst - gained, piece: piece, sq: sq };
    }

    /* Play a line and measure material once the captures settle (after an even number of plies). */
    function lineSwing(fen, pv, color, maxPlies) {
      var c = new Chess(fen), b0 = balance(c, color), settled = b0, took = 0, lost = 0, sans = [];
      maxPlies = maxPlies || 6;
      for (var k = 0; k < pv.length && k < maxPlies; k++) {
        var m = tryMove(c, pv[k]);
        if (!m) break;
        sans.push(m.san);
        if (m.captured) {
          if (m.color === color) took = Math.max(took, VAL[m.captured]);
          else lost = Math.max(lost, VAL[m.captured]);
        }
        if ((k + 1) % 2 === 0) {
          settled = balance(c, color);
          var next = pv[k + 1];
          if (!next) break;
          var nc = c.get(next.slice(2, 4));
          if (!nc) break; // next move is quiet
        }
      }
      return { delta: settled - b0, took: took, lost: lost, sans: sans };
    }
    function amount(v, top) { v = Math.abs(v); if (v >= 8) return top === 9 ? 'the queen' : 'a lot of material'; if (v >= 5) return top === 5 ? 'a rook' : 'material'; if (v >= 3) return top === 3 ? 'a piece' : 'material'; return v >= 2 ? 'material' : 'a pawn'; }

    /* ---------- opening book (lichess-org/chess-openings, CC0) ---------- */
    function h32(s) {
      var h = 0x811c9dc5;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
      return h >>> 0;
    }
    function posKey(fen) { return fen.split(' ').slice(0, 3).join(' '); }
    function b64(s, T) {
      var bin = atob(s), u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return new T(u8.buffer);
    }
    function Book(data) {
      this.set = new Set();
      this.named = new Map();
      this.names = [];
      if (!data) return;
      var book = b64(data.book, Uint32Array), nh = b64(data.namedHash, Uint32Array), ni = b64(data.namedIdx, Uint16Array);
      for (var i = 0; i < book.length; i++) this.set.add(book[i]);
      for (var j = 0; j < nh.length; j++) this.named.set(nh[j], ni[j]);
      this.names = data.names;
    }
    Book.prototype.has = function (fen) { return this.set.has(h32(posKey(fen))); };
    Book.prototype.name = function (fen) {
      var i = this.named.get(h32(posKey(fen)));
      return i == null ? null : this.names[i];
    };

    /* ---------- PGN ---------- */
    function splitPgn(text) {
      text = String(text || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
      var parts = text.split(/\n\s*\n(?=\[Event )/);
      return parts.map(function (p) { return p.trim(); }).filter(function (p) { return /\d\s*\.|\[Event /.test(p); });
    }
    function headers(pgn) {
      var h = {}, re = /^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]\s*$/gm, m;
      while ((m = re.exec(pgn))) h[m[1]] = m[2].replace(/\\(.)/g, '$1');
      return h;
    }
    function parseClock(comment) {
      var m = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(comment || '');
      return m ? (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) : null;
    }
    function loadGame(pgn) {
      var h = headers(pgn);
      if (h.Variant && !/^standard$/i.test(h.Variant) && !/from position/i.test(h.Variant)) throw new Error(h.Variant + ' games are not supported, only standard chess.');
      var c = new Chess();
      c.loadPgn(pgn);
      var hist = c.history({ verbose: true });
      if (!hist.length) throw new Error('This game has no moves to review.');
      var comments = {};
      (c.getComments() || []).forEach(function (x) { comments[x.fen] = x.comment; });
      var startFen = hist[0].before;
      var fens = [startFen], moves = [], clocks = [];
      for (var i = 0; i < hist.length; i++) {
        var m = hist[i];
        moves.push({ uci: m.lan, san: m.san, from: m.from, to: m.to, piece: m.piece, captured: m.captured || null, promotion: m.promotion || null, color: m.color, flags: m.flags });
        fens.push(m.after);
        clocks.push(parseClock(comments[m.after]));
      }
      var end = null;
      if (c.isCheckmate()) end = 'mate';
      else if (c.isStalemate()) end = 'stalemate';
      else if (c.isInsufficientMaterial() || c.isThreefoldRepetition() || c.isDrawByFiftyMoves()) end = 'draw';
      return { headers: h, startFen: startFen, fens: fens, moves: moves, clocks: clocks, end: end, pgn: pgn };
    }

    /* ---------- UCI driver (transport-agnostic) ---------- */
    function Uci(post) { this.post = post; this.listeners = []; this.name = ''; }
    Uci.prototype.receive = function (line) {
      line = String(line).trim();
      if (!line) return;
      if (line.indexOf('id name ') === 0) this.name = line.slice(8);
      var ls = this.listeners.slice();
      for (var i = 0; i < ls.length; i++) ls[i](line);
    };
    Uci.prototype.waitFor = function (prefix, cmd) {
      var self = this;
      return new Promise(function (res) {
        var fn = function (l) { if (l.indexOf(prefix) === 0) { self.listeners.splice(self.listeners.indexOf(fn), 1); res(l); } };
        self.listeners.push(fn);
        if (cmd) self.post(cmd);
      });
    };
    Uci.prototype.init = function (opts) {
      var self = this;
      return this.waitFor('uciok', 'uci').then(function () {
        Object.keys(opts || {}).forEach(function (k) { self.post('setoption name ' + k + ' value ' + opts[k]); });
        return self.waitFor('readyok', 'isready');
      });
    };
    Uci.prototype.analyze = function (startFen, moves, depth, stm, onInfo) {
      var self = this;
      return new Promise(function (resolve) {
        var lines = [];
        var fn = function (l) {
          if (l.indexOf('info ') === 0 && l.indexOf(' pv ') > 0 && l.indexOf(' score ') > 0) {
            var t = l.split(' ');
            var si = t.indexOf('score');
            if (t[si + 3] === 'upperbound' || t[si + 3] === 'lowerbound') return;
            var d = +t[t.indexOf('depth') + 1];
            var mi = t.indexOf('multipv');
            var mp = mi > 0 ? +t[mi + 1] : 1;
            var pv = t.slice(t.indexOf('pv') + 1);
            lines[mp - 1] = { uci: pv[0], cp: toWhiteCp(t[si + 1], +t[si + 2], stm), pv: pv.slice(0, 12), depth: d };
            if (onInfo && mp === 1) onInfo(d);
          } else if (l.indexOf('bestmove') === 0) {
            self.listeners.splice(self.listeners.indexOf(fn), 1);
            var out = lines.filter(Boolean);
            resolve({ lines: out, cp: out.length ? out[0].cp : null, depth: out.length ? out[0].depth : 0 });
          }
        };
        self.listeners.push(fn);
        self.post('position fen ' + startFen + (moves.length ? ' moves ' + moves.join(' ') : ''));
        self.post('go depth ' + depth);
      });
    };

    /* ---------- the idea behind a move: what it does, in plain words ---------- */
    function threatsOn(fen, side) {
      var f = fen.split(' ');
      f[1] = side; f[3] = '-';
      var c;
      try { c = new Chess(f.join(' ')); } catch (e) { return null; }
      var out = {}, opp = piecesOf(c, other(side));
      for (var i = 0; i < opp.length; i++) {
        if (opp[i].type === 'k') continue;
        if (seeSquare(c, opp[i].sq, 0) > 0) out[opp[i].sq] = opp[i].type;
      }
      return out;
    }
    function mobility(fen, side, sq) {
      var f = fen.split(' ');
      f[1] = side; f[3] = '-';
      try { return new Chess(f.join(' ')).moves({ square: sq }).length; } catch (e) { return 0; }
    }
    function ideaOf(fen, uci, prev) {
      var c0 = new Chess(fen), mover = c0.turn(), foe = other(mover), wasCheck = c0.inCheck();
      var c = new Chess(fen), mv = tryMove(c, uci);
      if (!mv) return null;
      var after = c.fen(), pn = NAME[mv.piece], out = [];
      var fullmove = +fen.split(' ')[5] || 1;
      var file = mv.to.charCodeAt(0) - 97, rank = +mv.to[1];
      if (mv.san.indexOf('#') >= 0) return 'Delivers checkmate.';
      if (mv.promotion) out.push('Promotes the pawn to a ' + NAME[mv.promotion] + (mv.captured ? ' and takes the ' + NAME[mv.captured] : '') + '.');
      else if (mv.captured) {
        var back = seeSquare(c, mv.to, 0), net = VAL[mv.captured] - back;
        var recap = prev && prev.captured && prev.to === mv.to;
        if (recap) out.push('Recaptures the ' + NAME[mv.captured] + '.');
        else if (back === 0) out.push('Wins the ' + NAME[mv.captured] + '.');
        else if (net > 0) out.push('Takes the ' + NAME[mv.captured] + ' and comes out ahead in the exchange.');
        else if (net === 0) out.push('Trades the ' + pn + ' for the ' + NAME[mv.captured] + '.');
        else out.push('Sacrifices the ' + pn + ' for the ' + NAME[mv.captured] + '.');
      }
      if (mv.flags.indexOf('k') >= 0 || mv.flags.indexOf('q') >= 0)
        out.push('Castles ' + (mv.flags.indexOf('k') >= 0 ? 'kingside' : 'queenside') + ', tucking the king away and bringing a rook into play.');
      if (wasCheck && !mv.captured) out.push(mv.piece === 'k' ? 'Steps the king out of check.' : 'Gets out of check by blocking with the ' + pn + '.');
      // new threats created by the move
      var before = threatsOn(fen, mover), now = threatsOn(after, mover), fresh = [], pawns = [];
      if (before && now) Object.keys(now).forEach(function (s) {
        if (before[s] || s === mv.to || c.attackers(s, mover).indexOf(mv.to) < 0) return;
        (now[s] === 'p' ? pawns : fresh).push(s);
      });
      if (fresh.length >= 2) {
        var viaMoved = fresh;
        var a = fresh[0], b = fresh[1], pa = c.get(a), pb = c.get(b);
        var txt = 'the ' + NAME[pa.type] + ' on ' + a + ' and the ' + NAME[pb.type] + ' on ' + b;
        out.push(viaMoved.length >= 2 ? 'Forks ' + txt + '.' : 'Attacks ' + txt + ' at once.');
      } else if (fresh.length === 1) out.push('Attacks the ' + NAME[c.get(fresh[0]).type] + ' on ' + fresh[0] + '.');
      var sac = (!mv.captured && !mv.promotion) ? sacrifice(fen, uci) : null;
      var gaveCheck = mv.san.indexOf('+') >= 0;
      if (sac && sac.net >= 2 && sac.piece) out.push((gaveCheck ? 'Gives check, sacrificing the ' : 'Offers the ') + NAME[sac.piece] + (gaveCheck ? '.' : ' as a sacrifice.'));
      else if (gaveCheck) out.push('Gives check.');
      // pins against the king
      if ('bqr'.indexOf(mv.piece) >= 0) {
        var kg = piecesOf(c, foe).filter(function (p) { return p.type === 'k'; })[0];
        if (kg) {
          var tgt = piecesOf(c, foe);
          for (var i = 0; i < tgt.length; i++) {
            if (tgt[i].type === 'k' || tgt[i].type === 'p') continue;
            if (c.attackers(tgt[i].sq, mover).indexOf(mv.to) < 0) continue;
            var c2 = new Chess(after);
            c2.remove(tgt[i].sq);
            if (c2.attackers(kg.sq, mover).indexOf(mv.to) >= 0) { out.push('Pins the ' + NAME[tgt[i].type] + ' on ' + tgt[i].sq + ' to the king.'); break; }
          }
        }
      }
      // safety
      if (!mv.captured && mv.piece !== 'k' && mv.piece !== 'p' && riskBefore(fen, mv.from) > 0 && seeSquare(c, mv.to, 0) === 0)
        out.push('Moves the ' + pn + ' out of danger.');
      else {
        var mine = piecesOf(c, mover);
        for (var j = 0; j < mine.length; j++) {
          var p = mine[j];
          if (p.type === 'k' || VAL[p.type] < 3 || p.sq === mv.to) continue;
          if (riskBefore(fen, p.sq) > 0 && seeSquare(c, p.sq, 0) === 0) { out.push((mv.captured ? 'Saves the ' : 'Protects the ') + NAME[p.type] + ' on ' + p.sq + '.'); break; }
        }
        if (!out.length) for (var k2 = 0; k2 < mine.length; k2++) {
          var pp = mine[k2];
          if (pp.type === 'k' || pp.sq === mv.to) continue;
          if (c.attackers(pp.sq, foe).length > 0 && c.attackers(pp.sq, mover).length > c0.attackers(pp.sq, mover).length) { out.push('Supports the ' + NAME[pp.type] + ' on ' + pp.sq + '.'); break; }
        }
      }
      // plans
      if ((mv.piece === 'n' || mv.piece === 'b') && fullmove <= 12 && mv.from[1] === (mover === 'w' ? '1' : '8'))
        out.push('Develops the ' + pn + (file >= 2 && file <= 5 && rank >= 3 && rank <= 6 ? ' toward the center.' : '.'));
      if (mv.piece === 'p' && fullmove <= 10 && mv.flags.indexOf('b') >= 0 && (mv.to[0] === 'd' || mv.to[0] === 'e')) out.push('Stakes a claim in the center with a pawn.');
      var bd = c.board();
      if (mv.piece === 'r' && mv.from[0] !== mv.to[0]) {
        var own = 0, theirs = 0;
        for (var r = 0; r < 8; r++) { var q = bd[r][file]; if (q && q.type === 'p') { if (q.color === mover) own++; else theirs++; } }
        if (!own && !theirs) out.push('Puts the rook on an open file.');
        else if (!own) out.push('Puts the rook on a half-open file, pressuring the enemy pawn there.');
      }
      if (mv.piece === 'p' && !mv.captured) {
        var passed = true;
        for (var rr = 0; rr < 8; rr++) for (var ff = Math.max(0, file - 1); ff <= Math.min(7, file + 1); ff++) {
          var sq2 = bd[rr][ff];
          if (!sq2 || sq2.type !== 'p' || sq2.color === mover) continue;
          var rk = 8 - rr;
          if (mover === 'w' ? rk > rank : rk < rank) passed = false;
        }
        if (passed && (mover === 'w' ? rank >= 5 : rank <= 4)) out.push('Pushes a passed pawn toward promotion.');
      }
      if (mv.piece === 'k' && !wasCheck && mv.flags.indexOf('k') < 0 && mv.flags.indexOf('q') < 0) {
        var minors = 0;
        for (var r2 = 0; r2 < 8; r2++) for (var f2 = 0; f2 < 8; f2++) { var z = bd[r2][f2]; if (z && z.type !== 'p' && z.type !== 'k') minors++; }
        out.push(minors <= 4 ? 'Brings the king toward the action for the endgame.' : 'Shifts the king.');
      }
      if (!out.length && pawns.length) out.push(pawns.length === 1 ? 'Attacks the pawn on ' + pawns[0] + '.' : 'Attacks the pawns on ' + pawns.slice(0, 2).join(' and ') + '.');
      if (!out.length) {
        var m0 = mobility(fen, mover, mv.from), m1 = mobility(after, mover, mv.to);
        if (mv.piece !== 'p' && mv.piece !== 'k' && m1 - m0 >= 3) out.push('Activates the ' + pn + ', giving it more room to work.');
        else out.push('A quiet move with no immediate tactic.');
      }
      return out.slice(0, 2).join(' ');
    }

    /* ---------- the review ---------- */
    function terminalCp(game, i) {
      if (i !== game.fens.length - 1 || !game.end) return null;
      if (game.end === 'mate') { var stm = game.fens[i].split(' ')[1]; return stm === 'w' ? -MATE : MATE; }
      return 0;
    }

    function Review(game, book) {
      this.game = game;
      this.book = book || new Book(null);
      this.an = new Array(game.fens.length);
      this.res = new Array(game.moves.length);
      var n = game.moves.length, inBook = !(game.headers && game.headers.SetUp === '1');
      this.bookFlags = [];
      this.legal = [];
      this.check = [];
      this.opening = null;
      this.openingPly = -1;
      for (var i = 0; i < n; i++) {
        inBook = inBook && i < 40 && this.book.has(game.fens[i + 1]);
        this.bookFlags.push(inBook);
        var nm = this.book.name(game.fens[i + 1]);
        if (nm && i < 40) { this.opening = nm; this.openingPly = i; }
        var c = new Chess(game.fens[i]);
        this.legal.push(c.moves().length);
        this.check.push(c.inCheck());
      }
      // chess.com names the exact line in the ECOUrl header; prefer it to the book's opening family
      if (game.headers && game.headers.ECOUrl) {
        var slug = game.headers.ECOUrl.split('/').pop() || '';
        try { slug = decodeURIComponent(slug); } catch (e) {}
        slug = slug.replace(/-/g, ' ').replace(/\s+\d+\..*$/, '').trim();
        if (slug) this.opening = slug;
      }
      for (var t = 0; t < game.fens.length; t++) {
        var tc = terminalCp(game, t);
        if (tc !== null) this.an[t] = { lines: [], cp: tc, depth: 0, terminal: true };
      }
    }
    Review.prototype.setAnalysis = function (i, a) { this.an[i] = a; for (var k = i - 2; k <= i + 1; k++) if (k >= 0 && k < this.res.length) this.res[k] = null; };
    Review.prototype.ready = function (i) { return !!(this.an[i] && this.an[i + 1]); };
    Review.prototype.result = function (i) {
      if (i < 0 || i >= this.res.length || !this.ready(i)) return null;
      if (!this.res[i]) this.res[i] = this.classify(i);
      return this.res[i];
    };

    Review.prototype.classify = function (i) {
      var g = this.game, m = g.moves[i], A = this.an[i], B = this.an[i + 1];
      var mover = m.color, fen = g.fens[i];
      var bestCp = A.cp, afterCp = B.cp;
      // If the opponent then played the engine's own choice, the next position's evaluation is a
      // better-informed estimate of this one (it is one ply further along the main line).
      var C = this.an[i + 2], nextMove = g.moves[i + 1];
      var afterBest = (C && nextMove && B.lines[0] && B.lines[0].uci === nextMove.uci) ? C.cp : afterCp;
      var idx = -1;
      for (var k = 0; k < A.lines.length; k++) if (A.lines[k].uci === m.uci) { idx = k; break; }
      var playedCp = idx === 0 ? bestCp : idx > 0 ? A.lines[idx].cp : afterBest;
      var refCp = bestCp, refUci = A.lines[0] ? A.lines[0].uci : null;
      // One ply deeper the engine can find that a move it liked is clearly worse than it thought.
      // Then the move is judged by what it turned out to be, against the next line that still holds.
      if (idx >= 0 && !B.terminal && ep(playedCp, mover) - ep(afterBest, mover) >= 0.1) {
        playedCp = afterBest;
        if (idx === 0) {
          if (A.lines.length > 1 && ep(A.lines[1].cp, mover) > ep(afterBest, mover)) { refCp = A.lines[1].cp; refUci = A.lines[1].uci; idx = -1; }
          else refCp = afterBest;
        }
      }
      var epBest = ep(refCp, mover), epPlayed = ep(playedCp, mover);
      var loss = idx === 0 ? 0 : Math.max(0, epBest - epPlayed);
      var legal = this.legal[i];
      var cls;
      if (this.bookFlags[i]) { cls = 'book'; loss = 0; }
      else if (legal === 1) { cls = 'forced'; loss = 0; }
      else if (idx === 0 || loss < 0.001) cls = 'best';
      else if (loss <= 0.02) cls = 'excellent';
      else if (loss <= 0.05) cls = 'good';
      else if (loss <= 0.10) cls = 'inaccuracy';
      else if (loss <= 0.20) cls = 'mistake';
      else cls = 'blunder';

      // Mate rules (as on Lichess): letting mate in, or letting a mate slip, is never a small error
      // unless the game was already decided.
      var mc = function (cp) { return mover === 'w' ? cp : -cp; };
      var SEV = { inaccuracy: 1, mistake: 2, blunder: 3 };
      var floor = null;
      if (cls !== 'book' && cls !== 'forced') {
        if (isMate(playedCp) && mc(playedCp) < 0 && !(isMate(refCp) && mc(refCp) < 0))
          floor = mc(refCp) > -700 ? 'blunder' : mc(refCp) > -1000 ? 'mistake' : 'inaccuracy';
        else if (isMate(refCp) && mc(refCp) > 0 && !(isMate(playedCp) && mc(playedCp) > 0))
          floor = mc(playedCp) > 999 ? 'inaccuracy' : mc(playedCp) > 700 ? 'mistake' : 'blunder';
        if (floor && (SEV[cls] || 0) < SEV[floor]) cls = floor;
      }

      var best = refUci;
      var sac = null;

      var keepsMate = isMate(playedCp) && mc(playedCp) > 0;
      if ((cls === 'best' || cls === 'excellent') && legal > 2 && !this.check[i]) {
        sac = sacrifice(fen, m.uci);
        // a real material sacrifice that the engine likes, not played from a position that was already won
        // (a sacrifice that forces mate always counts)
        if (sac.net >= 1 && ((epBest < 0.9 && epPlayed >= 0.45) || keepsMate)) cls = 'brilliant';
      }
      if (cls === 'best' && idx === 0 && A.lines.length > 1 && legal > 2 && m.san.indexOf('#') < 0) {
        var epSecond = ep(A.lines[1].cp, mover);
        var prev = i > 0 ? g.moves[i - 1] : null;
        var recapture = prev && prev.captured && m.captured && prev.to === m.to;
        var mateGoingOn = keepsMate && i > 0 && isMate(this.an[i - 1].cp) && mc(this.an[i - 1].cp) > 0;
        var free = false;
        if (m.captured) {
          var c2 = new Chess(fen); tryMove(c2, m.uci);
          free = VAL[m.captured] - seeSquare(c2, m.to, 0) >= 2;
        }
        // the only move that keeps the result: every alternative throws away a real chunk of the game
        if (epBest - epSecond >= (epBest >= 0.6 ? 0.25 : 0.2) && epBest >= 0.35 && epSecond <= 0.6 && !recapture && !free && !mateGoingOn) cls = 'great';
      }
      if ((cls === 'mistake' || cls === 'blunder') && i > 0) {
        var pr = this.result(i - 1);
        if (pr && pr.loss >= 0.1 && epPlayed >= ep(this.an[i - 1].cp, mover) - 0.03) cls = 'miss';
      }

      var winB = winPct(refCp), winP = winPct(playedCp);
      if (mover === 'b') { winB = 100 - winB; winP = 100 - winP; }
      var acc = (cls === 'book' || cls === 'forced' || idx === 0) ? 100 : moveAccuracy(winB, winP);

      return {
        i: i, color: mover, san: m.san, uci: m.uci, cls: cls, loss: loss, acc: acc,
        best: best, bestSan: best ? (pvSans(fen, [best], 1)[0] || best) : null,
        bestCp: bestCp, refCp: refCp, playedCp: playedCp, cpAfter: afterCp, sac: sac
      };
    };

    /* Plain-language explanation for one classified move. */
    Review.prototype.explain = function (i) {
      var r = this.result(i);
      if (!r) return null;
      var g = this.game, A = this.an[i], B = this.an[i + 1], mover = r.color;
      var refLine = A.lines.filter(function (l) { return l.uci === r.best; })[0] || A.lines[0];
      var bestLine = refLine ? refLine.pv : [];
      var replyLine = B.lines[0] ? B.lines[0].pv : [];
      var out = { head: '', body: '', line: null, lineLabel: '' };
      var san = r.san, bestSan = r.bestSan;
      var bestInfo = bestLine.length ? lineSwing(g.fens[i], bestLine, mover) : null;
      var replyInfo = replyLine.length ? lineSwing(g.fens[i + 1], replyLine, mover) : null;
      var mateFor = function (cp, color) { return isMate(cp) && ((cp > 0) === (color === 'w')); };
      var lost = replyInfo && (this.game.moves[i].captured ? replyInfo.delta + VAL[this.game.moves[i].captured] : replyInfo.delta);

      switch (r.cls) {
        case 'book':
          out.head = san + ' is a book move';
          out.body = this.book.name(g.fens[i + 1]) || this.opening || 'A well-known opening move.';
          break;
        case 'forced':
          out.head = san + ' was forced';
          out.body = 'It was the only legal move.';
          break;
        case 'brilliant':
          out.head = san + ' is brilliant';
          out.body = 'A sound sacrifice' + (r.sac && r.sac.piece ? ' of your ' + NAME[r.sac.piece] : '') + '. The engine agrees it is the strongest idea here.';
          break;
        case 'great':
          out.head = san + ' is a great move';
          out.body = 'The only move that ' + (ep(r.refCp, mover) > 0.6 ? 'keeps your advantage' : ep(r.refCp, mover) > 0.42 ? 'holds the balance' : 'keeps you in the game') + '. Everything else was clearly worse.';
          break;
        case 'best':
          out.head = san + ' is the best move';
          out.body = mateFor(r.refCp, mover) ? 'It keeps the forced mate going.' : 'This is the engine’s top choice.';
          break;
        case 'excellent':
        case 'good':
          out.head = san + ' is ' + (r.cls === 'excellent' ? 'excellent' : 'good');
          out.body = bestSan ? 'The engine slightly preferred ' + bestSan + '.' : '';
          break;
        default: {
          var label = { inaccuracy: 'an inaccuracy', mistake: 'a mistake', blunder: 'a blunder', miss: 'a miss' }[r.cls];
          out.head = san + ' is ' + label;
          var why = '';
          if (mateFor(r.playedCp, other(mover)) && !mateFor(r.refCp, other(mover))) why = 'It allows mate in ' + mateIn(isMate(r.cpAfter) ? r.cpAfter : r.playedCp) + '.';
          else if (mateFor(r.refCp, mover) && !mateFor(r.playedCp, mover)) why = 'You had mate in ' + mateIn(r.refCp) + ' with ' + bestSan + '.';
          else if (r.cls === 'miss' && bestInfo && bestInfo.delta >= 2) why = 'Your opponent slipped. ' + bestSan + ' would have won ' + amount(bestInfo.delta, bestInfo.took) + '.';
          else if (lost != null && lost <= -2) why = 'It loses ' + amount(lost, replyInfo.lost) + (replyInfo.sans[0] ? ' after ' + replyInfo.sans[0] : '') + '.';
          else if (bestInfo && bestInfo.delta >= 2) why = bestSan + ' would have won ' + amount(bestInfo.delta, bestInfo.took) + '.';
          else if (r.cls === 'miss') why = 'Your opponent slipped, and ' + bestSan + ' was the way to punish it.';
          else why = 'The evaluation went from ' + fmtEval(r.refCp) + ' to ' + fmtEval(r.playedCp) + '.';
          out.body = why + (bestSan && why.indexOf(bestSan) < 0 ? ' Best was ' + bestSan + '.' : '');
        }
      }
      if (bestLine.length && r.cls !== 'book' && r.cls !== 'forced') {
        out.line = pvSans(g.fens[i], bestLine, 8);
        out.lineLabel = (r.uci === r.best ? 'Engine line' : 'Best line');
      }
      if (r.cls !== 'forced') {
        try {
          out.idea = ideaOf(g.fens[i], r.uci, i > 0 ? g.moves[i - 1] : null);
          if (r.best && r.best !== r.uci && ['good', 'excellent', 'inaccuracy', 'mistake', 'miss', 'blunder'].indexOf(r.cls) >= 0) out.bestIdea = ideaOf(g.fens[i], r.best, i > 0 ? g.moves[i - 1] : null);
        } catch (e) {}
      }
      return out;
    };

    Review.prototype.summary = function () {
      var n = this.res.length, wins = [], accs = [], counts = { w: {}, b: {} };
      CLASSES.forEach(function (k) { counts.w[k] = 0; counts.b[k] = 0; });
      var complete = true;
      for (var i = 0; i <= n; i++) {
        if (!this.an[i]) { complete = false; break; }
        wins.push(winPct(this.an[i].cp));
      }
      var done = 0;
      for (var j = 0; j < n; j++) {
        var r = this.result(j);
        if (!r) break;
        accs.push(r.acc);
        counts[r.color][r.cls]++;
        done++;
      }
      var startColor = this.game.moves[0].color;
      var acc = done ? gameAccuracy(wins.slice(0, done + 1), accs, startColor) : { w: null, b: null };
      return { accuracy: acc, counts: counts, done: done, total: n, complete: complete && done === n };
    };

    function gameAccuracy(wins, accs, startColor) {
      var n = accs.length;
      var ws = Math.max(2, Math.min(8, Math.floor(n / 10)));
      var first = wins.slice(0, ws), windows = [], k;
      for (k = 0; k < ws - 2 && windows.length < n; k++) windows.push(first);
      for (k = 0; k + ws <= wins.length && windows.length < n; k++) windows.push(wins.slice(k, k + ws));
      while (windows.length < n) windows.push(first);
      var weights = windows.map(function (xs) {
        var m = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
        var v = xs.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / xs.length;
        return Math.max(0.5, Math.min(12, Math.sqrt(v)));
      });
      var out = {};
      ['w', 'b'].forEach(function (color) {
        var sw = 0, swa = 0, hs = 0, cnt = 0;
        for (var i = 0; i < n; i++) {
          var c = (i % 2 === 0) === (startColor === 'w') ? 'w' : 'b';
          if (c !== color) continue;
          sw += weights[i]; swa += accs[i] * weights[i]; hs += 1 / Math.max(1, accs[i]); cnt++;
        }
        out[color] = cnt ? (swa / sw + cnt / hs) / 2 : null;
      });
      return out;
    }

    return {
      VAL: VAL, NAME: NAME, MATE: MATE, CLASSES: CLASSES, LABEL: LABEL,
      toWhiteCp: toWhiteCp, isMate: isMate, mateIn: mateIn, winPct: winPct, ep: ep, fmtEval: fmtEval,
      moveAccuracy: moveAccuracy, gameAccuracy: gameAccuracy, sacrifice: sacrifice, seeSquare: seeSquare,
      lineSwing: lineSwing, pvSans: pvSans, h32: h32, posKey: posKey, Book: Book,
      splitPgn: splitPgn, headers: headers, loadGame: loadGame, parseClock: parseClock,
      Uci: Uci, Review: Review, ideaOf: ideaOf
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = factory;
  else { root.makeCore = factory; if (root.Chess) root.Core = factory(root.Chess); }
})(typeof self !== 'undefined' ? self : this);

# Chess Game Reviewer

A free, in-browser game review for chess.com games. Enter a chess.com username (or upload or paste a PGN) and Stockfish runs in your browser to grade every move, with accuracy scores, an evaluation graph and the best line for each move.

No build step: open `index.html` from any static host (this repo is served with GitHub Pages).

- Engine: Stockfish 19 lite via stockfish.js (GPLv3), loaded from jsDelivr
- Move rules: chess.js (BSD-2), loaded from jsDelivr
- Opening names: lichess-org/chess-openings (CC0)

Not affiliated with Chess.com.

# Chess Premove Trainer

Practice **premoving** in speed-chess mating drills. You play White with only a
few seconds on the clock, Black replies with random moves, and the only way to
finish the mate in time is to queue your next moves while Black is still
"thinking". It's a static web page with no build step.

**Try it:** https://charlysotelo.github.io/chess-premove-trainer/

## How it works

- White starts with 5 seconds (adjustable). Black has a long clock and plays a
  uniformly random legal move after a short delay (1 second by default).
- Move a White piece **during Black's turn** to queue a premove. Queued moves
  are drawn on the board as if already played, with the starting square
  highlighted yellow and the destination squares red.
- You can chain several premoves. Each one fires the instant it becomes your
  turn, costing 0.1 seconds of clock. If a queued move turns out to be illegal
  in the real position, the whole queue is dropped.
- Move during your own turn to play a normal move.
- Move pieces either way, like chess.com: drag them, or click a piece and then
  click the square it should go to. The picked piece's square turns yellow and
  its moves show as dots (rings on captures). On your turn the dots are the
  legal moves; during Black's turn they're where the piece could go on the
  premoved board, ignoring checks. Click the piece again, or anywhere off the
  board, to drop the selection.
- Mate before your flag falls to win. Running out of time is a loss, or a draw
  if the other side has no mating material. Stalemate, insufficient material,
  threefold repetition and the 50-move rule are draws.

## Scenarios

| Scenario                  | Starting position                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **K+Q vs K (Random)**     | White king and queen against a lone king, placed at random. Includes a tutorial video.                       |
| **K+R vs K (Random)**     | White king and rook against a lone king, placed at random.                                                   |
| **Reset Mate (Random)**   | White's whole back rank on its starting squares (no pawns), Black king at random. Includes a tutorial video. |
| **Custom Scenario (FEN)** | Any position you paste as a FEN, with either side to move.                                                   |

Custom FENs must have exactly one king per side, the side that just moved can't
be in check, and the position can't already be over.

## Controls

- **White time / Black time:** starting clocks, 0 to 120 seconds. Moving a
  slider mid-game resets that clock; after a game ends it applies to the next
  position.
- **Black move delay:** how long Black waits before replying, 0.1 to 3 seconds.
- **Right-click the board:** cancel all queued premoves (and any selected piece).
- **N** or **New Position:** start a new position in the current scenario.
- **Maximize board:** enlarge the board to fill the window (remembered across
  visits).
- **Stats:** wins, losses, draws and your best time left at mate are kept in
  your browser's local storage. Use **reset** to clear them.

## Running locally

There's nothing to install or build. Clone the repo and either open
`index.html` in a browser or serve the folder with any static file server:

```sh
git clone https://github.com/charlysotelo/chess-premove-trainer.git
cd chess-premove-trainer
python3 -m http.server 8000
# then open http://localhost:8000
```

The libraries load from public CDNs, so you need a network connection.

## Project layout

```
index.html               Page markup; loads the CDN libraries and the app scripts in order
css/trainer.css          All styling: theme colors (matching charlysotelo.github.io), layout, board
                         colors and the square highlight classes
img/chesspieces/         Chess piece images used by the board
js/theme.js              Light/dark theme toggle, shared with charlysotelo.github.io
js/trainer.state.js      Shared game state (plain top-level variables)
js/trainer.pmdbg.js      Opt-in debug logging
js/trainer.scenarios.js  Position generation, custom FEN validation, FEN helpers
js/trainer.ui.js         Rendering only: status text, clocks, highlights, premove preview
js/trainer.engine.js     Drag/drop handlers, the premove queue, timers, game end, setup
docs/architecture.md     How the premove state machine works
docs/deployment.md       How the GitHub Pages deploy works
```

The scripts are plain globals with no modules or bundler, so the load order in
`index.html` matters.

## Development

- Read [docs/architecture.md](docs/architecture.md) before changing
  `js/trainer.engine.js`. The premove queue and the timers interact in
  timing-dependent ways.
- To trace premove and timer behavior, turn on debug logging in the browser
  console and reload:

    ```js
    localStorage.setItem('debugPremove', '1');
    location.reload();
    ```

    Every drag, drop, premove and timer event is then logged with a snapshot of
    the game state.

- Format changes with [Prettier](https://prettier.io/) using the repo's
  settings:

    ```sh
    npx prettier --write 'js/*.js' 'css/*.css' index.html
    ```

- There's no automated test suite, so test premoves by hand in a browser.
- Pushing to `master` deploys the site through GitHub Pages
  ([docs/deployment.md](docs/deployment.md)).

## Contributing

Issues and pull requests are welcome. Please keep to the existing style (plain
global functions, no build step), run Prettier, and describe how you tested
premove behavior in the pull request.

## Built with

- [chess.js](https://github.com/jhlywa/chess.js) 0.10.3 for move legality and
  game state
- [chessboard.js](https://chessboardjs.com/) 1.0.0 for the board and
  drag-and-drop. The piece images in `img/chesspieces/wikipedia/` are
  chessboard.js's "wikipedia" set (originally drawn by Colin M.L. Burnett for
  Wikimedia Commons), kept in this repo so the board doesn't depend on
  hotlinking them
- [jQuery](https://jquery.com/) 3.6.0, which chessboard.js needs

// DOM + board rendering helpers.

function updateScenarioVideo() {
    const tile = document.getElementById('videoTile');
    const iframe = document.getElementById('scenarioVideo');
    if (!tile || !iframe) return;

    // Hide by default (no tutorial for K+R vs K or Custom FEN)
    let src = '';

    if (currentScenario === 'resetMate') {
        src = 'https://www.youtube.com/embed/prgvSGbjkSU?si=UCiKtz3XptuoXRG4';
    } else if (currentScenario === 'kq') {
        // K+Q vs K
        src = 'https://www.youtube.com/embed/jquaz5axNC4?si=d0dfjIOhLcQIytt2&start=1683';
    }

    if (!src) {
        tile.style.display = 'none';
        // Clear src to stop playback when switching away
        iframe.src = '';
        return;
    }

    tile.style.display = 'block';

    // Only set when changed to avoid resetting playback unnecessarily
    if (iframe.src !== src) {
        iframe.src = src;
    }
}

function removeHighlights() {
    $('#board .square-55d63').removeClass('square-real-highlight');
    $('#board .square-55d63').removeClass('square-premove-dest-highlight');
}

function renderPremoveHighlights() {
    // New behavior:
    // - highlight current "real" position(s) (chain head squares) in yellow
    // - highlight premoved-to chain squares in red
    removeHighlights();
    if (premoves.length === 0) return;

    const toSquares = new Set(premoves.map((pm) => pm.to));
    const headSquares = new Set();
    for (const pm of premoves) {
        if (!toSquares.has(pm.from)) headSquares.add(pm.from);
    }
    if (headSquares.size === 0) headSquares.add(premoves[0].from);

    for (const sq of headSquares) {
        $('#board .square-' + sq).addClass('square-real-highlight');
    }
    for (const pm of premoves) {
        $('#board .square-' + pm.to).addClass('square-premove-dest-highlight');
    }
}

function updatePremovePreview() {
    // Show the position after applying all queued premoves to the current *real* game position.
    // This keeps the piece rendered at the last premoved-to square.
    if (premoves.length === 0) {
        board.position(game.fen());
        return;
    }

    const pos = fenToPosition(game.fen());

    for (const pm of premoves) {
        const movingPiece = pos[pm.from];
        if (!movingPiece || movingPiece[0] !== 'w') {
            // If we can't apply the preview consistently, fall back to the real position.
            board.position(game.fen());
            return;
        }

        delete pos[pm.from];
        pos[pm.to] = movingPiece;
    }

    // Snap instantly for preview updates (no animation while showing queued premoves)
    board.position(pos, false);
}

function updateStatus() {
    let status = '';

    if (game.in_checkmate()) {
        // game.turn() is the side to move, i.e. the side that got mated.
        if (game.turn() === 'b') {
            status = `<span class="success">Checkmate! You won with ${whiteTime.toFixed(1)}s to spare! 🎉</span>`;
        } else {
            status = '<span class="fail">Checkmate — White got mated!</span>';
        }
    } else if (game.in_stalemate()) {
        status = '<span class="warn">Stalemate — draw.</span>';
    } else if (game.insufficient_material()) {
        status = '<span class="warn">Draw — insufficient material.</span>';
    } else if (game.in_threefold_repetition()) {
        status = '<span class="warn">Draw by threefold repetition.</span>';
    } else if (game.in_draw()) {
        status = '<span class="warn">Draw by the 50-move rule.</span>';
    } else {
        if (game.in_check()) {
            const sideInCheck = game.turn() === 'w' ? 'White' : 'Black';
            status = `<span class="check">${sideInCheck} king is in check!</span>`;
        } else {
            status = 'Continue moving to checkmate black!';
        }
    }

    document.getElementById('status').innerHTML = status;
}

function updateTimerDisplay() {
    const whiteTimerEl = document.getElementById('whiteTimer');
    const blackTimerEl = document.getElementById('blackTimer');

    whiteTimerEl.textContent = `White: ${whiteTime.toFixed(1)}s`;
    blackTimerEl.textContent = `Black: ${blackTime.toFixed(1)}s`;

    whiteTimerEl.classList.remove('active', 'timeout');
    blackTimerEl.classList.remove('active', 'timeout');

    if (whiteTime <= 0) {
        whiteTimerEl.classList.add('timeout');
    } else if (blackTime <= 0) {
        blackTimerEl.classList.add('timeout');
    } else if (!gameActive || game.game_over()) {
        // No game in progress: neither clock is running.
    } else if (premoveAutoPending && game.turn() === 'w') {
        // A premove is about to auto-execute; don't visually imply the user is "thinking".
    } else if (game.turn() === 'w') {
        whiteTimerEl.classList.add('active');
    } else {
        blackTimerEl.classList.add('active');
    }
}

function renderStats() {
    const el = document.getElementById('statsLine');
    if (!el) return;

    let text = `Wins: ${stats.wins} · Losses: ${stats.losses} · Draws: ${stats.draws}`;
    if (stats.bestRemaining !== null) {
        text += ` · Best mate: ${stats.bestRemaining.toFixed(1)}s left`;
    }
    el.textContent = text;
}

function setCustomFenError(message) {
    const el = document.getElementById('customFenError');
    if (!el) return;
    if (!message) {
        el.style.display = 'none';
        el.textContent = '';
        return;
    }
    el.style.display = 'block';
    el.textContent = message;
}

// Click-to-move selection and chess.com-style move hints: the picked square
// gets a fill, every square it can move to gets a small dot (or a ring around
// the edge when there's a piece to capture). Kept on classes of their own so
// renderPremoveHighlights() never clears them. Shown while a piece is selected
// by click and while it is being dragged (onDragStart selects it).
function renderSelectionHighlight() {
    const $squares = $('#board .square-55d63');
    $squares.removeClass('square-selected-highlight square-hint-move square-hint-capture');
    if (!selectedSquare) return;

    $('#board .square-' + selectedSquare).addClass('square-selected-highlight');
    for (const hint of getMoveHints(selectedSquare)) {
        $('#board .square-' + hint.to).addClass(hint.capture ? 'square-hint-capture' : 'square-hint-move');
    }
}

// Target squares for the White piece on `square` of the displayed board.
// - Normal move (White to move, nothing queued): chess.js's legal moves.
// - Premove (Black to move, or moves already queued): the board shows the
//   premove preview, and what will be legal depends on Black's reply, so hint
//   the piece's pseudo-legal moves on that preview with White to move —
//   ignoring checks, no castling or en passant. Drag can still premove to any
//   square; these are hints, not limits.
// Read-only: works on a scratch Chess instance, never on `game`.
function getMoveHints(square) {
    if (!board) return [];
    const pos = board.position();
    let moves = [];
    try {
        if (game.turn() === 'w' && premoves.length === 0) {
            moves = game.moves({ square, verbose: true });
        } else {
            const placement = Chessboard.objToFen(pos);
            const scratch = new Chess();
            if (!placement || !scratch.load(placement + ' w - - 0 1')) return [];
            moves = scratch.moves({ square, verbose: true, legal: false });
        }
    } catch (e) {
        pmdbgWarn('move_hints_failed', { square, error: String(e && (e.message || e)) });
        return [];
    }

    // Promotions list the same square four times; a ring marks any square
    // with a piece on it as displayed (captures), a dot the rest.
    const seen = new Set();
    const hints = [];
    for (const m of moves) {
        if (seen.has(m.to)) continue;
        seen.add(m.to);
        hints.push({ to: m.to, capture: !!pos[m.to] });
    }
    return hints;
}

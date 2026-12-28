// Core engine: events, timers, move scheduling.

function clearPremoves(reason, options) {
    const opts = options || {};
    const didHavePremoves = premoves.length > 0;
    const preview = didHavePremoves ? premoves.slice(0, 6) : [];

    premoves = [];

    // Clearing the queue should also cancel any pending auto-execution.
    premoveAutoPending = false;
    if (premoveAutoTimeout) {
        clearTimeout(premoveAutoTimeout);
        premoveAutoTimeout = null;
    }

    if (didHavePremoves) {
        pmdbgLog(`premoves_cleared reason=${reason}`, { reason, preview });
    } else {
        pmdbgLog(`premoves_cleared_empty reason=${reason}`, { reason });
    }

    if (opts.removeHighlights !== false) {
        try {
            removeHighlights();
        } catch (e) {
            /* ignore */
        }
    }

    if (opts.snapBoard !== false && board) {
        try {
            syncBoardDisplay(false);
        } catch (e) {
            /* ignore */
        }
    }
}

// Single choke point for pushing the real/preview position to the visual
// board. Calling board.position() while a drag (or its snap animation) is in
// flight makes chessboard.js double-draw the dragged piece — the "ghost
// piece" bug — so mid-drag syncs are deferred until onSnapEnd/onSnapbackEnd.
function syncBoardDisplay(animate) {
    if (!board) return;

    if (isDragging) {
        boardSyncPending = true;
        pmdbgLog('board_sync_deferred_while_dragging');
        return;
    }

    boardSyncPending = false;
    if (premoves.length > 0) {
        updatePremovePreview();
    } else {
        board.position(game.fen(), animate === true);
    }

    // The position just changed under any click-to-move selection (a Black
    // move captured the piece, a premove moved it, the game ended), and a
    // resize rebuilds the squares — so re-check it and redraw its highlight.
    if (selectedSquare && !isSelectableSquare(selectedSquare)) {
        clearSelection('selection_invalidated_by_board_sync');
    } else {
        renderSelectionHighlight();
    }
}

// ---------- Click-to-move (click a piece, then click a square) ----------
// Coexists with drag: a press on a White piece still starts a chessboard.js
// drag, and onDragStart() marks that piece selected. Releasing on the same
// square leaves it selected; the next press on an empty or Black square plays
// selected -> that square (see onBoardPressCapture() in initTrainer()).

// True if `square` holds a White piece on the board as displayed (the premove
// preview when moves are queued, like drag) and moves can be played.
function isSelectableSquare(square) {
    if (!board || !isGameLive()) return false;
    const piece = board.position()[square];
    return !!piece && piece[0] === 'w';
}

function setSelection(square) {
    if (selectedSquare === square) return;
    selectedSquare = square;
    pmdbgLog('click_select', { square });
    renderSelectionHighlight();
}

function clearSelection(reason) {
    if (!selectedSquare) return;
    pmdbgLog('click_deselect', { reason, square: selectedSquare });
    selectedSquare = null;
    renderSelectionHighlight();
}

// Second click of a click-to-move: play or queue selected -> target.
function clickMove(source, target) {
    clearSelection('click_move');

    if (!isGameLive()) {
        pmdbgLog('click_move_ignored_game_not_live', { source, target });
        return;
    }

    const currentTurn = game.turn();
    // Decided at the second click, like chess.com: a piece picked during
    // Black's turn plays a normal move if it's White's turn by then. But with
    // moves already queued the board shows the premove preview, so the click
    // is relative to it and must join the queue (drag gets the same effect
    // from dragStartedOnTurn).
    const treatAsPremove = currentTurn === 'b' || premoves.length > 0;
    pmdbgLog('click_move', { source, target, currentTurn, treatAsPremove });

    const result = applyUserMove(source, target, treatAsPremove);
    if (result === 'premove') {
        renderPremoveHighlights();
    }
    // No drag animation to wait for: repaint now. Not animated, so a drag
    // started right after this click can't race a chessboard.js animation.
    syncBoardDisplay(false);
}

// True while moves can still be played: a position is loaded, nobody has
// flagged, and chess.js doesn't consider the game over.
function isGameLive() {
    return isGameLiveIgnoringClocks() && whiteTime > 0 && blackTime > 0;
}

// Like isGameLive(), but still true at the instant a clock reaches zero,
// before endGameByTimeout() has run.
function isGameLiveIgnoringClocks() {
    return gameActive && !game.game_over();
}

function onDragStart(source, piece) {
    dragStartedOnTurn = null;
    dragStartedAtMs = pmdbgNowMs();

    // Only allow dragging white pieces
    if (!isGameLive()) return false;
    if (piece.search(/^b/) !== -1) return false;

    dragStartedOnTurn = (() => {
        try {
            return game.turn();
        } catch (e) {
            return null;
        }
    })();
    dragStartedInGame = gameGeneration;

    // Only mark the drag as live once we know we're allowing it — a refused
    // drag never fires onDrop/onSnapEnd, which would leave the flag stuck
    // and every board sync deferred forever.
    isDragging = true;
    // A press on the already-selected piece that ends on the same square is
    // the "click it again" that deselects it (handled in onDrop).
    dragStartedOnSelected = selectedSquare === source;
    setSelection(source);
    pmdbgLog('drag_start', { source, piece, dragStartedOnTurn, dragStartedOnSelected });

    return true;
}

function onDrop(source, target) {
    const currentTurn = (() => {
        try {
            return game.turn();
        } catch (e) {
            return '?';
        }
    })();

    // Press and release on the same square is a click: the first one leaves
    // the piece selected for click-to-move, a second one deselects it.
    if (source === target) {
        if (dragStartedOnSelected) clearSelection('clicked_selected_piece_again');
        return 'snapback';
    }

    // A real drag (or a drop off the board) ends any selection.
    clearSelection('drag_drop');
    if (!target || target === 'offboard') return 'snapback';

    // The game can end while a piece is in the air (a clock flags, or the
    // player starts a new position). Without this check the drop would still
    // play a move and schedule a Black reply after the game was over.
    if (!isGameLive() || dragStartedInGame !== gameGeneration) {
        pmdbgLog('drop_ignored_game_not_live', { source, target, dragStartedInGame, gameGeneration });
        return 'snapback';
    }

    const treatAsPremove = dragStartedOnTurn === 'b' || currentTurn === 'b';
    pmdbgLog('drop', {
        source,
        target,
        dragStartedOnTurn,
        currentTurn,
        treatAsPremove,
        dragHeldMs: Math.round(pmdbgNowMs() - (dragStartedAtMs || pmdbgNowMs())),
    });

    const result = applyUserMove(source, target, treatAsPremove);
    if (result === false) return 'snapback';

    if (result === 'premove') {
        // Highlights only — the preview render happens in onSnapEnd, after
        // the drop's snap animation. Redrawing the board synchronously here
        // races that animation and can double-draw the dropped piece.
        renderPremoveHighlights();
    }
}

// Shared by drag (onDrop) and click-to-move (clickMove): queue source->target
// as a premove, or try it as a real move. Returns 'premove', 'move', or false
// if refused. Leaves repainting the board to the caller, since a drop must
// wait for its snap animation and a click must not.
function applyUserMove(source, target, treatAsPremove) {
    const currentTurn = game.turn();

    if (treatAsPremove) {
        const currentPos = board.position();
        const pieceAtSource = currentPos[source];
        if (!pieceAtSource || pieceAtSource[0] !== 'w') return false;

        premoves.push({ from: source, to: target });
        pmdbgLog('premove_queued', { from: source, to: target, queued: premoves.slice(-5) });

        if (currentTurn === 'w' && !game.game_over()) {
            pmdbgLog('premove_drop_turn_flipped_to_white_execute_now');
            scheduleAutoPremoveExecution(0);
        }

        return 'premove';
    }

    clearPremoves('real_move_attempt', { removeHighlights: true, snapBoard: false });

    let move = null;
    try {
        move = game.move({
            from: source,
            to: target,
            promotion: 'q',
        });
    } catch (e) {
        pmdbgWarn('real_move_threw', { source, target, error: String(e && (e.message || e)) });
        return false;
    }

    if (move === null) {
        pmdbgLog('real_move_illegal', { source, target });
        return false;
    }

    pmdbgLog('real_move_played', { san: move && move.san, from: move && move.from, to: move && move.to });

    moveHistory.push(move);
    updateStatus();
    maybeRecordGameEnd();

    if (!game.game_over()) {
        scheduleBlackMove();
    }

    return 'move';
}

function onSnapEnd() {
    isDragging = false;
    // Shows the premove preview if any moves are queued, otherwise the real
    // position — and flushes any sync that was deferred mid-drag.
    syncBoardDisplay(false);
}

function onSnapbackEnd() {
    isDragging = false;
    if (boardSyncPending) {
        pmdbgLog('board_sync_flushed_after_snapback');
        syncBoardDisplay(false);
    }
}

function scheduleBlackMove() {
    if (blackMoveTimeout) {
        clearTimeout(blackMoveTimeout);
        blackMoveTimeout = null;
    }
    updateTimerDisplay();
    pmdbgLog('black_move_scheduled', { delaySeconds: blackMoveDelay });
    blackMoveTimeout = setTimeout(() => {
        blackMoveTimeout = null;
        pmdbgLog('black_move_timeout_fired');
        makeBlackMove();
    }, blackMoveDelay * 1000);
}

function makeBlackMove() {
    const possibleMoves = game.moves();
    if (possibleMoves.length === 0) return;

    const randomIdx = Math.floor(Math.random() * possibleMoves.length);
    pmdbgLog('black_move_about_to_play', { candidateCount: possibleMoves.length, chosenIndex: randomIdx });
    const move = game.move(possibleMoves[randomIdx]);

    pmdbgLog('black_move_played', { san: move && move.san, from: move && move.from, to: move && move.to });

    moveHistory.push(move);

    syncBoardDisplay(true);

    updateTimerDisplay();
    updateStatus();
    maybeRecordGameEnd();

    if (premoves.length > 0 && !game.game_over()) {
        pmdbgLog('auto_premove_will_schedule', { delayMs: 80, premovesLen: premoves.length });
        scheduleAutoPremoveExecution(80);
    }
}

function scheduleAutoPremoveExecution(delayMs) {
    if (premoveAutoTimeout) {
        clearTimeout(premoveAutoTimeout);
        premoveAutoTimeout = null;
    }
    premoveAutoPending = true;
    pmdbgLog('auto_premove_scheduled', { delayMs });
    premoveAutoTimeout = setTimeout(
        () => {
            premoveAutoTimeout = null;
            premoveAutoPending = false;
            pmdbgLog('auto_premove_timeout_fired');
            executeNextPremove();
        },
        Math.max(0, Number(delayMs) || 0),
    );
}

function executeNextPremove() {
    try {
        premoveAutoPending = false;
        if (premoveAutoTimeout) {
            clearTimeout(premoveAutoTimeout);
            premoveAutoTimeout = null;
        }

        pmdbgLog('auto_premove_execute_enter');

        if (premoves.length === 0) {
            pmdbgLog('auto_premove_execute_abort_no_premoves');
            return;
        }
        if (game.game_over()) {
            clearPremoves('auto_premove_abort_game_over', { removeHighlights: true, snapBoard: true });
            pmdbgLog('auto_premove_execute_aborted_game_over');
            return;
        }

        if (game.turn() !== 'w') {
            pmdbgLog('auto_premove_execute_abort_not_white_turn');
            return;
        }

        const pm = premoves.shift();
        pmdbgLog('auto_premove_about_to_play', {
            from: pm && pm.from,
            to: pm && pm.to,
            remainingAfterShift: premoves.length,
        });
        try {
            renderPremoveHighlights();
        } catch (e) {
            pmdbgWarn('auto_premove_render_highlights_failed', { error: String(e && (e.message || e)) });
        }

        const move = game.move({
            from: pm.from,
            to: pm.to,
            promotion: 'q',
        });

        if (move === null) {
            clearPremoves('auto_premove_illegal', { removeHighlights: true, snapBoard: true });
            updateTimerDisplay();
            pmdbgWarn('auto_premove_illegal_cleared_queue', { from: pm.from, to: pm.to });
            return;
        }

        pmdbgLog('auto_premove_played', {
            san: move && move.san,
            from: move && move.from,
            to: move && move.to,
            remainingQueue: premoves.length,
        });

        whiteTime = Math.max(0, whiteTime - 0.1);
        moveHistory.push(move);

        syncBoardDisplay(false);

        updateStatus();
        updateTimerDisplay();
        maybeRecordGameEnd();

        if (!game.game_over()) {
            if (whiteTime > 0) {
                scheduleBlackMove();
            } else {
                // The 0.1s execution cost drained white's clock mid-queue —
                // declare the flag instead of silently freezing the game.
                endGameByTimeout('w');
            }
        }
    } catch (e) {
        pmdbgWarn('auto_premove_execute_threw', { error: String(e && (e.message || e)) });
        clearPremoves('auto_premove_execute_exception', { removeHighlights: true, snapBoard: true });
        updateTimerDisplay();
        updateStatus();
    }
}

function startTimer() {
    if (timerInterval) clearInterval(timerInterval);

    timerInterval = setInterval(() => {
        if (pmdbgEnabled()) {
            let currentTurn = null;
            let currentFen = null;
            try {
                currentTurn = game.turn();
            } catch (e) {
                currentTurn = '?';
            }
            try {
                currentFen = game.fen();
            } catch (e) {
                currentFen = '';
            }
            if (pmdbgLastTurn !== currentTurn) {
                pmdbgLog('timer_tick_turn_changed', { fromTurn: pmdbgLastTurn, toTurn: currentTurn });
                pmdbgLastTurn = currentTurn;
            }
            if (pmdbgLastFen !== currentFen && currentFen) {
                pmdbgLog('timer_tick_fen_changed');
                pmdbgLastFen = currentFen;
            }
        }

        if (game.game_over()) {
            clearInterval(timerInterval);
            timerInterval = null;
            return;
        }

        if (game.turn() === 'w') {
            if (premoves.length > 0) {
                pmdbgLog('timer_tick_skip_white_due_to_premoves_queued', {
                    premoveAutoPending,
                    queuedPreview: premoves.slice(0, 5),
                });

                if (!premoveAutoPending) {
                    const now = pmdbgNowMs();
                    if (now - pmdbgLastSuspiciousLogAt > 600) {
                        pmdbgLastSuspiciousLogAt = now;
                        pmdbgWarn('timer_tick_white_has_premoves_but_not_pending', {
                            queuedPreview: premoves.slice(0, 5),
                        });
                    }
                    try {
                        executeNextPremove();
                    } catch (e) {
                        pmdbgWarn('timer_tick_executeNextPremove_threw', { error: String(e && (e.message || e)) });
                    }
                }

                updateTimerDisplay();
                return;
            }

            whiteTime -= 0.1;
            if (whiteTime <= 0) {
                whiteTime = 0;
                endGameByTimeout('w');
                return;
            }
        } else {
            blackTime -= 0.1;
            if (blackTime <= 0) {
                blackTime = 0;
                endGameByTimeout('b');
                return;
            }
        }

        updateTimerDisplay();
    }, 100);
}

// True if `color` ('w' or 'b') has enough material left to deliver mate
// (FIDE-style flag rules, simplified): a lone king, or king + single minor
// piece, cannot win, so the opponent flagging is a draw instead of a loss.
function hasMatingMaterial(color) {
    const extras = [];
    for (const row of game.board()) {
        for (const p of row) {
            if (p && p.color === color && p.type !== 'k') extras.push(p.type);
        }
    }
    if (extras.length === 0) return false;
    if (extras.length === 1 && (extras[0] === 'n' || extras[0] === 'b')) return false;
    return true;
}

// Single choke point for a clock hitting zero: stops the tick loop, cancels
// any pending black move, wipes the premove queue, and reports the verdict.
// Without this, a pending blackMoveTimeout could keep the game going after
// time ran out.
function endGameByTimeout(side, options) {
    const opts = options || {};

    stopClocks();
    gameActive = false;
    clearPremoves('timeout_' + side, { removeHighlights: true, snapBoard: true });

    pmdbgLog('game_ended_by_timeout', { side });

    if (side === 'w') {
        if (hasMatingMaterial('b')) {
            document.getElementById('status').innerHTML = '<span class="fail">Time out! White loses on time.</span>';
            if (opts.record !== false) recordGameEnd('loss');
        } else {
            document.getElementById('status').innerHTML =
                '<span class="warn">Time out! Draw — Black has insufficient material.</span>';
            if (opts.record !== false) recordGameEnd('draw');
        }
    } else if (hasMatingMaterial('w')) {
        document.getElementById('status').innerHTML = '<span class="success">Black ran out of time! White wins!</span>';
        if (opts.record !== false) recordGameEnd('win');
    } else {
        document.getElementById('status').innerHTML =
            '<span class="warn">Black ran out of time! Draw — White has insufficient material.</span>';
        if (opts.record !== false) recordGameEnd('draw');
    }

    updateTimerDisplay();
}

function maybeRecordGameEnd() {
    if (resultRecorded || !game.game_over()) return;
    if (game.in_checkmate()) {
        // game.turn() is the side that got mated.
        recordGameEnd(game.turn() === 'b' ? 'mate' : 'loss');
    } else {
        recordGameEnd('draw');
    }
}

function recordGameEnd(kind) {
    if (resultRecorded) return;
    resultRecorded = true;

    if (kind === 'mate') {
        stats.wins += 1;
        if (stats.bestRemaining === null || whiteTime > stats.bestRemaining) {
            stats.bestRemaining = Math.round(whiteTime * 10) / 10;
        }
    } else if (kind === 'win') {
        stats.wins += 1;
    } else if (kind === 'loss') {
        stats.losses += 1;
    } else {
        stats.draws += 1;
    }

    pmdbgLog('game_result_recorded', { kind, stats: { ...stats } });
    saveStats();
    renderStats();
}

function loadStats() {
    try {
        const raw = localStorage.getItem('premoveTrainerStats');
        if (raw) {
            const s = JSON.parse(raw);
            return {
                wins: Number(s.wins) || 0,
                losses: Number(s.losses) || 0,
                draws: Number(s.draws) || 0,
                bestRemaining: typeof s.bestRemaining === 'number' ? s.bestRemaining : null,
            };
        }
    } catch (e) {
        /* ignore */
    }
    return { wins: 0, losses: 0, draws: 0, bestRemaining: null };
}

function saveStats() {
    try {
        localStorage.setItem('premoveTrainerStats', JSON.stringify(stats));
    } catch (e) {
        /* ignore */
    }
}

function resetStats() {
    stats = { wins: 0, losses: 0, draws: 0, bestRemaining: null };
    saveStats();
    renderStats();
    pmdbgLog('stats_reset');
}

// Stops the clocks and any pending Black move without starting a new game.
function stopClocks() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
    if (blackMoveTimeout) {
        clearTimeout(blackMoveTimeout);
        blackMoveTimeout = null;
    }
}

// Custom FEN mode with nothing loaded yet: empty board, clocks stopped.
function showCustomFenPrompt() {
    stopClocks();
    clearPremoves('custom_fen_prompt', { removeHighlights: true, snapBoard: false });
    clearSelection('custom_fen_prompt');
    gameActive = false;
    game.clear();
    syncBoardDisplay(false);
    updateTimerDisplay();
    document.getElementById('status').innerHTML = 'Custom Scenario: paste a FEN and click Load.';
}

function resetBoard() {
    stopClocks();
    gameGeneration += 1;
    clearPremoves('resetBoard', { removeHighlights: true, snapBoard: false });
    clearSelection('resetBoard');
    moveHistory = [];
    resultRecorded = false;

    whiteTime = Math.max(0, Number(initialWhiteTime) || 0);
    blackTime = Math.max(0, Number(initialBlackTime) || 0);

    const ok = setupScenarioPosition();
    if (ok === false) {
        showCustomFenPrompt();
        return;
    }

    gameActive = true;
    syncBoardDisplay(false);
    updateTimerDisplay();
    updateStatus();
    startTimer();

    if (!game.game_over() && game.turn() === 'b' && blackTime > 0) {
        scheduleBlackMove();
    }
}

function applyTimeSetting(side, seconds) {
    const value = Math.max(0, Math.min(120, Number(seconds) || 0));
    const live = isGameLiveIgnoringClocks();
    if (side === 'w') {
        initialWhiteTime = value;
        if (live) whiteTime = value;
    } else {
        initialBlackTime = value;
        if (live) blackTime = value;
    }

    if (!live) {
        // No game in progress (flagged, mated, or nothing loaded): the new
        // time applies from the next position. Changing the live clock here
        // would let a finished game be played on with no clock running.
        return;
    }

    if (whiteTime <= 0 || blackTime <= 0) {
        // Ended via a slider, not real play — don't count it in the stats.
        endGameByTimeout(whiteTime <= 0 ? 'w' : 'b', { record: false });
        return;
    }

    updateTimerDisplay();
}

function setScenario(value) {
    currentScenario = normalizeScenario(value);
    updateScenarioVideo();

    const customControls = document.getElementById('customScenarioControls');
    const customError = document.getElementById('customFenError');
    if (customError) {
        customError.style.display = 'none';
        customError.textContent = '';
    }
    if (customControls) {
        customControls.style.display = currentScenario === 'customFen' ? 'flex' : 'none';
    }

    // resetBoard() replays a previously loaded custom FEN, or shows the
    // "paste a FEN" prompt (with the old game's clocks stopped) if none.
    resetBoard();
}

function loadCustomFenFromInput() {
    const input = document.getElementById('customFen');
    if (!input) return;

    const fen = String(input.value || '').trim();
    if (!fen) {
        setCustomFenError('Please paste a FEN first.');
        return;
    }

    const error = validateScenarioFen(fen);
    if (error) {
        setCustomFenError(error);
        return;
    }

    setCustomFenError('');
    customFen = fen;
    currentScenario = 'customFen';
    resetBoard();
}

function initTrainer() {
    const config = {
        draggable: true,
        position: 'start',
        onDragStart: onDragStart,
        onDrop: onDrop,
        onSnapEnd: onSnapEnd,
        onSnapbackEnd: onSnapbackEnd,
        // Served from this repo: the copies on chessboardjs.com sit behind a
        // bot check and fail to load when hotlinked.
        pieceTheme: 'img/chesspieces/wikipedia/{piece}.png',
    };

    board = Chessboard('board', config);

    stats = loadStats();
    renderStats();

    const resetStatsBtn = document.getElementById('resetStatsBtn');
    if (resetStatsBtn) resetStatsBtn.addEventListener('click', resetStats);

    // Right-click on the board cancels all queued premoves (lichess-style).
    // The handler lives on document, not #board: chessboard.js appends the
    // piece being dragged to <body>, so a right-click landing on it would
    // never bubble through #board and the browser menu would open.
    document.addEventListener('contextmenu', function (e) {
        const t = e.target;
        const onBoard = t && t.closest && t.closest('#board');
        const onDraggedPiece = t && t.classList && t.classList.contains('piece-417db');
        if (!onBoard && !onDraggedPiece) return;

        e.preventDefault();
        clearSelection('user_right_click');
        if (premoves.length > 0) {
            clearPremoves('user_right_click', { removeHighlights: true, snapBoard: true });
            updateTimerDisplay();
        }
    });

    // chessboard.js starts a drag on any mousedown, including right-button —
    // which pairs with the context menu to leave a phantom drag behind.
    // Swallow right/middle-button presses before they reach its handlers
    // (capture phase runs before the descendants' delegated listeners).
    //
    // The same capture-phase listener (for mousedown and touchstart) runs
    // click-to-move: with a piece selected, a press on an empty or Black
    // square is the second click, so it plays the move and is swallowed
    // before chessboard.js sees it. Presses on White pieces pass through:
    // chessboard.js starts its drag and onDragStart() (re)selects the piece.
    const boardEl = document.getElementById('board');
    if (boardEl) {
        const onBoardPressCapture = function (e) {
            const swallow = function () {
                e.preventDefault();
                e.stopPropagation();
            };

            if (e.type === 'touchstart') {
                lastBoardTouchMs = pmdbgNowMs();
                if (e.touches && e.touches.length > 1) return;
            } else {
                if (e.button !== 0) {
                    pmdbgLog('non_left_mousedown_blocked', { button: e.button });
                    swallow();
                    return;
                }
                // Mobile browsers follow a tap with a synthesized mousedown.
                // chessboard.js would start a second drag from it, and that
                // second press-and-release would deselect the piece just tapped.
                if (pmdbgNowMs() - lastBoardTouchMs < 800) {
                    pmdbgLog('compat_mousedown_after_touch_blocked');
                    swallow();
                    return;
                }
            }

            if (!selectedSquare) return;

            const squareEl = e.target && e.target.closest ? e.target.closest('[data-square]') : null;
            const square = squareEl ? squareEl.getAttribute('data-square') : null;
            if (!square) {
                clearSelection('press_off_squares');
                return;
            }
            // Own piece (including the selected one): let chessboard.js drag it.
            if (isSelectableSquare(square)) return;

            swallow();
            if (isSelectableSquare(selectedSquare)) {
                clickMove(selectedSquare, square);
            } else {
                clearSelection('selected_piece_no_longer_movable');
            }
        };
        boardEl.addEventListener('mousedown', onBoardPressCapture, true);
        boardEl.addEventListener('touchstart', onBoardPressCapture, { capture: true, passive: false });
    }

    // A press anywhere off the board drops the click-to-move selection. The
    // piece chessboard.js is dragging (or snapping back) lives in <body>, so a
    // press on it — like the mousedown a phone sends right after a tap — still
    // counts as on the board.
    const onPressOffBoard = function (e) {
        if (!selectedSquare) return;
        const t = e.target;
        if (t && t.closest && t.closest('#board')) return;
        if (t && t.classList && t.classList.contains('piece-417db')) return;
        clearSelection('press_off_board');
    };
    document.addEventListener('mousedown', onPressOffBoard);
    document.addEventListener('touchstart', onPressOffBoard, { passive: true });

    // Keyboard shortcut: N = new position (ignored while typing in inputs).
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'n' && e.key !== 'N') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        resetBoard();
    });

    // chessboard.js rebuilds the square DOM on resize, which drops our
    // highlight classes and preview — re-apply them.
    window.addEventListener('resize', function () {
        if (!board) return;
        board.resize();
        syncBoardDisplay(false);
        if (premoves.length > 0) renderPremoveHighlights();
    });

    // Maximize/minimize the board (persisted across reloads).
    const boardSizeBtn = document.getElementById('boardSizeBtn');
    if (boardSizeBtn) {
        const applyBoardSize = function (maximized) {
            document.body.classList.toggle('board-max', maximized);
            boardSizeBtn.textContent = maximized ? '⛶ Minimize board' : '⛶ Maximize board';
            board.resize();
            syncBoardDisplay(false);
            if (premoves.length > 0) renderPremoveHighlights();
        };

        boardSizeBtn.addEventListener('click', function () {
            const maximized = !document.body.classList.contains('board-max');
            try {
                localStorage.setItem('premoveTrainerBoardMax', maximized ? '1' : '0');
            } catch (e) {
                /* ignore */
            }
            pmdbgLog('board_size_toggled', { maximized });
            applyBoardSize(maximized);
        });

        let startMaximized = false;
        try {
            startMaximized = localStorage.getItem('premoveTrainerBoardMax') === '1';
        } catch (e) {
            /* ignore */
        }
        if (startMaximized) applyBoardSize(true);
    }

    const slider = document.getElementById('blackDelay');
    const valueDisplay = document.getElementById('blackDelayValue');

    slider.addEventListener('input', function () {
        blackMoveDelay = parseFloat(this.value);
        valueDisplay.textContent = blackMoveDelay.toFixed(1) + 's';
    });

    const newPositionBtn = document.getElementById('newPositionBtn');
    if (newPositionBtn) newPositionBtn.addEventListener('click', resetBoard);

    const scenarioSelect = document.getElementById('scenarioSelect');
    if (scenarioSelect) {
        currentScenario = normalizeScenario(scenarioSelect.value);
        updateScenarioVideo();
        scenarioSelect.addEventListener('change', function () {
            setScenario(this.value);
        });
    }

    const loadFenBtn = document.getElementById('loadFenBtn');
    const customFenInput = document.getElementById('customFen');
    const customControls = document.getElementById('customScenarioControls');
    if (customControls) {
        customControls.style.display = currentScenario === 'customFen' ? 'flex' : 'none';
    }
    if (loadFenBtn) {
        loadFenBtn.addEventListener('click', loadCustomFenFromInput);
    }
    if (customFenInput) {
        customFenInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                loadCustomFenFromInput();
            }
        });
    }

    const whiteTimeSlider = document.getElementById('whiteTime');
    const whiteTimeValue = document.getElementById('whiteTimeValue');
    const blackTimeSlider = document.getElementById('blackTime');
    const blackTimeValue = document.getElementById('blackTimeValue');

    if (whiteTimeSlider && whiteTimeValue) {
        initialWhiteTime = parseFloat(whiteTimeSlider.value);
        whiteTimeValue.textContent = initialWhiteTime.toFixed(1) + 's';
        whiteTimeSlider.addEventListener('input', function () {
            const v = parseFloat(this.value);
            whiteTimeValue.textContent = v.toFixed(1) + 's';
            applyTimeSetting('w', v);
        });
    }

    if (blackTimeSlider && blackTimeValue) {
        initialBlackTime = parseFloat(blackTimeSlider.value);
        blackTimeValue.textContent = initialBlackTime.toFixed(1) + 's';
        blackTimeSlider.addEventListener('input', function () {
            const v = parseFloat(this.value);
            blackTimeValue.textContent = v.toFixed(1) + 's';
            applyTimeSetting('b', v);
        });
    }

    updateTimerDisplay();
    resetBoard();
}

window.resetBoard = resetBoard;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTrainer);
} else {
    initTrainer();
}

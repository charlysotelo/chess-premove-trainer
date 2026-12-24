// Scenario setup + position helpers.

// Valid scenario ids, in the order they appear in the dropdown.
const SCENARIOS = ['kq', 'kr', 'resetMate', 'customFen'];

function normalizeScenario(value) {
    return SCENARIOS.includes(value) ? value : 'kq';
}

// Random K + piece vs K position, White to move. `pieceType` is a chess.js
// piece letter: 'q' for K+Q vs K, 'r' for K+R vs K.
function generateRandomPosition(pieceType) {
    const type = pieceType || 'q';
    game.clear();

    // Place white king
    let wkPos = getRandomSquare();
    game.put({ type: 'k', color: 'w' }, wkPos);

    // Place the white piece (not adjacent to white king)
    let piecePos;
    do {
        piecePos = getRandomSquare();
    } while (piecePos === wkPos || areAdjacent(wkPos, piecePos));
    game.put({ type, color: 'w' }, piecePos);

    // Place black king (not adjacent to any white piece and not in check initially)
    let bkPos;
    let attempts = 0;
    do {
        bkPos = getRandomSquare();
        attempts++;
        if (attempts > 100) {
            // Reset and try again
            return generateRandomPosition(type);
        }
    } while (
        bkPos === wkPos ||
        bkPos === piecePos ||
        areAdjacent(bkPos, wkPos) ||
        areAdjacent(bkPos, piecePos) ||
        isSquareAttacked(bkPos)
    );
    game.put({ type: 'k', color: 'b' }, bkPos);

    moveHistory = [];
    premoves = [];
}

function setupResetMatePosition() {
    game.clear();

    // White pieces in original squares (minus pawns)
    game.put({ type: 'k', color: 'w' }, 'e1');
    game.put({ type: 'q', color: 'w' }, 'd1');
    game.put({ type: 'r', color: 'w' }, 'a1');
    game.put({ type: 'r', color: 'w' }, 'h1');
    game.put({ type: 'b', color: 'w' }, 'c1');
    game.put({ type: 'b', color: 'w' }, 'f1');
    game.put({ type: 'n', color: 'w' }, 'b1');
    game.put({ type: 'n', color: 'w' }, 'g1');

    // Place black king on a random legal square (not occupied, not adjacent to white king, not in check)
    const whiteKingSquare = 'e1';
    let bkPos = null;
    let attempts = 0;

    while (attempts < 800) {
        attempts++;
        const candidate = getRandomSquare();

        // must be empty
        if (game.get(candidate)) continue;

        // kings cannot be adjacent
        if (areAdjacent(candidate, whiteKingSquare)) continue;

        // Build a temp position to verify legality and that black is not in check
        const temp = new Chess();
        if (!temp.load(game.fen())) continue;
        temp.put({ type: 'k', color: 'b' }, candidate);

        // Switch to black-to-move to check if black is in check
        const fenParts = temp.fen().split(' ');
        fenParts[1] = 'b';
        const fenB = fenParts.join(' ');
        const loaded = temp.load(fenB);
        if (!loaded) continue;
        if (temp.in_check()) continue;

        bkPos = candidate;
        break;
    }

    if (!bkPos) bkPos = 'b7';
    game.put({ type: 'k', color: 'b' }, bkPos);

    moveHistory = [];
    premoves = [];
}

function setupScenarioPosition() {
    if (currentScenario === 'resetMate') {
        setupResetMatePosition();
        return true;
    }

    if (currentScenario === 'customFen') {
        if (!customFen) return false;
        try {
            const ok = game.load(customFen);
            if (!ok) return false;
        } catch (e) {
            return false;
        }
        moveHistory = [];
        premoves = [];
        return true;
    }

    if (currentScenario === 'kr') {
        generateRandomPosition('r');
        return true;
    }

    // default: KQ vs K randomized
    generateRandomPosition('q');
    return true;
}

// Returns an error message if `fen` is not a playable position, or '' if it
// is. chess.js 0.10.3 accepts FENs with no kings, or with the side that just
// moved still in check, both of which break the game loop.
function validateScenarioFen(fen) {
    const test = new Chess();
    let ok = false;
    try {
        ok = test.load(fen);
    } catch (e) {
        ok = false;
    }
    if (!ok) return 'Invalid FEN. Please check the format and try again.';

    const placement = fen.split(/\s+/)[0];
    const whiteKings = (placement.match(/K/g) || []).length;
    const blackKings = (placement.match(/k/g) || []).length;
    if (whiteKings !== 1 || blackKings !== 1) {
        return 'The position needs exactly one white king and one black king.';
    }

    // The side that is not to move must not be in check.
    const parts = test.fen().split(' ');
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-';
    const flipped = new Chess();
    if (flipped.load(parts.join(' ')) && flipped.in_check()) {
        return 'Illegal position: the side that just moved is in check.';
    }

    if (test.game_over()) return 'That position is already over (checkmate or draw).';
    return '';
}

function getRandomSquare() {
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const ranks = ['1', '2', '3', '4', '5', '6', '7', '8'];
    return files[Math.floor(Math.random() * 8)] + ranks[Math.floor(Math.random() * 8)];
}

function areAdjacent(sq1, sq2) {
    const file1 = sq1.charCodeAt(0) - 97;
    const rank1 = parseInt(sq1[1]) - 1;
    const file2 = sq2.charCodeAt(0) - 97;
    const rank2 = parseInt(sq2[1]) - 1;

    return Math.abs(file1 - file2) <= 1 && Math.abs(rank1 - rank2) <= 1;
}

function isSquareAttacked(square) {
    // True if any piece of the side to move (white during setup) can move to
    // this square. Good enough for placement checks on a sparse board.
    return game.moves({ verbose: true }).some((move) => move.to === square);
}

function fenToPosition(fen) {
    const placement = fen.split(' ')[0];
    const ranks = placement.split('/');
    const position = {};
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

    for (let r = 0; r < 8; r++) {
        const rankStr = ranks[r];
        let fileIndex = 0;
        for (const ch of rankStr) {
            if (ch >= '1' && ch <= '8') {
                fileIndex += parseInt(ch, 10);
                continue;
            }

            const color = ch === ch.toUpperCase() ? 'w' : 'b';
            const pieceLetter = ch.toLowerCase();
            const typeMap = {
                p: 'P',
                n: 'N',
                b: 'B',
                r: 'R',
                q: 'Q',
                k: 'K',
            };
            const type = typeMap[pieceLetter];
            const file = files[fileIndex];
            const rank = 8 - r;
            position[file + rank] = color + type;
            fileIndex += 1;
        }
    }

    return position;
}

// Shared mutable state for the premove trainer.
// This file must be loaded after chess.js (Chess global).

let game = new Chess();
let board = null;
let moveHistory = [];
let whiteTime = 5.0;
let blackTime = 60.0;
let initialWhiteTime = 5.0;
let initialBlackTime = 60.0;
let timerInterval = null;
let premoves = [];
let blackMoveDelay = 1.0;
let blackMoveTimeout = null;
let currentScenario = 'kq';
let customFen = '';
let premoveAutoPending = false;
let premoveAutoTimeout = null;
let dragStartedOnTurn = null;
let dragStartedAtMs = 0;
let isDragging = false;
let boardSyncPending = false;
let resultRecorded = false;
// True while a game is in progress: set by resetBoard(), cleared when a clock
// flags or no position is loaded. Checkmate/draw are read from `game` itself.
let gameActive = false;
// Bumped on every new position, so a drop can tell whether its drag began in
// the current game.
let gameGeneration = 0;
let dragStartedInGame = 0;
let stats = { wins: 0, losses: 0, draws: 0, bestRemaining: null };
// Click-to-move: the White square picked by a first click (null when none),
// whether the current drag began on that already-selected square (so a second
// click on it deselects), and when the board last saw a touch (to ignore the
// mouse events browsers synthesize after a tap).
let selectedSquare = null;
let dragStartedOnSelected = false;
let lastBoardTouchMs = -Infinity;

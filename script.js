const playersInput = document.getElementById('playersInput');
const resultsInput = document.getElementById('resultsInput');
const startBtn = document.getElementById('startBtn');
const startAllBtn = document.getElementById('startAllBtn');
const resetBtn = document.getElementById('resetBtn');
const errorMsg = document.getElementById('errorMsg');
const setupPanel = document.getElementById('setup');
const gamePanel = document.getElementById('game');
const canvas = document.getElementById('ladderCanvas');
const ctx = canvas.getContext('2d');

let COL_WIDTH = 100;
let ROW_HEIGHT = 34;
const TOP_MARGIN = 60;
const BOTTOM_MARGIN = 60;
const MIN_ROWS = 10;

let players = [];
let results = [];
let rungs = []; // rungs[row] = array of booleans, true if a rung connects col i and i+1
let rowsCount = 0;
let canvasWidth = 0;
let canvasHeight = 0;
let finished = new Set(); // columns whose animation already revealed
let animating = false;
let runners = []; // columns currently animating, run together in one shared loop

function parseList(str) {
  return str.split(',').map(s => s.trim()).filter(s => s.length > 0);
}

function computeLayout(n) {
  const app = document.querySelector('.app');
  const containerWidth = Math.min(app.clientWidth - 32, window.innerWidth - 48);
  const reservedHeight = 230; // header + controls + banner + paddings
  const availableHeight = Math.max(320, window.innerHeight - reservedHeight);

  rowsCount = Math.max(MIN_ROWS, n * 3);
  COL_WIDTH = Math.max(50, Math.min(110, Math.floor(containerWidth / n)));
  ROW_HEIGHT = Math.max(12, Math.min(34, Math.floor((availableHeight - TOP_MARGIN - BOTTOM_MARGIN) / rowsCount)));
}

function buildLadder(n) {
  rungs = [];
  for (let r = 0; r < rowsCount; r++) {
    const row = new Array(n - 1).fill(false);
    let i = 0;
    while (i < n - 1) {
      if (Math.random() < 0.35) {
        row[i] = true;
        i += 2;
      } else {
        i += 1;
      }
    }
    rungs.push(row);
  }
}

function traceColumn(startCol) {
  let col = startCol;
  const points = [{ x: colX(col), y: rowY(0) }];
  for (let r = 0; r < rowsCount; r++) {
    const midY = rowY(r) + ROW_HEIGHT / 2;
    const row = rungs[r];

    // straight down to the rung level
    points.push({ x: colX(col), y: midY });

    // sideways along the rung, if one connects this column
    let nextCol = col;
    if (col > 0 && row[col - 1]) {
      nextCol = col - 1;
    } else if (col < players.length - 1 && row[col]) {
      nextCol = col + 1;
    }
    if (nextCol !== col) {
      points.push({ x: colX(nextCol), y: midY });
      col = nextCol;
    }

    // straight down to the bottom of this row
    points.push({ x: colX(col), y: rowY(r + 1) });
  }
  return { points, finalCol: col };
}

function colX(col) {
  return COL_WIDTH / 2 + col * COL_WIDTH;
}

function rowY(row) {
  return TOP_MARGIN + row * ROW_HEIGHT;
}

function setupCanvasSize(n) {
  canvasWidth = n * COL_WIDTH;
  canvasHeight = TOP_MARGIN + rowsCount * ROW_HEIGHT + BOTTOM_MARGIN;
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  canvas.style.width = canvasWidth + 'px';
  canvas.style.height = canvasHeight + 'px';
}

function drawBase() {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  const fontSize = Math.max(10, Math.min(14, Math.floor(COL_WIDTH / 7)));

  // vertical lines
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 2;
  for (let c = 0; c < players.length; c++) {
    const x = colX(c);
    ctx.beginPath();
    ctx.moveTo(x, TOP_MARGIN);
    ctx.lineTo(x, TOP_MARGIN + rowsCount * ROW_HEIGHT);
    ctx.stroke();
  }

  // horizontal rungs
  ctx.strokeStyle = '#6d5bd0';
  ctx.lineWidth = 3;
  for (let r = 0; r < rowsCount; r++) {
    const y = rowY(r) + ROW_HEIGHT / 2;
    rungs[r].forEach((has, i) => {
      if (has) {
        ctx.beginPath();
        ctx.moveTo(colX(i), y);
        ctx.lineTo(colX(i + 1), y);
        ctx.stroke();
      }
    });
  }

  // top labels
  ctx.fillStyle = '#333';
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  players.forEach((name, c) => {
    ctx.fillText(name, colX(c), TOP_MARGIN - 30);
  });

  // clickable circles at top
  const runningCols = new Set(runners.map(r => r.col));
  players.forEach((name, c) => {
    ctx.beginPath();
    ctx.arc(colX(c), TOP_MARGIN - 12, 8, 0, Math.PI * 2);
    ctx.fillStyle = finished.has(c) ? '#bbb' : runningCols.has(c) ? '#4facfe' : '#6d5bd0';
    ctx.fill();
  });

  // bottom labels
  ctx.fillStyle = '#333';
  ctx.font = `bold ${fontSize}px sans-serif`;
  results.forEach((name, c) => {
    ctx.fillText(name, colX(c), TOP_MARGIN + rowsCount * ROW_HEIGHT + 30);
  });
}

function drawPathSegment(points, upToIndex, color, withMarker) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  for (let i = 0; i <= upToIndex && i < points.length; i++) {
    const p = points[i];
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();

  if (withMarker) {
    const head = points[Math.min(upToIndex, points.length - 1)];
    ctx.beginPath();
    ctx.arc(head.x, head.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function drawFinishedPaths() {
  finished.forEach(c => {
    const { points } = traceColumn(c);
    drawPathSegment(points, points.length - 1, `hsl(${(c * 67) % 360}, 70%, 75%)`, false);
  });
}

const ANIM_STEP_PX = 6; // how far the marker moves per frame, in canvas pixels

function pointAtDistance(points, distance) {
  let remaining = distance;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = Math.abs(b.x - a.x) + Math.abs(b.y - a.y); // axis-aligned segment
    if (remaining <= segLen) {
      const t = segLen === 0 ? 0 : remaining / segLen;
      return {
        point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        upToIndex: i - 1,
      };
    }
    remaining -= segLen;
  }
  return { point: points[points.length - 1], upToIndex: points.length - 1 };
}

function totalPathLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
  }
  return len;
}

function createRunner(col) {
  const { points, finalCol } = traceColumn(col);
  return {
    col,
    points,
    finalCol,
    traveled: 0,
    totalLength: totalPathLength(points),
    color: `hsl(${(col * 67) % 360}, 70%, 45%)`,
  };
}

function runLoop() {
  drawBase();
  drawFinishedPaths();

  runners.forEach(r => {
    const { point: head, upToIndex } = pointAtDistance(r.points, r.traveled);
    const partialPoints = r.points.slice(0, upToIndex + 1).concat([head]);
    drawPathSegment(partialPoints, partialPoints.length - 1, r.color, true);
  });

  const stillRunning = [];
  runners.forEach(r => {
    if (r.traveled < r.totalLength) {
      r.traveled = Math.min(r.totalLength, r.traveled + ANIM_STEP_PX);
      stillRunning.push(r);
    } else {
      finished.add(r.col);
      appendResultLine(players[r.col], results[r.finalCol]);
    }
  });
  runners = stillRunning;

  if (runners.length > 0) {
    requestAnimationFrame(runLoop);
  } else {
    animating = false;
  }
}

function startRuns(cols) {
  const alreadyRunning = new Set(runners.map(r => r.col));
  cols.forEach(col => {
    if (finished.has(col) || alreadyRunning.has(col)) return;
    runners.push(createRunner(col));
  });
  if (runners.length > 0 && !animating) {
    animating = true;
    requestAnimationFrame(runLoop);
  }
}

function appendResultLine(playerName, resultName) {
  let log = document.getElementById('resultsLog');
  if (!log) {
    log = document.createElement('div');
    log.id = 'resultsLog';
    log.className = 'results-log';
    gamePanel.appendChild(log);
  }
  const line = document.createElement('div');
  line.className = 'result-line';
  line.textContent = `${playerName} → ${resultName}`;
  log.appendChild(line);
}

canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = (e.clientX - rect.left) * scaleX;
  const y = (e.clientY - rect.top) * scaleY;

  if (y > TOP_MARGIN - 24 && y < TOP_MARGIN) {
    for (let c = 0; c < players.length; c++) {
      const cx = colX(c);
      if (Math.abs(x - cx) < COL_WIDTH / 2) {
        startRuns([c]);
        return;
      }
    }
  }
});

startAllBtn.addEventListener('click', () => {
  startRuns(players.map((_, i) => i));
});

startBtn.addEventListener('click', () => {
  players = parseList(playersInput.value);
  results = parseList(resultsInput.value);
  errorMsg.textContent = '';

  if (players.length < 2) {
    errorMsg.textContent = '참가자를 2명 이상 입력해주세요.';
    return;
  }
  if (players.length !== results.length) {
    errorMsg.textContent = '참가자 수와 결과 수가 같아야 합니다.';
    return;
  }

  finished = new Set();
  runners = [];
  animating = false;
  const existingLog = document.getElementById('resultsLog');
  if (existingLog) existingLog.remove();

  computeLayout(players.length);
  buildLadder(players.length);
  setupCanvasSize(players.length);
  drawBase();

  setupPanel.classList.add('hidden');
  gamePanel.classList.remove('hidden');
});

window.addEventListener('resize', () => {
  if (gamePanel.classList.contains('hidden') || players.length === 0) return;
  computeLayout(players.length);
  setupCanvasSize(players.length);
  drawBase();
  drawFinishedPaths();
});

resetBtn.addEventListener('click', () => {
  gamePanel.classList.add('hidden');
  setupPanel.classList.remove('hidden');
  runners = [];
  animating = false;
  const existingLog = document.getElementById('resultsLog');
  if (existingLog) existingLog.remove();
});

const arrows = [
  ["ArrowRight", 1, 0], ["ArrowDown", 0, 1], ["ArrowLeft", -1, 0], ["ArrowUp", 0, -1],
];
const defaultBoard = { columns: 16, rows: 12, head: [5, 6], firstFruit: [8, 6] };
const cellId = ([x, y]) => x + "," + y;
const sameCell = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const move = ([x, y], direction) => [x + arrows[direction][1], y + arrows[direction][2]];
const fail = (ruleId) => { throw Object.assign(new Error("Snake expectation failed."), { ruleId }); };

async function readBoard(frame, { columns, rows }) {
  return frame.locator("#game canvas").first().evaluate((canvas, board) => {
    const drawing = canvas.getContext("2d");
    const { columns, rows } = board;
    if (!drawing || canvas.width < 16 + columns * 16 || canvas.height < 16 + rows * 16 ||
        canvas.width > 2048 || canvas.height > 2048) return null;
    const area = drawing.getImageData(16, 16, columns * 16, rows * 16);
    const result = { body: [], heads: [], fruit: [] };
    const colors = { "252,241,100": "heads", "50,214,161": "body", "255,103,77": "fruit" };
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = ((row * 16 + 8) * area.width + column * 16 + 8) * 4;
        const [r, g, b, alpha] = area.data.subarray(index, index + 4);
        const key = alpha === 255 && colors[[r, g, b].join(",")];
        if (key) result[key].push([column + 1, row + 1]);
      }
    }
    return result;
  }, { columns, rows });
}

// Search simulated moves while steering the live game exclusively with keyboard events.
function route(body, direction, fruit, outside, objective) {
  const remaining = ([x, y]) => objective === "fruit" ? Math.abs(x - fruit[0]) + Math.abs(y - fruit[1]) : 0;
  const buckets = new Map([[remaining(body[0]), [{ body, direction, path: [] }]]]);
  const visited = new Set();
  let explored = 0;
  for (let priority = remaining(body[0]); priority <= 50 && explored < 10_000; priority++) {
    const queue = buckets.get(priority);
    if (!queue) continue;
    for (let index = 0; index < queue.length && explored < 10_000; index++) {
      const current = queue[index];
      const key = current.direction + ":" + current.body.map(cellId).join(";");
      if (visited.has(key) || current.path.length === 50) continue;
      visited.add(key);
      explored++;
      for (const nextDirection of [current.direction, (current.direction + 1) % 4, (current.direction + 3) % 4]) {
        const next = move(current.body[0], nextDirection);
        const path = [...current.path, nextDirection];
        const eating = sameCell(next, fruit);
        const occupied = eating ? current.body : current.body.slice(0, -1);
        const hitWall = outside(next);
        const hitBody = occupied.some((item) => sameCell(next, item));
        if ((objective === "wall" && hitWall) || (objective === "self" && !hitWall && hitBody) ||
            (objective === "fruit" && eating && !hitWall && !hitBody)) return path;
        if (hitWall || hitBody || eating) continue;
        const score = path.length + remaining(next);
        const target = buckets.get(score) ?? [];
        if (!buckets.has(score)) buckets.set(score, target);
        target.push({ body: [next, ...occupied], direction: nextDirection, path });
      }
    }
  }
}

export async function verifySnake({ page, frame, state, press, capture, startFresh, snake }) {
  const board = snake.board ?? defaultBoard;
  const { columns, rows, head, firstFruit } = board;
  const { intervalMs, initialCells, cellsPerFruit, gridId, growthId, fruitId, endingId } = snake;
  if (intervalMs < 50 || intervalMs > 1_200 || initialCells > 64 || cellsPerFruit !== 1 ||
      columns * rows < initialCells + 9) fail(gridId);
  const outside = ([x, y]) => x < 1 || x > columns || y < 1 || y > rows;
  const boardState = () => readBoard(frame, board);
  const assertBoard = async (body, fruit, score, result = null) => {
    const observed = await boardState();
    if (!observed || observed.heads.length !== 1 || !sameCell(observed.heads[0], body[0])) fail(gridId);
    const occupied = new Set(observed.body.map(cellId));
    if (occupied.size !== body.length - 1 || body.slice(1).some((cell) => !occupied.has(cellId(cell)))) fail(growthId);
    if (observed.fruit.length !== 1 || body.some((cell) => sameCell(cell, observed.fruit[0])) ||
        (fruit && !sameCell(fruit, observed.fruit[0]))) fail(fruitId);
    const run = await state();
    if (run.error || run.result !== result || run.score !== score) fail(endingId);
    return observed.fruit[0];
  };
  const initialized = await boardState();
  const heading = arrows.findIndex((_, index) => initialized?.body.some((part) => sameCell(part, move(head, (index + 2) % 4))));
  if (heading < 0) fail(gridId);
  const original = Array.from({ length: initialCells }, (_, index) => [
    head[0] - index * arrows[heading][1], head[1] - index * arrows[heading][2],
  ]);
  const virtualNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(new Date(virtualNow + 100));
  await assertBoard(original, firstFruit, 0);
  await page.clock.runFor(1_000);
  await assertBoard(original, firstFruit, 0);
  let body = original;
  let direction = heading;
  let fruit = firstFruit;
  let score = 0;
  let firstStep = true;
  async function step(nextDirection) {
    if (direction !== nextDirection) await press(arrows[nextDirection][0], 0);
    const next = move(body[0], nextDirection);
    const eating = sameCell(next, fruit);
    const occupied = eating ? body : body.slice(0, -1);
    const crash = outside(next) || occupied.some((cell) => sameCell(next, cell));
    await page.clock.runFor(intervalMs + (firstStep ? Math.min(32, intervalMs - 1) : 0));
    firstStep = false;
    if (crash) {
      await assertBoard(body, fruit, score, "lost");
      return;
    }
    body = [next, ...occupied];
    direction = nextDirection;
    if (eating) score++;
    fruit = await assertBoard(body, eating ? null : fruit, score);
  }
  await press(snake.start, 0);
  // Exercise the first fruit with the original trajectory when it lies straight ahead.
  for (let fruitIndex = 0; fruitIndex < 9; fruitIndex++) {
    const path = route(body, direction, fruit, outside, "fruit");
    if (!path) fail(fruitId);
    for (const turn of path) await step(turn);
    if (score !== fruitIndex + 1) fail(growthId);
  }
  const screenshot = await capture();
  if (!snake.wall && !snake.self) fail(endingId);
  const collision = snake.self ? "self" : "wall";
  const path = route(body, direction, fruit, outside, collision);
  if (!path) fail(endingId);
  for (const turn of path) await step(turn);
  await page.clock.runFor(intervalMs * 2);
  await assertBoard(body, fruit, score, "lost");
  if (snake.restart.toLowerCase() === "host") return screenshot;
  await press(snake.restart, 0);
  await page.clock.runFor(32);
  // The previous run's end signal is cleared by the host when the frame is remounted.
  const restarted = await boardState();
  if (!sameCell(restarted?.heads[0], head) || restarted?.body.length !== initialCells - 1 ||
      restarted?.body.some((cell) => !original.slice(1).some((part) => sameCell(part, cell))) ||
      restarted.fruit.length !== 1 || !sameCell(restarted.fruit[0], firstFruit)) fail(endingId);
  if (snake.wall && snake.self) {
    await page.clock.resume();
    await startFresh();
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(now + 100));
    await assertBoard(original, firstFruit, 0);
    body = original;
    direction = heading;
    fruit = firstFruit;
    score = 0;
    firstStep = true;
    await press(snake.start, 0);
    const wall = route(body, direction, fruit, outside, "wall");
    if (!wall) fail(endingId);
    for (const turn of wall) await step(turn);
  }
  return screenshot;
}

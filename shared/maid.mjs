// Custom scene sheet, not a Codex marketplace v2 atlas. The legacy three
// rows remain usable; the seven-row version adds eight poses per reaction.
const WIDTH = 384;
const HEIGHT = 416;
const wave = [0, 1, 2, 3, 2, 1];
const reactions = {
  failed: {
    row: 3, duration: 4000, still: 2,
    steps: [[0, 240], [1, 320], [2, 400], [3, 280], [4, 280], [3, 280],
      [4, 280], [2, 400], [5, 400], [6, 520], [7, 600]],
  },
  completed: {
    row: 5, duration: 3000, still: 1,
    steps: [[0, 220], [1, 300], [2, 180], [3, 140], [2, 180], [3, 140],
      [4, 320], [5, 360], [6, 560], [7, 600]],
  },
};

function reactionFrame(reaction, elapsed) {
  for (const [frame, duration] of reaction.steps) {
    if (elapsed < duration) return frame;
    elapsed -= duration;
  }
  return reaction.steps.at(-1)[0];
}

export function createMaid(canvas, image, signal) {
  if (image.naturalWidth !== WIDTH * 4 || ![HEIGHT * 3, HEIGHT * 7].includes(image.naturalHeight))
    throw new Error("Invalid otter maid scene sheet");
  const hasReactions = image.naturalHeight === HEIGHT * 7;
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = true;
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let scene = "idle";
  let baseScene = "idle";
  let reaction;
  const played = new Set();
  let started = performance.now();
  let lastFrame;
  let request;
  let stopped = false;
  const selectScene = (next, time) => {
    if (next === scene) return;
    scene = next;
    started = time;
  };
  const paint = (time) => {
    if (stopped || signal?.aborted) return;
    // Expiry uses real elapsed time even with reduced motion or a hidden
    // document, so returning to a tab never replays an old result.
    if (reaction && time - started >= reactions[reaction].duration) {
      reaction = undefined;
      selectScene(baseScene, time);
    }
    if (canvas.ownerDocument.hidden) return;
    const elapsed = reduced ? 0 : Math.max(0, time - started);
    let row = scene === "repair" ? 2 : scene === "wave" ? 1 : 0;
    let frame = scene === "repair"
      ? Math.floor(elapsed / 240) % 4
      : scene === "wave"
        ? wave[Math.floor(elapsed / 180) % wave.length]
        : elapsed % 4200 >= 3980 && elapsed % 4200 < 4140 ? 1 : 0;
    if (reaction) {
      const animation = reactions[reaction];
      frame = reduced ? animation.still : reactionFrame(animation, elapsed);
      row = animation.row + Math.floor(frame / 4);
      frame %= 4;
    }
    const identity = `${row}:${frame}`;
    if (identity === lastFrame) return;
    lastFrame = identity;
    context.clearRect(0, 0, WIDTH, HEIGHT);
    context.drawImage(image, frame * WIDTH, row * HEIGHT, WIDTH, HEIGHT, 0, 0, WIDTH, HEIGHT);
  };
  const draw = (time) => {
    if (stopped || signal?.aborted) return;
    paint(time);
    request = requestAnimationFrame(draw);
  };
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(request);
    context.clearRect(0, 0, WIDTH, HEIGHT);
  };
  const still = (avatar) => {
    const frame = canvas.ownerDocument.createElement("canvas");
    frame.width = avatar ? 64 : 192;
    frame.height = avatar ? 64 : 208;
    const painter = frame.getContext("2d");
    if (avatar) {
      painter.drawImage(image, 68, 24, 248, 248, 0, 0, 64, 64);
      painter.fillStyle = "#f47364";
      painter.beginPath();
      painter.arc(54, 10, 9, 0, Math.PI * 2);
      painter.fill();
      painter.strokeStyle = "#fff";
      painter.lineWidth = 3;
      painter.stroke();
    } else {
      painter.drawImage(image, 0, 0, WIDTH, HEIGHT, 0, 0, 192, 208);
    }
    return frame.toDataURL("image/png");
  };
  paint(started);
  request = requestAnimationFrame(draw);
  if (signal?.aborted) dispose();
  else signal?.addEventListener("abort", dispose, { once: true });
  return {
    setState(status, { running = 0, hover = false, result } = {}) {
      if (stopped) return;
      const time = performance.now();
      baseScene = running > 0 || status === "working" ? "repair" : hover ? "wave" : "idle";
      if (reaction && time - started >= reactions[reaction].duration) reaction = undefined;
      if (
        hasReactions && ["completed", "failed"].includes(result?.kind) && typeof result.epoch === "string" &&
        typeof result.threadId === "string" && typeof result.key === "string" &&
        Number.isSafeInteger(result.revision)
      ) {
        const id = JSON.stringify([result.epoch, result.threadId, result.key, result.revision]);
        if (!played.has(id)) {
          played.add(id);
          if (played.size > 256) played.delete(played.values().next().value);
          // Coalesce the same reaction without extending it. A fresh failure
          // can interrupt celebration; success never interrupts crying.
          if (!reaction || (result.kind === "failed" && reaction === "completed")) {
            reaction = result.kind;
            scene = reaction;
            started = time;
          }
        }
      }
      selectScene(reaction ?? baseScene, time);
      paint(time);
    },
    thumbnail: () => still(false),
    avatar: () => still(true),
    dispose() {
      signal?.removeEventListener("abort", dispose);
      dispose();
    },
  };
}

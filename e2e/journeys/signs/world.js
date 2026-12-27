// What the stand-ins below see and answer. Test code only: it is in the build that signs.vite.config.mjs
// makes for journey E, and never in the app.
//
// The journey drives it from the page:
//   __tmSign.sign([["hello", 0.9]])   the hand moves once and stops; the model will answer this
//   __tmSign.sign([], { move: false }) nothing moves: no sign is cut
//   __tmSign.sign(answer, { bent: true }) the hand goes and comes back, as in most signs. A sign
//                                     made at once on coming into the picture has to be one of
//                                     these: a straight line from outside is the hand coming in
//   __tmSign.sign("fails")            the model throws on this one
//   __tmSign.lower()                  the hands leave the picture
//   __tmSign.reach()                  the hand moves about for some seconds, as on its way to a
//                                     button, and then leaves the picture; the model is not told
//                                     what to answer, because it should not be asked
//   __tmSign.enter()                  the hand comes into the picture in a line and rests there,
//                                     with nothing signed; the model should not be asked either
//
// With tm_e2e_camera = "drawn" in the browser's storage the camera is a drawn picture too, for
// browsers and devices that have no test camera of their own (e2e/devices).
const MOVING = 14; // pictures in which the hand moves: longer than the shortest sign
const STILL = 9; // and stands still: long enough to end it

const world = {
  pictures: [], // the wrist's place in each picture to come; null: no hands
  answers: [], // what the model says to each sign, in the order the signs are made
  asked: 0,
  at: null, // where the hand is once there is nothing to come
  hold: 0, // ms the model takes
  sign(answer, { move = true, bent = false } = {}) {
    const from = world.end ?? 0.35;
    const step = from < 0.5 ? 0.02 : -0.02;
    if (move) {
      world.answers.push(answer);
      const places = Array.from({ length: MOVING }, (_, i) => from + (bent && i > MOVING / 2 ? MOVING - i : i) * step);
      world.pictures.push(...places);
    }
    world.end = move ? world.pictures.at(-1) : from;
    for (let i = 0; i < STILL; i += 1) world.pictures.push(world.end);
  },
  reach(pictures = 120) {
    const from = world.end ?? 0.35;
    for (let i = 0; i < pictures; i += 1) world.pictures.push(from + 0.02 * (i % 20 < 10 ? i % 20 : 20 - (i % 20)));
    world.lower();
  },
  enter() {
    for (let i = 0; i < MOVING; i += 1) world.pictures.push(0.35 + i * 0.02);
    world.end = 0.35 + (MOVING - 1) * 0.02;
    for (let i = 0; i < STILL; i += 1) world.pictures.push(world.end);
  },
  lower() {
    world.end = null;
    world.pictures.push(null);
  },
};
window.__tmSign = world;

if (localStorage.getItem("tm_e2e_camera") === "drawn" && navigator.mediaDevices) {
  navigator.mediaDevices.getUserMedia = async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
    const ctx = canvas.getContext("2d");
    let n = 0;
    const draw = () => {
      n += 1;
      ctx.fillStyle = `hsl(210 30% ${50 + (n % 20)}%)`; // a new picture each time
      ctx.fillRect(0, 0, 640, 360);
    };
    draw();
    const stream = canvas.captureStream(30);
    const timer = setInterval(() => (stream.active ? draw() : clearInterval(timer)), 33);
    return stream;
  };
}
export default world;

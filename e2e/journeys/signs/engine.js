// Stands in for src/features/landmarks/engine.js: a hand tracker that sees the hand of world.js.
// The camera, the cutting into signs and everything after it are the app's own.
import world from "./world.js";

const HAND = Array.from({ length: 21 }, (_, i) => [((i % 4) - 1.5) * 0.02 * (i > 0), -i * 0.008]);
const hand = (x) => HAND.map(([dx, dy]) => ({ x: x + dx, y: 0.55 + dy, z: 0 }));
const BODY = Array.from({ length: 33 }, (_, i) => ({ x: 0.5 + (i % 2 ? 0.12 : -0.12), y: 0.3 + i * 0.015, z: 0, visibility: 1 }));

export function loadEngine() {
  return Promise.resolve({
    delegate: "CPU",
    landmarker: {
      detectForVideo() {
        if (world.pictures.length) world.at = world.pictures.shift();
        return { poseLandmarks: [BODY], ...(world.at === null ? {} : { leftHandLandmarks: [hand(world.at)] }) };
      },
    },
  });
}

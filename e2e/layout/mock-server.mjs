/* eslint-env node */
// Mock RemotePy server for the layout check: answers the calls made by Home, My classrooms,
// Join a classroom, My courses and My videos with showcase-like data. Same protocol and function
// library as e2e/subtitle-designer/mock-server.mjs. Session "tok-empty" is a signed-in person in
// no classrooms (the "You're not in any classrooms yet" page). Usage: node mock-server.mjs <port>
import http from "node:http";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { WebSocketServer } = require("ws");

const PORT = Number(process.argv[2] || 8793);
const LIBRARY = JSON.parse(fs.readFileSync(new URL("../subtitle-designer/library.json", import.meta.url)));

const room = (id, name, description, studentCount) => ({
  id, name, description, is_public: true, owner: "talkmotionteam", role: "teacher", pending: null,
  student_count: studentCount, teacher_count: 1, created_at: "2026-11-29T08:00:00",
});
const ROOMS = [
  room(18, "ASL 101: Your First Signs", "New to American Sign Language? Start here. Learn the alphabet, numbers, greetings and everyday signs at your own pace.", 1),
  room(19, "Signing at Home: ASL for Families", "For parents, grandparents and siblings of Deaf and hard-of-hearing children.", 0),
  room(20, "ASL Story Time (Ages 4 to 8)", "Favorite picture books told in American Sign Language.", 12),
];
const course = (id, name, description, lessons, sections, access) => ({
  id, name, description, owner: "talkmotionteam", access, lesson_count: lessons, section_count: sections,
});
const VIDEO_IDS = ["DaMjr4AfYA0", "tkMg8g8vVUo", "hFCXyB6q2nU", "0FcwzMq4iWg", "y9Rj_X0IsKY", "RlTQEv5I_Y0", "XUg1eKl65p4", "QYYMBAEs6Vg"];
const recordings = VIDEO_IDS.map((v, i) => ({
  id: 400 + i, title: `Showcase lesson ${i + 1}`, description: "", original_video_url: `https://www.youtube.com/watch?v=${v}`,
  original_video_title: `Lesson ${i + 1}`, original_video_author: "Channel", original_video_duration: 60 * (i + 1),
  is_public: i % 2 === 0, create_user: "signer", create_time: "2026-11-29 08:00:00", shot_count: i % 3, caption_count: 0, video_id: v,
}));

const H = {
  "SessionServer.startSessionIfNotStarted": () => null,
  "SessionServer.getNewSessionId": () => "tok-new",
  "SessionServer.isLoggedIn": ({ sessionid }) => (["tok-signer", "tok-empty"].includes(sessionid)
    ? { isLoggedIn: true, isCompanyCreated: false, user: { username: "signer", first: "Sam", email: "signer@example.test" } }
    : { isLoggedIn: false }),
  "TalkMotionServer.listMyClassrooms": ({ sessionid }) => (sessionid === "tok-empty" ? { rows: [], total: 0 } : { rows: ROOMS, total: ROOMS.length }),
  "TalkMotionServer.browseClassrooms": () => ({ rows: ROOMS.map((r) => ({ ...r, role: null })), total: ROOMS.length }),
  "TalkMotionServer.getMyClassroomRequests": () => [],
  "TalkMotionServer.listCourses": () => ({
    mine: [course(47, "ASL Foundations", "Start signing from zero.", 1, 0, "owner")],
    shared: [course(52, "Math Foundations for Grades 1 to 4", "Khan Academy explanations.", 5, 1, "edit")],
  }),
  "TalkMotionServer.listVideoRecordings": () => ({ ok: true, scope: "mine", rows: recordings, total: recordings.length }),
};

const server = http.createServer((req, res) => { res.end("ok"); });
const wss = new WebSocketServer({ server, path: "/wss" });
wss.on("connection", (socket) => {
  socket.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    const { funcName, args = {} } = msg;
    let reply;
    if (funcName === "getPythonFunctionLibrary") reply = { funcName, return: LIBRARY };
    else if (H[funcName]) reply = { funcName, return: H[funcName](args) };
    else reply = { funcName, return: null };
    socket.send(JSON.stringify(reply));
  });
});
server.listen(PORT, () => console.log(`layout mock on ws://localhost:${PORT}/wss`));

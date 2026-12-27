/* eslint-env node */
// Who can watch a video (Deaf-first WP21, flag video_visibility): four choices, a link to give and
// to end, opening someone else's link, and the library with only the videos that have a signer.
import { defineJourney } from "../journey.mjs";

const CLASSIC = `http://localhost:${process.env.E2E_MOCK_PORT || 8798}/visibility`;
const THEIR_LINK = "0123456789abcdef0123456789abcdef01234567"; // of video 407, e2e/layout/mock-server.mjs
const about = {
  items: [],
  notCovered: "Who the real server lets in is tested with the server itself (server/talkmotion/tests); here a stand-in answers. YouTube is not reached, so no video plays.",
  needs: "stand-in",
  why: "videos come from the classic service, which does not run in staging",
};

export default defineJourney({
  name: "who-can-watch",
  flags: { video_visibility: true },
  parts: [
    { id: "choices", title: "the video's page says who can watch, and offers four choices", ...about },
    { id: "link", title: "anyone with the link: the server has it and the page shows the address to give", ...about },
    { id: "asked", title: "everyone: asked first, and nothing changes when it is cancelled", ...about },
    { id: "ended", title: "only me: asked first, then the link is gone", ...about },
    { id: "opened", title: "someone else's link opens their video and is taken out of the address", ...about },
    { id: "refused", title: "a link that was ended says so and what to do", ...about },
    { id: "signer", title: "the library: only videos with a signer, how many, and that the signing is not checked", ...about },
    { id: "nothing", title: "a filter that finds nothing leads back to all videos", ...about },
  ],
  async play({ page, step, done, appears, goes, visit }) {
    const stored = async (method = "GET") => (await fetch(CLASSIC, { method })).json();
    const button = (name) => page.getByRole("button", { name, exact: true });
    const choice = (name) => page.getByRole("button", { name: new RegExp(`^${name}`) });
    const pressed = async (name) => choice(name).evaluate((b) => b.getAttribute("aria-pressed") === "true");
    const address = () => page.evaluate(() => window.location.href);
    await stored("DELETE");

    const now = button("Who can watch: My classes");
    await step("Open my video", () => visit("/video-subtitles/library/401", now));
    await step("Press Who can watch", () => now.click());
    const group = page.getByRole("group", { name: "Who can watch" });
    await done("choices", (await appears(group)) && (await group.getByRole("button").count()) === 4 && (await pressed("My classes")));

    await step("Press Anyone with the link", () => choice("Anyone with the link").click());
    const field = page.getByLabel("Link to this video");
    const shown = (await appears(field)) ? await field.inputValue() : "";
    const given = await stored();
    await done("link", given.visibility === "link" && Boolean(given.link) && shown.endsWith(`/video-subtitles/library/401#link=${given.link}`), `${shown} ${JSON.stringify(given)}`);

    await step("Press Everyone on TalkMotion", () => choice("Everyone on TalkMotion").click());
    const question = page.getByRole("alertdialog");
    const asked = await appears(question.getByText("Make this recording public?"));
    await step("Press Cancel", () => question.getByRole("button", { name: "Cancel" }).click());
    await goes(question);
    await done("asked", asked && (await stored()).visibility === "link" && (await pressed("Anyone with the link")));

    await step("Press Only me", () => choice("Only me").click());
    const warned = await appears(page.getByText("The link you gave to people will stop working."));
    await step("Press End the link", () => button("End the link").click());
    const gone = await goes(field);
    const after = await stored();
    await done("ended", warned && gone && after.visibility === "private" && after.link === null && (await pressed("Only me")), JSON.stringify(after));

    await step("Open someone else's link", () => visit(`/video-subtitles/library/407#link=${THEIR_LINK}`, page.getByRole("heading", { name: "Showcase lesson 8" })));
    const where = await address();
    await done("opened", where.endsWith("/video-subtitles/library/407") && (await page.getByRole("button", { name: /^Who can watch/ }).count()) === 0, where);

    const sorry = page.getByText("This link doesn't open the video");
    await step("Open a link that was ended", () => visit(`/video-subtitles/library/407?ended#link=${THEIR_LINK.replace(/0/g, "f")}`, sorry));
    await done("refused", await appears(page.getByText(/Ask the person who sent it for a new link/)));

    const signer = page.getByRole("checkbox", { name: "With a signer" });
    await step("Open the library", () => visit("/video-subtitles/library", signer));
    const all = await page.getByText("No signer", { exact: true }).count();
    await step("Tick With a signer", () => signer.check());
    const counted = await appears(page.getByText("5 videos", { exact: true }));
    await done("signer", all === 3 && counted && (await page.getByText("No signer", { exact: true }).count()) === 0 && (await appears(page.getByText("TalkMotion has not checked the signing in these videos."))), `${all} without a signer before`);

    await step("Tick With captions", () => page.getByRole("checkbox", { name: "With captions" }).check());
    const none = await appears(page.getByText("No videos here have what you ticked."));
    await step("Press Show all videos", () => button("Show all videos").click());
    await done("nothing", none && (await appears(page.getByText("No signer", { exact: true }))) && !(await signer.evaluate((box) => box.checked)));
  },
});

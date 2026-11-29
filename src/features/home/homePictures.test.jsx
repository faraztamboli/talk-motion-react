import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import "../videoSubtitles/testI18n";
import { normalizeClassroom, normalizeCourseSummary } from "../teach/teachApi";
import { normalizeRecording } from "../videoSubtitles/normalizeRecording";
import { ContinueBanner, YourClassrooms, YourCourses, YourVideos } from "./HomePictures";

const api = vi.hoisted(() => ({
  classrooms: { data: { rows: [], total: 0 }, isLoading: false },
  courses: { data: { mine: [], shared: [] }, isLoading: false },
  videos: { data: { rows: [], total: 0 }, isLoading: false },
}));

vi.mock("../teach/teachApi", async (orig) => ({
  ...(await orig()),
  useListMyClassroomsQuery: () => api.classrooms,
  useListCoursesQuery: () => api.courses,
}));
vi.mock("../videoSubtitles/recordingsApi", async (orig) => ({
  ...(await orig()),
  useListRecordingsQuery: () => api.videos,
}));

function renderHome(ui) {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={ui} />
        <Route path="/classroom/:id" element={<p>classroom page</p>} />
        <Route path="/classrooms/find" element={<p>find page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

const room = (id, name, extra = {}) =>
  normalizeClassroom({ id, name, role: "student", is_public: 1, student_count: 1, cover_video_ids: ["aaaaaaaaaaa"],
    video_count: 6, signed_count: 2, ...extra });

describe("Home pictures", () => {
  it("opens with the person's class as a picture banner, and lists the others below", () => {
    api.classrooms = { data: { rows: [room(18, "ASL 101"), room(21, "Science")], total: 2 }, isLoading: false };
    const { container } = renderHome(
      <>
        <ContinueBanner />
        <YourClassrooms />
      </>
    );
    expect(screen.getByRole("heading", { level: 2, name: "ASL 101" })).toBeInTheDocument();
    expect(container.querySelector(".tm-home-continue .tm-banner__chip").textContent).toBe("6 videos · 2 with a signer");
    expect(container.querySelector('.tm-home-continue img[src="https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg"]')).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Your other classrooms" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Science/ })).toHaveAttribute("href", "/classroom/21");
    expect(screen.queryByRole("link", { name: /ASL 101/ })).toBeNull(); // not repeated under the banner

    fireEvent.click(screen.getByRole("button", { name: /Open class/ }));
    expect(screen.getByText("classroom page")).toBeInTheDocument();
  });

  it("invites someone without a class to find one, and shows no empty classroom list", () => {
    api.classrooms = { data: { rows: [], total: 0 }, isLoading: false };
    const { container } = renderHome(
      <>
        <ContinueBanner />
        <YourClassrooms />
      </>
    );
    expect(screen.getByRole("heading", { name: "Learn by watching, in sign" })).toBeInTheDocument();
    expect(screen.queryByText("Your other classrooms")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Find a class/ }));
    expect(screen.getByText("find page")).toBeInTheDocument();
    expect(container.querySelector(".tm-banner")).toBeNull();
  });

  it("shows nothing at the top while classrooms are loading or failed", () => {
    api.classrooms = { data: undefined, isLoading: true };
    const { container } = renderHome(<ContinueBanner />);
    expect(container).toBeEmptyDOMElement();
    api.classrooms = { data: undefined, error: { message: "down" }, isLoading: false };
    const again = renderHome(<ContinueBanner />);
    expect(again.container).toBeEmptyDOMElement();
  });

  it("shows videos as thumbnails with the signer badge, and nothing when there are none", () => {
    api.videos = {
      data: {
        rows: [
          normalizeRecording({ id: 380, title: "Dinosaur story", video_id: "bbbbbbbbbbb", shot_count: 2, original_video_author: "RMDSCO" }),
          normalizeRecording({ id: 443, title: "ASL Lesson 1", video_id: "ccccccccccc", shot_count: 0 }),
        ],
        total: 2,
      },
      isLoading: false,
    };
    const { container } = renderHome(<YourVideos />);
    expect(screen.getByRole("link", { name: "Dinosaur story" })).toHaveAttribute("href", "/video-subtitles/library/380");
    expect(screen.getByText("RMDSCO")).toBeInTheDocument();
    expect(container.querySelectorAll(".tm-thumb img")).toHaveLength(2);
    expect(screen.getAllByText("Has an ASL signer")).toHaveLength(1);

    api.videos = { data: { rows: [], total: 0 }, isLoading: false };
    const empty = renderHome(<YourVideos />);
    expect(empty.container).toBeEmptyDOMElement(); // no "No videos created yet" box
  });

  it("shows up to three courses as picture cards", () => {
    const course = (id) => normalizeCourseSummary({ id, name: `Course ${id}`, access: "view", owner: "team", lesson_count: 4,
      cover_video_ids: ["aaaaaaaaaaa"], video_count: 4, signed_count: 0 });
    api.courses = { data: { mine: [course(1)], shared: [course(2), course(3), course(4)] }, isLoading: false };
    renderHome(<YourCourses />);
    expect(screen.getAllByRole("link", { name: /Course \d/ })).toHaveLength(3);
    expect(screen.getByRole("link", { name: /Course 1/ })).toHaveAttribute("href", "/courses/1");
  });
});

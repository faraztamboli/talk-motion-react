import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Provider } from "react-redux";
import "../videoSubtitles/testI18n";
import { makeStore } from "../../test/renderWithProviders";
import { browseArgs, moveDestinations, normalizeClassroom, normalizeCourse, normalizeCourseSummary, normalizeTopics } from "./teachApi";
import { checklistSteps } from "../home/GettingStarted";

// ------------------------------------------------------------------ pure rules

describe("normalizers", () => {
  it("shapes a classroom with its people, requests and courses", () => {
    const c = normalizeClassroom({
      id: 4,
      name: "Maths",
      is_public: 1,
      role: "owner",
      student_count: "3",
      request_count: 2,
      can: { edit: true },
      people: [{ user_id: 1, username: "ann", name: "Ann", role: "owner" }],
      requests: [{ user_id: 9, name: "Dan", role: "student", request_id: 12 }],
      courses: [{ id: 7, name: "Signs", can_edit: 0 }],
    });
    expect(c).toMatchObject({ id: "4", isPublic: true, studentCount: 3, requestCount: 2, can: { edit: true } });
    expect(c.people[0]).toMatchObject({ userId: "1", role: "owner" });
    expect(c.requests[0]).toMatchObject({ userId: "9", requestId: "12" });
    expect(c.courses[0]).toEqual({
      id: "7", name: "Signs", description: "", owner: null, canEdit: false,
      coverImages: [], videoCount: null, signedCount: null,
    });
    expect(c.welcome).toBeNull();
  });

  it("gives classrooms and courses covers from their videos, and a welcome video", () => {
    const c = normalizeClassroom({
      id: 4,
      cover_video_ids: ["aaaaaaaaaaa", "bbbbbbbbbbb"],
      video_count: 7,
      signed_count: 0,
      welcome: { recording_id: 9, title: "Hi", video_id: "ccccccccccc", signed: 1, is_public: 0 },
      courses: [{ id: 7, name: "Signs", cover_video_ids: ["aaaaaaaaaaa"], video_count: 3, signed_count: 2 }],
    });
    expect(c.coverImages).toEqual(["https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg", "https://i.ytimg.com/vi/bbbbbbbbbbb/hqdefault.jpg"]);
    expect(c).toMatchObject({ videoCount: 7, signedCount: 0 });
    expect(c.welcome).toEqual({
      recordingId: "9", title: "Hi", videoId: "ccccccccccc",
      thumbnailUrl: "https://i.ytimg.com/vi/ccccccccccc/hqdefault.jpg", signed: true, isPublic: false,
    });
    expect(c.courses[0]).toMatchObject({ videoCount: 3, signedCount: 2, coverImages: ["https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg"] });
  });

  it("shapes a course with its path, sections, lessons and shares", () => {
    const c = normalizeCourse({
      id: 2,
      name: "Week 1",
      access: "view",
      path: [{ id: 1, name: "Signs 101" }, { id: 2, name: "Week 1" }],
      sections: [{ id: 3, name: "Extra", lesson_count: 1 }],
      lessons: [{ id: 5, content_id: 11, type: "recording", title: "Hello" }],
      shares: [{ type: "classroom", id: 4, name: "Maths", can_edit: false }],
    });
    expect(c.path.map((p) => p.id)).toEqual(["1", "2"]);
    expect(c.sections[0]).toMatchObject({ id: "3", lessonCount: 1, sectionCount: 0 });
    expect(c.lessons[0]).toMatchObject({ id: "5", contentId: "11", type: "recording", thumbnailUrl: null, signed: null });
    expect(c.shares[0]).toMatchObject({ type: "classroom", id: "4", canEdit: false });
  });

  it("gives lessons a YouTube thumbnail and signer status when the server sends them", () => {
    const c = normalizeCourse({
      id: 2,
      lessons: [
        { id: 5, content_id: 11, type: "recording", title: "A", video_id: "dQw4w9WgXcQ", signed: true },
        { id: 6, content_id: 12, type: "recording", title: "B", video_id: null, signed: false },
      ],
    });
    expect(c.lessons[0]).toMatchObject({ videoId: "dQw4w9WgXcQ", thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", signed: true });
    expect(c.lessons[1]).toMatchObject({ videoId: null, thumbnailUrl: null, signed: false });
  });

  it("lists move destinations without the item being moved or anything inside it", () => {
    const tree = {
      children: [
        { id: 1, name: "A", children: [{ id: 2, name: "A1", children: [{ id: 3, name: "A1x", children: [] }] }] },
        { id: 4, name: "B", children: [] },
      ],
    };
    expect(moveDestinations(tree, 2).map((d) => [d.id, d.label])).toEqual([
      ["1", "A"],
      ["4", "B"],
    ]);
    expect(moveDestinations(tree, 9).map((d) => d.label)).toEqual(["A", "A › A1", "A › A1 › A1x", "B"]);
    expect(moveDestinations(null, 1)).toEqual([]);
  });
});

describe("getting started", () => {
  it("ticks steps off from real activity", () => {
    const none = checklistSteps({});
    expect(none.map((s) => s.done)).toEqual([false, false, false, false]);
    const some = checklistSteps({ videos: 2, classrooms: 1, courses: 0, tried: ["translate"] });
    expect(some.filter((s) => s.done).map((s) => s.key)).toEqual(["translate", "video", "classroom"]);
    expect(some.find((s) => s.key === "course").path).toBe("/courses?new=1");
  });
});

// ------------------------------------------------------------------ pages (data hooks mocked)

const api = vi.hoisted(() => ({
  list: { data: { rows: [], total: 0 }, isLoading: false },
  requests: { data: [] },
  classroom: { data: null, isLoading: false },
  course: { data: null, isLoading: false },
  courses: { data: { mine: [], shared: [] }, isLoading: false },
  browse: { data: { rows: [], total: 0 }, isLoading: false },
  calls: (globalThis.__teachCalls = []),
}));

const mutation = vi.hoisted(() => (name, result = {}) => () => [
  (arg) => {
    globalThis.__teachCalls.push([name, arg]);
    return { unwrap: async () => result };
  },
  { isLoading: false },
]);

vi.mock("./teachApi", async (orig) => {
  const real = await orig();
  return {
    ...real,
    teachServerReady: () => true,
    welcomeVideoReady: () => true,
    useSetWelcomeVideoMutation: mutation("setWelcomeVideo"),
    useListMyClassroomsQuery: () => api.list,
    useGetMyClassroomRequestsQuery: () => api.requests,
    useGetClassroomQuery: () => api.classroom,
    useGetCourseQuery: () => api.course,
    useListCoursesQuery: () => api.courses,
    useBrowseClassroomsQuery: (args) => {
      api.browseArgs = args;
      return api.browse;
    },
    useFindPeopleQuery: () => ({ data: [] }),
    useGetCourseTreeQuery: () => ({ data: null }),
    useCreateClassroomMutation: mutation("createClassroom", { id: "31", name: "ASL 1" }),
    useUpdateClassroomMutation: mutation("updateClassroom"),
    useArchiveClassroomMutation: mutation("archiveClassroom"),
    useAddClassroomMemberMutation: mutation("addClassroomMember"),
    useRequestToJoinMutation: mutation("requestToJoin"),
    useAnswerRequestMutation: mutation("answerRequest"),
    useRemoveClassroomMemberMutation: mutation("removeClassroomMember"),
    useShareCourseMutation: mutation("shareCourse"),
    useUnshareCourseMutation: mutation("unshareCourse"),
    useCreateCourseMutation: mutation("createCourse", { id: "40" }),
    useRenameCourseMutation: mutation("renameCourse"),
    useDeleteCourseMutation: mutation("deleteCourse"),
    useMoveCourseMutation: mutation("moveCourse"),
    useAddLessonsMutation: mutation("addLessons", { added: 1 }),
    useRemoveLessonMutation: mutation("removeLesson"),
  };
});

import ClassroomsPage, { WaitingBanner, filterClassrooms } from "./ClassroomsPage";
import ClassroomPage, { canRemove } from "./ClassroomPage";
import NewClassroomPage from "./NewClassroomPage";
import CoursesPage from "./CoursesPage";
import CoursePage, { lessonLink } from "./CoursePage";
import FindClassroomsPage, { joinState, visibleTopics } from "./FindClassroomsPage";
import { showcaseCovers } from "./EmptyStates";

function renderAt(path, routePattern, element, user = "cat") {
  const store = makeStore({ user: { username: user } });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={routePattern} element={element} />
          <Route path="*" element={<div>other page</div>} />
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}

const classroom = (over = {}) =>
  normalizeClassroom({
    id: 4,
    name: "Maths",
    description: "numbers",
    is_public: 1,
    role: "student",
    student_count: 1,
    can: {},
    people: [
      { user_id: 1, username: "ann", name: "Ann Lee", role: "owner" },
      { user_id: 3, username: "cat", name: "Cat Wu", role: "student" },
    ],
    requests: [],
    courses: [],
    ...over,
  });

beforeEach(() => {
  api.calls.length = 0;
});

describe("rules shared with the server", () => {
  it("lets owners remove teachers, teachers remove students, and anyone but the owner leave", () => {
    expect(canRemove("owner", "teacher")).toBe(true);
    expect(canRemove("teacher", "student")).toBe(true);
    expect(canRemove("teacher", "teacher")).toBe(false);
    expect(canRemove("student", "student")).toBe(false);
    expect(canRemove("owner", "owner")).toBe(false);
    expect(canRemove("student", "student", true)).toBe(true);
    expect(canRemove("owner", "owner", true)).toBe(false);
  });

  it("filters classrooms by what the person does in them", () => {
    const rows = [{ role: "owner" }, { role: "teacher" }, { role: "student" }];
    expect(filterClassrooms(rows, "teaching")).toHaveLength(2);
    expect(filterClassrooms(rows, "learning")).toHaveLength(1);
    expect(filterClassrooms(rows, "all")).toHaveLength(3);
  });

  it("takes each class's first picture before any second ones, without repeats", () => {
    const rows = [{ coverImages: ["a1", "a2"] }, { coverImages: [] }, { coverImages: ["b1", "a1"] }, {}];
    expect(showcaseCovers(rows)).toEqual(["a1", "b1", "a2"]);
    expect(showcaseCovers(rows, 1)).toEqual(["a1"]);
    expect(showcaseCovers()).toEqual([]);
  });

  it("offers one join action per listed classroom", () => {
    expect(joinState({ role: "student" })).toBe("member");
    expect(joinState({ role: null, pending: "student" })).toBe("pending");
    expect(joinState({ role: null, pending: null })).toBe("can-ask");
  });

  it("opens videos in the viewer and models in the models hub", () => {
    expect(lessonLink({ type: "recording", contentId: "11" })).toBe("/video-subtitles/library/11");
    expect(lessonLink({ type: "model", contentId: "5" })).toBe("/models/5");
  });
});

describe("ClassroomsPage", () => {
  it("offers two plain choices when the person has no classrooms", () => {
    api.list = { data: { rows: [], total: 0 }, isLoading: false };
    api.browse = { data: { rows: [], total: 0 }, isLoading: false };
    renderAt("/classrooms", "/classrooms", <ClassroomsPage />);
    expect(screen.getByRole("heading", { name: "Join a class" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Start a classroom" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Start my own classroom/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Find a class to join/ })).toBeInTheDocument();
    // No open classes to show: no empty "Classes open to join" heading.
    expect(screen.queryByText("Classes open to join")).not.toBeInTheDocument();
  });

  it("shows up to three classes open to join under the empty page, with Ask to join", () => {
    api.list = { data: { rows: [], total: 0 }, isLoading: false };
    api.browse = {
      data: {
        rows: ["Story Time", "Math", "Science", "Families"].map((name, i) =>
          classroom({ id: 20 + i, name, role: null, cover_video_ids: [`v${i}`] })
        ),
        total: 4,
      },
      isLoading: false,
    };
    renderAt("/classrooms", "/classrooms", <ClassroomsPage />);
    expect(screen.getByRole("heading", { name: "Classes open to join" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Ask to join" })).toHaveLength(3);
    expect(screen.queryByText("Families")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See all classes" })).toHaveAttribute("href", "/classrooms/find");
    api.browse = { data: { rows: [], total: 0 }, isLoading: false };
  });

  it("lists classrooms with the person's role and waiting requests", () => {
    api.list = {
      data: {
        rows: [
          classroom({ role: "owner", request_count: 2, name: "Art" }),
          classroom({ id: 5, role: "student", name: "Maths" }),
        ],
        total: 2,
      },
      isLoading: false,
    };
    api.requests = { data: [{ requestId: "1" }, { requestId: "2" }] };
    renderAt("/classrooms", "/classrooms", <ClassroomsPage />);
    expect(screen.getByRole("link", { name: /Art/ })).toHaveAttribute("href", "/classroom/4");
    expect(screen.getByText("You run this")).toBeInTheDocument();
    expect(screen.getByText("You're learning")).toBeInTheDocument();
    expect(screen.getByText("2 asking to join")).toBeInTheDocument();
    expect(screen.getByText(/2 people are asking to join/)).toBeInTheDocument();
    // both kinds exist, so the filter shows
    expect(screen.getByText("I teach (1)")).toBeInTheDocument();
  });
});

describe("WaitingBanner", () => {
  it("says one person in the singular and opens the requests", () => {
    api.requests = { data: [{ requestId: "1" }] };
    renderAt("/", "/", <WaitingBanner />);
    expect(screen.getByText(/1 person is asking to join your classrooms/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review requests" }));
    expect(screen.getByText("other page")).toBeInTheDocument();
  });

  it("shows nothing when nobody is waiting", () => {
    api.requests = { data: [] };
    const { container } = renderAt("/", "/", <WaitingBanner />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("FindClassroomsPage", () => {
  it("explains classes in a picture and shows each class with its videos and signer", () => {
    api.browse = {
      data: {
        total: 2,
        rows: [
          normalizeClassroom({ id: 18, name: "ASL 101", owner: "team", is_public: 1, student_count: 0,
            cover_video_ids: ["aaaaaaaaaaa"], video_count: 6, signed_count: 2 }),
          normalizeClassroom({ id: 19, name: "Math", owner: "team", is_public: 1, student_count: 3 }),
        ],
      },
      isLoading: false,
    };
    const { container } = renderAt("/classrooms/find", "/classrooms/find", <FindClassroomsPage />);
    expect(screen.getByRole("heading", { level: 1, name: /Learn by watching, in sign/ })).toBeInTheDocument();
    expect(screen.getByText("6 videos · 2 with a signer")).toBeInTheDocument();
    expect(screen.getByText("3 students")).toBeInTheDocument();
    expect(screen.queryByText("0 students")).toBeNull(); // an empty class isn't advertised as empty
    expect(container.querySelector('img[src="https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg"]')).not.toBeNull();
    expect(screen.getAllByRole("button", { name: "Ask to join" })).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Math" })).toHaveAttribute("href", "/classroom/19");
    expect(screen.queryByRole("group", { name: "Topics" })).toBeNull(); // older server: no topics, no chips
  });

  it("keeps only topics that have classes, plus the one picked", () => {
    const topics = normalizeTopics([{ key: "science", count: 1 }, { key: "math", count: "2" }, { key: "culture", count: 0 },
      { key: "mystery", count: 4 }, null]);
    expect(topics).toEqual([{ key: "science", count: 1 }, { key: "math", count: 2 }, { key: "culture", count: 0 }, { key: "mystery", count: 4 }]);
    expect(visibleTopics(topics, "").map((x) => x.key)).toEqual(["science", "math"]);
    expect(visibleTopics(topics, "culture").map((x) => x.key)).toEqual(["science", "math", "culture"]);
    expect(visibleTopics([{ key: "math", count: 2 }], "")).toBeNull(); // one topic is not a choice
    expect(normalizeTopics(undefined)).toBeNull();
    expect(browseArgs({ search: "asl", offset: 0, limit: 24, topic: "" })).toEqual(["asl", 0, 24]);
    expect(browseArgs({ search: "", offset: 24, limit: 24, topic: "math" })).toEqual(["", 24, 24, "math"]);
  });

  it("filters by topic with chips and offers a way back when a topic is empty", () => {
    const topics = [{ key: "basics", count: 1 }, { key: "science", count: 1 }, { key: "math", count: 0 }];
    api.browse = {
      data: { total: 1, rows: [normalizeClassroom({ id: 21, name: "Science in ASL", is_public: 1 })], topics },
      isLoading: false,
    };
    renderAt("/classrooms/find", "/classrooms/find", <FindClassroomsPage />);
    const group = screen.getByRole("group", { name: "Topics" });
    expect(group.querySelectorAll("button")).toHaveLength(3); // All classes, ASL basics, Science
    expect(screen.getByRole("button", { name: "All classes" })).toHaveAttribute("aria-pressed", "true");
    expect(api.browseArgs.topic).toBe("");

    // The picked topic stays on screen even when it has no classes (yet).
    api.browse = { data: { total: 0, rows: [], topics: [topics[0], { key: "science", count: 0 }] }, isLoading: false };
    fireEvent.click(screen.getByRole("button", { name: /Science/ }));
    expect(api.browseArgs).toMatchObject({ topic: "science", offset: 0 });
    expect(screen.getByRole("button", { name: /Science/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("No Science classes yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all classes" }));
    expect(api.browseArgs.topic).toBe("");
  });

  it("keeps the hero picture from the full list when a topic narrows it", () => {
    const topics = [{ key: "science", count: 1 }, { key: "culture", count: 1 }];
    api.browse = {
      data: { total: 2, topics, rows: [
        normalizeClassroom({ id: 21, name: "Science", is_public: 1, cover_video_ids: ["aaaaaaaaaaa"] }),
        normalizeClassroom({ id: 23, name: "Culture", is_public: 1, cover_video_ids: ["bbbbbbbbbbb"] }),
      ] },
      isLoading: false,
    };
    const { container } = renderAt("/classrooms/find", "/classrooms/find", <FindClassroomsPage />);
    const hero = () => container.querySelector(".tm-demo__video img").getAttribute("src");
    expect(hero()).toBe("https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg");

    api.browse = { data: { total: 1, topics, rows: [api.browse.data.rows[1]] }, isLoading: false };
    fireEvent.click(screen.getByRole("button", { name: /Deaf culture/ }));
    expect(screen.getByRole("link", { name: "Culture" })).toBeInTheDocument();
    expect(hero()).toBe("https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg");
  });
});

describe("ClassroomPage", () => {
  it("shows a teacher signing progress and invites a welcome video", () => {
    api.classroom = {
      data: classroom({
        role: "owner",
        can: { edit: true, welcome: true, add_student: true },
        people: [{ user_id: 1, username: "ann", name: "Ann Lee", role: "owner" }],
        video_count: 7,
        signed_count: 5,
        courses: [{ id: 7, name: "Science", owner: "ann", cover_video_ids: ["aaaaaaaaaaa"], video_count: 7, signed_count: 5 }],
      }),
      isLoading: false,
    };
    renderAt("/classroom/4", "/classroom/:classroomId", <ClassroomPage />, "ann");
    expect(screen.getByText("5 of 7 videos have a signer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add a welcome video in ASL/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Science" })).toHaveAttribute("href", "/courses/7");
    expect(screen.getByText("No students yet")).toBeInTheDocument();
  });

  it("shows everyone the welcome video, and keeps teacher tools from students", () => {
    api.classroom = {
      data: classroom({
        welcome: { recording_id: 9, title: "Hello class", video_id: "ccccccccccc", signed: 1, is_public: 1 },
        video_count: 7,
        signed_count: 5,
      }),
      isLoading: false,
    };
    renderAt("/classroom/4", "/classroom/:classroomId", <ClassroomPage />);
    expect(screen.getByRole("link", { name: /Watch the welcome video: Hello class/ })).toHaveAttribute("href", "/video-subtitles/library/9");
    expect(screen.queryByText(/Signing progress/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("shows a student their courses and a way to leave, but no teacher tools", () => {
    api.classroom = {
      data: classroom({ courses: [{ id: 7, name: "Signs 101", owner: "ann" }] }),
      isLoading: false,
    };
    renderAt("/classroom/4", "/classroom/:classroomId", <ClassroomPage />);
    expect(screen.getByRole("heading", { name: "Maths", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Signs 101/ })).toHaveAttribute("href", "/courses/7");
    expect(screen.queryByRole("button", { name: /Add people/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Leave classroom/ })).toBeInTheDocument();
  });

  it("lets a teacher let people in", async () => {
    api.classroom = {
      data: classroom({
        role: "owner",
        can: { edit: true, add_teacher: true, add_student: true },
        requests: [{ user_id: 9, name: "Dan", role: "student", request_id: 12 }],
      }),
      isLoading: false,
    };
    renderAt("/classroom/4", "/classroom/:classroomId", <ClassroomPage />, "ann");
    expect(screen.getByText("Asking to join (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Let in/ }));
    await waitFor(() =>
      expect(api.calls).toContainEqual(["answerRequest", { requestId: "12", role: "student", approve: true, classroomId: "4" }])
    );
    expect(screen.getByRole("button", { name: /Add people/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Remove/ })).toBeInTheDocument(); // Cat, a student
  });

  it("lets a stranger ask to join a listed classroom", async () => {
    api.classroom = { data: classroom({ role: null, people: [] }), isLoading: false };
    renderAt("/classroom/4", "/classroom/:classroomId", <ClassroomPage />, "eve");
    fireEvent.click(screen.getByRole("button", { name: /Ask to join/ }));
    await waitFor(() => expect(api.calls).toContainEqual(["requestToJoin", { classroomId: "4", role: "student" }]));
    expect(screen.queryByText("Teachers")).toBeNull();
  });

  it("tells a stranger their request is waiting", () => {
    api.classroom = { data: classroom({ role: null, pending: "student", people: [] }), isLoading: false };
    renderAt("/classroom/4", "/classroom/:classroomId", <ClassroomPage />, "dan");
    expect(screen.getByText("Your request has been sent.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ask to join/ })).toBeNull();
  });
});

describe("NewClassroomPage", () => {
  it("names the classroom, chooses who can join, creates it, then offers to add people", async () => {
    renderAt("/classrooms/new", "/classrooms/new", <NewClassroomPage />, "ann");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Please type a name.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("What is your classroom called?"), { target: { value: "  ASL 1 " } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Only people I add")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Anyone can find it and ask to join"));
    fireEvent.click(screen.getByRole("button", { name: "Create classroom" }));

    await waitFor(() =>
      expect(api.calls).toContainEqual(["createClassroom", { name: "ASL 1", description: "", isPublic: true }])
    );
    expect(await screen.findByText(/is ready. Who should be in it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Skip for now/ }));
    expect(await screen.findByText("other page")).toBeInTheDocument();
  }, 30000); // four screens; slow when the whole suite runs in parallel
});

describe("courses", () => {
  it("guides a first course", () => {
    api.courses = { data: { mine: [], shared: [] }, isLoading: false };
    renderAt("/courses", "/courses", <CoursesPage />, "ann");
    expect(screen.getByRole("heading", { name: "Put your lessons in order." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Make my first course/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Make a video first/ })).toBeInTheDocument();
    // Students are pointed at classes, where shared courses come from.
    expect(screen.getByRole("link", { name: "Find a class" })).toHaveAttribute("href", "/classrooms/find");
  });

  it("opens the name box from the empty page", async () => {
    api.courses = { data: { mine: [], shared: [] }, isLoading: false };
    renderAt("/courses", "/courses", <CoursesPage />, "ann");
    fireEvent.click(screen.getByRole("button", { name: /Make my first course/ }));
    expect(await screen.findByText("What is the course called?")).toBeInTheDocument();
  });

  it("shows each course as a picture card with its signer count", () => {
    api.courses = {
      data: {
        mine: [normalizeCourseSummary({ id: 7, name: "Signs 101", access: "owner", lesson_count: 0 })],
        shared: [
          normalizeCourseSummary({ id: 47, name: "ASL Foundations", owner: "talkmotionteam", access: "view", lesson_count: 6,
            cover_video_ids: ["aaaaaaaaaaa", "bbbbbbbbbbb"], video_count: 6, signed_count: 2 }),
        ],
      },
      isLoading: false,
    };
    const { container } = renderAt("/courses", "/courses", <CoursesPage />, "ann");
    expect(screen.getByRole("link", { name: /ASL Foundations/ })).toHaveAttribute("href", "/courses/47");
    expect(screen.getByText("6 videos · 2 with a signer")).toBeInTheDocument();
    expect(screen.getByText("You can watch")).toBeInTheDocument();
    expect(container.querySelector('img[src="https://i.ytimg.com/vi/bbbbbbbbbbb/hqdefault.jpg"]')).not.toBeNull();
    expect(screen.getByText("0 videos")).toBeInTheDocument(); // an empty course of mine still says what's in it
  });

  it("shows a watch-only course without editing tools", () => {
    api.course = {
      data: normalizeCourse({
        id: 2,
        name: "Week 1",
        access: "view",
        path: [{ id: 1, name: "Signs 101" }, { id: 2, name: "Week 1" }],
        sections: [],
        lessons: [{ id: 5, content_id: 11, type: "recording", title: "Hello sign" }],
      }),
      isLoading: false,
    };
    renderAt("/courses/2", "/courses/:courseId", <CoursePage />, "cat");
    expect(screen.getByRole("link", { name: "Signs 101" })).toHaveAttribute("href", "/courses/1");
    expect(screen.getByRole("link", { name: "Hello sign" })).toHaveAttribute("href", "/video-subtitles/library/11");
    expect(screen.getByText("You can watch this course.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add videos/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Take out/ })).toBeNull();
    expect(screen.queryByText("Start here")).toBeNull(); // one video: no need to point at it
    expect(screen.getByText("A teacher signs it")).toBeInTheDocument();
  });

  const pictureCourse = (access) =>
    normalizeCourse({
      id: 2,
      name: "Science",
      access,
      path: [{ id: 2, name: "Science" }],
      lessons: [
        { id: 5, content_id: 11, type: "recording", title: "Food Chains", description: "Energy", video_id: "dQw4w9WgXcQ", signed: true },
        { id: 6, content_id: 12, type: "recording", title: "Weather", signed: false },
        { id: 7, content_id: 13, type: "recording", title: "Planets", signed: false },
      ],
    });

  it("shows videos as pictures with a signer badge, starting with the first", () => {
    api.course = { data: pictureCourse("view"), isLoading: false };
    const { container } = renderAt("/courses/2", "/courses/:courseId", <CoursePage />, "cat");
    expect(screen.getByRole("region", { name: "Start here" })).toHaveTextContent("Food Chains");
    expect(container.querySelector('img[src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"]')).not.toBeNull();
    // the signer badge is on the start lesson and on its card
    expect(screen.getAllByText("Has an ASL signer")).toHaveLength(2);
    // watchers aren't told which videos lack a signer, and get no teacher tools
    expect(screen.queryByText("No signer yet")).toBeNull();
    expect(screen.queryByText(/Needs a signer/)).toBeNull();
    expect(screen.queryByRole("button", { name: /More options for/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Weather" })).toHaveAttribute("href", "/video-subtitles/library/12");
  });

  it("lets a teacher see which videos need a signer and take one out", async () => {
    api.course = { data: pictureCourse("edit"), isLoading: false };
    renderAt("/courses/2", "/courses/:courseId", <CoursePage />, "bob");
    expect(screen.getAllByText("No signer yet")).toHaveLength(2);
    fireEvent.click(screen.getByText("Needs a signer · 2"));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Food Chains" })).toBeNull());
    expect(screen.queryByRole("region", { name: "Start here" })).toBeNull();
    expect(screen.getByRole("link", { name: "Weather" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "More options for Weather" }));
    fireEvent.click(await screen.findByText("Take out"));
    fireEvent.click(await screen.findByRole("button", { name: "Take out" }));
    await waitFor(() => expect(api.calls).toContainEqual(["removeLesson", { courseId: "2", lessonId: "6" }]));
  }, 20000); // antd's menu and confirm dialog are slow in jsdom

  it("guides the owner of an empty course", () => {
    api.course = {
      data: normalizeCourse({ id: 1, name: "Signs 101", access: "owner", path: [{ id: 1, name: "Signs 101" }] }),
      isLoading: false,
    };
    renderAt("/courses/1", "/courses/:courseId", <CoursePage />, "ann");
    expect(screen.getByRole("button", { name: /Add my first videos/ })).toBeInTheDocument();
    expect(screen.getByText(/Only you can see this course/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Share/ })).toBeInTheDocument();
  });
});

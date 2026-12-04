/**
 * The "Signs to record" board (server: sign_board.py and the board RPCs in TalkMotionServer).
 *
 * Board replies say {ok: false, code, error} when something is refused ("taken" when someone else
 * is recording a word), so they are read whole here and turned into errors that keep the code.
 */
import { classicApi } from "../../app/classicApi";
import { hasRpc, rpc, sessionToken } from "../../api/rpc";

const BOARD = "SignBoard";
const MEMBERS = "SignBoardMembers";

async function boardCall(fn, args = [], { timeoutMs } = {}) {
  try {
    const value = await rpc(fn, [sessionToken(), ...args], { raw: true, timeoutMs });
    if (value && value.ok === false) {
      return { error: { code: value.code || "server_error", message: value.error || "Something went wrong.", by: value.by } };
    }
    return { data: value };
  } catch (err) {
    return { error: { code: err?.code || "unknown", message: err?.message || "Something went wrong." } };
  }
}

export const signBoardApi = classicApi.enhanceEndpoints({ addTagTypes: [BOARD, MEMBERS] }).injectEndpoints({
  endpoints: (build) => ({
    getSignBoardAccess: build.query({
      // Not connected yet is "ask again", not "not a member" (see useSignBoardRole).
      queryFn: async () => {
        if (!hasRpc("getSignBoardAccess")) return { error: { code: "not_ready", message: "Not connected yet" } };
        const res = await boardCall("getSignBoardAccess");
        return res.error ? res : { data: { role: res.data.role || null } };
      },
      providesTags: [BOARD],
    }),
    getSignBoard: build.query({
      queryFn: () => boardCall("getSignBoard", [], { timeoutMs: 45000 }),
      providesTags: [BOARD],
    }),
    claimBoardSign: build.mutation({
      queryFn: (key) => boardCall("claimBoardSign", [key]),
      invalidatesTags: [BOARD],
    }),
    releaseBoardSign: build.mutation({
      queryFn: (key) => boardCall("releaseBoardSign", [key]),
      invalidatesTags: [BOARD],
    }),
    skipBoardSign: build.mutation({
      queryFn: ({ key, reason }) => boardCall("skipBoardSign", [key, reason || ""]),
      invalidatesTags: [BOARD],
    }),
    saveBoardSign: build.mutation({
      queryFn: ({ key, frames, fromRecording = null }) =>
        boardCall("saveBoardSign", [key, frames, fromRecording], { timeoutMs: 45000 }),
      invalidatesTags: [BOARD],
    }),
    findBoardSignClips: build.query({
      queryFn: (key) => boardCall("findBoardSignClips", [key]),
    }),
    approveBoardSign: build.mutation({
      queryFn: ({ key, source, frames, fps }) => boardCall("approveBoardSign", [key, source, frames, fps], { timeoutMs: 45000 }),
      invalidatesTags: [BOARD],
    }),
    listBoardMembers: build.query({
      queryFn: () => boardCall("listBoardMembers"),
      providesTags: [MEMBERS],
    }),
    findBoardPeople: build.query({
      queryFn: (query) => boardCall("findBoardPeople", [query]),
    }),
    setBoardMember: build.mutation({
      queryFn: ({ username, role }) => boardCall("setBoardMember", [username, role ?? null]),
      invalidatesTags: [MEMBERS, BOARD],
    }),
  }),
});

export const {
  useGetSignBoardAccessQuery,
  useGetSignBoardQuery,
  useClaimBoardSignMutation,
  useReleaseBoardSignMutation,
  useSkipBoardSignMutation,
  useSaveBoardSignMutation,
  useFindBoardSignClipsQuery,
  useApproveBoardSignMutation,
  useListBoardMembersQuery,
  useLazyFindBoardPeopleQuery,
  useSetBoardMemberMutation,
} = signBoardApi;

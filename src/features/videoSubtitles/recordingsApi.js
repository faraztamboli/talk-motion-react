/**
 * Recording, segment and caption data for the Subtitle Designer, viewer and libraries
 * (classicApi endpoints). New server functions are used when the server has them; older
 * servers fall back to the legacy ones where a fallback makes sense.
 */
import { classicApi } from "../../app/classicApi";
import { hasRpc, rpc, RpcError, sessionToken } from "../../api/rpc";
import { createVideoRecording, getVideoRecording, updateVideoRecording } from "../../api/talkmotionRecordings";
import { parseYouTubeVideoId, watchUrlForVideoId } from "../../utils/youtubeUrl";
import { normalizeCaptionTrack, normalizeDetails, normalizeLegacyDetails, normalizeRecordingList } from "./normalizeRecording";
import { toServerCues } from "./captions/cueFormats";
import { normalizeAvatarTrack } from "./viewer/avatarTrack";

const asError = (err, fallback = "Request failed") => ({
  error: { code: err?.code || "unknown", message: err?.message || fallback },
});

const withLink = (link) => (link && knowsVisibility() ? [link] : []);

const LEGACY_LIST = { public: "getPublicVideoRecordings", shared: "getVideoRecordingsICanUse", mine: "getVideoRecordingsICanUse" };

/** Whether the server knows links and filters (WP21): an older one refuses the extra argument. */
const knowsVisibility = () => hasRpc("setVideoRecordingVisibility");

/** `formats`: only recordings with all of these ("signed", "captions"). */
async function listRecordings({ scope = "mine", search = "", page = 1, pageSize = 24, formats = [] }, api) {
  const offset = Math.max(0, (page - 1) * pageSize);
  try {
    if (hasRpc("listVideoRecordings")) {
      const res = await rpc("listVideoRecordings", [sessionToken(), scope, search, offset, pageSize, ...(formats.length && knowsVisibility() ? [formats] : [])]);
      return { data: normalizeRecordingList(res) };
    }
    const res = await rpc(LEGACY_LIST[scope] || LEGACY_LIST.mine, [sessionToken(), search, offset, pageSize], { raw: true });
    const list = normalizeRecordingList(res);
    if (scope !== "public") {
      const me = api.getState()?.user?.username;
      const rows = list.rows.filter((r) => (scope === "mine" ? r.owner === me : r.owner !== me));
      return { data: { rows, total: rows.length < list.rows.length ? rows.length : list.total } };
    }
    return { data: list };
  } catch (err) {
    return asError(err, "Couldn't load recordings");
  }
}

/** A recording's id, or { id, link } when it was opened with a link (its secret). */
async function getDetails(asked, api) {
  const { id: recordingId, link } = typeof asked === "object" ? asked : { id: asked };
  try {
    if (hasRpc("getVideoRecordingDetails")) {
      const res = await rpc("getVideoRecordingDetails", [sessionToken(), Number(recordingId), ...withLink(link)], { raw: true });
      if (!res || res.ok === false) {
        return {
          error: {
            code: res?.code || "not_found",
            message: res?.error || "This recording does not exist or is not shared with you.",
          },
        };
      }
      return { data: normalizeDetails(res) };
    }
    const res = await getVideoRecording(sessionToken(), recordingId);
    const details = normalizeLegacyDetails(res, api.getState()?.user?.username);
    if (!details) return { error: { code: "not_found", message: "This recording does not exist or is not shared with you." } };
    return { data: details };
  } catch (err) {
    return asError(err, "Couldn't load the recording");
  }
}

/**
 * { ok, videoId, title, author, thumbnailUrl, exists, embeddable, reason } for a YouTube URL.
 * embeddable/exists are null when the server can't check (older servers).
 */
async function youTubeMetadata(urlOrId) {
  const videoId = parseYouTubeVideoId(urlOrId || "");
  if (!videoId) return { error: { code: "invalid", message: "That isn't a YouTube video link." } };
  const unknown = {
    ok: true,
    videoId,
    watchUrl: watchUrlForVideoId(videoId),
    title: null,
    author: null,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    exists: null,
    embeddable: null,
  };
  if (!hasRpc("getYouTubeMetadata")) return { data: unknown };
  try {
    const res = await rpc("getYouTubeMetadata", [sessionToken(), videoId], { raw: true });
    if (!res || res.ok === false) {
      if (res?.code === "unreachable") return { data: unknown }; // let the player decide
      return { error: { code: res?.code || "invalid", message: res?.error || "That video can't be used." } };
    }
    return {
      data: {
        ok: true,
        videoId: res.video_id || videoId,
        watchUrl: res.watch_url || unknown.watchUrl,
        title: res.title || null,
        author: res.author || null,
        thumbnailUrl: res.thumbnail_url || unknown.thumbnailUrl,
        exists: res.exists,
        embeddable: res.embeddable,
        reason: res.reason || null,
      },
    };
  } catch (err) {
    if (err?.code === "timeout" || err?.code === "disconnected") return { data: unknown };
    return asError(err, "Couldn't check that video");
  }
}

async function createRecording({ title, description, videoId, youtubeTitle, youtubeAuthor, duration }) {
  try {
    const created = await createVideoRecording(sessionToken(), title || "", description || "", watchUrlForVideoId(videoId));
    const id = created?.video_recording_id;
    if (!id) throw new RpcError("bad_response", "The server didn't return the new recording's id");
    if (youtubeTitle || youtubeAuthor || duration) {
      // Metadata is best-effort: the recording exists even if this fails.
      await updateVideoRecording(sessionToken(), id, youtubeTitle || null, youtubeAuthor || null, null, duration || null).catch(
        () => {}
      );
    }
    return { data: { id: String(id) } };
  } catch (err) {
    return asError(err, "Couldn't create the recording");
  }
}

async function setDetails({ id, title, description }) {
  try {
    if (hasRpc("setVideoRecordingDetails")) {
      const res = await rpc("setVideoRecordingDetails", [sessionToken(), Number(id), title ?? null, description ?? null]);
      return { data: { title: res.title, description: res.description } };
    }
    // Older servers can't store the author's title separately; keep it as the video title.
    if (title) await updateVideoRecording(sessionToken(), Number(id), title);
    return { data: { title, description } };
  } catch (err) {
    return asError(err, "Couldn't save the details");
  }
}

/** Who may watch: see visibility/visibility.js. `newLink`: also end the link given out before. */
async function setVisibility({ id, visibility, newLink = false }) {
  try {
    const res = await rpc("setVideoRecordingVisibility", [sessionToken(), Number(id), visibility, Boolean(newLink)], { raw: true });
    if (!res || res.ok !== true) {
      return { error: { code: res?.code || "server_error", message: res?.error || "Couldn't change who can watch" } };
    }
    return { data: { visibility: res.visibility, link: res.link || null, oldAddresses: Number(res.old_addresses || 0) } };
  } catch (err) {
    return asError(err, "Couldn't change who can watch");
  }
}

async function setSignedInVideo({ id, signedInVideo }) {
  try {
    const res = await rpc("setVideoRecordingSignedInVideo", [sessionToken(), Number(id), Boolean(signedInVideo)]);
    return { data: { signedInVideo: Boolean(res.signed_in_video) } };
  } catch (err) {
    return asError(err, "Couldn't save that");
  }
}

/** The captions with their ASL gloss, for the avatar (see viewer/avatarTrack.js). */
async function getAvatarTrack({ id, language, link }) {
  try {
    const res = await rpc("getRecordingAvatarTrack", [sessionToken(), Number(id), language || "en", ...withLink(link)], { raw: true });
    if (!res || res.ok === false) {
      return { error: { code: res?.code || "unknown", message: res?.error || "Couldn't load the avatar signing" } };
    }
    return { data: normalizeAvatarTrack(res) };
  } catch (err) {
    return asError(err, "Couldn't load the avatar signing");
  }
}

const recordingTags = (id) => [
  { type: "Recording", id: String(id) },
  { type: "Captions", id: String(id) },
];

export const recordingsApi = classicApi.injectEndpoints({
  endpoints: (build) => ({
    listRecordings: build.query({
      queryFn: listRecordings,
      providesTags: (result) => [
        { type: "RecordingList", id: "LIST" },
        ...(result?.rows || []).map((r) => ({ type: "Recording", id: r.id })),
      ],
    }),
    getRecordingDetails: build.query({
      queryFn: getDetails,
      providesTags: (result, error, asked) => recordingTags(typeof asked === "object" ? asked.id : asked),
    }),
    getAvatarTrack: build.query({
      queryFn: getAvatarTrack,
      // Saving or deleting captions invalidates "Captions", so the avatar follows new captions.
      providesTags: (result, error, { id }) => [{ type: "Captions", id: String(id) }],
    }),
    getYouTubeMetadata: build.query({
      queryFn: youTubeMetadata,
      keepUnusedDataFor: 3600,
    }),
    createRecording: build.mutation({
      queryFn: createRecording,
      invalidatesTags: [{ type: "RecordingList", id: "LIST" }],
    }),
    setRecordingDetails: build.mutation({
      queryFn: setDetails,
      invalidatesTags: (result, error, { id }) => [{ type: "Recording", id: String(id) }, { type: "RecordingList", id: "LIST" }],
    }),
    setRecordingSignedInVideo: build.mutation({
      queryFn: setSignedInVideo,
      invalidatesTags: (result, error, { id }) => [{ type: "Recording", id: String(id) }, { type: "RecordingList", id: "LIST" }],
    }),
    setRecordingPrivacy: build.mutation({
      query: ({ id, isPublic }) => ({ fn: "updateVideoRecordingPrivacy", args: [Number(id), Boolean(isPublic)] }),
      invalidatesTags: (result, error, { id }) => [{ type: "Recording", id: String(id) }, { type: "RecordingList", id: "LIST" }],
    }),
    setRecordingVisibility: build.mutation({
      queryFn: setVisibility,
      // Also when it failed: the server may have made half of the change.
      invalidatesTags: (result, error, { id }) => [{ type: "Recording", id: String(id) }, { type: "RecordingList", id: "LIST" }],
    }),
    deleteRecording: build.mutation({
      query: (id) => ({ fn: "deleteVideoRecording", args: [Number(id)] }),
      invalidatesTags: (result, error, id) => [{ type: "Recording", id: String(id) }, { type: "RecordingList", id: "LIST" }],
    }),
    deleteShot: build.mutation({
      query: ({ shotId }) => ({ fn: "deleteVideoRecordingShot", args: [Number(shotId)] }),
      invalidatesTags: (result, error, { recordingId }) => [{ type: "Recording", id: String(recordingId) }],
    }),
    saveCaptions: build.mutation({
      query: ({ recordingId, language, label, cues }) => ({
        fn: "saveRecordingCaptions",
        args: [Number(recordingId), language, label || null, toServerCues(cues)],
      }),
      transformResponse: (res) => ({ track: normalizeCaptionTrack(res?.track), adjusted: Number(res?.adjusted || 0) }),
      invalidatesTags: (result, error, { recordingId }) => [{ type: "Captions", id: String(recordingId) }, { type: "Recording", id: String(recordingId) }],
    }),
    deleteCaptions: build.mutation({
      query: ({ recordingId, language }) => ({ fn: "deleteRecordingCaptions", args: [Number(recordingId), language] }),
      invalidatesTags: (result, error, { recordingId }) => [{ type: "Captions", id: String(recordingId) }, { type: "Recording", id: String(recordingId) }],
    }),
  }),
});

export const {
  useListRecordingsQuery,
  useGetRecordingDetailsQuery,
  useGetAvatarTrackQuery,
  useGetYouTubeMetadataQuery,
  useLazyGetYouTubeMetadataQuery,
  useCreateRecordingMutation,
  useSetRecordingDetailsMutation,
  useSetRecordingPrivacyMutation,
  useSetRecordingVisibilityMutation,
  useSetRecordingSignedInVideoMutation,
  useDeleteRecordingMutation,
  useDeleteShotMutation,
  useSaveCaptionsMutation,
  useDeleteCaptionsMutation,
} = recordingsApi;

/** Whether the connected server can store text captions. */
export const serverSupportsCaptions = () => hasRpc("saveRecordingCaptions");

/** Whether the connected server can gloss captions for the avatar. */
export const serverSupportsAvatarTrack = () => hasRpc("getRecordingAvatarTrack");

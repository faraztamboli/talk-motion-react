import React from "react";
import PropTypes from "prop-types";
import { Button } from "antd";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { blockPerson, deletePost } from "./api";
import Report from "./Report";
import { HERE, moment } from "./words";

export const PostShape = PropTypes.shape({
  id: PropTypes.string.isRequired,
  parent_id: PropTypes.string,
  author: PropTypes.shape({ id: PropTypes.string.isRequired, name: PropTypes.string.isRequired }).isRequired,
  mine: PropTypes.bool,
  text: PropTypes.string,
  video_id: PropTypes.number,
  at: PropTypes.string.isRequired,
  answers: PropTypes.number,
  hidden: PropTypes.oneOf(["waiting", "rule"]),
  hidden_rule: PropTypes.string,
});

/** What was written or signed, without anything to press but the video. */
export function PostBody({ text, videoId, name }) {
  const { t } = useTranslation();
  const watch = t("community.post.watch", "Watch the signed video");
  return (
    <>
      {text && (
        <p className="community-text" dir="auto">
          {text}
        </p>
      )}
      {videoId && (
        <p>
          <Link className="community-link" to={`/video-subtitles/library/${videoId}`} aria-label={`${watch}: ${name}`}>
            {watch}
          </Link>
          {!text && <> {t("community.post.noWords", "There are no words with this video.")}</>}
        </p>
      )}
    </>
  );
}

PostBody.propTypes = { text: PropTypes.string, videoId: PropTypes.number, name: PropTypes.string.isRequired };

/**
 * One post or answer. `act(work, said)` does something with it and says how it went; the page reads
 * its list again afterwards.
 */
export default function Post({ post, rules, act, onReported, focusAfter, open }) {
  const { t } = useTranslation();
  const { author } = post;
  const answer = Boolean(post.parent_id);
  const deleteText = t("community.post.delete", "Delete");
  const blockText = t("community.post.block", "Block");
  const Heading = answer ? "h3" : "h2";
  return (
    <article className="community-post">
      <Heading className="community-who">
        <span>{author.name}</span>
        {post.mine && <span> {t("community.post.you", "(you)")}</span>}
      </Heading>
      <p className="community-small">
        <time dateTime={post.at}>{moment(post.at)}</time>
      </p>
      {post.hidden && (
        <p className="community-note" role="note">
          {post.hidden === "waiting"
            ? t("community.post.waiting", "Only you see this now. It was reported, and a moderator has to look at it.")
            : t("community.post.hidden", {
                defaultValue: "Only you see this. A moderator hid it because of this rule: {{rule}}",
                rule: rules.find((r) => r.key === post.hidden_rule)?.text || post.hidden_rule,
              })}
        </p>
      )}
      <PostBody text={post.text} videoId={post.video_id} name={author.name} />
      <div className="community-actions">
        {!answer && !open && (
          <Link className="community-link" to={`${HERE}/${post.id}`}>
            {post.answers
              ? t("community.post.answers", { defaultValue: "Read the answers ({{n}})", n: post.answers })
              : t("community.post.answer", "Answer")}
            <span className="community-unseen"> {t("community.post.to", { defaultValue: "to {{name}}, {{at}}", name: author.name, at: moment(post.at) })}</span>
          </Link>
        )}
        {post.mine ? (
          <AccessibleConfirm
            title={answer ? t("community.post.deleteAnswer", "Delete this answer?") : t("community.post.deletePost", "Delete this post?")}
            description={
              answer
                ? t("community.post.deleteAnswerWhat", "It cannot be brought back.")
                : t("community.post.deletePostWhat", "It cannot be brought back. Other people's answers to it go too.")
            }
            okText={deleteText}
            onConfirm={() => act(() => deletePost(post.id), t("community.post.deleted", "It is deleted."))}
            focusAfter={focusAfter}
          >
            <Button danger aria-label={`${deleteText}: ${moment(post.at)}`}>
              {deleteText}
            </Button>
          </AccessibleConfirm>
        ) : (
          <>
            <Report postId={post.id} person={author} onDone={onReported} />
            <AccessibleConfirm
              title={t("community.post.blockAsk", { defaultValue: "Block {{name}}?", name: author.name })}
              description={t("community.post.blockWhat", "You do not see each other's posts and answers any more. They are not told. You can undo this.")}
              okText={blockText}
              onConfirm={() => act(() => blockPerson(author.id), t("community.report.blocked", { defaultValue: "You have blocked {{name}}.", name: author.name }))}
              focusAfter={focusAfter}
            >
              <Button aria-label={`${blockText}: ${author.name}`}>{blockText}</Button>
            </AccessibleConfirm>
          </>
        )}
      </div>
    </article>
  );
}

Post.propTypes = {
  post: PostShape.isRequired,
  rules: PropTypes.array.isRequired,
  act: PropTypes.func.isRequired,
  onReported: PropTypes.func.isRequired,
  focusAfter: PropTypes.func.isRequired,
  open: PropTypes.bool, // this is the post's own page
};

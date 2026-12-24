/**
 * The words for "which side of the conversation is this phone" (Deaf-first WP7, TM-COMM-003).
 *
 * With the `workspace` flag the question is about what the person will do (read and type, or
 * speak), not about who they are: nobody has to state a disability to start. The values sent to
 * the server stay the same ("primary", "partner"); only the words change.
 */
export function roleWording(t, functional) {
  if (!functional) {
    return {
      question: t("conversation.whoAreYou", "Who is using this phone?"),
      primary: {
        label: t("conversation.rolePrimary", "I am Deaf or can't speak"),
        help: t("conversation.rolePrimaryHelp", "I read captions and type. The phone speaks for me."),
      },
      partner: {
        label: t("conversation.rolePartner", "I can hear and speak"),
        help: t("conversation.rolePartnerHelp", "I talk, and my words appear as captions."),
      },
    };
  }
  return {
    question: t("conversation.howTakePart", "How will you take part?"),
    primary: {
      label: t("conversation.takePartRead", "I read and type"),
      help: t("conversation.takePartReadHelp", "I read captions and type my replies. The phone can speak them for me."),
    },
    partner: {
      label: t("conversation.takePartSpeak", "I speak"),
      help: t("conversation.takePartSpeakHelp", "I talk, and my words appear as captions."),
    },
  };
}

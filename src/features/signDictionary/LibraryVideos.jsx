import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { lookupSign } from "../conversation/dictionaryApi";
import ReportSign from "./ReportSign";
import SignVideo from "./SignVideo";

const MOST = 3;

/**
 * Videos TalkMotion already had for a word. Nobody has checked them, and nothing is known about
 * their meaning or region, so they stand apart from the dictionary's recordings and say so.
 */
export default function LibraryVideos({ word }) {
  const { t } = useTranslation();
  const [videos, setVideos] = useState([]);
  useEffect(() => {
    let here = true;
    setVideos([]);
    lookupSign(word)
      .then((found) => here && setVideos(found.videos.slice(0, MOST)))
      .catch(() => {}); // these are an extra: the page is complete without them
    return () => {
      here = false;
    };
  }, [word]);
  if (!videos.length) return null;
  return (
    <section className="signs-library">
      <h2>{t("signs.library.title", "Not checked: videos from TalkMotion's library")}</h2>
      <p>
        {t("signs.library.note", {
          defaultValue: "People recorded these for “{{word}}”. No sign reviewer has checked them, and they may show another meaning or be wrong.",
          word,
        })}
      </p>
      <ul className="signs-videos">
        {videos.map((v, i) => (
          <li key={v.url}>
            <SignVideo
              url={v.url}
              label={t("signs.library.video", { defaultValue: "Not checked: video {{n}} for {{word}}", n: i + 1, word })}
            />
            <ReportSign word={word} video={v.url} />
          </li>
        ))}
      </ul>
    </section>
  );
}

LibraryVideos.propTypes = { word: PropTypes.string.isRequired };

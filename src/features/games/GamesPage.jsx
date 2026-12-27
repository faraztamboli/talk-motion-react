import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GAMES } from "./games";
import "../learn/learn.css";

/** /learn/games (Deaf-first WP20, flag games). */
export default function GamesPage() {
  const { t } = useTranslation();
  return (
    <div className="learn-page lesson-page">
      <h1>{t("games.title", "Sign games")}</h1>
      <p>{t("games.promise", "There is no clock and no score. Take as long as you like, and stop when you like. Nothing you do here is kept.")}</p>
      {GAMES.map((game) => (
        <section key={game.id} aria-labelledby={`game-${game.id}`}>
          <h2 id={`game-${game.id}`}>{game.name(t)}</h2>
          <p>{game.about(t)}</p>
          <Link to={`/learn/games/${game.id}`} className="lesson-link">
            {t("games.play", { defaultValue: "Play: {{name}}", name: game.name(t) })}
          </Link>
        </section>
      ))}
    </div>
  );
}

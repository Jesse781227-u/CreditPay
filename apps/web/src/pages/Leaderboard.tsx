import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ApiError, memberToken, waitlist, type LeaderboardData, type LeaderboardEntry } from "../api";
import { LogoLoader } from "../brand/Logo";
import { Icon, LaurelArt, Medal } from "../icons";
import { CountUp } from "../motion";
import { navigate, onLink } from "../router";
import { REWARD } from "../content";
import "./member.css";

const number = new Intl.NumberFormat("en-NG");

function Row({ entry, index, apart = false }: { entry: LeaderboardEntry; index: number; apart?: boolean }) {
  return (
    <li className={`lb-row${entry.you ? " is-you" : ""}${apart ? " is-apart" : ""}`} style={{ "--i": index } as CSSProperties}>
      <span className="lb-rank">
        {entry.you && <em className="lb-me">Me!</em>}#{entry.rank}
      </span>
      <span className="lb-who">
        <strong>{entry.userId}</strong>
        <small>{entry.email}</small>
      </span>
      <span className="lb-badge">
        {entry.rank <= 3 ? (
          <Medal place={entry.rank as 1 | 2 | 3} />
        ) : (
          <span className="lb-crown">
            <Icon name="crown" size={16} />
          </span>
        )}
      </span>
      <span className="lb-count">
        <strong>{number.format(entry.invites)}</strong>
        <small>{entry.invites === 1 ? "invite" : "invites"}</small>
      </span>
    </li>
  );
}

export default function Leaderboard() {
  const [board, setBoard] = useState<LeaderboardData | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!memberToken.get()) {
      navigate("/app", { replace: true });
      return;
    }
    setRefreshing(true);
    try {
      setBoard(await waitlist.leaderboard());
      setError("");
    } catch (caught) {
      const apiError = caught as ApiError;
      if (apiError.status === 401 || apiError.reason === "other_device") {
        navigate("/app", { replace: true });
        return;
      }
      setError(apiError.message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  if (!board && !error) return <LogoLoader label="Loading the leaderboard" />;

  const you = board?.you;
  const youShown = board?.entries.some((entry) => entry.you);

  return (
    <div className="m-page lb-page">
      <header className="m-hero lb-hero">
        <div className="m-hero-top">
          <a className="m-back press" href="/app" onClick={onLink} aria-label="Back to my page">
            <Icon name="back" size={22} />
          </a>
          <button className="m-back press" type="button" aria-label="Refresh" onClick={() => void load()} disabled={refreshing}>
            <Icon name="refresh" size={20} className={refreshing ? "is-spinning" : ""} />
          </button>
        </div>
        <LaurelArt />
        <h1>Leaderboard</h1>
        {you && board && (
          <p>
            {you.rank ? (
              <>
                You're ranked <strong>#{you.rank}</strong> out of {number.format(board.members)} on the list. So far{" "}
                {you.invites === 1 ? "1 friend has" : `${number.format(you.invites)} friends have`} joined and confirmed with
                your code. Keep going to climb higher!
              </>
            ) : (
              <>
                You're <strong>#{number.format(board.position)}</strong> in line. Get one friend to join with your code and confirm
                their email to get on the board.
              </>
            )}
          </p>
        )}
      </header>

      <main className="m-body">
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {board && (
          <section className="m-card lb-card">
            {board.entries.length === 0 ? (
              <div className="lb-empty">
                <span className="lb-empty-icon pop-in" aria-hidden="true">
                  <Icon name="trophy" size={30} />
                </span>
                <h2>The top spot is open</h2>
                <p>No one has a confirmed invite yet. Share your code first and lead the board.</p>
                <a className="btn" href="/app" onClick={onLink}>
                  Share my code
                </a>
              </div>
            ) : (
              <ol className="lb-list stagger">
                {board.entries.map((entry, index) => (
                  <Row key={entry.userId} entry={entry} index={index} />
                ))}
                {you?.rank && !youShown && <Row entry={you as LeaderboardEntry} index={board.entries.length} apart />}
              </ol>
            )}
          </section>
        )}

        {board && you && !you.rank && (
          <section className="m-card lb-you pop-in" aria-label="Your place">
            <span className="m-note">You · {you.userId}</span>
            <span className="lb-you-place">#{number.format(board.position)}</span>
            <span className="m-note">in line, of {number.format(board.members)} waiting. {REWARD.short}</span>
            <a className="btn btn-block" href="/app" onClick={onLink}>
              Share my code
            </a>
          </section>
        )}

        {board && board.pending > 0 && (
          <section className="m-card lb-pending pop-in">
            <strong>
              <CountUp value={board.pending} />
            </strong>
            <p>
              {board.pending === 1 ? "friend has" : "friends have"} joined with your code but not confirmed their email yet. Remind
              them to tap the link we sent, so they count.
            </p>
          </section>
        )}

        <p className="lb-note">
          Ranked by confirmed friends. Ties go to whoever got there first. Emails are partly hidden so you can spot yours.
        </p>
      </main>
    </div>
  );
}

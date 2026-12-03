import React, { useEffect, useRef, useState } from 'react';
import InstagramPuzzleCounter from '../components/puzzle/InstagramPuzzleCounter';
import { ProfileAvatar, GoogleIcon } from '../components/shared';
import useActivitySession from '../hooks/useActivitySession';
import useScanQueue from '../hooks/useScanQueue';

export const COMPLETED_DISPLAY_MS = 10_000;

const GOOGLE_COPY = {
  label: 'Reviews',
  headline: 'Review us on Google',
  callToAction: 'SCAN TO REVIEW AND COMPLETE THE PUZZLE',
  qrLabel: 'QR code to start the puzzle and open our Google review page',
  statusText: {
    incomplete: 'Puzzle in progress — scan to play',
    completed: 'Puzzle complete — thank you for playing!',
    error: 'The activity is unavailable. Please try again.',
  },
};

export default function DesignTorontoPuzzle({ followers, username, profilePictureUrl, platform = 'instagram', platformLabel, onActivityBusyChange }) {
  const isGoogle = platform === 'google';
  const [isCompleted, setIsCompleted] = useState(false);
  const resetTimer = useRef(null);

  const { enqueue, finish, waiting } = useScanQueue(() => {
    setIsCompleted(true);
    resetTimer.current = setTimeout(() => { setIsCompleted(false); finish(); }, COMPLETED_DISPLAY_MS);
  }, onActivityBusyChange);
  const { qrUrl, error } = useActivitySession('puzzle', platform, true, enqueue);

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const header = (
    <>
      {isGoogle ? <GoogleIcon size={40} /> : <ProfileAvatar url={profilePictureUrl} size={40} color="#5ff3ff" />}
      <span>{isGoogle ? username : `@${username}`}</span>
      <span className="tp-header__sub">{platformLabel || (isGoogle ? GOOGLE_COPY.headline : 'Follow us on Instagram')}</span>
    </>
  );

  return (
    <InstagramPuzzleCounter
      followerCount={followers}
      instagramUrl={qrUrl}
      isCompleted={isCompleted}
      status={isCompleted ? undefined : waiting ? 'verifying' : error ? 'error' : undefined}
      header={header}
      copy={isGoogle ? GOOGLE_COPY : undefined}
    />
  );
}

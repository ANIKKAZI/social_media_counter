import React, { useEffect, useRef, useState } from 'react';
import InstagramPuzzleCounter from '../components/puzzle/InstagramPuzzleCounter';
import { ProfileAvatar, GoogleIcon } from '../components/shared';
import useActivitySession from '../hooks/useActivitySession';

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

  const { qrUrl, error } = useActivitySession('puzzle', platform, !isCompleted, () => {
    onActivityBusyChange?.(true);
    setIsCompleted(true);
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => { setIsCompleted(false); onActivityBusyChange?.(false); }, COMPLETED_DISPLAY_MS);
  });

  useEffect(() => () => { clearTimeout(resetTimer.current); onActivityBusyChange?.(false); }, [onActivityBusyChange]);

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
      status={error && !isCompleted ? 'error' : undefined}
      header={header}
      copy={isGoogle ? GOOGLE_COPY : undefined}
    />
  );
}

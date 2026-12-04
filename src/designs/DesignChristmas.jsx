import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { GoogleIcon, InstagramIcon, ProfileAvatar } from '../components/shared';
import useActivitySession from '../hooks/useActivitySession';
import useScanQueue from '../hooks/useScanQueue';
import { useAnimatedCount } from '../hooks/useAnimatedCount';
import sleigh from '../assets/christmas-sleigh.webp';
import sleighNotice from '../assets/christmas-sleigh-notice.webp';
import present from '../assets/christmas-present.webp';
import './christmas.css';

export const DELIVERY_MS = 2_800;
export const REVEAL_MS = 12_000;

const snowflakes = Array.from({ length: 28 }, (_, index) => ({
  left: `${(index * 37) % 100}%`,
  delay: `${-((index * 13) % 19)}s`,
  duration: `${12 + ((index * 7) % 12)}s`,
  size: `${3 + ((index * 11) % 5)}px`,
}));

function SantaSleigh({ stage }) {
  return (
    <div className={`christmas-sleigh christmas-sleigh--${stage}`} aria-hidden="true">
      <img src={sleigh} alt="" />
      <img className="christmas-sleigh__reaction" src={sleighNotice} alt="" />
    </div>
  );
}

function ChristmasStats({ platform, followers, rating }) {
  const isGoogle = platform === 'google';
  return (
    <section className={`christmas-stats ${isGoogle ? 'christmas-stats--google' : ''}`} aria-label="Live business statistics">
      <div className={`christmas-stats__platform christmas-stats__platform--${isGoogle ? 'google' : 'instagram'}`} aria-hidden="true">
        {isGoogle ? <GoogleIcon size={34} /> : <InstagramIcon size={34} color="#fff" />}
      </div>
      {isGoogle ? (
        <>
          <div className="christmas-stat">
            <strong>{Number(rating || 0).toFixed(1)} <span className="christmas-stars" aria-label={`${Number(rating || 0).toFixed(1)} out of 5 stars`} style={{ '--rating': `${Math.max(0, Math.min(5, Number(rating) || 0)) * 20}%` }}>★★★★★</span></strong>
            <small>RATING</small>
          </div>
          <div className="christmas-stat christmas-stat--reviews">
            <strong>{Math.round(followers).toLocaleString()}</strong>
            <small>REVIEWS</small>
          </div>
        </>
      ) : (
        <div className="christmas-stat christmas-stat--followers">
          <strong>{Math.round(followers).toLocaleString()}</strong>
          <small>FOLLOWERS</small>
        </div>
      )}
    </section>
  );
}

function getConfiguredReward(spinConfig) {
  const config = spinConfig || {};
  const start = config.spinCampaignStart ? Date.parse(config.spinCampaignStart) : null;
  const end = config.spinCampaignEnd ? Date.parse(config.spinCampaignEnd) : null;
  const campaignActive = config.spinCampaignEnabled !== false &&
    (start === null || (Number.isFinite(start) && Date.now() >= start)) &&
    (end === null || (Number.isFinite(end) && Date.now() <= end));
  if (!campaignActive) return null;
  const rewards = config.spinRewards || config.rewards || [];
  return rewards.find(reward => reward.active && reward.label?.trim() && reward.label.trim().toUpperCase() !== 'TRY AGAIN') || null;
}

export default function DesignChristmas({
  followers = 0,
  username,
  profilePictureUrl,
  platform = 'instagram',
  rating,
  spinConfig,
  onActivityBusyChange,
}) {
  const isGoogle = platform === 'google';
  const animatedCount = useAnimatedCount(followers);
  const [stage, setStage] = useState('idle');
  const stageTimers = useRef([]);
  const businessName = isGoogle ? (username || 'Google Business') : `@${(username || '').replace(/^@/, '')}`;
  const [reward, setReward] = useState(null);
  const { finish, enqueue, waiting } = useScanQueue(() => {
    setReward(getConfiguredReward(spinConfig));
    setStage('noticed');
  }, onActivityBusyChange);
  const { qrUrl, error } = useActivitySession('christmas', platform, true, enqueue);

  useEffect(() => {
    if (stage === 'noticed') {
      stageTimers.current.push(window.setTimeout(() => setStage('delivery'), DELIVERY_MS));
    } else if (stage === 'delivery') {
      stageTimers.current.push(window.setTimeout(() => setStage('reveal'), 1_700));
    } else if (stage === 'reveal') {
      stageTimers.current.push(window.setTimeout(() => {
        setStage('idle');
        finish();
      }, REVEAL_MS));
    }
    return () => {
      stageTimers.current.forEach(window.clearTimeout);
      stageTimers.current = [];
    };
  }, [stage, finish]);

  return (
    <main className={`christmas-page christmas-page--${stage}`}>
      <div className="christmas-scene">
      <div className="christmas-snow" aria-hidden="true">
        {snowflakes.map((flake, index) => <i key={index} style={{ left: flake.left, animationDelay: flake.delay, animationDuration: flake.duration, width: flake.size, height: flake.size }} />)}
      </div>
      <div className="christmas-lights" aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => <i key={index} style={{ animationDelay: `${index * -.37}s` }} />)}
      </div>

      <header className="christmas-header">
        <div className={`christmas-brand-icon christmas-brand-icon--${isGoogle ? 'google' : 'instagram'}`}>
          {isGoogle
            ? <GoogleIcon size={36} />
            : profilePictureUrl
              ? <ProfileAvatar url={profilePictureUrl} size={42} color="#f4c968" />
              : <InstagramIcon size={30} color="#fff" />}
        </div>
        <div className="christmas-brand-copy">
          <strong>{businessName}</strong>
          <span>{isGoogle ? 'GOOGLE BUSINESS' : 'FOLLOW US ON INSTAGRAM'}</span>
        </div>
      </header>

      <ChristmasStats platform={platform} followers={animatedCount} rating={rating} />
      <SantaSleigh stage={stage} />

      <aside className="christmas-gift" aria-label="Scan to receive a gift">
        <div className="christmas-qr-frame">
          {qrUrl
            ? <QRCodeSVG value={qrUrl} size={220} level="H" includeMargin fgColor="#101521" bgColor="#fff" aria-label="Scan to receive a Christmas gift" />
            : <span className="christmas-qr-placeholder">{error || 'Preparing your gift…'}</span>}
        </div>
        <h1>SCAN TO RECEIVE<br /><em>YOUR GIFT FROM SANTA!</em></h1>
        <p>{waiting ? 'Santa is getting your surprise ready…' : 'Scan with your phone to get started'}</p>
      </aside>

      {stage === 'noticed' && <div className="christmas-scan-message" role="status">HO HO HO! Someone is here!</div>}
      {stage === 'delivery' && <img className="christmas-delivery" src={present} alt="" aria-hidden="true" />}
      {stage === 'reveal' && (
        <>
        <div className="christmas-opening" aria-hidden="true">
          <img className="christmas-opening__base" src={present} alt="" />
          <img className="christmas-opening__lid" src={present} alt="" />
          {Array.from({ length: 12 }, (_, index) => <i key={index} style={{ '--angle': `${index * 30}deg`, '--delay': `${(index % 3) * .1}s` }} />)}
        </div>
        <section className="christmas-reward" role="status" aria-live="assertive">
          <div className="christmas-reward-sparkles" aria-hidden="true">✦　✧　✦</div>
          <small>HO HO HO! A CHRISTMAS SURPRISE FOR YOU!</small>
          <strong>{reward ? reward.label : 'MERRY CHRISTMAS!'}</strong>
          <p>{reward ? reward.description : 'Thanks for visiting us this holiday season.'}</p>
          {reward && <p className="christmas-redemption">{spinConfig?.spinRedemptionInstructions || 'Show this screen to a team member.'}</p>}
        </section>
        </>
      )}

      <footer className="christmas-footer">
        <span aria-hidden="true">▮▮▮</span> VIRAL COUNTERS
      </footer>
      </div>
    </main>
  );
}

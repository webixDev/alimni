import React from 'react';

// Isolated player component: the web app and a future native shell both render this
// shape, and the provider is decided by the lesson's (provider, ref) pair only.
export default function VideoPlayer({ provider, ref: videoRef, embedUrl, title }) {
  if (!videoRef && !embedUrl) return null;

  if (provider === 'youtube') {
    return (
      <div className="video">
        <iframe
          src={embedUrl || `https://www.youtube-nocookie.com/embed/${videoRef}`}
          title={title || 'درس'}
          loading="lazy"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    );
  }

  return (
    <div className="video">
      <video src={embedUrl || videoRef} controls preload="metadata" />
    </div>
  );
}

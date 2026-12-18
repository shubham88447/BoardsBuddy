/**
 * BoardsBuddy - Accessible HTML5 Video Player Module
 * Supports MP4, WebM, lazy-loaded HLS.js (only when .m3u8 needed),
 * speed controls (0.75x-2x), WebVTT subtitle tracks, resume position,
 * mobile touch & keyboard controls, and throttled progress sync.
 */
const VideoPlayer = (function () {
  const HLS_CDN_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js';
  const HLS_SRI = 'sha384-R2JqybiEexSXz60H6Zz28MdsqWWnMQlP+NDb7nIhDHWxx6sM7Otw7OWCq9EBCPsz';
  let hlsLoadPromise = null;

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function loadHlsLibrary() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (hlsLoadPromise) return hlsLoadPromise;
    hlsLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = HLS_CDN_URL;
      script.integrity = HLS_SRI;
      script.crossOrigin = 'anonymous';
      script.onload = () => resolve(window.Hls);
      script.onerror = () => {
        hlsLoadPromise = null;
        reject(new Error('Could not load HLS video adapter.'));
      };
      document.head.appendChild(script);
    });
    return hlsLoadPromise;
  }

  function escapeHtml(str) {
    if (window.UI && typeof window.UI.escapeHtml === 'function') return window.UI.escapeHtml(str);
    return String(str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function mount(container, options = {}) {
    if (!container) return null;

    const {
      title = 'Animated Concept Lesson',
      sourceUrl = '',
      streamType = 'mp4',
      posterUrl = '',
      subtitles = [],
      resumePositionSec = 0,
      durationHintSec = 0,
      onProgressSave = null
    } = options;

    let hlsInstance = null;
    const trackBlobUrls = [];
    let destroyed = false;
    let lastSaveTs = 0;
    let watchAccumulatedSec = 0;
    let lastTickMediaTime = null;
    let hasRecordedView = false;
    let appliedResume = false;
    let liveAnnounceTimer = null;

    const safePoster = posterUrl && window.UI?.safeHttpUrl ? window.UI.safeHttpUrl(posterUrl, { allowBlob: false }) : '';

    container.innerHTML = `
      <div class="ac-player-shell" tabindex="-1">
        <div class="ac-resume-banner hidden" id="ac-resume-banner">
          <span>Resumed from <strong id="ac-resume-time">${formatTime(resumePositionSec)}</strong></span>
          <button type="button" class="ac-ctrl-btn" id="ac-start-over-btn">Start from 00:00</button>
        </div>
        <div class="ac-player-stage">
          <video
            id="ac-html5-video"
            width="1280"
            height="720"
            playsinline
            preload="metadata"
            crossorigin="anonymous"
            aria-label="${escapeHtml(title)}"
            ${safePoster ? `poster="${escapeHtml(safePoster)}"` : ''}
          ></video>
          <div class="ac-player-overlay" id="ac-loading-overlay">
            <div class="ac-spinner" aria-hidden="true"></div>
            <div style="font-size: 0.9rem; font-weight: 600;">Loading video lesson...</div>
          </div>
          <div class="ac-player-overlay hidden" id="ac-error-overlay" role="alert">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <div id="ac-error-msg" style="max-width: 420px; font-size: 0.92rem;">Unable to load video stream.</div>
            <button type="button" class="btn btn-sm btn-primary" id="ac-retry-btn">Retry Video</button>
          </div>
        </div>
        <div class="ac-player-controls" role="region" aria-label="Video player controls">
          <div class="ac-seek-row">
            <input type="range" id="ac-seek-slider" class="ac-seek-slider" min="0" max="100" step="0.5" value="0" aria-label="Seek video timeline">
            <span class="ac-time-readout"><span id="ac-cur-time">00:00</span> / <span id="ac-tot-time">${formatTime(durationHintSec)}</span></span>
          </div>
          <div class="ac-controls-bar">
            <div class="ac-controls-group">
              <button type="button" class="ac-ctrl-btn" id="ac-play-btn" aria-label="Play video" aria-pressed="false">
                <svg id="ac-play-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                <span id="ac-play-label">Play</span>
              </button>
              <button type="button" class="ac-ctrl-btn" id="ac-rw-btn" aria-label="Rewind 10 seconds">-10s</button>
              <button type="button" class="ac-ctrl-btn" id="ac-fw-btn" aria-label="Forward 10 seconds">+10s</button>
              <button type="button" class="ac-ctrl-btn" id="ac-mute-btn" aria-label="Mute audio" aria-pressed="false">Audio</button>
              <input type="range" id="ac-volume-slider" class="ac-volume-slider" min="0" max="1" step="0.05" value="1" aria-label="Volume">
            </div>
            <div class="ac-controls-group">
              <label for="ac-speed-select" class="visually-hidden">Playback speed</label>
              <select id="ac-speed-select" class="ac-ctrl-select" aria-label="Playback speed">
                <option value="0.75">0.75x</option>
                <option value="1" selected>1x</option>
                <option value="1.25">1.25x</option>
                <option value="1.5">1.5x</option>
                <option value="2">2x</option>
              </select>
              <label for="ac-sub-select" class="visually-hidden">Subtitles</label>
              <select id="ac-sub-select" class="ac-ctrl-select" aria-label="Subtitles">
                <option value="off">CC: Off</option>
              </select>
              <button type="button" class="ac-ctrl-btn" id="ac-fs-btn" aria-label="Toggle fullscreen">Fullscreen</button>
            </div>
          </div>
          <div id="ac-player-live" class="visually-hidden" aria-live="polite"></div>
        </div>
      </div>
    `;

    const shell = container.querySelector('.ac-player-shell');
    const video = container.querySelector('#ac-html5-video');
    const loadingEl = container.querySelector('#ac-loading-overlay');
    const errorEl = container.querySelector('#ac-error-overlay');
    const errorMsgEl = container.querySelector('#ac-error-msg');
    const retryBtn = container.querySelector('#ac-retry-btn');
    const resumeBanner = container.querySelector('#ac-resume-banner');
    const startOverBtn = container.querySelector('#ac-start-over-btn');
    const playBtn = container.querySelector('#ac-play-btn');
    const playLabel = container.querySelector('#ac-play-label');
    const playIcon = container.querySelector('#ac-play-icon');
    const rwBtn = container.querySelector('#ac-rw-btn');
    const fwBtn = container.querySelector('#ac-fw-btn');
    const muteBtn = container.querySelector('#ac-mute-btn');
    const volSlider = container.querySelector('#ac-volume-slider');
    const seekSlider = container.querySelector('#ac-seek-slider');
    const curTimeEl = container.querySelector('#ac-cur-time');
    const totTimeEl = container.querySelector('#ac-tot-time');
    const speedSel = container.querySelector('#ac-speed-select');
    const subSel = container.querySelector('#ac-sub-select');
    const fsBtn = container.querySelector('#ac-fs-btn');
    const liveEl = container.querySelector('#ac-player-live');

    function announce(msg) {
      if (!liveEl) return;
      clearTimeout(liveAnnounceTimer);
      liveAnnounceTimer = setTimeout(() => {
        liveEl.textContent = msg;
      }, 120);
    }

    function showError(msg) {
      loadingEl?.classList.add('hidden');
      if (errorMsgEl) errorMsgEl.textContent = msg;
      errorEl?.classList.remove('hidden');
      announce(msg);
    }

    function syncPlayUi() {
      const playing = video && !video.paused && !video.ended;
      if (playBtn) {
        playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
        playBtn.setAttribute('aria-label', playing ? 'Pause video' : 'Play video');
      }
      if (playLabel) playLabel.textContent = playing ? 'Pause' : 'Play';
      if (playIcon) {
        playIcon.innerHTML = playing
          ? '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>'
          : '<polygon points="6 4 20 12 6 20 6 4"/>';
      }
    }

    function buildProgressPayload(forceNewView = false) {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Number(durationHintSec || 0);
      const pos = Math.max(0, Math.floor(video.currentTime || 0));
      const pct = dur > 0 ? Math.min(100, Math.round((pos / dur) * 10000) / 100) : 0;
      const delta = Math.max(0, Math.round(watchAccumulatedSec));
      watchAccumulatedSec = 0;
      const isNew = forceNewView || !hasRecordedView;
      hasRecordedView = true;
      return { positionSec: pos, deltaWatchedSec: delta, watchedPct: pct, isNewView: isNew };
    }

    function flushProgress(force = false) {
      if (destroyed || typeof onProgressSave !== 'function') return;
      const now = Date.now();
      if (!force && now - lastSaveTs < 15000) return;
      lastSaveTs = now;
      const payload = buildProgressPayload(false);
      if (payload.deltaWatchedSec > 0 || payload.positionSec > 0 || force) {
        onProgressSave(payload);
      }
    }

    function setupSubtitles() {
      const validTracks = Array.isArray(subtitles) ? subtitles : [];
      validTracks.forEach((sub, idx) => {
        let trackSrc = '';
        if (sub.vtt_content && String(sub.vtt_content).trim()) {
          const vttBody = String(sub.vtt_content).trim().startsWith('WEBVTT')
            ? String(sub.vtt_content).trim()
            : `WEBVTT\n\n${String(sub.vtt_content).trim()}`;
          const blob = new Blob([vttBody], { type: 'text/vtt' });
          trackSrc = URL.createObjectURL(blob);
          trackBlobUrls.push(trackSrc);
        } else if (sub.vtt_url && window.UI?.safeHttpUrl) {
          trackSrc = window.UI.safeHttpUrl(sub.vtt_url, { allowBlob: false });
        }
        if (!trackSrc) return;

        const trackEl = document.createElement('track');
        trackEl.kind = 'captions';
        trackEl.srclang = sub.srclang || 'en';
        trackEl.label = sub.label || 'English';
        trackEl.src = trackSrc;
        if (sub.is_default || idx === 0) trackEl.default = true;
        video.appendChild(trackEl);

        const opt = document.createElement('option');
        opt.value = trackEl.srclang;
        opt.textContent = `CC: ${trackEl.label}`;
        if (trackEl.default) opt.selected = true;
        subSel.appendChild(opt);
      });

      const applyTrackSelection = () => {
        const chosen = subSel.value;
        for (let i = 0; i < video.textTracks.length; i++) {
          const tr = video.textTracks[i];
          tr.mode = (chosen !== 'off' && tr.language === chosen) ? 'showing' : 'disabled';
        }
      };
      subSel.addEventListener('change', applyTrackSelection);
      setTimeout(applyTrackSelection, 50);
    }

    async function attachSource() {
      errorEl?.classList.add('hidden');
      loadingEl?.classList.remove('hidden');

      if (!sourceUrl) {
        showError('No video file or stream URL is attached to this lesson yet.');
        return;
      }

      if (hlsInstance) {
        hlsInstance.destroy();
        hlsInstance = null;
      }

      const lowerUrl = sourceUrl.split('?')[0].toLowerCase();
      const isHls = streamType === 'hls' || lowerUrl.endsWith('.m3u8');

      if (isHls) {
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = sourceUrl;
        } else {
          try {
            const Hls = await loadHlsLibrary();
            if (!Hls || !Hls.isSupported()) {
              showError('Your browser does not support adaptive HLS playback for this video.');
              return;
            }
            hlsInstance = new Hls({ enableWorker: true });
            hlsInstance.loadSource(sourceUrl);
            hlsInstance.attachMedia(video);
            hlsInstance.on(Hls.Events.ERROR, (_, data) => {
              if (data?.fatal) {
                showError('Video stream interrupted or unavailable. Check URL or connection and retry.');
              }
            });
          } catch (hlsErr) {
            showError(hlsErr.message || 'Unable to initialize HLS player.');
          }
        }
      } else {
        video.src = sourceUrl;
      }
    }

    setupSubtitles();
    attachSource();

    // Media Events
    video.addEventListener('loadstart', () => loadingEl?.classList.remove('hidden'));
    video.addEventListener('canplay', () => loadingEl?.classList.add('hidden'));
    video.addEventListener('playing', () => {
      loadingEl?.classList.add('hidden');
      lastTickMediaTime = video.currentTime;
      syncPlayUi();
    });
    video.addEventListener('pause', () => {
      syncPlayUi();
      flushProgress(true);
    });
    video.addEventListener('ended', () => {
      syncPlayUi();
      flushProgress(true);
    });
    video.addEventListener('loadedmetadata', () => {
      loadingEl?.classList.add('hidden');
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationHintSec;
      if (totTimeEl && dur > 0) totTimeEl.textContent = formatTime(dur);
      if (seekSlider && dur > 0) seekSlider.max = String(Math.floor(dur));
      if (!appliedResume && resumePositionSec > 5 && dur > 10 && resumePositionSec < dur - 4) {
        appliedResume = true;
        video.currentTime = resumePositionSec;
        resumeBanner?.classList.remove('hidden');
      }
    });
    video.addEventListener('timeupdate', () => {
      const cur = video.currentTime || 0;
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationHintSec;
      if (curTimeEl) curTimeEl.textContent = formatTime(cur);
      if (seekSlider && !seekSlider.matches(':active') && dur > 0) {
        seekSlider.max = String(Math.floor(dur));
        seekSlider.value = String(Math.floor(cur));
      }
      if (!video.paused && lastTickMediaTime !== null) {
        const diff = cur - lastTickMediaTime;
        if (diff > 0 && diff <= 5) {
          watchAccumulatedSec += diff;
        }
      }
      lastTickMediaTime = cur;
      flushProgress(false);
    });
    video.addEventListener('error', () => {
      showError('This video could not be played. The link may be broken or in an unsupported format.');
    });

    // Touch / Click to Play/Pause on video stage
    video.addEventListener('click', () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    });

    // Controls
    playBtn.addEventListener('click', () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    });
    rwBtn.addEventListener('click', () => {
      video.currentTime = Math.max(0, (video.currentTime || 0) - 10);
    });
    fwBtn.addEventListener('click', () => {
      const dur = Number.isFinite(video.duration) ? video.duration : 99999;
      video.currentTime = Math.min(dur, (video.currentTime || 0) + 10);
    });
    seekSlider.addEventListener('input', () => {
      const next = Number(seekSlider.value || 0);
      if (curTimeEl) curTimeEl.textContent = formatTime(next);
    });
    seekSlider.addEventListener('change', () => {
      video.currentTime = Number(seekSlider.value || 0);
      flushProgress(true);
    });
    speedSel.addEventListener('change', () => {
      video.playbackRate = Number(speedSel.value || 1);
      announce(`Playback speed ${speedSel.value}x`);
    });
    muteBtn.addEventListener('click', () => {
      video.muted = !video.muted;
      muteBtn.setAttribute('aria-pressed', video.muted ? 'true' : 'false');
      muteBtn.textContent = video.muted ? 'Muted' : 'Audio';
    });
    volSlider.addEventListener('input', () => {
      const v = Number(volSlider.value);
      video.volume = v;
      video.muted = v === 0;
      muteBtn.setAttribute('aria-pressed', video.muted ? 'true' : 'false');
      muteBtn.textContent = video.muted ? 'Muted' : 'Audio';
    });
    fsBtn.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await shell.requestFullscreen();
      } catch (_) {}
    });
    startOverBtn.addEventListener('click', () => {
      video.currentTime = 0;
      resumeBanner?.classList.add('hidden');
      video.play().catch(() => {});
    });
    retryBtn.addEventListener('click', () => attachSource());

    // Keyboard shortcuts when player is focused
    shell.addEventListener('keydown', (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        video.currentTime = Math.max(0, (video.currentTime || 0) - 10);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        e.preventDefault();
        const dur = Number.isFinite(video.duration) ? video.duration : 99999;
        video.currentTime = Math.min(dur, (video.currentTime || 0) + 10);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        fsBtn.click();
      }
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushProgress(true);
    };
    const handlePageHide = () => flushProgress(true);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return {
      seekTo(sec) {
        if (!video) return;
        video.currentTime = Math.max(0, Number(sec) || 0);
        video.play().catch(() => {});
      },
      destroy() {
        flushProgress(true);
        destroyed = true;
        document.removeEventListener('visibilitychange', handleVisibility);
        window.removeEventListener('pagehide', handlePageHide);
        if (hlsInstance) {
          hlsInstance.destroy();
          hlsInstance = null;
        }
        trackBlobUrls.forEach(u => {
          try { URL.revokeObjectURL(u); } catch (_) {}
        });
        if (video) {
          video.pause();
          video.removeAttribute('src');
          video.load();
        }
      }
    };
  }

  return { mount, formatTime };
})();

window.VideoPlayer = VideoPlayer;

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import PlayerWatermark from "./PlayerWatermark";

const timeLabel = (seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const value = Math.floor(seconds), hours = Math.floor(value / 3600), minutes = Math.floor((value % 3600) / 60), remaining = value % 60;
    return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}` : `${minutes}:${String(remaining).padStart(2, "0")}`;
};

// HLS keeps a small buffer at the live edge. Treat that normal latency as live;
// controls only announce a delay after the viewer has genuinely time-shifted.
const LIVE_EDGE_OFFSET = 3;
const LIVE_REWIND_THRESHOLD = 5;

export const clockedMediaTarget = (video, position, duration) => {
    const mediaEnd = Number.isFinite(video.duration) ? video.duration : duration;
    return Math.max(0, Math.min(position, duration, mediaEnd - 0.25));
};

export const isTimeBuffered = (video, time) => {
    for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) - 0.25 <= time && time < video.buffered.end(i) - 0.25) return true;
    }
    return false;
};

function PlayerIcon({ name }) {
    const paths = {
        play: <path d="M8 5.6v12.8L18.4 12 8 5.6Z" />,
        pause: <><path d="M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z" /></>,
        volume: <><path d="M4 10h3.8l4-3.2v10.4L7.8 14H4z" /><path d="M15 9a4.2 4.2 0 0 1 0 6M17.3 6.7a7.4 7.4 0 0 1 0 10.6" /></>,
        muted: <><path d="M4 10h3.8l4-3.2v10.4L7.8 14H4z" /><path d="m15 10 5 5m0-5-5 5" /></>,
        fullscreen: <path d="M5 9V5h4M15 5h4v4M19 15v4h-4M9 19H5v-4" />,
        theater: <rect x="2.5" y="6.5" width="19" height="11" rx="1.6" />,
        theaterExit: <><rect x="5" y="7" width="14" height="10" rx="1.4" /><path d="M2.5 9v6M21.5 9v6" /></>,
        pip: <><rect x="3.5" y="5" width="17" height="14" rx="1.5" /><rect x="12" y="12" width="6" height="4.5" rx=".6" /></>,
        captions: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M10.5 10.2a2.3 2.3 0 1 0 0 3.6M17 10.2a2.3 2.3 0 1 0 0 3.6" /></>,
        settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></>,
    };
    return <svg className="uebtv-player-icon-svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export function BrandedVideo({ videoRef, src, poster, mediaTitle, live = false, dvr = false, seekable = false, hidden = false, allowPause = true, allowPictureInPicture = true, showTransportButtons = false, startMuted = live, autoStart = live || startMuted, onMuteChange, onLoadedMetadata, onSeeking, onSeeked, onPlay, onPlaying, onPause, onWaiting, onEnded, onUserPause, onUserResume, onTimeUpdate, onError, subtitles, adaptiveSrc, theater = false, onTheater, quietChrome = false, viewers = null, children }) {
    const [captions, setCaptions] = useState(false);
    // Calidades adaptativas (HLS): automática según la conexión o elegida a mano.
    const hlsRef = useRef(null);
    const [levels, setLevels] = useState([]), [quality, setQuality] = useState(-1), [playingHeight, setPlayingHeight] = useState(0);
    // Celular en vertical: solo lo esencial en la barra; el resto en el menú ⚙.
    const [compact, setCompact] = useState(false), [menu, setMenu] = useState(null), [seekHint, setSeekHint] = useState(null);
    const menuRef = useRef(null), settingsButton = useRef(null), menuOpen = useRef(false), lastTap = useRef({ at: 0, side: 0 }), seekHintTimer = useRef();
    const shell = useRef(null), controlsBar = useRef(null), playbackChanging = useRef(false), autoplayAttempted = useRef(false), controlsTimer = useRef(), bufferTimer = useRef(), slowBufferTimer = useRef();
    const [playing, setPlaying] = useState(false), [autoplayBlocked, setAutoplayBlocked] = useState(false), [controlsVisible, setControlsVisible] = useState(!quietChrome), [current, setCurrent] = useState(0), [duration, setDuration] = useState(0), [liveWindow, setLiveWindow] = useState({ start: 0, end: 0 }), [volume, setVolume] = useState(1), [muted, setMuted] = useState(startMuted), [rate, setRate] = useState(1), [inPictureInPicture, setInPictureInPicture] = useState(false), [isFullscreen, setIsFullscreen] = useState(false);
    const [buffering, setBuffering] = useState(0);
    const stopBuffering = () => {
        window.clearTimeout(bufferTimer.current);
        window.clearTimeout(slowBufferTimer.current);
        setBuffering(0);
    };
    const waitForData = (event) => {
        const element = event.currentTarget;
        if (hidden || element.paused || !element.currentSrc || bufferTimer.current) return;
        bufferTimer.current = window.setTimeout(() => {
            bufferTimer.current = undefined;
            if (element.paused || element.readyState >= 3) return;
            setBuffering(1);
            slowBufferTimer.current = window.setTimeout(() => setBuffering(2), 3000);
        }, 450);
    };
    const video = () => videoRef.current;
    const updateProgress = () => { const v = video(); if (!v) return; setCurrent(v.currentTime || 0); setDuration(Number.isFinite(v.duration) ? v.duration : 0); if (dvr && v.seekable.length) setLiveWindow({ start: v.seekable.start(v.seekable.length - 1), end: v.seekable.end(v.seekable.length - 1) }); };
    const hideControlsSoon = () => {
        window.clearTimeout(controlsTimer.current);
        if (playing && !menuOpen.current) controlsTimer.current = window.setTimeout(() => setControlsVisible(false), 2200);
    };
    const showControls = () => {
        setControlsVisible(true);
        hideControlsSoon();
    };
    const togglePlay = () => {
        const v = video();
        if (!v || playbackChanging.current || (!allowPause && !v.paused)) return;
        showControls();
        playbackChanging.current = true;
        try { if (v.paused) { onUserResume?.(); v.play().catch(() => {}); } else { onUserPause?.(); v.pause(); } }
        finally {
            // No esperamos la promesa de play(): durante una recarga HLS puede
            // quedar pendiente y antes dejaba bloqueado el botón.
            window.setTimeout(() => { playbackChanging.current = false; }, 250);
        }
    };
    const playVideo = () => {
        const v = video();
        if (!v || !allowPause) return;
        showControls();
        onUserResume?.();
        setAutoplayBlocked(false);
        v.play().catch(() => setAutoplayBlocked(true));
    };
    const stopVideo = () => {
        const v = video();
        if (!v || !allowPause) return;
        showControls();
        onUserPause?.();
        v.pause();
    };
    const setProgress = (event) => { const v = video(); if (!v || !(seekable || dvr)) return; v.currentTime = Number(event.target.value); setCurrent(v.currentTime); };
    const seekBy = (seconds) => {
        if (!(seekable || dvr)) return false;
        const v = video();
        if (!v || v.readyState < 1) return false;
        const range = v.seekable;
        const start = dvr && range.length ? range.start(range.length - 1) : 0;
        const end = dvr && range.length ? range.end(range.length - 1) : v.duration;
        if (!Number.isFinite(end) || end <= start) return false;
        v.currentTime = Math.max(start, Math.min(v.currentTime + seconds, end - 0.25));
        setCurrent(v.currentTime);
        showControls();
        return true;
    };
    const onTimelineKeyDown = (event) => {
        if (event.key === "ArrowLeft" && seekBy(-5)) event.preventDefault();
        if (event.key === "ArrowRight" && seekBy(5)) event.preventDefault();
    };
    const setAudio = (event) => { const v = video(), next = Number(event.target.value); if (!v) return; v.volume = next; v.muted = next === 0; setVolume(next); setMuted(next === 0); };
    const toggleMute = () => { const v = video(); if (!v) return; v.muted = !v.muted; setMuted(v.muted); };
    const applyRate = (next) => { const v = video(); if (!v) return; v.playbackRate = next; setRate(next); };
    const fullscreen = () => {
        const action = document.fullscreenElement ? document.exitFullscreen?.() : shell.current?.requestFullscreen?.();
        action?.catch?.(() => {});
    };
    const pictureInPicture = async () => { const v = video(); if (!v || !document.pictureInPictureEnabled) return; try { document.pictureInPictureElement ? await document.exitPictureInPicture() : await v.requestPictureInPicture(); } catch {} };
    useEffect(() => {
        // Keep the native track in sync with the CC button (and after the track loads).
        const v = video(); if (!v) return;
        const apply = () => { for (const t of v.textTracks) t.mode = captions && subtitles ? "showing" : "hidden"; };
        apply();
        v.textTracks.addEventListener?.("addtrack", apply);
        return () => v.textTracks.removeEventListener?.("addtrack", apply);
    }, [captions, subtitles, src]);
    useEffect(() => {
        const v = video(); if (!v || !adaptiveSrc || hidden) return;
        let cancelled = false, hls = null;
        // Si las calidades fallan, se sigue viendo el MP4 desde el mismo punto.
        const fallback = () => {
            const at = v.currentTime;
            hls?.destroy(); hls = null; hlsRef.current = null; setLevels([]);
            if (cancelled || !src) return;
            v.src = src;
            if (at > 0) v.addEventListener("loadedmetadata", () => { v.currentTime = at; }, { once: true });
        };
        (async () => {
            let Hls;
            try { ({ default: Hls } = await import("hls.js")); } catch { fallback(); return; }
            if (cancelled) return;
            if (!Hls.isSupported()) {
                // Safari en iPhone reproduce HLS por sí mismo y elige la calidad solo.
                if (v.canPlayType("application/vnd.apple.mpegurl")) v.src = adaptiveSrc; else fallback();
                return;
            }
            hls = new Hls({ capLevelToPlayerSize: true, startLevel: -1, maxBufferLength: 30, backBufferLength: 30 });
            hlsRef.current = hls;
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
                if (cancelled) return;
                setLevels(hls.levels.map((level, index) => ({ index, height: level.height })).sort((a, b) => b.height - a.height));
            });
            hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => { if (!cancelled) setPlayingHeight(hls?.levels[data.level]?.height || 0); });
            let recovered = false;
            hls.on(Hls.Events.ERROR, (_, data) => {
                if (!data.fatal || cancelled) return;
                if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; hls.recoverMediaError(); return; }
                fallback();
            });
            hls.loadSource(adaptiveSrc);
            hls.attachMedia(v);
        })();
        return () => { cancelled = true; hls?.destroy(); hlsRef.current = null; setLevels([]); setQuality(-1); setPlayingHeight(0); };
    }, [adaptiveSrc, src, hidden]);
    const applyQuality = (next) => {
        setQuality(next);
        if (hlsRef.current) hlsRef.current.currentLevel = next;
    };
    useEffect(() => {
        const element = shell.current; if (!element || typeof ResizeObserver === "undefined") return undefined;
        const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 520));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        menuOpen.current = Boolean(menu);
        if (!menu) return undefined;
        setControlsVisible(true); window.clearTimeout(controlsTimer.current);
        menuRef.current?.querySelector("[role^='menuitem']")?.focus({ preventScroll: true });
        const outside = (event) => { if (!menuRef.current?.contains(event.target) && !settingsButton.current?.contains(event.target)) setMenu(null); };
        const escape = (event) => { if (event.key === "Escape") { event.stopPropagation(); setMenu(null); settingsButton.current?.focus({ preventScroll: true }); } };
        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("keydown", escape, true);
        return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", escape, true); hideControlsSoon(); };
    }, [menu]);
    useEffect(() => () => window.clearTimeout(seekHintTimer.current), []);
    // Doble toque a los lados: ±10 s. Solo donde se puede adelantar (grabaciones
    // y programas ya emitidos); nunca en el directo, la publicidad ni el canal al aire.
    const canDoubleTapSeek = seekable && !live;
    const onShellPointerDown = (event) => {
        showControls();
        if (!canDoubleTapSeek || event.pointerType !== "touch" || controlsBar.current?.contains(event.target) || menuRef.current?.contains(event.target)) return;
        const rect = shell.current.getBoundingClientRect(), x = (event.clientX - rect.left) / rect.width;
        const side = x < 0.35 ? -1 : x > 0.65 ? 1 : 0, now = performance.now();
        if (side && lastTap.current.side === side && now - lastTap.current.at < 320) {
            lastTap.current = { at: 0, side: 0 };
            if (seekBy(side * 10)) {
                setSeekHint(side); window.clearTimeout(seekHintTimer.current);
                seekHintTimer.current = window.setTimeout(() => setSeekHint(null), 650);
            }
            return;
        }
        lastTap.current = { at: now, side };
    };
    useEffect(() => {
        // Keep subtitles above the control bar while it is visible, and near
        // the bottom edge when it hides, so they are always readable.
        const v = video(); if (!v || !subtitles) return;
        // Distancia real de la barra de controles: funciona en móvil, escritorio y pantalla completa.
        const lineFor = () => {
            const shellHeight = shell.current?.clientHeight || 0, bar = controlsBar.current?.offsetHeight || 0;
            if (!controlsVisible || !shellHeight) return 92;
            return Math.max(35, Math.min(90, Math.floor((1 - (bar + 6) / shellHeight) * 100)));
        };
        let line = lineFor();
        const place = () => {
            for (const track of Array.from(v.textTracks)) for (const cue of Array.from(track.cues || [])) {
                if (cue.line === line && cue.snapToLines === false) continue;
                cue.snapToLines = false; cue.lineAlign = "end"; cue.line = line;
            }
        };
        place();
        const tracks = Array.from(v.textTracks);
        tracks.forEach((track) => track.addEventListener("cuechange", place));
        v.textTracks.addEventListener?.("addtrack", place);
        const resized = new ResizeObserver(() => { const next = lineFor(); if (next !== line) { line = next; place(); } });
        if (shell.current) resized.observe(shell.current);
        return () => { resized.disconnect(); tracks.forEach((track) => track.removeEventListener("cuechange", place)); v.textTracks.removeEventListener?.("addtrack", place); };
    }, [controlsVisible, captions, subtitles, src]);
    useEffect(() => { const v = video(); if (!v) return; const entered = () => setInPictureInPicture(true), left = () => setInPictureInPicture(false); v.addEventListener("enterpictureinpicture", entered); v.addEventListener("leavepictureinpicture", left); return () => { v.removeEventListener("enterpictureinpicture", entered); v.removeEventListener("leavepictureinpicture", left); }; }, [videoRef]);
    useEffect(() => () => { window.clearTimeout(bufferTimer.current); window.clearTimeout(slowBufferTimer.current); }, []);
    useEffect(() => { const changed = () => setIsFullscreen(document.fullscreenElement === shell.current); document.addEventListener("fullscreenchange", changed); return () => document.removeEventListener("fullscreenchange", changed); }, []);
    const goLive = () => { const v = video(); if (!v) return; onUserResume?.(); const ranges = v.seekable; if (ranges.length) v.currentTime = Math.max(ranges.start(ranges.length - 1), ranges.end(ranges.length - 1) - LIVE_EDGE_OFFSET); v.play().catch(() => {}); };
    // El ícono dice "silenciado": el video también debe estarlo desde el inicio,
    // aunque la reproducción la arranque otro componente (la señal 24/7).
    useLayoutEffect(() => {
        const v = video();
        if (!v || !startMuted) return;
        v.muted = true;
        v.defaultMuted = true;
        setMuted(true);
    }, [src, adaptiveSrc]); // eslint-disable-line react-hooks/exhaustive-deps
    const attemptLiveAutoplay = (element) => {
        if (!autoStart || autoplayAttempted.current) return;
        autoplayAttempted.current = true;
        if (startMuted) {
            element.muted = true;
            element.defaultMuted = true;
            setMuted(true);
        }
        element.play().catch(async (error) => {
            if (error.name !== "NotAllowedError") return;
            if (!element.muted) {
                element.muted = true;
                try { await element.play(); return; } catch { /* A tap is required. */ }
            }
            setAutoplayBlocked(true);
        });
    };
    const canPictureInPicture = typeof document !== "undefined" && document.pictureInPictureEnabled;
    const hasDvr = dvr && liveWindow.end - liveWindow.start > 2;
    const behindLive = hasDvr && liveWindow.end - current > LIVE_REWIND_THRESHOLD;
    const displayedLivePosition = behindLive ? current : liveWindow.end;
    useEffect(() => {
        if (!dvr) return undefined;
        const timer = window.setInterval(updateProgress, 1000);
        return () => window.clearInterval(timer);
    }, [dvr]);
    useEffect(() => {
        window.clearTimeout(controlsTimer.current);
        // Una pausa breve (el anuncio que vuelve a empezar, un salto del reloj)
        // no debe mostrar los controles: solo si sigue en pausa. Cuando la
        // persona pausa, togglePlay ya los muestra al instante.
        // quietChrome (señal 24/7): los controles solo aparecen cuando la persona
        // mueve el mouse, toca o pausa; nunca solos al cambiar o repetir el video.
        if (!playing) {
            if (quietChrome) return undefined;
            controlsTimer.current = window.setTimeout(() => setControlsVisible(true), 1200);
            return () => window.clearTimeout(controlsTimer.current);
        }
        // Los controles no quedan fijados al atrasarse: el botón de directo se
        // muestra automáticamente cuando el usuario vuelve a tocarlos.
        controlsTimer.current = window.setTimeout(() => setControlsVisible(false), 2200);
        return () => window.clearTimeout(controlsTimer.current);
    }, [playing]);
    useEffect(() => {
        const onKeyDown = (event) => {
            if (hidden || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !shell.current) return;
            // Only the visible player owns page-level shortcuts. Native keyboard
            // behavior must remain available in forms, links and player controls.
            if (document.querySelector(".uebtv-player-shell:not(.is-hidden)") !== shell.current) return;
            if (event.key === "Escape" && document.fullscreenElement === shell.current) {
                event.preventDefault();
                fullscreen();
                return;
            }
            const key = event.key.toLowerCase();
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"]')) return;
            const interactive = target?.closest("button, a, summary");
            if (interactive && (!shell.current.contains(interactive) || key === " " || key === "spacebar")) return;
            if (key === "c" && subtitles && !event.repeat) {
                event.preventDefault();
                setCaptions((on) => !on);
            } else if (key === "f" && !event.repeat) {
                event.preventDefault();
                fullscreen();
            } else if (key === "t" && onTheater && !event.repeat && !document.fullscreenElement) {
                event.preventDefault();
                onTheater();
            } else if ((key === " " || key === "spacebar") && !event.repeat) {
                event.preventDefault();
                togglePlay();
            } else if (key === "arrowleft" || key === "arrowright") {
                if (seekBy(key === "arrowright" ? 5 : -5)) event.preventDefault();
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [hidden, seekable, dvr, playing, allowPause, subtitles, onTheater]);
    const showSpeed = seekable, showQuality = levels.length > 1, showPip = allowPictureInPicture && canPictureInPicture;
    const hasSettings = showSpeed || showQuality || showPip;
    return <div ref={shell} className={`uebtv-player-shell ${hidden ? "is-hidden" : ""} ${controlsVisible ? "is-chrome-visible" : ""} ${compact ? "is-compact" : ""}`} onPointerMove={showControls} onPointerDown={onShellPointerDown}>
        <video ref={videoRef} className="uebtv-video" src={adaptiveSrc ? undefined : src} poster={poster} defaultMuted={startMuted} autoPlay={autoStart} playsInline preload="metadata" disableRemotePlayback disablePictureInPicture={!allowPictureInPicture} hidden={hidden}
            onCanPlay={(event) => attemptLiveAutoplay(event.currentTarget)} onLoadedMetadata={(event) => { attemptLiveAutoplay(event.currentTarget); updateProgress(); onLoadedMetadata?.(event); }} onTimeUpdate={(event) => { updateProgress(); onTimeUpdate?.(event); }} onDurationChange={updateProgress}
            onVolumeChange={(event) => { setVolume(event.currentTarget.volume); setMuted(event.currentTarget.muted); onMuteChange?.(event.currentTarget.muted || event.currentTarget.volume === 0); }}
            onPlay={(event) => { playbackChanging.current = false; setPlaying(true); setAutoplayBlocked(false); onPlay?.(event); }} onPlaying={(event) => { stopBuffering(); onPlaying?.(event); }} onPause={(event) => { playbackChanging.current = false; setPlaying(false); stopBuffering(); onPause?.(event); }} onWaiting={(event) => { waitForData(event); onWaiting?.(event); }} onStalled={waitForData} onSeeking={onSeeking} onSeeked={onSeeked} onEnded={(event) => { stopBuffering(); onEnded?.(event); }} onError={(event) => { stopBuffering(); onError?.(event); }}>
            {subtitles && <track key={subtitles} kind="subtitles" srcLang="es" label="Español" src={subtitles} />}
        </video>
        {!hidden && <>
            <PlayerWatermark />
            {live && <span className="uebtv-player-live-badges">
                <span className="uebtv-player-live"><i aria-hidden="true" />EN VIVO</span>
                {Number.isInteger(viewers) && <span className="uebtv-player-viewers" title={`${viewers} ${viewers === 1 ? "espectador" : "espectadores"} conectados`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8.5a7 7 0 0 1 14 0" /></svg>
                    {viewers < 1000 ? viewers : new Intl.NumberFormat("es-EC", { notation: "compact", maximumFractionDigits: 1 }).format(viewers)}
                </span>}
            </span>}
            {showTransportButtons && allowPause && <div className="uebtv-player-transport" role="group" aria-label="Controles de reproducción">
                <button type="button" onClick={playVideo} disabled={playing} aria-label="Play, reproducir señal"><span aria-hidden="true">▶</span> Play</button>
                <button type="button" onClick={stopVideo} disabled={!playing} aria-label="Stop, detener reproducción"><span aria-hidden="true">■</span> Stop</button>
            </div>}
            {isFullscreen && mediaTitle && <span className={`uebtv-player-title ${live ? "is-live" : ""}`} title={mediaTitle}>{mediaTitle}</span>}
            {inPictureInPicture && <button type="button" className="uebtv-player-pip-return" onClick={pictureInPicture}>
                <PlayerIcon name="pip" />
                Volver al reproductor
            </button>}
            {live && autoplayBlocked && <div className="react-player-notice" role="status"><p>Tu navegador bloqueó la reproducción automática. Toca reproducir para continuar.</p><button className="studio-button" onClick={togglePlay}>Reproducir</button></div>}
            {buffering > 0 && !autoplayBlocked && <div className="uebtv-player-buffering" role="status" aria-live="polite">
                <span className="uebtv-player-buffering__wheel" aria-hidden="true" />
                <span>{buffering === 2 ? "La señal tarda en llegar. Intentando continuar…" : "Cargando video…"}</span>
                {buffering === 2 && <small>Si persiste, revisa tu conexión.</small>}
            </div>}
            <div ref={controlsBar} className={`uebtv-player-controls ${live ? "is-live-controls" : ""}`} aria-label="Controles del reproductor">
                <div className={`uebtv-player-timeline ${seekable ? "is-vod-timeline" : !hasDvr ? "is-signal-only" : ""}`}>{seekable ? <><input aria-label="Posición del video" title="Flechas izquierda/derecha: saltar 5 segundos" className="uebtv-player-range uebtv-player-range--progress" type="range" min="0" max={duration || 0} step="0.1" value={Math.min(current, duration || 0)} onChange={setProgress} onKeyDown={onTimelineKeyDown} style={{ "--player-progress": `${duration ? (current / duration) * 100 : 0}%` }} /><span>{timeLabel(current)} / {timeLabel(duration)}</span></> : hasDvr ? <><input aria-label="Retroceder en la transmisión en vivo" title="Flechas izquierda/derecha: saltar 5 segundos" className="uebtv-player-range uebtv-player-range--progress uebtv-player-range--live" type="range" min={liveWindow.start} max={liveWindow.end} step="0.1" value={Math.min(Math.max(displayedLivePosition, liveWindow.start), liveWindow.end)} onChange={setProgress} onKeyDown={onTimelineKeyDown} /><span className={`uebtv-player-live-position ${behindLive ? "is-behind" : ""}`}>{behindLive ? `Hace ${Math.ceil(liveWindow.end - current)} s` : "EN DIRECTO"}</span></> : <><span className="uebtv-player-live-static" aria-hidden="true"><i /></span><span className="uebtv-player-now">{live ? "EN DIRECTO" : "EMISIÓN SINCRONIZADA"}</span></>}</div>
                <div className="uebtv-player-actions">
                    {!showTransportButtons && (allowPause || !playing) && <button type="button" className="uebtv-player-icon-button uebtv-player-icon-button--primary" onClick={togglePlay} aria-label={playing ? "Pausar" : "Reproducir"} title={playing ? "Pausar (Espacio)" : "Reproducir (Espacio)"}><PlayerIcon name={playing ? "pause" : "play"} /></button>}
                    <button type="button" className="uebtv-player-icon-button" onClick={toggleMute} aria-label={muted ? "Activar sonido" : "Silenciar"} title={muted ? "Activar sonido" : "Silenciar"}><PlayerIcon name={muted || volume === 0 ? "muted" : "volume"} /></button>
                    <input aria-label="Volumen" className="uebtv-player-range uebtv-player-range--volume" type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={setAudio} style={{ "--player-progress": `${(muted ? 0 : volume) * 100}%` }} />
                    <span className="uebtv-player-actions-spacer" />
                    {behindLive && <button type="button" className="uebtv-player-go-live" onClick={goLive} title="Ir al momento actual de la transmisión"><i aria-hidden="true" />Volver al directo</button>}
                    {subtitles && <button type="button" className={`uebtv-player-icon-button ${captions ? "is-active" : ""}`} onClick={() => { setCaptions((on) => !on); showControls(); }} aria-pressed={captions} aria-label={captions ? "Ocultar subtítulos" : "Mostrar subtítulos"} title={captions ? "Ocultar subtítulos (C)" : "Mostrar subtítulos (C)"}><PlayerIcon name="captions" /></button>}
                    {/* Velocidad, calidad e imagen en imagen van juntas en ⚙ (como YouTube). */}
                    {hasSettings && <button ref={settingsButton} type="button" className={`uebtv-player-icon-button ${menu ? "is-active" : ""}`} onClick={() => setMenu((open) => open ? null : "main")} aria-haspopup="menu" aria-expanded={Boolean(menu)} aria-label="Ajustes del video" title="Ajustes"><PlayerIcon name="settings" /></button>}
                    {onTheater && !compact && !isFullscreen && <button type="button" className={`uebtv-player-icon-button ${theater ? "is-active" : ""}`} onClick={onTheater} aria-pressed={theater} aria-label={theater ? "Salir del modo cine" : "Modo cine"} title={theater ? "Salir del modo cine (T)" : "Modo cine (T)"}><PlayerIcon name={theater ? "theaterExit" : "theater"} /></button>}
                    <button type="button" className="uebtv-player-icon-button" onClick={fullscreen} aria-label="Pantalla completa" title="Pantalla completa (F); salir con Esc"><PlayerIcon name="fullscreen" /></button>
                </div>
            </div>
            {menu && <div ref={menuRef} className="uebtv-player-menu" role="menu" aria-label={menu === "quality" ? "Calidad del video" : menu === "speed" ? "Velocidad de reproducción" : "Ajustes del video"}>
                <div className="uebtv-player-menu__header">
                    {menu === "main" ? <strong>Ajustes</strong> : <button type="button" role="menuitem" className="is-back" onClick={() => setMenu("main")}><i aria-hidden="true">‹</i> {menu === "quality" ? "Calidad" : "Velocidad"}</button>}
                    <button type="button" className="uebtv-player-menu__close" onClick={() => { setMenu(null); settingsButton.current?.focus({ preventScroll: true }); }} aria-label="Cerrar ajustes">✕</button>
                </div>
                {menu === "main" && <>
                    {showQuality && <button type="button" role="menuitem" onClick={() => setMenu("quality")}><span>Calidad</span><b>{quality === -1 ? `Auto${playingHeight ? ` · ${playingHeight}p` : ""}` : `${levels.find((level) => level.index === quality)?.height}p`}<i aria-hidden="true">›</i></b></button>}
                    {showSpeed && <button type="button" role="menuitem" onClick={() => setMenu("speed")}><span>Velocidad</span><b>{rate === 1 ? "Normal" : `${rate}×`}<i aria-hidden="true">›</i></b></button>}
                    {showPip && <button type="button" role="menuitem" onClick={() => { setMenu(null); pictureInPicture(); }}><span>{inPictureInPicture ? "Volver al reproductor" : "Imagen en imagen"}</span></button>}
                </>}
                {menu === "quality" && <>
                    <div className="uebtv-player-menu__options">{[{ index: -1, label: `Auto${playingHeight ? ` · ${playingHeight}p` : ""}` }, ...levels.map((level) => ({ index: level.index, label: `${level.height}p${level.height >= 720 ? " HD" : ""}` }))].map((option) =>
                        <button key={option.index} type="button" role="menuitemradio" aria-checked={quality === option.index} onClick={() => { applyQuality(option.index); setMenu(null); }}><span>{option.label}</span></button>)}</div>
                </>}
                {menu === "speed" && <>
                    <div className="uebtv-player-menu__options">{[1, 0.75, 1.25, 1.5, 2].map((option) =>
                        <button key={option} type="button" role="menuitemradio" aria-checked={rate === option} onClick={() => { applyRate(option); setMenu(null); }}><span>{option === 1 ? "Normal" : `${option}×`}</span></button>)}</div>
                </>}
            </div>}
            {seekHint && <div className={`uebtv-player-seek-hint ${seekHint < 0 ? "is-back" : "is-forward"}`} aria-hidden="true">{seekHint < 0 ? "« 10 s" : "10 s »"}</div>}
            {children}
        </>}
    </div>;
}

export function ScheduledPlayer({ scheduled, poster, onState, onVideoProgress, subtitles, theater, onTheater }) {
    const video = useRef(), snapshot = useRef(), received = useRef(0), previous = useRef();
    const lastSeekAt = useRef(0), requestedTarget = useRef(null), externalSeek = useRef(false);
    const [state, setState] = useState("loading"), [notice, setNotice] = useState("Consultando el horario de emisión…"), [play, setPlay] = useState(false);
    const playable = ["playing", "ended"].includes(state);
    const align = (force = false) => {
        const s = snapshot.current, v = video.current;
        if (s?.state !== "playing" || !v || v.readyState < 1 || v.seeking) return;
        const now = performance.now();
        const target = clockedMediaTarget(v, s.position + (now - received.current) / 1000, s.duration);
        const drift = Math.abs(v.currentTime - target);
        if ((force && drift > 1.5) || (!force && drift > 10 && v.readyState >= 3 && now - lastSeekAt.current > 15000 && isTimeBuffered(v, target))) {
            lastSeekAt.current = now;
            requestedTarget.current = target;
            v.currentTime = target;
        }
        if (v.playbackRate !== 1) v.playbackRate = 1;
    };
    const start = async () => { align(true); try { await video.current.play(); setNotice(""); setPlay(false); } catch { setNotice("Pulsa reproducir para unirte a la emisión."); setPlay(true); } };
    useEffect(() => {
        let stopped = false, timer, controller, working = false;
        async function sync() {
            if (stopped || working || document.hidden) return;
            working = true; controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 8000);
            try {
                const began = performance.now(), response = await fetch(scheduled.stateUrl, { cache: "no-store", signal: controller.signal, headers: { Accept: "application/json" } });
                if (!response.ok) throw Error(); const data = await response.json(); if (stopped) return;
                received.current = performance.now(); snapshot.current = { ...data, position: data.position + (received.current - began) / 2000 }; setState(data.state); onState?.(data.state);
                setNotice((value) => value === "No se pudo actualizar el horario. Reconectando…" ? "" : value);
                if (["upcoming", "cancelled", "unauthorized", "paused", "processing", "failed"].includes(data.state)) { video.current?.pause(); setNotice(data.state === "processing" ? "Estamos optimizando el video. Estará disponible cuando termine la preparación." : data.state === "failed" ? "No se pudo preparar el video. El administrador puede reintentar la conversión." : data.state === "paused" ? "Programación en pausa por una transmisión en directo. Continuaremos desde este punto." : data.state === "cancelled" ? "Esta emisión fue cancelada." : data.state === "unauthorized" ? "Este video aún no está disponible: falta registrar su autorización de difusión." : `Pregrabado · Comienza el ${new Date(data.starts_at).toLocaleString("es-EC")}`); setPlay(false); }
                else if (data.state === "ended") { setNotice(""); setPlay(false); if (previous.current === "playing" && video.current) { video.current.pause(); video.current.currentTime = 0; } }
                else { align(); if (previous.current !== "playing") { setNotice("Pulsa reproducir para unirte a la emisión."); setPlay(true); } }
                previous.current = data.state;
            } catch { if (!stopped) setNotice("No se pudo actualizar el horario. Reconectando…"); }
            finally { clearTimeout(timeout); working = false; if (!stopped) timer = setTimeout(sync, 5000); }
        }
        const visible = () => { clearTimeout(timer); sync(); }; sync(); document.addEventListener("visibilitychange", visible);
        return () => { stopped = true; clearTimeout(timer); controller?.abort(); document.removeEventListener("visibilitychange", visible); };
    }, [scheduled.stateUrl, onState]);
    return <><BrandedVideo videoRef={video} theater={theater} onTheater={onTheater} subtitles={subtitles} hidden={!playable} src={playable ? scheduled.mediaUrl : undefined} adaptiveSrc={playable ? scheduled.adaptiveUrl || undefined : undefined} poster={poster || undefined} mediaTitle={scheduled.title} live={state === "playing"} autoStart={false} seekable={state === "ended"} onLoadedMetadata={() => { if (snapshot.current?.state === "playing") start(); }} onSeeking={() => {
        const v = video.current, s = snapshot.current;
        if (s?.state !== "playing" || requestedTarget.current === null || !v) return;
        const target = clockedMediaTarget(v, s.position + (performance.now() - received.current) / 1000, s.duration);
        if (Math.abs(v.currentTime - requestedTarget.current) > 1.5 && Math.abs(v.currentTime - target) > 8) externalSeek.current = true;
    }} onSeeked={() => { if (externalSeek.current) { externalSeek.current = false; align(true); } }} onPlay={() => { setNotice(""); setPlay(false); }} onPause={() => { if (snapshot.current?.state === "playing") { setNotice("Reanudar te llevará al momento actual de la emisión."); setPlay(true); } }} onTimeUpdate={onVideoProgress} onError={() => setNotice("No se pudo cargar el video. Comprueba tu conexión y vuelve a abrir la sala.")} /><span className="react-player-label">{state === "ended" ? "Pregrabado · Disponible bajo demanda" : "Emisión programada · Pregrabado"}</span>{notice && <div className="react-player-notice" role="status"><span aria-hidden="true">▷</span><p>{notice}</p>{play && <button className="studio-button" onClick={start}>Reproducir</button>}</div>}</>;
}

export default function Player({ event: e, onScheduledState, recordingRef, onVideoProgress, startMuted, onMuteChange, showTransportButtons = false, theater = false, onTheater, viewers = null }) {
    const video = useRef(); const manualPause = useRef(false), retryAttempts = useRef(0); const [error, setError] = useState(""); const [retry, setRetry] = useState(0); const live = e.status === "en_vivo" && !e.scheduled;
    useEffect(() => {
        if (!live || !e.hlsUrl) return;
        let hls, stopped = false, reconnectTimer, lastProgress = performance.now(), lastPosition = 0, mediaRecovered = false, rebufferAttempted = false;
        const target = video.current;
        setError("");
        const reconnect = () => {
            if (stopped || reconnectTimer || manualPause.current) return;
            const delay = Math.min(1000 * 2 ** Math.min(retryAttempts.current++, 3), 8000);
            setError("La señal se interrumpió. Reconectando automáticamente…");
            reconnectTimer = window.setTimeout(() => setRetry((value) => value + 1), delay);
        };
        const progress = () => {
            if (Math.abs(target.currentTime - lastPosition) > 0.05) { lastPosition = target.currentTime; lastProgress = performance.now(); rebufferAttempted = false; retryAttempts.current = 0; setError(""); }
        };
        const playing = () => { lastProgress = performance.now(); mediaRecovered = false; setError(""); };
        const online = () => { if (!manualPause.current && target.readyState < 3) reconnect(); };
        const visible = () => {
            if (document.hidden || manualPause.current || performance.now() - lastProgress < 15000) return;
            lastProgress = performance.now();
            rebufferAttempted = false;
            hls?.startLoad();
        };
        const nativeError = () => reconnect();
        target.addEventListener("timeupdate", progress);
        target.addEventListener("playing", playing);
        target.addEventListener("error", nativeError);
        window.addEventListener("online", online);
        document.addEventListener("visibilitychange", visible);
        const watchdog = window.setInterval(() => {
            if (document.hidden || target.paused || manualPause.current) return;
            const idle = performance.now() - lastProgress;
            // A live HLS fragment can arrive late on a busy/mobile network.
            // First resume loading; rebuilding the whole player is a last resort.
            if (idle > 20000 && !rebufferAttempted && hls) {
                rebufferAttempted = true;
                hls.startLoad();
            }
            if (idle > 35000) reconnect();
        }, 2000);
        async function attach() {
            try {
                if (target.canPlayType("application/vnd.apple.mpegurl")) {
                    const url = new URL(e.hlsUrl, window.location.href);
                    url.searchParams.set("reconnect", String(retry));
                    target.src = url.toString();
                    if (!manualPause.current) target.play().catch(() => {});
                    return;
                }
                const { default: Hls } = await import("hls.js");
                if (stopped) return;
                if (!Hls.isSupported()) { setError("Este navegador no admite la emisión."); return; }
                hls = new Hls({ lowLatencyMode: false, liveSyncDurationCount: 2, liveMaxLatencyDurationCount: 5, maxLiveSyncPlaybackRate: 1.15, maxBufferLength: 12, maxMaxBufferLength: 20, backBufferLength: 12 });
                hls.loadSource(e.hlsUrl);
                hls.attachMedia(target);
                hls.on(Hls.Events.MANIFEST_PARSED, () => { if (!manualPause.current) target.play().catch(() => {}); });
                hls.on(Hls.Events.ERROR, (_, data) => {
                    if (!data.fatal) return;
                    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
                        mediaRecovered = true;
                        hls.recoverMediaError();
                    } else reconnect();
                });
            } catch { if (!stopped) reconnect(); }
        }
        attach();
        return () => {
            stopped = true;
            window.clearTimeout(reconnectTimer);
            window.clearInterval(watchdog);
            window.removeEventListener("online", online);
            document.removeEventListener("visibilitychange", visible);
            target.removeEventListener("timeupdate", progress);
            target.removeEventListener("playing", playing);
            target.removeEventListener("error", nativeError);
            hls?.destroy();
            target.removeAttribute("src");
            target.load();
        };
    }, [e.hlsUrl, live, retry]);
    if (e.scheduled) return <ScheduledPlayer theater={theater} onTheater={onTheater} scheduled={e.scheduled} subtitles={e.subtitlesUrl || undefined} poster={e.image} onState={onScheduledState} onVideoProgress={onVideoProgress} />;
    if (live && e.hlsUrl) return <BrandedVideo viewers={viewers} theater={theater} onTheater={onTheater} videoRef={video} mediaTitle={e.title} live dvr showTransportButtons={showTransportButtons} startMuted={startMuted ?? true} onTimeUpdate={onVideoProgress} onMuteChange={onMuteChange} onUserPause={() => { manualPause.current = true; }} onUserResume={() => { manualPause.current = false; }} onPlay={() => { manualPause.current = false; }}>{error && <div className="react-player-notice" role="status"><p>{error}</p><button className="studio-button" onClick={() => { manualPause.current = false; retryAttempts.current = 0; setRetry((value) => value + 1); }}>Reconectar ahora</button></div>}</BrandedVideo>;
    if (e.videoUrl) return <BrandedVideo theater={theater} onTheater={onTheater} videoRef={recordingRef} subtitles={e.subtitlesUrl || undefined} src={e.videoUrl} adaptiveSrc={e.adaptiveUrl || undefined} poster={e.image || undefined} mediaTitle={e.title} seekable onTimeUpdate={onVideoProgress} onSeeked={onVideoProgress} />;
    return <div className="uebtv-player-empty"><span className="uebtv-player-empty__icon">▶</span><h2>{e.status === "finalizado" ? "Transmisión finalizada" : "Video próximamente"}</h2><p>{e.status === "finalizado" ? ["waiting", "processing", "recording"].includes(e.recordingStatus) ? "Estamos preparando la grabación. Estará disponible aquí automáticamente." : "La grabación todavía no está disponible." : "Esta sala se habilitará cuando comience la transmisión."}</p></div>;
}

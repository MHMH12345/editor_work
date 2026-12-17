import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clapperboard,
  Film,
  Image as ImageIcon,
  Layers,
  Move,
  Maximize2,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ComposeAudioClip,
  ComposeOverlayClip,
  ComposeRequestPayload,
  ComposeResolution,
  ComposeTextClip,
  ComposeVisualClip,
  EncodingSpeedPreset,
  MediaItem,
  OverlayMotion,
  SystemFontInfo,
} from '../../shared/ffmpegTypes';
import { computeComposeDimensions, computeComposeDurationSec } from '../utils/composeFfmpeg';
import { formatTimecode } from '../utils/ffmpegCommand';

interface PremiereStudioViewProps {
  mediaList: MediaItem[];
  mediaLoaded: boolean;
  onDeleteMedia: (id: string) => Promise<void> | void;
  onUploadFiles: (files: FileList) => Promise<void>;
  isUploading: boolean;
  onStartComposeJob: (payload: ComposeRequestPayload) => Promise<void>;
  isSubmitting: boolean;
}

type SelectedRef =
  | { track: 'v1'; id: string }
  | { track: 'v2'; id: string }
  | { track: 't1'; id: string }
  | { track: 'a1'; id: string }
  | null;

type DragStageTarget =
  | { track: 'v2'; id: string; startX: number; startY: number; origXPct: number; origYPct: number }
  | { track: 't1'; id: string; startX: number; startY: number; origXPct: number; origYPct: number };

type DragTimelineTarget = {
  track: 'v1' | 'v2' | 't1' | 'a1';
  id: string;
  mode: 'move' | 'resize' | 'trim-start' | 'playhead';
  startClientX: number;
  startClientY?: number;
  origStartSec: number;
  origDurationSec: number;
  origLane?: number;
  groupIds?: string[];
};

type TimelineMarquee = {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  additive: boolean;
};

function computePreviewMotionOffset(
  motion: OverlayMotion,
  elapsed: number,
  dur: number
): { dxPx: number; dyPx: number } {
  const safeDur = Math.max(0.1, dur);
  switch (motion) {
    case 'slide_lr':
      return { dxPx: -70 + 140 * Math.min(1, elapsed / safeDur), dyPx: 0 };
    case 'slide_rl':
      return { dxPx: 70 - 140 * Math.min(1, elapsed / safeDur), dyPx: 0 };
    case 'float':
      return { dxPx: 0, dyPx: 10 * Math.sin(elapsed * 3.5) };
    case 'bounce':
      return { dxPx: 18 * Math.sin(elapsed * 3), dyPx: -12 * Math.abs(Math.sin(elapsed * 4)) };
    default:
      return { dxPx: 0, dyPx: 0 };
  }
}

async function renderTextClipToPngDataUrl(
  clip: ComposeTextClip,
  canvasW: number,
  canvasH: number
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, canvasW, canvasH);
  const scaleRatio = canvasW / 1280;
  const scaledFontSize = Math.max(1, Math.round(clip.fontSize * scaleRatio));
  const weight = clip.bold ? '700' : '500';
  const fontFamilyQuoted = clip.fontFamily.includes(' ') ? `"${clip.fontFamily}"` : clip.fontFamily;
  ctx.font = `${weight} ${scaledFontSize}px ${fontFamilyQuoted}, "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif`;
  ctx.textAlign = clip.textAlign || 'center';
  ctx.textBaseline = 'middle';

  const lines = (clip.text || '').split('\n').filter((l) => l.length > 0);
  if (lines.length === 0) return canvas.toDataURL('image/png');

  const lineHeight = Math.round(scaledFontSize * 1.32);
  const cx = (clip.xPct / 100) * canvasW;
  const cy = (clip.yPct / 100) * canvasH;

  const maxWidth = Math.max(...lines.map((line) => ctx.measureText(line).width));
  const totalHeight = lines.length * lineHeight;

  if (clip.hasBg) {
    const padX = Math.round(scaledFontSize * 0.55);
    const padY = Math.round(scaledFontSize * 0.3);
    const boxX = (clip.textAlign === 'left' ? cx : clip.textAlign === 'right' ? cx - maxWidth : cx - maxWidth / 2) - padX;
    const boxY = cy - totalHeight / 2 - padY;
    const boxW = maxWidth + padX * 2;
    const boxH = totalHeight + padY * 2;
    const r = Math.round(scaledFontSize * 0.28);

    ctx.save();
    ctx.globalAlpha = 0.82;
    ctx.fillStyle = clip.bgColor || '#0B0E14';
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, r);
    ctx.fill();
    ctx.restore();
  }

  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = Math.max(4, Math.round(scaledFontSize * 0.14));
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = clip.color || '#FFFFFF';

  lines.forEach((line, idx) => {
    const y = cy - ((lines.length - 1) * lineHeight) / 2 + idx * lineHeight;
    ctx.fillText(line, cx, y);
  });

  return canvas.toDataURL('image/png');
}

const TIMELINE_STORAGE_KEY = 'framepro-studio-timeline-v1';

function readSavedTimeline<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined') return fallback;
    const saved = localStorage.getItem(TIMELINE_STORAGE_KEY);
    if (!saved) return fallback;
    const parsed = JSON.parse(saved) as Record<string, unknown>;
    return (parsed[key] as T) ?? fallback;
  } catch {
    return fallback;
  }
}

export const PremiereStudioView: React.FC<PremiereStudioViewProps> = ({
  mediaList,
  mediaLoaded,
  onDeleteMedia,
  onUploadFiles,
  isUploading,
  onStartComposeJob,
  isSubmitting,
}) => {
  const [binFilter, setBinFilter] = useState<'all' | 'video' | 'image' | 'audio'>(() => readSavedTimeline('binFilter', 'all'));
  const [fonts, setFonts] = useState<SystemFontInfo[]>([
    { family: 'IBM Plex Sans Arabic', source: 'builtin' },
    { family: 'Tahoma', source: 'builtin' },
    { family: 'Segoe UI', source: 'builtin' },
    { family: 'Arial', source: 'builtin' },
    { family: 'Cairo', source: 'builtin' },
  ]);
  const [localFontsLoaded, setLocalFontsLoaded] = useState(false);
  const [scriptText, setScriptText] = useState('');
  const [scriptDuration, setScriptDuration] = useState(8);
  const [scriptFont, setScriptFont] = useState('IBM Plex Sans Arabic');
  const [scriptFontSize, setScriptFontSize] = useState(48);
  const [scriptColor, setScriptColor] = useState('#FFFFFF');
  const [scriptBgColor, setScriptBgColor] = useState('#0B0E14');
  const [scriptBold, setScriptBold] = useState(true);
  const [scriptHasBg, setScriptHasBg] = useState(false);

  // Timeline starts clean. Media is placed only after an explicit user action.
  const [v1Clips, setV1Clips] = useState<ComposeVisualClip[]>(() => readSavedTimeline('v1Clips', []));
  const [v2Overlays, setV2Overlays] = useState<ComposeOverlayClip[]>(() => readSavedTimeline('v2Overlays', []));
  const [textClips, setTextClips] = useState<ComposeTextClip[]>(() => readSavedTimeline('textClips', []));
  const [a1Clips, setA1Clips] = useState<ComposeAudioClip[]>(() => readSavedTimeline('a1Clips', []));

  const [selected, setSelected] = useState<SelectedRef>(() => readSavedTimeline('selected', null));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [playheadSec, setPlayheadSec] = useState(() => readSavedTimeline('playheadSec', 0));
  const [isPlaying, setIsPlaying] = useState(false);
  const [pxPerSec, setPxPerSec] = useState(() => readSavedTimeline('pxPerSec', 48));
  const [snapEnabled, setSnapEnabled] = useState<boolean>(() => readSavedTimeline('snapEnabled', true));
  const [snapInterval, setSnapInterval] = useState<number>(() => readSavedTimeline('snapInterval', 0.5));
  const [trackHeight, setTrackHeight] = useState<number>(() => readSavedTimeline('trackHeight', 36));
  const fitTimelineToView = () => {
    const wrap = timelineScrollRef.current;
    if (!wrap || totalDurationSec <= 0) return;
    const availableWidth = Math.max(120, wrap.clientWidth - 48);
    const fitScale = Math.max(0.05, Math.min(4000, availableWidth / totalDurationSec));
    setPxPerSec(fitScale);
    requestAnimationFrame(() => {
      const current = timelineScrollRef.current;
      if (current) current.scrollLeft = 0;
    });
  };
  const savedTimelineScrollLeft = useRef<number>(readSavedTimeline('scrollLeft', 0));
  type TimelineSnapshot = {
    v1Clips: ComposeVisualClip[];
    v2Overlays: ComposeOverlayClip[];
    textClips: ComposeTextClip[];
    a1Clips: ComposeAudioClip[];
    selected: SelectedRef;
    selectedIds: string[];
  };
  const historyRef = useRef<TimelineSnapshot[]>([]);
  const historyIndexRef = useRef(-1);
  const applyingHistoryRef = useRef(false);
  const snapshotKeyRef = useRef('');
  const captureSnapshot = useCallback((snapshot: TimelineSnapshot) => {
    const key = JSON.stringify(snapshot);
    if (applyingHistoryRef.current || key === snapshotKeyRef.current) return;
    const next = historyRef.current.slice(0, historyIndexRef.current + 1);
    next.push(JSON.parse(key) as TimelineSnapshot);
    if (next.length > 100) next.shift();
    historyRef.current = next;
    historyIndexRef.current = next.length - 1;
    snapshotKeyRef.current = key;
  }, []);
  const applyHistory = useCallback((direction: -1 | 1) => {
    const nextIndex = historyIndexRef.current + direction;
    if (nextIndex < 0 || nextIndex >= historyRef.current.length) return;
    const snapshot = historyRef.current[nextIndex];
    applyingHistoryRef.current = true;
    historyIndexRef.current = nextIndex;
    snapshotKeyRef.current = JSON.stringify(snapshot);
    setV1Clips(snapshot.v1Clips);
    setV2Overlays(snapshot.v2Overlays);
    setTextClips(snapshot.textClips);
    setA1Clips(snapshot.a1Clips);
    setSelected(snapshot.selected);
    setSelectedIds(snapshot.selectedIds || []);
    window.setTimeout(() => { applyingHistoryRef.current = false; }, 0);
  }, []);
  const undoTimeline = useCallback(() => applyHistory(-1), [applyHistory]);
  const redoTimeline = useCallback(() => applyHistory(1), [applyHistory]);

  // Export settings
  const [targetFormat, setTargetFormat] = useState(() => readSavedTimeline('targetFormat', 'mp4'));
  const [resolution, setResolution] = useState<ComposeResolution>(() => readSavedTimeline('resolution', '720p'));
  const [canvasWidth, setCanvasWidth] = useState<number>(() => readSavedTimeline('canvasWidth', 1280));
  const [canvasHeight, setCanvasHeight] = useState<number>(() => readSavedTimeline('canvasHeight', 720));
  const [crf, setCrf] = useState(() => readSavedTimeline('crf', 20));
  const [preset, setPreset] = useState<EncodingSpeedPreset>(() => readSavedTimeline('preset', 'veryfast'));

  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewAreaRef = useRef<HTMLDivElement | null>(null);
  const [previewAreaSize, setPreviewAreaSize] = useState({ width: 0, height: 0 });
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const v1VideoRef = useRef<HTMLVideoElement | null>(null);
  const audioRefsMap = useRef<Map<string, HTMLAudioElement>>(new Map());
  // One zoom controller shared by the wheel and both zoom buttons.
  const zoomTimeline = (direction: 1 | -1) => {
    const wrap = timelineScrollRef.current;
    if (!wrap) return;
    const oldScale = pxPerSec;
    const nextScale = Math.max(0.05, Math.min(4000, Math.round(oldScale * (direction > 0 ? 1.18 : 1 / 1.18) * 1000) / 1000));
    if (nextScale === oldScale) return;

    // Keep the playhead's exact time centered while zooming.
    const centerX = wrap.clientWidth / 2;
    const desiredScrollLeft = playheadSec * nextScale - centerX;
    setPxPerSec(nextScale);

    requestAnimationFrame(() => requestAnimationFrame(() => {
      const currentWrap = timelineScrollRef.current;
      if (!currentWrap) return;
      const maxScrollLeft = Math.max(0, currentWrap.scrollWidth - currentWrap.clientWidth);
      currentWrap.scrollLeft = Math.max(0, Math.min(maxScrollLeft, desiredScrollLeft));
    }));
  };

  const [stageDrag, setStageDrag] = useState<DragStageTarget | null>(null);
  const [timelineDrag, setTimelineDrag] = useState<DragTimelineTarget | null>(null);
  const [marquee, setMarquee] = useState<TimelineMarquee | null>(null);
  const marqueeRef = useRef<TimelineMarquee | null>(null);
  const [isTimelineFileOver, setIsTimelineFileOver] = useState(false);
  const [pendingDroppedFiles, setPendingDroppedFiles] = useState<string[]>([]);


  useEffect(() => {
    // A drag is one user action, not hundreds of pointer-move undo steps.
    if (timelineDrag || stageDrag) return;
    captureSnapshot({ v1Clips, v2Overlays, textClips, a1Clips, selected, selectedIds });
  }, [v1Clips, v2Overlays, textClips, a1Clips, selected, selectedIds, captureSnapshot, timelineDrag, stageDrag]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (typing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && target?.closest('[data-timeline-area="true"]')) {
        event.preventDefault();
        setSelectedIds([...v1Clips, ...v2Overlays, ...textClips, ...a1Clips].map((clip) => clip.id)); return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redoTimeline() : undoTimeline(); }
      else if (event.key.toLowerCase() === 'y') { event.preventDefault(); redoTimeline(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoTimeline, redoTimeline, selectedIds, v1Clips, v2Overlays, textClips, a1Clips]);

  // Restore the horizontal timeline position after its scroll container is mounted.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (timelineScrollRef.current) {
        timelineScrollRef.current.scrollLeft = Math.max(0, savedTimelineScrollLeft.current);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Persist the editable timeline locally so refreshes do not discard the user's work.
  useEffect(() => {
    try {
      localStorage.setItem(TIMELINE_STORAGE_KEY, JSON.stringify({
        v1Clips, v2Overlays, textClips, a1Clips, pxPerSec, playheadSec, selected, binFilter,
        scrollLeft: savedTimelineScrollLeft.current,
        snapEnabled, snapInterval, trackHeight,
        targetFormat, resolution, canvasWidth, canvasHeight, crf, preset,
      }));
    } catch (error) {
      console.warn('Could not save FramePro timeline locally:', error);
    }
  }, [v1Clips, v2Overlays, textClips, a1Clips, pxPerSec, playheadSec, selected, binFilter, snapEnabled, snapInterval, trackHeight, targetFormat, resolution, canvasWidth, canvasHeight, crf, preset]);

  // Fetch Windows / System fonts from server
  useEffect(() => {
    fetch('/api/fonts')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { fonts?: SystemFontInfo[] } | null) => {
        if (data?.fonts && data.fonts.length > 0) {
          setFonts(data.fonts);
        }
      })
      .catch(() => {});
  }, []);

  const handleLoadBrowserLocalFonts = async () => {
    const win = window as unknown as {
      queryLocalFonts?: () => Promise<Array<{ family: string }>>;
    };
    if (typeof win.queryLocalFonts !== 'function') return;
    try {
      const localList = await win.queryLocalFonts();
      const map = new Map<string, SystemFontInfo>();
      for (const f of fonts) {
        map.set(f.family.toLowerCase(), f);
      }
      for (const lf of localList) {
        if (lf.family && !map.has(lf.family.toLowerCase())) {
          map.set(lf.family.toLowerCase(), { family: lf.family, source: 'windows' });
        }
      }
      setFonts(Array.from(map.values()).sort((a, b) => a.family.localeCompare(b.family)));
      setLocalFontsLoaded(true);
    } catch {
      // User dismissed or unsupported browser
    }
  };

  const mediaById = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const m of mediaList) map.set(m.id, m);
    return map;
  }, [mediaList]);

  // Remove timeline clips and stale selections when a source media item is deleted.
  useEffect(() => {
    if (!mediaLoaded) return;
    const validIds = new Set(mediaList.map((item) => item.id));
    const nextV1 = v1Clips.filter((clip) => validIds.has(clip.mediaId));
    const nextV2 = v2Overlays.filter((clip) => validIds.has(clip.mediaId));
    const nextA1 = a1Clips.filter((clip) => validIds.has(clip.mediaId));
    const removedClipIds = new Set([
      ...v1Clips.filter((clip) => !validIds.has(clip.mediaId)).map((clip) => clip.id),
      ...v2Overlays.filter((clip) => !validIds.has(clip.mediaId)).map((clip) => clip.id),
      ...a1Clips.filter((clip) => !validIds.has(clip.mediaId)).map((clip) => clip.id),
    ]);

    if (nextV1.length !== v1Clips.length) setV1Clips(nextV1);
    if (nextV2.length !== v2Overlays.length) setV2Overlays(nextV2);
    if (nextA1.length !== a1Clips.length) setA1Clips(nextA1);
    if (removedClipIds.size) {
      setSelected((current) => current && removedClipIds.has(current.id) ? null : current);
      setSelectedIds((current) => current.filter((id) => !removedClipIds.has(id)));
    }
  }, [mediaList, mediaLoaded, v1Clips, v2Overlays, a1Clips]);

  const totalDurationSec = useMemo(
    () =>
      Math.max(
        6,
        computeComposeDurationSec({
          v1Clips,
          v2Overlays,
          textClips,
          a1Clips,
        })
      ),
    [v1Clips, v2Overlays, textClips, a1Clips]
  );
  const timelineScaleRef = useRef(pxPerSec);
  const timelineDurationRef = useRef(totalDurationSec);
  const snapEnabledRef = useRef(snapEnabled);
  const snapIntervalRef = useRef(snapInterval);
  timelineScaleRef.current = pxPerSec;
  timelineDurationRef.current = totalDurationSec;
  snapEnabledRef.current = snapEnabled;
  snapIntervalRef.current = snapInterval;

  // Playback clock
  useEffect(() => {
    if (!isPlaying) return;
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setPlayheadSec((prev) => {
        const next = prev + dt;
        if (next >= totalDurationSec) {
          setIsPlaying(false);
          return 0;
        }
        return Number(next.toFixed(3));
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, totalDurationSec]);

  // Active clips at current playhead
  const activeV1 = useMemo(() => {
    // Keep preview stacking consistent with the export compositor.
    const active = v1Clips
      .filter((c) => playheadSec >= c.startSec && playheadSec < c.startSec + c.durationSec)
      .sort((a, b) => a.startSec - b.startSec);
    return active[active.length - 1] || null;
  }, [v1Clips, playheadSec]);

  const activeV1Media = activeV1 ? mediaById.get(activeV1.mediaId) || null : null;

  const previewAspectRatio = Math.max(1, canvasWidth) / Math.max(1, canvasHeight);

  useEffect(() => {
    const area = previewAreaRef.current;
    if (!area) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPreviewAreaSize({ width, height });
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  const previewStageSize = useMemo(() => {
    const availableWidth = Math.max(0, previewAreaSize.width - 16);
    const availableHeight = Math.max(0, previewAreaSize.height - 16);
    if (!availableWidth || !availableHeight) return { width: '100%', height: '100%' };
    const width = Math.min(availableWidth, availableHeight * previewAspectRatio);
    const height = width / previewAspectRatio;
    return { width: `${Math.floor(width)}px`, height: `${Math.floor(height)}px` };
  }, [previewAreaSize, previewAspectRatio]);

  const activeOverlays = useMemo(
    () =>
      v2Overlays.filter(
        (ov) => playheadSec >= ov.startSec && playheadSec <= ov.startSec + ov.durationSec
      ),
    [v2Overlays, playheadSec]
  );

  const activeTexts = useMemo(
    () =>
      textClips.filter(
        (t) => playheadSec >= t.startSec && playheadSec <= t.startSec + t.durationSec
      ),
    [textClips, playheadSec]
  );

  // Sync preview V1 <video> element with timeline playhead
  useEffect(() => {
    const vid = v1VideoRef.current;
    if (!vid || !activeV1 || !activeV1Media || activeV1Media.kind !== 'video') return;
    const desiredTime = Math.max(0, playheadSec - activeV1.startSec + activeV1.sourceOffsetSec);
    vid.volume = Math.max(0, Math.min(1, activeV1.volume));
    if (Math.abs(vid.currentTime - desiredTime) > 0.25) {
      vid.currentTime = desiredTime;
    }
    if (isPlaying && vid.paused) {
      vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [activeV1, activeV1Media, playheadSec, isPlaying]);

  // Sync A1 audio without restarting metadata loading on every animation frame.
  useEffect(() => {
    const pendingMetadata: Array<{ element: HTMLAudioElement; handler: () => void }> = [];

    for (const aud of a1Clips) {
      const el = audioRefsMap.current.get(aud.id);
      if (!el) continue;
      const inRange = playheadSec >= aud.startSec && playheadSec < aud.startSec + aud.durationSec;
      el.volume = Math.max(0, Math.min(1, aud.volume));
      if (!isPlaying || !inRange) {
        if (!el.paused) el.pause();
        continue;
      }

      const syncAndPlay = () => {
        const desired = Math.max(0, playheadSec - aud.startSec + aud.sourceOffsetSec);
        if (Number.isFinite(desired) && Math.abs(el.currentTime - desired) > 0.3) {
          try { el.currentTime = desired; } catch {}
        }
        if (el.paused) void el.play().catch(() => {});
      };

      if (el.readyState >= HTMLMediaElement.HAVE_METADATA) {
        syncAndPlay();
      } else {
        const onReady = () => {
          if (isPlaying) syncAndPlay();
        };
        pendingMetadata.push({ element: el, handler: onReady });
        el.addEventListener('loadedmetadata', onReady, { once: true });
        // The audio element owns its src/preload lifecycle. Calling load() here
        // on every playhead tick repeatedly resets that load before metadata arrives.
      }
    }

    return () => {
      for (const { element, handler } of pendingMetadata) {
        element.removeEventListener('loadedmetadata', handler);
      }
    };
  }, [a1Clips, playheadSec, isPlaying]);

  // Drag a rectangle on empty timeline space to select clips across all tracks.
  useEffect(() => {
    if (!marqueeRef.current) return;

    const onMove = (event: PointerEvent) => {
      const current = marqueeRef.current;
      if (!current) return;
      const next = { ...current, currentX: event.clientX, currentY: event.clientY };
      marqueeRef.current = next;
      setMarquee(next);
    };

    const onUp = () => {
      const current = marqueeRef.current;
      const area = timelineScrollRef.current?.querySelector<HTMLElement>('[data-timeline-area="true"]');
      if (!current || !area) {
        marqueeRef.current = null;
        setMarquee(null);
        return;
      }

      const selectionRect = {
        left: Math.min(current.startX, current.currentX),
        right: Math.max(current.startX, current.currentX),
        top: Math.min(current.startY, current.currentY),
        bottom: Math.max(current.startY, current.currentY),
      };
      const hits = Array.from(area.querySelectorAll<HTMLElement>('[data-timeline-clip="true"]'))
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.right >= selectionRect.left && rect.left <= selectionRect.right
            && rect.bottom >= selectionRect.top && rect.top <= selectionRect.bottom;
        });

      const hitIds = hits.map((element) => element.dataset.clipId).filter((id): id is string => Boolean(id));
      const nextIds = current.additive
        ? Array.from(new Set([...selectedIds, ...hitIds]))
        : hitIds;
      setSelectedIds(nextIds);

      const lastHit = hits[hits.length - 1];
      const track = lastHit?.dataset.clipTrack as 'v1' | 'v2' | 't1' | 'a1' | undefined;
      const id = lastHit?.dataset.clipId;
      if (lastHit && id && track) {
        setSelected({ track, id });
      } else if (!current.additive) {
        setSelected(null);
      }

      marqueeRef.current = null;
      setMarquee(null);
    };

    const onCancel = () => {
      marqueeRef.current = null;
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    window.addEventListener('pointercancel', onCancel, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [Boolean(marquee), selectedIds]);

  // Ctrl+wheel zoom and Shift+wheel horizontal scrolling are handled once on the timeline element.

  // Stage pointer drag (move GIFs & Text directly on the monitor)
  useEffect(() => {
    if (!stageDrag) return;
    const onMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const dxPct = ((e.clientX - stageDrag.startX) / Math.max(1, rect.width)) * 100;
      const dyPct = ((e.clientY - stageDrag.startY) / Math.max(1, rect.height)) * 100;
      const nextX = Math.max(5, Math.min(95, Number((stageDrag.origXPct + dxPct).toFixed(1))));
      const nextY = Math.max(5, Math.min(95, Number((stageDrag.origYPct + dyPct).toFixed(1))));

      if (stageDrag.track === 'v2') {
        setV2Overlays((prev) =>
          prev.map((ov) => (ov.id === stageDrag.id ? { ...ov, xPct: nextX, yPct: nextY } : ov))
        );
      } else {
        setTextClips((prev) =>
          prev.map((t) => (t.id === stageDrag.id ? { ...t, xPct: nextX, yPct: nextY } : t))
        );
      }
    };
    const onUp = () => setStageDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [stageDrag]);

  const safeSnapInterval = Math.max(0.01, Number(snapInterval) || 0.5);
  const snapTime = (value: number) => snapEnabled ? Math.max(0, Math.round(value / safeSnapInterval) * safeSnapInterval) : Math.max(0, value);

  // Return the exact selection that the drag should move, including the item
  // being added by Ctrl/Shift-click in this same pointer event.
  const updateDragSelection = (id: string, additive: boolean): string[] => {
    const next = additive
      ? selectedIds.includes(id)
        ? selectedIds.filter((itemId) => itemId !== id)
        : [...selectedIds, id]
      : selectedIds.includes(id)
        ? selectedIds
        : [id];
    setSelectedIds(next);
    return next.includes(id) ? next : [id];
  };

  const moveSelectedClipsVertically = (direction: -1 | 1) => {
    if (!selected) return;
    if (selected.track === 'v1') setV1Clips((list) => reorderClip(list, selected.id, direction));
    else if (selected.track === 'v2') setV2Overlays((list) => reorderClip(list, selected.id, direction));
    else if (selected.track === 't1') setTextClips((list) => reorderClip(list, selected.id, direction));
    else setA1Clips((list) => reorderClip(list, selected.id, direction));
  };
  const reorderClip = <T extends { id: string }>(list: T[], id: string, direction: -1 | 1): T[] => {
    const from = list.findIndex((item) => item.id === id);
    const to = Math.max(0, Math.min(list.length - 1, from + direction));
    if (from < 0 || from === to) return list;
    const next = [...list]; [next[from], next[to]] = [next[to], next[from]]; return next;
  };

  // Timeline drag listeners are registered once per drag. Pointer coordinates
  // and accumulated time stay local, avoiding React state updates/rebinding the
  // window listeners for every mouse event.
  useEffect(() => {
    if (!timelineDrag) return;

    let lastClientX = timelineDrag.startClientX;
    let accumulatedDeltaSec = 0;
    const movingIds = new Set([timelineDrag.id, ...(timelineDrag.groupIds || [])]);
    const earliestGroupStart = [
      ...v1Clips,
      ...v2Overlays,
      ...textClips,
      ...a1Clips,
    ].reduce((earliest, clip) =>
      movingIds.has(clip.id) ? Math.min(earliest, clip.startSec) : earliest,
    Number.POSITIVE_INFINITY);

    const onMove = (event: PointerEvent) => {
      if (timelineDrag.mode === 'playhead') {
        const wrap = timelineScrollRef.current;
        if (!wrap) return;
        const rect = wrap.getBoundingClientRect();
        const xInTrack = event.clientX - rect.left + wrap.scrollLeft;
        const sec = Math.max(0, Math.min(timelineDurationRef.current, xInTrack / timelineScaleRef.current));
        setPlayheadSec(Number(sec.toFixed(3)));
        return;
      }

      const scale = Math.max(0.05, timelineScaleRef.current);
      const rawDeltaSec = (event.clientX - lastClientX) / scale;
      const previousAccumulated = accumulatedDeltaSec;
      const nextAccumulated = previousAccumulated + rawDeltaSec;
      const interval = Math.max(0.01, Number(snapIntervalRef.current) || 0.5);
      const snap = (value: number) => snapEnabledRef.current
        ? Math.max(0, Math.round(value / interval) * interval)
        : Math.max(0, value);
      const requestedDeltaFromStart = (elapsedSec: number) => timelineDrag.mode === 'move' && snapEnabledRef.current
        ? snap(timelineDrag.origStartSec + elapsedSec) - snap(timelineDrag.origStartSec)
        : elapsedSec;
      // Clamp cumulative movement, then apply only the difference from the last
      // applied position. This keeps every clip aligned after the group reaches 0.
      const minimumGroupDelta = Number.isFinite(earliestGroupStart) ? -earliestGroupStart : 0;
      const previousAppliedDelta = Math.max(minimumGroupDelta, requestedDeltaFromStart(previousAccumulated));
      const nextAppliedDelta = Math.max(minimumGroupDelta, requestedDeltaFromStart(nextAccumulated));
      const deltaSec = timelineDrag.mode === 'move'
        ? nextAppliedDelta - previousAppliedDelta
        : rawDeltaSec;

      const updateMovedGroup = <T extends { id: string; startSec: number }>(list: T[]): T[] => {
        let changed = false;
        const next = list.map((clip) => {
          if (!movingIds.has(clip.id)) return clip;
          changed = true;
          return { ...clip, startSec: Math.max(0, Number((clip.startSec + deltaSec).toFixed(3))) };
        });
        return changed ? next : list;
      };

      const updateResize = <T extends { id: string; durationSec: number }>(list: T[]): T[] => {
        const next = list.map((clip) => clip.id === timelineDrag.id
          ? { ...clip, durationSec: Math.max(0.4, Number((clip.durationSec + rawDeltaSec).toFixed(3))) }
          : clip);
        return next;
      };

      if (timelineDrag.mode === 'move') {
        setV1Clips(updateMovedGroup);
        setV2Overlays(updateMovedGroup);
        setTextClips(updateMovedGroup);
        setA1Clips(updateMovedGroup);
      } else if (timelineDrag.track === 'v1') setV1Clips(updateResize);
      else if (timelineDrag.track === 'v2') setV2Overlays(updateResize);
      else if (timelineDrag.track === 't1') setTextClips(updateResize);
      else if (timelineDrag.track === 'a1') setA1Clips(updateResize);

      lastClientX = event.clientX;
      accumulatedDeltaSec = nextAccumulated;
    };

    const onUp = () => setTimelineDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [timelineDrag]);
  useEffect(() => {
    if (!timelineDrag) return;
    const onMove = (e: PointerEvent) => {
      if (timelineDrag.mode === 'playhead') {
        const wrap = timelineScrollRef.current;
        if (!wrap) return;
        const rect = wrap.getBoundingClientRect();
        const xInTrack = e.clientX - rect.left + wrap.scrollLeft;
        const sec = Math.max(0, Math.min(totalDurationSec, xInTrack / pxPerSec));
        setPlayheadSec(Number(sec.toFixed(3)));
        return;
      }

      // Apply only the distance since the previous pointer event. The old code
      // repeatedly added the full distance from pointer-down to already-updated
      // clip positions, causing accelerating / runaway movement.
      const rawDeltaSec = (e.clientX - timelineDrag.startClientX) / pxPerSec;
      const previousAccumulated = timelineDrag.accumulatedDeltaSec ?? 0;
      const nextAccumulated = previousAccumulated + rawDeltaSec;
      const requestedDeltaSec = timelineDrag.mode === 'move' && snapEnabled
        ? snapTime(timelineDrag.origStartSec + nextAccumulated)
          - snapTime(timelineDrag.origStartSec + previousAccumulated)
        : rawDeltaSec;
      const movingIds = new Set([timelineDrag.id, ...(timelineDrag.groupIds || [])]);
      const earliestGroupStart = [
        ...v1Clips,
        ...v2Overlays,
        ...textClips,
        ...a1Clips,
      ].reduce((earliest, clip) =>
        movingIds.has(clip.id) ? Math.min(earliest, clip.startSec) : earliest,
      Number.POSITIVE_INFINITY);
      // Clamp the shared delta once, not each clip independently, so a group
      // keeps its relative spacing when its first clip reaches time zero.
      const deltaSec = timelineDrag.mode === 'move'
        ? Math.max(-earliestGroupStart, requestedDeltaSec)
        : rawDeltaSec;

      const updateMovedGroup = <T extends { id: string; startSec: number }>(list: T[]): T[] =>
        list.map((clip) =>
          clip.id === timelineDrag.id || (timelineDrag.groupIds || []).includes(clip.id)
            ? { ...clip, startSec: Math.max(0, Number((clip.startSec + deltaSec).toFixed(3))) }
            : clip
        );

      const updateResize = <T extends { id: string; durationSec: number }>(list: T[]): T[] =>
        list.map((clip) =>
          clip.id === timelineDrag.id
            ? { ...clip, durationSec: Math.max(0.4, Number((clip.durationSec + rawDeltaSec).toFixed(3))) }
            : clip
        );

      if (timelineDrag.mode === 'move') {
        // A selected group can span V1, V2, T1 and A1. Apply one common
        // snapped delta so relative timing stays intact across all tracks.
        setV1Clips(updateMovedGroup);
        setV2Overlays(updateMovedGroup);
        setTextClips(updateMovedGroup);
        setA1Clips(updateMovedGroup);
      } else if (timelineDrag.track === 'v1') setV1Clips(updateResize);
      else if (timelineDrag.track === 'v2') setV2Overlays(updateResize);
      else if (timelineDrag.track === 't1') setTextClips(updateResize);
      else if (timelineDrag.track === 'a1') setA1Clips(updateResize);

      setTimelineDrag((current) => current ? {
        ...current,
        startClientX: e.clientX,
        accumulatedDeltaSec: nextAccumulated,
      } : current);
    };

    const onUp = (e: PointerEvent) => {
      if (timelineDrag.mode === 'playhead') {
        // Ruler clicks/drags only move the playhead; playback is controlled by Space.
      }
      setTimelineDrag(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [timelineDrag, pxPerSec, totalDurationSec, isPlaying, snapEnabled, snapInterval]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (typing || event.repeat) return;
      if (event.code === 'Space') {
        event.preventDefault();
        setIsPlaying((playing) => !playing);
        return;
      }
      if (event.shiftKey && event.key === '4') { event.preventDefault(); fitTimelineToView(); return; }
      if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) { event.preventDefault(); moveSelectedClipsVertically(event.key === 'ArrowUp' ? -1 : 1); return; }
      if (event.code === 'KeyS' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        splitSelectedAtPlayhead();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        if (selectedIds.length && (!selected || selectedIds.includes(selected.id))) {
          deleteSelectedClips();
        } else {
          deleteSelectedClip();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  // Add helpers
  const addAssetToTimeline = useCallback(
    (item: MediaItem, forceOverlay = false) => {
      const uid = `${item.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      if (item.kind === 'audio') {
        const clipId = uid;
        setA1Clips((prev) => {
          
          const clip: ComposeAudioClip = {
            id: clipId,
            mediaId: item.id,
            startSec: Number(playheadSec.toFixed(2)),
            durationSec: Math.max(1, item.durationSec || 5),
            sourceOffsetSec: 0,
            volume: 1,
          };
          return [...prev, clip];
        });
        setSelected({ track: 'a1', id: clipId });
        return;
      }

      if (item.kind === 'gif' || forceOverlay) {
        const clip: ComposeOverlayClip = {
          id: uid,
          mediaId: item.id,
          startSec: Number(playheadSec.toFixed(2)),
          durationSec: Math.max(1, item.durationSec || 4),
          xPct: 50,
          yPct: 50,
          wPct: 22,
          motion: item.kind === 'gif' ? 'float' : 'static',
          opacity: 1,
          rotationDeg: 0,
          playbackRate: 1,
        };
        setV2Overlays((prev) => [...prev, clip]);
        setSelected({ track: 'v2', id: uid });
        return;
      }

      // Video or Static Image -> place at playhead; independent clips can overlap.
      const clip: ComposeVisualClip = {
        id: uid,
        mediaId: item.id,
        startSec: Number(playheadSec.toFixed(2)),
        durationSec: item.kind === 'image' ? 4 : Math.max(0.5, item.durationSec || 5),
        sourceOffsetSec: 0,
        volume: 1,
      };
      setV1Clips((prev) => [...prev, clip]);
      setSelected({ track: 'v1', id: uid });
    },
    [a1Clips, v1Clips, playheadSec]
  );

  // Files dropped from the desktop are uploaded first, then placed as soon as
  // their MediaItem appears in mediaList. This avoids adding a stale/unknown ID.
  const handleTimelineFilesDrop = useCallback(async (files: FileList | File[]) => {
    const accepted = Array.from(files).filter((file) => {
      const name = file.name.toLowerCase();
      return file.type.startsWith('audio/') || file.type.startsWith('video/') ||
        file.type.startsWith('image/') || /\.(gif|mkv|avi|mov|webm|mp3|wav|flac|m4a|aac|ogg|mp4|m4v|jpg|jpeg|png|webp)$/i.test(name);
    });
    if (!accepted.length) return;
    setPendingDroppedFiles((prev) => [...prev, ...accepted.map((f) => f.name)]);
    const transfer = new DataTransfer();
    accepted.forEach((file) => transfer.items.add(file));
    try {
      await onUploadFiles(transfer.files);
    } catch (error) {
      setPendingDroppedFiles((prev) => prev.filter((name) => !accepted.some((f) => f.name === name)));
      console.error('Timeline upload failed:', error);
      window.alert('تعذر رفع الملف. راجع رسالة الخطأ أو جرّب الملف مرة أخرى.');
    }
  }, [onUploadFiles]);

  useEffect(() => {
    if (!pendingDroppedFiles.length || !mediaList.length) return;
    const remaining = [...pendingDroppedFiles];
    const ready: MediaItem[] = [];
    for (const name of pendingDroppedFiles) {
      const found = mediaList.find((item) => item.originalName === name && !ready.some((r) => r.id === item.id));
      if (found) {
        ready.push(found);
        const index = remaining.indexOf(name);
        if (index >= 0) remaining.splice(index, 1);
      }
    }
    if (ready.length) {
      ready.forEach((item) => addAssetToTimeline(item));
      setPendingDroppedFiles(remaining);
    }
  }, [mediaList, pendingDroppedFiles, addAssetToTimeline]);

  const addNewTextClip = () => {
    const uid = `txt-${Date.now().toString(36)}`;
    const newTxt: ComposeTextClip = {
      id: uid,
      text: 'نص جديد قابل للتحريك',
      fontFamily: fonts[0]?.family || 'IBM Plex Sans Arabic',
      fontSize: 48,
      color: '#FFFFFF',
      bgColor: '#0B0E14',
      hasBg: true,
      bold: true,
      startSec: Number(playheadSec.toFixed(2)),
      durationSec: 4,
      xPct: 50,
      yPct: 50,
    };
    setTextClips((prev) => [...prev, newTxt]);
    setSelected({ track: 't1', id: uid });
  };

  const applyTextStyleToAll = () => {
    setTextClips((prev) => prev.map((t) => ({
      ...t, fontFamily: scriptFont, fontSize: scriptFontSize, color: scriptColor,
      bgColor: scriptBgColor, hasBg: scriptHasBg, bold: scriptBold,
    })));
  };

  const generateScriptTextClips = () => {
    const rawLines = scriptText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const parsed = rawLines.map((line) => {
      const match = line.match(/^\[(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\]\s*(.*)$/);
      if (match) {
        const seconds = Number(match[1]) * 60 + Number(match[2]) + Number((match[3] || '0').padEnd(3, '0')) / 1000;
        return { text: match[4].trim(), time: seconds };
      }
      const text = line.replace(/^\s*\d+\s*[-.)、:]\s*/, '').trim();
      return { text, time: null as number | null };
    }).filter((item) => item.text);
    if (!parsed.length) return;
    const defaultDuration = Math.max(0.5, Number(scriptDuration) || 8);
    const baseStart = Number(playheadSec.toFixed(2));
    const hasTimestamps = parsed.some((item) => item.time !== null);
    const created: ComposeTextClip[] = parsed.map((item, index) => {
      const start = hasTimestamps
        ? baseStart + (item.time ?? (index ? (parsed[index - 1].time ?? 0) + defaultDuration : 0))
        : baseStart + index * defaultDuration;
      const nextTime = hasTimestamps ? parsed[index + 1]?.time : null;
      const nextStart = nextTime !== null && nextTime !== undefined
        ? baseStart + nextTime
        : start + defaultDuration;
      return {
        id: `script-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
        text: item.text,
        fontFamily: scriptFont,
        fontSize: scriptFontSize,
        color: scriptColor,
        bgColor: scriptBgColor,
        hasBg: scriptHasBg,
        bold: scriptBold,
        startSec: Number(start.toFixed(2)),
        durationSec: Math.max(0.5, Number((nextStart - start).toFixed(2))),
        xPct: 50,
        yPct: 78,
      };
    });
    setTextClips((prev) => [...prev, ...created]);
    setSelected({ track: 't1', id: created[0].id });
    setScriptText('');
  };

  const splitSelectedAtPlayhead = () => {
    // If no clip is selected, cut the clip directly under the playhead (topmost first).
    const selectedContainsPlayhead = selected && (
      (selected.track === 'v1' && v1Clips.some((c) => c.id === selected.id && playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)) ||
      (selected.track === 'v2' && v2Overlays.some((c) => c.id === selected.id && playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)) ||
      (selected.track === 'a1' && a1Clips.some((c) => c.id === selected.id && playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)) ||
      (selected.track === 't1' && textClips.some((c) => c.id === selected.id && playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec))
    );
    const target = (selectedContainsPlayhead ? selected : null) ||
      (v2Overlays.find((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)
        ? { track: 'v2' as const, id: v2Overlays.find((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)!.id }
        : v1Clips.find((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)
          ? { track: 'v1' as const, id: v1Clips.find((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)!.id }
          : a1Clips.find((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)
            ? { track: 'a1' as const, id: a1Clips.find((c) => playheadSec > c.startSec && c.startSec + c.durationSec > playheadSec)!.id }
            : textClips.find((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec)
              ? { track: 't1' as const, id: textClips.find((c) => playheadSec > c.startSec && c.startSec + c.durationSec > playheadSec)!.id }
              : null);
    if (!target) return;
    const split = playheadSec;
    const splitList = <T extends { id: string; startSec: number; durationSec: number }>(
      list: T[],
      sourceAware = false
    ): T[] | null => {
      const clip = list.find((item) => item.id === target.id);
      if (!clip) return null;
      const end = clip.startSec + clip.durationSec;
      if (split <= clip.startSec + 0.001 || split >= end - 0.001) return null;
      const leftDuration = Number((split - clip.startSec).toFixed(3));
      const rightDuration = Number((end - split).toFixed(3));
      return list.flatMap((item) => item.id !== clip.id ? [item] : [
        { ...item, durationSec: leftDuration },
        {
          ...item,
          id: `${item.id}-split-${Date.now().toString(36)}`,
          startSec: split,
          durationSec: rightDuration,
          ...(sourceAware && 'sourceOffsetSec' in item
            ? { sourceOffsetSec: Number(((item as T & { sourceOffsetSec: number }).sourceOffsetSec + leftDuration).toFixed(3)) }
            : {}),
        } as T,
      ]);
    };

    let didSplit = false;
    if (target.track === 'v1') {
      const next = splitList(v1Clips, true);
      if (next) { setV1Clips(next); didSplit = true; }
    } else if (target.track === 'a1') {
      const next = splitList(a1Clips, true);
      if (next) { setA1Clips(next); didSplit = true; }
    } else if (target.track === 'v2') {
      const next = splitList(v2Overlays);
      if (next) { setV2Overlays(next); didSplit = true; }
    } else if (target.track === 't1') {
      const next = splitList(textClips);
      if (next) { setTextClips(next); didSplit = true; }
    }
    if (didSplit) {
      setSelected(null);
      setSelectedIds([]);
    }
  };

  const startTimelineClipDrag = (
    track: 'v1' | 'v2' | 't1' | 'a1',
    id: string,
    startSec: number,
    durationSec: number,
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    event.stopPropagation();

    if (event.altKey) {
      // Alt-drag duplicates the selected group, then moves only the copies.
      const allClips = [...v1Clips, ...v2Overlays, ...textClips, ...a1Clips];
      const existingIds = new Set(allClips.map((clip) => clip.id));
      const sourceIds = (selectedIds.includes(id) ? selectedIds : [id])
        .filter((clipId) => existingIds.has(clipId));
      if (!sourceIds.includes(id)) sourceIds.push(id);

      const idMap = new Map(sourceIds.map((clipId) => [
        clipId,
        `${clipId}-copy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      ]));
      const copyGroup = <T extends { id: string }>(list: T[]): T[] =>
        list.flatMap((clip) => {
          const newId = idMap.get(clip.id);
          return newId ? [clip, { ...clip, id: newId }] : [clip];
        });

      setV1Clips(copyGroup);
      setV2Overlays(copyGroup);
      setTextClips(copyGroup);
      setA1Clips(copyGroup);

      const copiedId = idMap.get(id) || id;
      const copiedGroupIds = Array.from(idMap.values());
      setSelected({ track, id: copiedId });
      setSelectedIds(copiedGroupIds);
      setTimelineDrag({
        track,
        id: copiedId,
        mode: 'move',
        startClientX: event.clientX,
        origStartSec: startSec,
        origDurationSec: durationSec,
        groupIds: copiedGroupIds,
      });
      return;
    }

    setSelected({ track, id });
    const groupIds = updateDragSelection(id, event.ctrlKey || event.metaKey || event.shiftKey);
    setTimelineDrag({
      track,
      id,
      mode: 'move',
      startClientX: event.clientX,
      origStartSec: startSec,
      origDurationSec: durationSec,
      groupIds,
    });
  };

  const deleteSelectedClips = () => {
    if (!selectedIds.length) return;
    const ids = new Set(selectedIds);
    setV1Clips((p) => p.filter((c) => !ids.has(c.id)));
    setV2Overlays((p) => p.filter((c) => !ids.has(c.id)));
    setTextClips((p) => p.filter((c) => !ids.has(c.id)));
    setA1Clips((p) => p.filter((c) => !ids.has(c.id)));
    setSelected(null);
    setSelectedIds([]);
  };

  const deleteSelectedClip = () => {
    if (!selected) return;
    if (selected.track === 'v1') setV1Clips((p) => p.filter((c) => c.id !== selected.id));
    if (selected.track === 'v2') setV2Overlays((p) => p.filter((c) => c.id !== selected.id));
    if (selected.track === 't1') setTextClips((p) => p.filter((c) => c.id !== selected.id));
    if (selected.track === 'a1') setA1Clips((p) => p.filter((c) => c.id !== selected.id));
    setSelectedIds((prev) => prev.filter((id) => id !== selected.id));
    setSelected(null);
  };

  const filteredBin = useMemo(() => {
    return mediaList.filter((m) => {
      if (binFilter === 'all') return true;
      if (binFilter === 'image') return m.kind === 'image' || m.kind === 'gif';
      return m.kind === binFilter;
    });
  }, [mediaList, binFilter]);

  const handleExportCompose = async () => {
    if (isSubmitting) return;
    const width = Math.max(2, Math.round(canvasWidth / 2) * 2);
    const height = Math.max(2, Math.round(canvasHeight / 2) * 2);
    const renderedTexts: ComposeTextClip[] = await Promise.all(
      textClips.map(async (t) => ({
        ...t,
        pngDataUrl: await renderTextClipToPngDataUrl(t, width, height),
      }))
    );

    await onStartComposeJob({
      v1Clips,
      v2Overlays,
      textClips: renderedTexts,
      a1Clips,
      targetFormat,
      resolution,
      canvasWidth: width,
      canvasHeight: height,
      crf,
      preset,
    });
  };

  const selectedV1 =
    selected?.track === 'v1' ? v1Clips.find((c) => c.id === selected.id) || null : null;
  const selectedV2 =
    selected?.track === 'v2' ? v2Overlays.find((c) => c.id === selected.id) || null : null;
  const selectedT1 =
    selected?.track === 't1' ? textClips.find((c) => c.id === selected.id) || null : null;
  const selectedA1 =
    selected?.track === 'a1' ? a1Clips.find((c) => c.id === selected.id) || null : null;

  const trackWidthPx = Math.max(600, Math.round(totalDurationSec * pxPerSec));
  const rulerStepSec = pxPerSec >= 2500 ? 0.001 : pxPerSec >= 900 ? 0.01 : pxPerSec >= 300 ? 0.05 : pxPerSec >= 180 ? 0.1 : pxPerSec >= 110 ? 0.5 : pxPerSec >= 55 ? 1 : pxPerSec >= 25 ? 2 : pxPerSec >= 8 ? 5 : pxPerSec >= 4 ? 10 : pxPerSec >= 2 ? 20 : pxPerSec >= 1 ? 60 : pxPerSec >= 0.5 ? 120 : pxPerSec >= 0.2 ? 300 : 600;
  const rulerTicks: number[] = [];
  for (let t = 0; t <= totalDurationSec + rulerStepSec / 2 && rulerTicks.length < 3000; t += rulerStepSec) {
    rulerTicks.push(Number(t.toFixed(2)));
  }

  return (
    <div dir="rtl" className="flex-1 min-h-0 flex flex-col bg-[#0B0E14] overflow-y-auto lg:overflow-hidden">
      {/* Hidden Audio Sync Players */}
      <div className="hidden" aria-hidden="true">
        {a1Clips.map((aud) => (
          <audio
            key={aud.id}
            ref={(el) => {
              if (el) audioRefsMap.current.set(aud.id, el);
              else audioRefsMap.current.delete(aud.id);
            }}
            src={`/api/media/${encodeURIComponent(aud.mediaId)}/stream`}
            preload="auto"
          />
        ))}
      </div>

      {/* Top 3-Column Premiere Workspace */}
      <div dir="ltr" className="lg:flex-1 lg:min-h-0 grid grid-cols-1 lg:grid-cols-[270px_1fr_310px] lg:overflow-hidden">
        {/* Column 1 (Right in RTL): Project Media & Assets Bin */}
        <aside dir="rtl" className="border-b lg:border-b-0 lg:border-e border-[#232B3A] bg-[#0E131C] flex flex-col min-h-0 lg:overflow-hidden">
          <div className="p-3 border-b border-[#232B3A] space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-amber-400" />
                <span>عناصر المشروع</span>
              </h2>
              <button
                type="button"
                onClick={addNewTextClip}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] font-semibold text-amber-300 cursor-pointer"
              >
                <Type className="w-3.5 h-3.5" />
                <span>إضافة نص</span>
              </button>
            </div>

            <label className="w-full py-2 px-3 rounded-lg border border-dashed border-[#2C364A] hover:border-amber-500/70 bg-[#090C11] text-center flex items-center justify-center gap-2 text-xs text-slate-300 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{isUploading ? 'جاري الرفع...' : 'رفع صور / صوت / فيديو / GIF'}</span>
              <input
                type="file"
                multiple
                accept="video/*,audio/*,image/*,.gif,.png,.jpg,.jpeg,.webp,.mkv,.avi,.mov,.webm,.flac,.mp3,.wav"
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </label>

            {/* Filter Chips */}
            <div className="grid grid-cols-4 gap-1 bg-[#090C11] p-0.5 rounded-md border border-[#1E2636] text-[11px]">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'video', label: 'فيديو' },
                  { id: 'image', label: 'صور/GIF' },
                  { id: 'audio', label: 'صوت' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBinFilter(tab.id)}
                  className={`py-1 rounded text-center cursor-pointer ${
                    binFilter === tab.id
                      ? 'bg-[#1A2232] text-amber-400 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2 max-h-60 lg:max-h-none">
            {filteredBin.map((item) => {
              const Icon =
                item.kind === 'audio'
                  ? Music
                  : item.kind === 'gif'
                    ? Sparkles
                    : item.kind === 'image'
                      ? ImageIcon
                      : Film;

              return (
                <div
                  key={item.id}
                  className="p-2 rounded-lg bg-[#121722] border border-[#232B3A] space-y-1.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded bg-[#182030] text-amber-400 flex items-center justify-center shrink-0">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1 text-start">
                      <div className="text-[11px] font-semibold text-slate-100 truncate">
                        <bdi dir="ltr">{item.originalName}</bdi>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono-tabular">
                        <bdi dir="ltr">
                          {item.kind === 'image'
                            ? `${item.width || 0}×${item.height || 0}`
                            : formatTimecode(item.durationSec).slice(3, 8)}
                        </bdi>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteMedia(item.id);
                      }}
                      title="حذف الوسيط نهائيًا من المشروع"
                      aria-label={`حذف ${item.originalName} نهائيًا`}
                      className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => addAssetToTimeline(item, false)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded bg-[#1B2434] hover:bg-amber-500 hover:text-[#0B0E14] text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>
                        {item.kind === 'audio'
                          ? 'إضافة للصوت A1'
                          : item.kind === 'gif'
                            ? 'إضافة كـ GIF (V2)'
                            : 'إضافة للمسار V1'}
                      </span>
                    </button>

                    {item.kind === 'image' && (
                      <button
                        type="button"
                        onClick={() => addAssetToTimeline(item, true)}
                        title="إضافة الصورة كملصق متحرك فوق الفيديو"
                        className="py-1 px-2 rounded bg-[#141C2B] hover:bg-sky-500/20 border border-[#2A354B] text-[10px] text-sky-300 cursor-pointer shrink-0"
                      >
                        كملصق V2
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Column 2 (Center): Interactive Program Monitor */}
        <section dir="rtl" className="flex flex-col bg-[#080B10] min-w-0 min-h-[520px] lg:min-h-0 border-b lg:border-b-0 border-[#232B3A]">
          <div className="px-4 py-2 border-b border-[#1A212E] bg-[#0D121A] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Clapperboard className="w-4 h-4 text-amber-400" />
              <span>شاشة العرض والتصميم المباشر</span>
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[11px] text-slate-300">
                <span>مقاس الشاشة</span>
                <select dir="rtl" value={resolution} onChange={(e) => { const value = e.target.value as ComposeResolution; setResolution(value); const d = computeComposeDimensions(value); setCanvasWidth(d.width); setCanvasHeight(d.height); }} className="bg-[#121722] border border-[#30394A] rounded-md px-2 py-1.5 text-slate-100">
                  <option value="720p">1280×720</option>
                  <option value="1080p">1920×1080</option>
                  <option value="vertical_1080">1080×1920</option>
                  <option value="square_1080">1080×1080</option>
                  <option value="2160p">3840×2160</option>
                </select>
                <label className="flex items-center gap-1">العرض
                  <input type="number" min="2" max="7680" step="2" value={canvasWidth} onChange={(e) => setCanvasWidth(Math.max(2, Math.min(7680, Number(e.target.value) || 2)))} className="w-20 bg-[#121722] border border-[#30394A] rounded-md px-2 py-1.5 text-slate-100" />
                </label>
                <label className="flex items-center gap-1">الارتفاع
                  <input type="number" min="2" max="7680" step="2" value={canvasHeight} onChange={(e) => setCanvasHeight(Math.max(2, Math.min(7680, Number(e.target.value) || 2)))} className="w-20 bg-[#121722] border border-[#30394A] rounded-md px-2 py-1.5 text-slate-100" />
                </label>
                <button type="button" onClick={() => { const d = computeComposeDimensions(resolution); setCanvasWidth(d.width); setCanvasHeight(d.height); }} className="px-2 py-1 rounded border border-[#30394A] hover:border-amber-500">مقاس جاهز</button>
              </div>
              <span className="text-[11px] text-slate-400 flex items-center gap-1"><Move className="w-3.5 h-3.5 text-amber-400" /><span>اسحب النص أو الـ GIF لتغيير موقعه</span></span>
            </div>
          </div>

          <div ref={previewAreaRef} className="flex-1 min-h-[420px] lg:min-h-0 flex items-center justify-center p-2 overflow-hidden">
            <div
              ref={stageRef}
              dir="ltr"
              style={{
                aspectRatio: previewAspectRatio,
                width: previewStageSize.width,
                height: previewStageSize.height,
                maxWidth: '100%',
                maxHeight: '100%',
              }}
              className="relative bg-black border border-[#273145] rounded-lg overflow-hidden shadow-xl select-none shrink-0 fullscreen:!w-screen fullscreen:!h-screen fullscreen:!max-w-none fullscreen:!max-h-none fullscreen:!aspect-auto fullscreen:!rounded-none"
            >
              {/* Layer V1: Video or Image */}
              {activeV1 && activeV1Media ? (
                activeV1Media.kind === 'video' ? (
                  <video
                    ref={v1VideoRef}
                    key={activeV1Media.id}
                    src={`/api/media/${encodeURIComponent(activeV1Media.id)}/stream`}
                    onLoadedData={(e) => {
                      const vid = e.currentTarget;
                      const desired = Math.max(0, playheadSec - activeV1.startSec + activeV1.sourceOffsetSec);
                      vid.currentTime = desired;
                      vid.volume = Math.max(0, Math.min(1, activeV1.volume));
                      if (isPlaying) vid.play().catch(() => {});
                    }}
                    className="w-full h-full object-contain pointer-events-none"
                    playsInline
                  />
                ) : (
                  <img
                    src={`/api/media/${encodeURIComponent(activeV1Media.id)}/stream`}
                    alt={activeV1Media.originalName}
                    className="w-full h-full object-contain pointer-events-none"
                  />
                )
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-500">
                  أضف صوراً أو فيديوهات إلى المسار V1
                </div>
              )}

              {/* Layer V2: Animated GIFs & Movable Overlays */}
              {activeOverlays.map((ov) => {
                const media = mediaById.get(ov.mediaId);
                if (!media) return null;
                const elapsed = Math.max(0, playheadSec - ov.startSec);
                const { dxPx, dyPx } = computePreviewMotionOffset(ov.motion, elapsed, ov.durationSec);
                const isSel = selectedIds.includes(ov.id) || (selected?.track === 'v2' && selected.id === ov.id);
                return (
                  <div
                    key={ov.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelected({ track: 'v2', id: ov.id });
                      setSelectedIds((prev) => (e.ctrlKey || e.metaKey || e.shiftKey)
                        ? (prev.includes(ov.id) ? prev.filter((itemId) => itemId !== ov.id) : [...prev, ov.id])
                        : [ov.id]);
                      setStageDrag({
                        track: 'v2',
                        id: ov.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origXPct: ov.xPct,
                        origYPct: ov.yPct,
                      });
                    }}
                    style={{
                      left: `${ov.xPct}%`,
                      top: `${ov.yPct}%`,
                      width: `${ov.wPct}%`,
                      transform: `translate(calc(-50% + ${dxPx}px), calc(-50% + ${dyPx}px)) rotate(${ov.rotationDeg ?? 0}deg)`,
                      opacity: ov.opacity ?? 1,
                    }}
                    className={`absolute cursor-move rounded transition-shadow ${
                      isSel ? 'ring-2 ring-sky-400 shadow-lg' : 'hover:ring-1 hover:ring-sky-300/60'
                    }`}
                  >
                    <img
                      src={`/api/media/${encodeURIComponent(media.id)}/stream`}
                      alt={media.originalName}
                      draggable={false}
                      className="w-full h-auto rounded pointer-events-none select-none"
                    />
                  </div>
                );
              })}

              {/* Layer T1: Movable Windows-Font Text Overlays */}
              {activeTexts.map((txt) => {
                const isSel = selectedIds.includes(txt.id) || (selected?.track === 't1' && selected.id === txt.id);
                const stageW = stageRef.current?.clientWidth || 640;
                const previewScale = stageW / 1280;
                return (
                  <div
                    key={txt.id}
                    dir="auto"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelected({ track: 't1', id: txt.id });
                        setSelectedIds((prev) => (e.ctrlKey || e.metaKey || e.shiftKey)
                          ? (prev.includes(txt.id) ? prev.filter((itemId) => itemId !== txt.id) : [...prev, txt.id])
                          : [txt.id]);
                      setStageDrag({
                        track: 't1',
                        id: txt.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origXPct: txt.xPct,
                        origYPct: txt.yPct,
                      });
                    }}
                    style={{
                      left: `${txt.xPct}%`,
                      top: `${txt.yPct}%`,
                      transform: 'translate(-50%, -50%)',
                      fontFamily: `"${txt.fontFamily}", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif`,
                      fontSize: `${Math.max(1, txt.fontSize * previewScale)}px`,
                      fontWeight: txt.bold ? 700 : 500,
                      color: txt.color,
                      backgroundColor: txt.hasBg ? `${txt.bgColor}CC` : 'transparent',
                      textShadow: '0 2px 6px rgba(0,0,0,0.7)',
                      textAlign: txt.textAlign || 'center',
                    }}
                    className={`absolute px-3 py-1 rounded-md cursor-move whitespace-pre text-center max-w-none leading-snug ${
                      isSel ? 'ring-2 ring-amber-400' : 'hover:ring-1 hover:ring-amber-300/60'
                    }`}
                  >
                    {txt.text || 'نص فارغ'}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Monitor Transport Controls */}
          <div dir="ltr" className="px-4 py-2 border-t border-[#1A212E] bg-[#0E131C] flex items-center gap-3">
            <div className="font-mono-tabular text-xs bg-[#121722] border border-[#232B3A] px-3 py-2 rounded-md whitespace-nowrap">
              <span className="text-amber-400 font-semibold">{formatTimecode(playheadSec)}</span>
              <span className="text-slate-500 mx-1.5">/</span>
              <span className="text-slate-300">{formatTimecode(totalDurationSec)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => {
                if (isPlaying) { v1VideoRef.current?.pause(); audioRefsMap.current.forEach((el) => el.pause()); setIsPlaying(false); return; }
                if (playheadSec >= totalDurationSec - 0.01) setPlayheadSec(0);
                setIsPlaying(true);
              }} aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل المونتاج'} className="w-9 h-9 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] flex items-center justify-center cursor-pointer">
                {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              </button>
              <button type="button" onClick={() => { setIsPlaying(false); setPlayheadSec(0); }} aria-label="العودة للبداية" className="w-9 h-9 rounded-lg text-slate-300 hover:text-white hover:bg-[#1B2434] flex items-center justify-center cursor-pointer">
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1" />
            <button type="button" onClick={() => {
              const stage = stageRef.current;
              if (!stage) return;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void stage.requestFullscreen?.();
            }} aria-label="تكبير شاشة المعاينة" title="تكبير شاشة المعاينة" className="w-9 h-9 rounded-lg border border-[#30394A] bg-[#141A26] hover:bg-[#202A3B] text-amber-300 flex items-center justify-center cursor-pointer">
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Column 3 (Left in RTL): Inspector & Export */}
        <aside dir="rtl" className="border-t lg:border-t-0 lg:border-s border-[#232B3A] bg-[#0E131C] flex flex-col min-h-0 lg:overflow-y-auto">
          <div className="p-3.5 space-y-4 flex-1">
            <div className="flex items-center justify-between border-b border-[#1E2636] pb-2.5">
              <h2 className="text-xs font-bold text-slate-100">
                {selectedT1
                  ? 'خصائص النص وخطوط ويندوز'
                  : selectedV2
                    ? 'خصائص الـ GIF والحركة'
                    : selectedV1
                      ? 'خصائص المقطع / الصورة'
                      : selectedA1
                        ? 'خصائص الصوت'
                        : 'خصائص العنصر'}
              </h2>
              {selected && (
                <button
                  type="button"
                  onClick={deleteSelectedClip}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-950/60 hover:bg-rose-900/70 text-[11px] text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>حذف</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {selectedIds.length > 0 && <div className="flex items-center gap-2 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1"><span className="text-[11px] text-sky-200">تحديد {selectedIds.length} عنصر</span><button type="button" onClick={deleteSelectedClips} className="rounded bg-rose-600 px-2 py-1 text-[11px] text-white">حذف المحدد</button><button type="button" onClick={() => setSelectedIds([])} className="rounded border border-slate-600 px-2 py-1 text-[11px] text-slate-200">إلغاء</button></div>}
              <button type="button" onClick={undoTimeline} title="تراجع (Ctrl+Z)" className="rounded-md border border-[#344054] px-3 py-1.5 text-xs text-slate-200">↶ تراجع</button>
              <button type="button" onClick={redoTimeline} title="إعادة (Ctrl+Y)" className="rounded-md border border-[#344054] px-3 py-1.5 text-xs text-slate-200">↷ إعادة</button>
              <button type="button" onClick={applyTextStyleToAll} disabled={!textClips.length} className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200 disabled:opacity-40">تطبيق إعدادات الخط على كل النصوص</button>
            </div>

            {/* Bulk narration script builder: show only when no non-text item is selected. */}
            {(!selected || selectedT1) && <div className="space-y-2 rounded-lg border border-amber-500/30 bg-[#101722] p-3">
              <div className="text-xs font-bold text-amber-300">إنشاء نصوص من سكربت كامل</div>
              <label className="flex items-center justify-center gap-2 rounded-md border border-dashed border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 cursor-pointer hover:bg-amber-500/15">
                <Upload className="w-3.5 h-3.5" />
                استيراد ملف TXT
                <input
                  type="file"
                  accept=".txt,text/plain"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const content = await file.text();
                    setScriptText(content.replace(/^\uFEFF/, ''));
                    e.target.value = '';
                  }}
                />
              </label>
              <textarea
                rows={5}
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
                placeholder={'[0:00] تخيّل أن تقف فوق مئتي ألف طن من الفولاذ وسط المحيط الهادئ.\\n[0:04] محركك العملاق سليم تماماً، وخزاناتك ممتلئة بالوقود حتى الحافة.'}
                className="w-full resize-y bg-[#090D14] border border-[#2A3548] rounded-md p-2 text-xs text-slate-100"
              />
              <label className="block text-[11px] text-slate-400">مدة ظهور كل جملة (ثوانٍ)</label>
              <input type="number" min={0.5} step={0.5} value={scriptDuration} onChange={(e) => setScriptDuration(Math.max(0.5, Number(e.target.value) || 8))} className="w-full bg-[#090D14] border border-[#2A3548] rounded-md px-2 py-1.5 text-slate-100" />
              <label className="block text-[11px] text-slate-400">نوع الخط</label>
              <select value={scriptFont} onChange={(e) => setScriptFont(e.target.value)} className="w-full bg-[#090D14] border border-[#2A3548] rounded-md px-2 py-1.5 text-slate-100">
                {fonts.map((f) => <option key={f.family} value={f.family}>{f.family}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] text-slate-400">حجم الخط
                  <input type="number" min={1} max={300} value={scriptFontSize} onChange={(e) => setScriptFontSize(Math.max(1, Math.min(300, Number(e.target.value) || 1)))} className="mt-1 w-full bg-[#090D14] border border-[#2A3548] rounded-md px-2 py-1.5 text-slate-100" />
                </label>
                <label className="text-[11px] text-slate-400">لون النص
                  <input type="color" value={scriptColor} onChange={(e) => setScriptColor(e.target.value)} className="mt-1 w-full h-9 bg-[#090D14] rounded-md" />
                </label>
                <label className="text-[11px] text-slate-400">لون الخلفية
                  <input type="color" value={scriptBgColor} onChange={(e) => setScriptBgColor(e.target.value)} disabled={!scriptHasBg} className="mt-1 w-full h-9 bg-[#090D14] rounded-md disabled:opacity-40" />
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={scriptBold} onChange={(e) => setScriptBold(e.target.checked)} className="accent-amber-500" /> خط عريض</label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setScriptHasBg(false)} className={`rounded-md border px-2 py-1.5 text-[11px] ${!scriptHasBg ? 'border-amber-500 bg-amber-500/20 text-amber-200' : 'border-[#344054] text-slate-300'}`}>بدون خلفية</button>
                <button type="button" onClick={() => setScriptHasBg(true)} className={`rounded-md border px-2 py-1.5 text-[11px] ${scriptHasBg ? 'border-amber-500 bg-amber-500/20 text-amber-200' : 'border-[#344054] text-slate-300'}`}>بخلفية</button>
                <button type="button" onClick={generateScriptTextClips} disabled={!scriptText.trim()} className="flex-1 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-bold text-[#111827] disabled:opacity-40">إنشاء وتوزيع الجمل على التايم لاين</button>
              </div>
              <p className="text-[10px] text-slate-500">يدعم TXT بالتوقيت [د:ث] لتحديد بداية ونهاية كل جملة تلقائياً، أو أسطر مرقّمة تُوزّع حسب المدة المحددة.</p>
            </div>}

            {/* Text Inspector */}
            {selectedT1 && (
              <div className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="text-slate-300">النص المكتوب</span>
                  <textarea
                    rows={2}
                    value={selectedT1.text}
                    onChange={(e) =>
                      setTextClips((p) =>
                        p.map((t) => (t.id === selectedT1.id ? { ...t, text: e.target.value } : t))
                      )
                    }
                    className="w-full bg-[#121722] border border-[#232B3A] rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </label>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-300">نوع الخط (خطوط ويندوز)</span>
                    {'queryLocalFonts' in window && !localFontsLoaded && (
                      <button
                        type="button"
                        onClick={handleLoadBrowserLocalFonts}
                        className="text-[11px] text-amber-400 hover:underline cursor-pointer"
                      >
                        جلب كل خطوط جهازي
                      </button>
                    )}
                  </div>
                  <select
                    dir="rtl"
                    aria-label="اختيار نوع الخط"
                    value={selectedT1.fontFamily}
                    onChange={(e) =>
                      setTextClips((p) =>
                        p.map((t) =>
                          t.id === selectedT1.id ? { ...t, fontFamily: e.target.value } : t
                        )
                      )
                    }
                    className="w-full bg-[#121722] border border-[#232B3A] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 text-start focus:outline-none focus:border-amber-500"
                  >
                    {fonts.map((f) => (
                      <option key={f.family} value={f.family}>
                        {f.family}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-300">حجم الخط</span>
                    <span className="font-mono-tabular text-amber-400">{selectedT1.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    dir="ltr"
                    min={1}
                    max={300}
                    value={selectedT1.fontSize}
                    onChange={(e) =>
                      setTextClips((p) =>
                        p.map((t) =>
                          t.id === selectedT1.id ? { ...t, fontSize: Number(e.target.value) } : t
                        )
                      )
                    }
                    className="studio-range w-full"
                  />
                </div>

                <div className="space-y-2 rounded-lg border border-[#232B3A] bg-[#121722] p-2.5">
                  <div className="font-semibold text-slate-200">موضع النص ومحاذاته</div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-slate-300">الموضع الأفقي X ({Math.round(selectedT1.xPct)}%)
                      <input type="range" min="0" max="100" value={selectedT1.xPct} onChange={(e) => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, xPct: Number(e.target.value) } : t))} className="studio-range w-full" />
                    </label>
                    <label className="text-slate-300">الموضع الرأسي Y ({Math.round(selectedT1.yPct)}%)
                      <input type="range" min="0" max="100" value={selectedT1.yPct} onChange={(e) => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, yPct: Number(e.target.value) } : t))} className="studio-range w-full" />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['right','center','left'] as const).map((align) => <button key={align} type="button" onClick={() => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, textAlign: align } : t))} className={`rounded border px-2 py-1.5 ${(selectedT1.textAlign || 'center') === align ? 'border-amber-500 bg-amber-500/20 text-amber-200' : 'border-[#344054] text-slate-300'}`}>{align === 'right' ? 'يمين' : align === 'left' ? 'يسار' : 'توسيط'}</button>)}
                    <button type="button" onClick={() => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, text: t.text.replace(/\\s*\\n+\\s*/g, ' ') } : t))} className="rounded border border-[#344054] px-2 py-1.5 text-slate-300">سطر واحد</button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-slate-300">حجم دقيق (1–300 px)
                    <input type="number" min="1" max="300" value={selectedT1.fontSize} onChange={(e) => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, fontSize: Math.max(1, Math.min(300, Number(e.target.value) || 1)) } : t))} className="w-full rounded-lg border border-[#232B3A] bg-[#121722] px-2 py-1.5 text-slate-100" />
                  </label>
                  <button type="button" onClick={() => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, text: t.text.replace(/\\n/g, ' ') } : t))} className="self-end rounded-lg border border-[#344054] px-2 py-2 text-slate-200">دمج الأسطر</button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between bg-[#121722] border border-[#232B3A] rounded-lg px-2.5 py-1.5">
                    <span className="text-slate-300">لون النص</span>
                    <input
                      type="color"
                      value={selectedT1.color}
                      onChange={(e) =>
                        setTextClips((p) =>
                          p.map((t) =>
                            t.id === selectedT1.id ? { ...t, color: e.target.value } : t
                          )
                        )
                      }
                      className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      setTextClips((p) =>
                        p.map((t) => (t.id === selectedT1.id ? { ...t, bold: !t.bold } : t))
                      )
                    }
                    className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${
                      selectedT1.bold
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                        : 'bg-[#121722] border-[#232B3A] text-slate-400'
                    }`}
                  >
                    خط عريض (B)
                  </button>
                </div>

                <div className="flex items-center justify-between bg-[#121722] border border-[#232B3A] rounded-lg px-2.5 py-1.5">
                  <button type="button" onClick={() => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, hasBg: !t.hasBg } : t))} className={`rounded-md border px-3 py-1.5 text-[11px] font-semibold ${selectedT1.hasBg ? 'border-amber-500 bg-amber-500/20 text-amber-200' : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'}`}>
                    {selectedT1.hasBg ? 'إلغاء خلفية النص' : 'إظهار خلفية النص'}
                  </button>
                  {selectedT1.hasBg && (
                    <input
                      type="color"
                      value={selectedT1.bgColor}
                      onChange={(e) =>
                        setTextClips((p) =>
                          p.map((t) =>
                            t.id === selectedT1.id ? { ...t, bgColor: e.target.value } : t
                          )
                        )
                      }
                      className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[11px] text-slate-400">تلاشي الدخول (ث)
                    <input type="number" min={0} max={10} step={0.1} value={selectedT1.fadeInSec ?? 0} onChange={(e) => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, fadeInSec: Math.max(0, Number(e.target.value) || 0) } : t))} className="w-full rounded-md border border-[#232B3A] bg-[#121722] px-2 py-1.5 text-slate-100" />
                  </label>
                  <label className="space-y-1 text-[11px] text-slate-400">تلاشي الخروج (ث)
                    <input type="number" min={0} max={10} step={0.1} value={selectedT1.fadeOutSec ?? 0} onChange={(e) => setTextClips((p) => p.map((t) => t.id === selectedT1.id ? { ...t, fadeOutSec: Math.max(0, Number(e.target.value) || 0) } : t))} className="w-full rounded-md border border-[#232B3A] bg-[#121722] px-2 py-1.5 text-slate-100" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">وقت البدء (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      step={0.1}
                      value={selectedT1.startSec}
                      onChange={(e) =>
                        setTextClips((p) =>
                          p.map((t) =>
                            t.id === selectedT1.id
                              ? { ...t, startSec: Math.max(0, Number(e.target.value) || 0) }
                              : t
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">المدة (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0.3}
                      step={0.1}
                      value={selectedT1.durationSec}
                      onChange={(e) =>
                        setTextClips((p) =>
                          p.map((t) =>
                            t.id === selectedT1.id
                              ? { ...t, durationSec: Math.max(0.3, Number(e.target.value) || 1) }
                              : t
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Overlay GIF Inspector */}
            {selectedV2 && (
              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-300">الحجم على الشاشة</span>
                    <span className="font-mono-tabular text-sky-400">{selectedV2.wPct}%</span>
                  </div>
                  <input
                    type="range"
                    dir="ltr"
                    min={8}
                    max={100}
                    value={selectedV2.wPct}
                    onChange={(e) =>
                      setV2Overlays((p) =>
                        p.map((ov) =>
                          ov.id === selectedV2.id ? { ...ov, wPct: Number(e.target.value) } : ov
                        )
                      )
                    }
                    className="studio-range w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between"><span className="text-slate-300">الشفافية</span><span className="font-mono-tabular text-sky-400">{Math.round((selectedV2.opacity ?? 1) * 100)}%</span></div>
                  <input type="range" dir="ltr" min={0} max={100} value={Math.round((selectedV2.opacity ?? 1) * 100)}
                    onChange={(e) => setV2Overlays((p) => p.map((ov) => ov.id === selectedV2.id ? { ...ov, opacity: Number(e.target.value) / 100 } : ov))}
                    className="studio-range w-full" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">الدوران (درجة)</span>
                    <input type="number" dir="ltr" min={-360} max={360} step={1} value={selectedV2.rotationDeg ?? 0}
                      onChange={(e) => setV2Overlays((p) => p.map((ov) => ov.id === selectedV2.id ? { ...ov, rotationDeg: Math.max(-360, Math.min(360, Number(e.target.value) || 0)) } : ov))}
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">سرعة GIF</span>
                    <select dir="rtl" value={selectedV2.playbackRate ?? 1}
                      onChange={(e) => setV2Overlays((p) => p.map((ov) => ov.id === selectedV2.id ? { ...ov, playbackRate: Number(e.target.value) } : ov))}
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 text-slate-100">
                      <option value={0.25}>ربع السرعة</option><option value={0.5}>نصف السرعة</option><option value={1}>طبيعي</option><option value={1.5}>1.5×</option><option value={2}>ضعف السرعة</option><option value={3}>3×</option><option value={4}>4×</option>
                    </select>
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-slate-300">حركة العنصر</span>
                  <select
                    dir="rtl"
                    value={selectedV2.motion}
                    onChange={(e) =>
                      setV2Overlays((p) =>
                        p.map((ov) =>
                          ov.id === selectedV2.id
                            ? { ...ov, motion: e.target.value as OverlayMotion }
                            : ov
                        )
                      )
                    }
                    className="w-full bg-[#121722] border border-[#232B3A] rounded-lg px-2.5 py-1.5 text-slate-100 text-start"
                  >
                    <option value="static">ثابت في موضعه</option>
                    <option value="float">طفو ناعم للأعلى والأسفل</option>
                    <option value="bounce">حركة ارتداد حيوية</option>
                    <option value="slide_lr">تحرك من اليسار لليمين</option>
                    <option value="slide_rl">تحرك من اليمين لليسار</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">وقت البدء (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      step={0.1}
                      value={selectedV2.startSec}
                      onChange={(e) =>
                        setV2Overlays((p) =>
                          p.map((ov) =>
                            ov.id === selectedV2.id
                              ? { ...ov, startSec: Math.max(0, Number(e.target.value) || 0) }
                              : ov
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">المدة (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0.3}
                      step={0.1}
                      value={selectedV2.durationSec}
                      onChange={(e) =>
                        setV2Overlays((p) =>
                          p.map((ov) =>
                            ov.id === selectedV2.id
                              ? { ...ov, durationSec: Math.max(0.3, Number(e.target.value) || 1) }
                              : ov
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* V1 Visual Clip Inspector */}
            {selectedV1 && (
              <div className="space-y-3 text-xs">
                <div className="p-2 rounded bg-[#121722] border border-[#232B3A] text-slate-200 truncate">
                  <bdi dir="ltr">{mediaById.get(selectedV1.mediaId)?.originalName}</bdi>
                </div>
                {(() => {
                  const media = mediaById.get(selectedV1.mediaId);
                  if (!media) return null;
                  return <div className="rounded bg-[#0B1019] border border-[#232B3A] p-2 text-[11px] text-slate-400 space-y-1">
                    <div>المدة الأصلية: {media.durationSec.toFixed(2)} ث</div>
                    {media.width && media.height ? <div>الأبعاد: {media.width} × {media.height}</div> : null}
                    {media.fps ? <div>معدل الإطارات: {media.fps.toFixed(2)} FPS</div> : null}
                    {media.videoCodec ? <div>ترميز الفيديو: {media.videoCodec}</div> : null}
                    {media.audioCodec ? <div>ترميز الصوت: {media.audioCodec}</div> : null}
                    {media.bitrate ? <div>معدل البيانات: {(media.bitrate / 1000000).toFixed(2)} Mbps</div> : null}
                  </div>;
                })()}
                {(() => {
                  const media = mediaById.get(selectedV1.mediaId);
                  if (!media?.hasAudio || media.kind !== 'video') return null;
                  return <div className="space-y-1">
                    <div className="flex justify-between"><span className="text-slate-300">مستوى صوت الفيديو</span><span className="font-mono-tabular text-violet-300">{Math.round(selectedV1.volume * 100)}%</span></div>
                    <input type="range" dir="ltr" min={0} max={2} step={0.05} value={selectedV1.volume}
                      onChange={(e) => setV1Clips((p) => p.map((c) => c.id === selectedV1.id ? { ...c, volume: Number(e.target.value) } : c))}
                      className="studio-range w-full" />
                  </div>;
                })()}
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">وقت البدء (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      step={0.1}
                      value={selectedV1.startSec}
                      onChange={(e) =>
                        setV1Clips((p) =>
                          p.map((c) =>
                            c.id === selectedV1.id
                              ? { ...c, startSec: Math.max(0, Number(e.target.value) || 0) }
                              : c
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">مدة العرض (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0.3}
                      step={0.1}
                      value={selectedV1.durationSec}
                      onChange={(e) =>
                        setV1Clips((p) =>
                          p.map((c) =>
                            c.id === selectedV1.id
                              ? { ...c, durationSec: Math.max(0.3, Number(e.target.value) || 1) }
                              : c
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* A1 Audio Clip Inspector */}
            {selectedA1 && (
              <div className="space-y-3 text-xs">
                <div className="p-2 rounded bg-[#121722] border border-[#232B3A] text-slate-200 truncate">
                  <bdi dir="ltr">{mediaById.get(selectedA1.mediaId)?.originalName}</bdi>
                </div>
                {(() => {
                  const media = mediaById.get(selectedA1.mediaId);
                  const audioStream = media?.streams?.find((stream) => stream.codecType === 'audio');
                  if (!media) return null;
                  return <div className="rounded bg-[#0B1019] border border-[#232B3A] p-2 text-[11px] text-slate-400 space-y-1">
                    <div>المدة الأصلية: {media.durationSec.toFixed(2)} ث</div>
                    {(audioStream?.codecName || media.audioCodec) ? <div>الترميز: {audioStream?.codecName || media.audioCodec}</div> : null}
                    {audioStream?.sampleRate ? <div>معدل العينة: {audioStream.sampleRate} Hz</div> : null}
                    {audioStream?.channels ? <div>القنوات: {audioStream.channels} {audioStream.channelLayout ? '(' + audioStream.channelLayout + ')' : ''}</div> : null}
                    {(audioStream?.bitrate || media.bitrate) ? <div>معدل البيانات: {((audioStream?.bitrate || media.bitrate) / 1000).toFixed(0)} Kbps</div> : null}
                  </div>;
                })()}
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-300">مستوى الصوت</span>
                    <span className="font-mono-tabular text-violet-300">
                      {Math.round(selectedA1.volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    dir="ltr"
                    min={0}
                    max={2}
                    step={0.05}
                    value={selectedA1.volume}
                    onChange={(e) =>
                      setA1Clips((p) =>
                        p.map((a) =>
                          a.id === selectedA1.id ? { ...a, volume: Number(e.target.value) } : a
                        )
                      )
                    }
                    className="studio-range w-full"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">وقت البدء (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      step={0.1}
                      value={selectedA1.startSec}
                      onChange={(e) =>
                        setA1Clips((p) =>
                          p.map((a) =>
                            a.id === selectedA1.id
                              ? { ...a, startSec: Math.max(0, Number(e.target.value) || 0) }
                              : a
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">المدة (ث)</span>
                    <input
                      type="number"
                      dir="ltr"
                      min={0.3}
                      step={0.1}
                      value={selectedA1.durationSec}
                      onChange={(e) =>
                        setA1Clips((p) =>
                          p.map((a) =>
                            a.id === selectedA1.id
                              ? { ...a, durationSec: Math.max(0.3, Number(e.target.value) || 1) }
                              : a
                          )
                        )
                      }
                      className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1 font-mono-tabular text-slate-100"
                    />
                  </label>
                </div>
              </div>
            )}

            {!selected && (
              <p className="text-xs text-slate-400">
                اختر أي نص أو صورة أو GIF أو صوت من الشريط بالأسفل لتعديل خصائصه أو تحريكه.
              </p>
            )}

            {/* Export Settings */}
            <div className="pt-3 border-t border-[#1E2636] space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">الدقة</span>
                  <select
                    dir="rtl"
                    value={resolution}
                    onChange={(e) =>
                      setResolution(e.target.value as ComposeResolution)
                    }
                    className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1.5 text-slate-100 text-start"
                  >
                    <option value="720p">HD 720p (16:9)</option>
                    <option value="1080p">Full HD 1080p</option>
                    <option value="vertical_1080">عمودي 9:16 (ريلز)</option>
                    <option value="square_1080">مربع 1:1 (1080×1080)</option>
                    <option value="2160p">4K UHD (3840×2160)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">الصيغة</span>
                  <select
                    dir="rtl"
                    value={targetFormat}
                    onChange={(e) => setTargetFormat(e.target.value)}
                    className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1.5 text-slate-100 text-start"
                  >
                    <option value="mp4">MP4</option>
                    <option value="mkv">MKV</option>
                    <option value="mov">MOV</option>
                    <option value="webm">WebM</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">الجودة (CRF {crf})</span>
                  <input
                    type="range"
                    dir="ltr"
                    min={10}
                    max={32}
                    value={crf}
                    onChange={(e) => setCrf(Number(e.target.value))}
                    className="studio-range w-full mt-1.5"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">السرعة</span>
                  <select
                    dir="rtl"
                    value={preset}
                    onChange={(e) => setPreset(e.target.value as EncodingSpeedPreset)}
                    className="w-full bg-[#121722] border border-[#232B3A] rounded px-2 py-1.5 text-slate-100 text-start"
                  >
                    <option value="ultrafast">أقصى سرعة</option>
                    <option value="veryfast">سريع جداً</option>
                    <option value="fast">جودة أعلى</option>
                  </select>
                </label>
              </div>

              <button
                type="button"
                onClick={handleExportCompose}
                disabled={
                  isSubmitting ||
                  (v1Clips.length === 0 &&
                    v2Overlays.length === 0 &&
                    textClips.length === 0 &&
                    a1Clips.length === 0)
                }
                className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-[#0B0E14] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{isSubmitting ? 'جاري التجهيز...' : 'تصدير المونتاج النهائي'}</span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom Multi-Track Premiere Timeline (with Mouse-Wheel Zoom!) */}
      <section
        aria-label="الشريط الزمني متعدد المسارات"
        className="border-t border-[#232B3A] bg-[#0C1018] shrink-0"
      >
        <div className="px-4 py-1.5 border-b border-[#1A212E] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-200">الشريط الزمني متعدد المسارات</span>
            <span className="text-[11px] text-slate-400 hidden sm:inline">
              عجلة الماوس للتمرير · Shift + عجلة للتحرك يمين/شمال · Ctrl + عجلة للتكبير حول المؤشر · Alt + سحب لنسخ · S لقص المقطع
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-[10px] text-slate-400 flex items-center gap-1">ارتفاع التراك <input aria-label="ارتفاع التراكات" type="range" min="24" max="88" step="2" value={trackHeight} onChange={(e) => setTrackHeight(Number(e.target.value))} className="w-16" /></label>
            <button
              type="button"
              onClick={splitSelectedAtPlayhead}
              disabled={playheadSec <= 0 || !(selected || v1Clips.some((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec) || v2Overlays.some((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec) || a1Clips.some((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec) || textClips.some((c) => playheadSec > c.startSec && playheadSec < c.startSec + c.durationSec))}
              title="تقسيم العنصر المحدد عند مؤشر التشغيل (S)"
              className="inline-flex items-center gap-1 rounded bg-rose-500/15 border border-rose-500/40 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/25 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Scissors className="w-3.5 h-3.5" /> قص عند المؤشر
            </button>
          <div dir="ltr" className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => zoomTimeline(-1)}
              aria-label="تصغير المسار"
              className="p-1 rounded bg-[#141A26] hover:bg-[#1E2738] border border-[#232B3A] text-slate-300 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-tabular text-[11px] text-amber-400 w-16 text-center">
              {pxPerSec >= 1000 ? `${(1000 / pxPerSec).toFixed(2)} ms/px` : `${Math.round(pxPerSec)} px/s`}
            </span>
            <button type="button" onClick={() => setSnapEnabled((value) => !value)} title="تشغيل أو إيقاف الالتقاط للشبكة" className={`px-2 py-1 rounded border text-[10px] ${snapEnabled ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-[#141A26] border-[#232B3A] text-slate-400'}`}>Snap {snapEnabled ? 'ON' : 'OFF'}</button>
            <label className="inline-flex items-center gap-1 text-[10px] text-slate-400">
              <span>الفاصل</span>
              <select
                aria-label="فاصل شبكة الالتقاط"
                value={snapInterval}
                onChange={(e) => setSnapInterval(Number(e.target.value))}
                className="rounded border border-[#30394A] bg-[#141A26] px-1.5 py-1 text-[10px] text-slate-200"
              >
                <option value={0.1}>0.1s</option>
                <option value={0.25}>0.25s</option>
                <option value={0.5}>0.5s</option>
                <option value={1}>1s</option>
                <option value={2}>2s</option>
                <option value={5}>5s</option>
              </select>
            </label>
            <button type="button" onClick={fitTimelineToView} title="إظهار المشروع كاملًا (Shift+4)" className="px-2 py-1 rounded bg-[#141A26] hover:bg-[#1E2738] border border-[#232B3A] text-[10px] text-emerald-300">ملاءمة الكل</button>
            <button
              type="button"
              onClick={() => zoomTimeline(1)}
              aria-label="تكبير المسار"
              className="p-1 rounded bg-[#141A26] hover:bg-[#1E2738] border border-[#232B3A] text-slate-300 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          </div>
        </div>

        <div dir="ltr" className="flex">
          {/* Pinned Track Labels (fixed on the left like a conventional editor) */}
          <div dir="rtl" className="w-24 sm:w-28 shrink-0 border-e border-[#232B3A] bg-[#0E131C] select-none">
            <div className="h-6 border-b border-[#1A212E] text-[10px] text-slate-500 flex items-center justify-center">
              الزمن
            </div>
            <div style={{ height: `${trackHeight}px` }} className="border-b border-[#1A212E] px-2 flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
              <Type className="w-3.5 h-3.5 shrink-0" />
              <span>T1 نصوص</span>
            </div>
            <div style={{ height: `${trackHeight}px` }} className="border-b border-[#1A212E] px-2 flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>V2 GIF</span>
            </div>
            <div style={{ height: `${trackHeight + 4}px` }} className="border-b border-[#1A212E] px-2 flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
              <Film className="w-3.5 h-3.5 shrink-0" />
              <span>V1 مرئي</span>
            </div>
            <div style={{ height: `${trackHeight}px` }} className="px-2 flex items-center gap-1.5 text-[11px] font-medium text-violet-300">
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span>A1 صوت</span>
            </div>
          </div>

          {/* Scrollable LTR Multi-Track Axis */}
          <div
            ref={timelineScrollRef}
            dir="ltr"
            data-testid="premiere-timeline-scroll"
            onScroll={(e) => {
              const scrollLeft = e.currentTarget.scrollLeft;
              savedTimelineScrollLeft.current = scrollLeft;
              try {
                const raw = localStorage.getItem(TIMELINE_STORAGE_KEY);
                const saved = raw ? JSON.parse(raw) as Record<string, unknown> : {};
                localStorage.setItem(TIMELINE_STORAGE_KEY, JSON.stringify({ ...saved, scrollLeft }));
              } catch {}
            }}
            onWheel={(e) => {
              if (e.ctrlKey) {
                e.preventDefault();
                const wrap = e.currentTarget;
                const rect = wrap.getBoundingClientRect();
                const pointerX = e.clientX - rect.left + wrap.scrollLeft;
                const anchorSec = pointerX / pxPerSec;
                const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
                const nextScale = Math.max(0.05, Math.min(4000, pxPerSec * factor));
                setPxPerSec(nextScale);
                requestAnimationFrame(() => { wrap.scrollLeft = Math.max(0, anchorSec * nextScale - (e.clientX - rect.left)); });
              } else if (e.shiftKey) {
                e.preventDefault();
                e.currentTarget.scrollLeft += e.deltaY;
              }
            }}
            onMouseDown={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              const wrap = e.currentTarget;
              const startX = e.clientX, startY = e.clientY, left = wrap.scrollLeft, top = wrap.scrollTop;
              const move = (ev: MouseEvent) => { wrap.scrollLeft = left - (ev.clientX - startX); wrap.scrollTop = top - (ev.clientY - startY); };
              const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
              window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
            }}
            className={`flex-1 overflow-auto select-none bg-[#080B10] relative ${isTimelineFileOver ? 'ring-2 ring-inset ring-amber-400/80' : ''}`}
            onDragEnter={(e) => {
              if (e.dataTransfer?.types?.includes('Files')) {
                e.preventDefault();
                setIsTimelineFileOver(true);
              }
            }}
            onDragOver={(e) => {
              if (e.dataTransfer?.types?.includes('Files')) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setIsTimelineFileOver(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsTimelineFileOver(false);
            }}
            onDrop={(e) => {
              if (!e.dataTransfer?.files?.length) return;
              e.preventDefault();
              setIsTimelineFileOver(false);
              void handleTimelineFilesDrop(e.dataTransfer.files);
            }}
          >
            {isTimelineFileOver && (
              <div className="sticky top-2 z-50 mx-3 mt-2 rounded-lg border-2 border-dashed border-amber-400 bg-amber-400/10 px-4 py-3 text-center text-sm font-semibold text-amber-200 pointer-events-none">
                أفلت الملفات هنا — سيتعرف البرنامج على نوعها ويضيف الصوت إلى A1 والفيديو والصور إلى V1 وGIF إلى V2
              </div>
            )}
            <div style={{ width: `${trackWidthPx}px`, minWidth: `${trackWidthPx}px` }}>
              <div
                data-timeline-area="true"
                style={{ width: `${trackWidthPx}px` }}
                className="relative"
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  const target = event.target as HTMLElement;
                  if (target.closest('[data-timeline-clip="true"], [data-timeline-ruler="true"]')) return;
                  event.preventDefault();
                  const next: TimelineMarquee = {
                    startX: event.clientX,
                    startY: event.clientY,
                    currentX: event.clientX,
                    currentY: event.clientY,
                    additive: event.ctrlKey || event.metaKey || event.shiftKey,
                  };
                  marqueeRef.current = next;
                  setMarquee(next);
                }}
              >
                {marquee && (() => {
                  const area = timelineScrollRef.current?.querySelector<HTMLElement>('[data-timeline-area="true"]');
                  const rect = area?.getBoundingClientRect();
                  if (!rect) return null;
                  return (
                    <div
                      aria-hidden="true"
                      className="absolute z-50 border border-sky-300 bg-sky-400/15 pointer-events-none"
                      style={{
                        left: `${Math.min(marquee.startX, marquee.currentX) - rect.left}px`,
                        top: `${Math.min(marquee.startY, marquee.currentY) - rect.top}px`,
                        width: `${Math.abs(marquee.currentX - marquee.startX)}px`,
                        height: `${Math.abs(marquee.currentY - marquee.startY)}px`,
                      }}
                    />
                  );
                })()}
              {/* Time Ruler */}
              <div
                data-timeline-ruler="true"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const wrap = timelineScrollRef.current;
                  if (!wrap) return;
                  // Defer click behavior until pointer-up so dragging only scrubs.
                  setTimelineDrag({
                    track: 'v1',
                    id: 'playhead',
                    mode: 'playhead',
                    startClientX: e.clientX,
                    origStartSec: 0,
                    origDurationSec: 0,
                  });
                }}
                className="relative h-6 border-b border-[#1A212E] bg-[#0B0E14] cursor-ew-resize"
              >
                {rulerTicks.map((t) => (
                  <div
                    key={t}
                    style={{ left: `${t * pxPerSec}px` }}
                    className="absolute top-0 bottom-0 border-l border-[#232B3A] pl-1 text-[10px] font-mono-tabular text-slate-400 flex items-center pointer-events-none"
                  >
                    {rulerStepSec < 0.01 ? `${(t * 1000).toFixed(0)}ms` : `${t.toFixed(rulerStepSec < 1 ? (rulerStepSec < 0.1 ? 2 : 1) : 0)}s`}
                  </div>
                ))}
              </div>

              {/* Track T1: Text Clips */}
              <div style={{ height: `${trackHeight}px` }} className="relative border-b border-[#1A212E]">
                {textClips.map((txt) => {
                  const isSel = selectedIds.includes(txt.id) || (selected?.track === 't1' && selected.id === txt.id);
                  return (
                    <div
                      key={txt.id}
                      data-timeline-clip="true"
                      data-clip-id={txt.id}
                      data-clip-track="t1"
                      onPointerDown={(e) => startTimelineClipDrag('t1', txt.id, txt.startSec, txt.durationSec, e)}
                      style={{
                        left: `${txt.startSec * pxPerSec}px`,
                        width: `${Math.max(24, txt.durationSec * pxPerSec)}px`,
                      }}
                      className={`absolute top-1 bottom-1 rounded px-2 flex items-center justify-between text-[11px] truncate cursor-grab active:cursor-grabbing ${
                        isSel
                          ? 'bg-amber-500/35 border border-amber-400 text-amber-100'
                          : 'bg-amber-500/20 border border-amber-500/40 text-amber-200'
                      }`}
                    >
                      <span dir="auto" className="truncate pr-2">
                        {txt.text || 'نص'}
                      </span>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelected({ track: 't1', id: txt.id });
                          setSelectedIds([txt.id]);
                          setTimelineDrag({
                            track: 't1',
                            id: txt.id,
                            mode: 'resize',
                            startClientX: e.clientX,
                            origStartSec: txt.startSec,
                            origDurationSec: txt.durationSec,
                          });
                        }}
                        className="absolute right-0 inset-y-0 w-2 cursor-ew-resize bg-amber-400/50 hover:bg-amber-300 rounded-r"
                      />
                    </div>
                  );
                })}
              </div>

              {/* V2 is one shared GIF lane. Split pieces remain on this same lane. */}
              <div style={{ height: `${trackHeight}px` }} className="relative border-b border-[#1A212E]">
                {v2Overlays.map((ov) => {
                  const media = mediaById.get(ov.mediaId);
                  const isSel = selectedIds.includes(ov.id) || (selected?.track === 'v2' && selected.id === ov.id);
                  return (
                    <div
                      key={ov.id}
                      data-timeline-clip="true"
                      data-clip-id={ov.id}
                      data-clip-track="v2"
                      onPointerDown={(e) => startTimelineClipDrag('v2', ov.id, ov.startSec, ov.durationSec, e)}
                      style={{
                        left: `${ov.startSec * pxPerSec}px`,
                        width: `${Math.max(24, ov.durationSec * pxPerSec)}px`,
                      }}
                      className={`absolute top-1 bottom-1 rounded px-2 flex items-center text-[11px] truncate cursor-grab active:cursor-grabbing ${isSel ? 'bg-sky-500/35 border border-sky-400 text-sky-100' : 'bg-sky-500/20 border border-sky-500/40 text-sky-200'}`}
                    >
                      <span className="truncate pr-2">{media?.originalName || 'GIF'}</span>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelected({ track: 'v2', id: ov.id });
                          setSelectedIds([ov.id]);
                          setTimelineDrag({
                            track: 'v2',
                            id: ov.id,
                            mode: 'resize',
                            startClientX: e.clientX,
                            origStartSec: ov.startSec,
                            origDurationSec: ov.durationSec,
                          });
                        }}
                        className="absolute right-0 inset-y-0 w-2 cursor-ew-resize bg-sky-400/50 hover:bg-sky-300 rounded-r"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Track V1: Video & Images */}
              <div style={{ height: `${trackHeight + 4}px` }} className="relative border-b border-[#1A212E]">
                {v1Clips.map((clip) => {
                  const media = mediaById.get(clip.mediaId);
                  const isSel = selectedIds.includes(clip.id) || (selected?.track === 'v1' && selected.id === clip.id);
                  return (
                    <div
                      key={clip.id}
                      data-timeline-clip="true"
                      data-clip-id={clip.id}
                      data-clip-track="v1"
                      onPointerDown={(e) => startTimelineClipDrag('v1', clip.id, clip.startSec, clip.durationSec, e)}
                      style={{
                        left: `${clip.startSec * pxPerSec}px`,
                        width: `${Math.max(24, clip.durationSec * pxPerSec)}px`,
                      }}
                      className={`absolute top-1 bottom-1 rounded px-2 flex items-center text-[11px] truncate cursor-grab active:cursor-grabbing ${
                        isSel
                          ? 'bg-emerald-500/35 border border-emerald-400 text-emerald-100'
                          : 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-200'
                      }`}
                    >
                      <span className="truncate pr-2">{media?.originalName || 'مرئي'}</span>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelected({ track: 'v1', id: clip.id });
                          setSelectedIds([clip.id]);
                          setTimelineDrag({
                            track: 'v1',
                            id: clip.id,
                            mode: 'resize',
                            startClientX: e.clientX,
                            origStartSec: clip.startSec,
                            origDurationSec: clip.durationSec,
                          });
                        }}
                        className="absolute right-0 inset-y-0 w-2 cursor-ew-resize bg-emerald-400/50 hover:bg-emerald-300 rounded-r"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Track A1: Audio */}
              <div style={{ height: `${trackHeight}px` }} className="relative">
                {a1Clips.map((aud) => {
                  const media = mediaById.get(aud.mediaId);
                  const isSel = selectedIds.includes(aud.id) || (selected?.track === 'a1' && selected.id === aud.id);
                  return (
                    <div
                      key={aud.id}
                      data-timeline-clip="true"
                      data-clip-id={aud.id}
                      data-clip-track="a1"
                      onPointerDown={(e) => startTimelineClipDrag('a1', aud.id, aud.startSec, aud.durationSec, e)}
                      style={{
                        left: `${aud.startSec * pxPerSec}px`,
                        width: `${Math.max(24, aud.durationSec * pxPerSec)}px`,
                      }}
                      className={`absolute top-1 bottom-1 rounded px-2 flex items-center text-[11px] truncate cursor-grab active:cursor-grabbing ${
                        isSel
                          ? 'bg-violet-500/35 border border-violet-400 text-violet-100'
                          : 'bg-violet-500/20 border border-violet-500/40 text-violet-200'
                      }`}
                    >
                      <span className="truncate pr-2">{media?.originalName || 'صوت'}</span>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelected({ track: 'a1', id: aud.id });
                          setSelectedIds([aud.id]);
                          setTimelineDrag({
                            track: 'a1',
                            id: aud.id,
                            mode: 'resize',
                            startClientX: e.clientX,
                            origStartSec: aud.startSec,
                            origDurationSec: aud.durationSec,
                          });
                        }}
                        className="absolute right-0 inset-y-0 w-2 cursor-ew-resize bg-violet-400/50 hover:bg-violet-300 rounded-r"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Global Vertical Playhead Line */}
              <div
                style={{ left: `${playheadSec * pxPerSec}px` }}
                className="absolute top-0 bottom-0 w-0.5 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)] pointer-events-none z-30"
              >
                <div className="w-2.5 h-2.5 bg-rose-500 rotate-45 -translate-x-1/2" />
              </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

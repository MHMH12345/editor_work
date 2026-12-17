import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Play,
  RotateCcw,
  Scissors,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MediaItem, TrimConfig } from '../../shared/ffmpegTypes';
import { clampTrimRange, formatTimecode, parseTimecode } from '../utils/ffmpegCommand';

interface TimelineTrimmerProps {
  media: MediaItem | null;
  filmstripFrames: string[];
  currentTimeSec: number;
  trim: TrimConfig;
  onChangeTrim: (next: TrimConfig) => void;
  onSeek: (timeSec: number) => void;
}

const ZOOM_STEPS = [1, 2, 4, 8, 16] as const;

export const TimelineTrimmer: React.FC<TimelineTrimmerProps> = ({
  media,
  filmstripFrames,
  currentTimeSec,
  trim,
  onChangeTrim,
  onSeek,
}) => {
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragTarget, setDragTarget] = useState<'playhead' | 'start' | 'end' | null>(null);
  const [hoverTimeSec, setHoverTimeSec] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [startInput, setStartInput] = useState(formatTimecode(trim.startSec));
  const [endInput, setEndInput] = useState(formatTimecode(trim.endSec));
  const trimRef = useRef(trim);
  trimRef.current = trim;

  // Debounced timestamps for exact In/Out frame thumbnails so dragging remains silky smooth
  const [debouncedStartSec, setDebouncedStartSec] = useState(trim.startSec);
  const [debouncedEndSec, setDebouncedEndSec] = useState(trim.endSec);

  useEffect(() => {
    setStartInput(formatTimecode(trim.startSec));
  }, [trim.startSec]);

  useEffect(() => {
    setEndInput(formatTimecode(trim.endSec));
  }, [trim.endSec]);

  useEffect(() => {
    setZoom(1);
    setDebouncedStartSec(trim.startSec);
    setDebouncedEndSec(trim.endSec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media?.id]);

  useEffect(() => {
    const delay = dragTarget ? 180 : 60;
    const timer = window.setTimeout(() => {
      setDebouncedStartSec(trim.startSec);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [trim.startSec, dragTarget]);

  useEffect(() => {
    const delay = dragTarget ? 180 : 60;
    const timer = window.setTimeout(() => {
      setDebouncedEndSec(trim.endSec);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [trim.endSec, dragTarget]);

  const duration = Math.max(0.1, media?.durationSec || 1);
  const fps = media?.fps && media.fps > 0 ? media.fps : 30;
  const frameStep = 1 / fps;

  const clientXToTime = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      return Number((ratio * duration).toFixed(3));
    },
    [duration]
  );

  const centerScrollOnTime = useCallback(
    (targetTimeSec: number, nextZoom = zoom) => {
      const wrap = scrollWrapRef.current;
      if (!wrap || nextZoom <= 1) return;
      const totalWidth = wrap.clientWidth * nextZoom;
      const targetX = (targetTimeSec / duration) * totalWidth;
      wrap.scrollTo({
        left: Math.max(0, targetX - wrap.clientWidth / 2),
        behavior: 'smooth',
      });
    },
    [duration, zoom]
  );

  const applyZoom = useCallback(
    (nextZoom: number, anchorTimeSec = currentTimeSec) => {
      const clampedZoom = Math.max(1, Math.min(16, Number(nextZoom.toFixed(2))));
      setZoom(clampedZoom);
      window.requestAnimationFrame(() => {
        const wrap = scrollWrapRef.current;
        if (!wrap) return;
        if (clampedZoom <= 1) {
          wrap.scrollLeft = 0;
        } else {
          const totalWidth = wrap.clientWidth * clampedZoom;
          const anchorX = (anchorTimeSec / duration) * totalWidth;
          wrap.scrollLeft = Math.max(0, anchorX - wrap.clientWidth / 2);
        }
      });
    },
    [currentTimeSec, duration]
  );

  useEffect(() => {
    const wrap = scrollWrapRef.current;
    if (!wrap) return;
    const onWheelNative = (e: WheelEvent) => {
      if (e.shiftKey) {
        if (zoom > 1) {
          e.preventDefault();
          wrap.scrollLeft += e.deltaY;
        }
        return;
      }
      if (Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;
      const anchor = clientXToTime(e.clientX);
      applyZoom(zoom * factor, anchor);
    };
    wrap.addEventListener('wheel', onWheelNative, { passive: false });
    return () => wrap.removeEventListener('wheel', onWheelNative);
  }, [zoom, applyZoom, clientXToTime]);

  useEffect(() => {
    if (!dragTarget) return;

    const handlePointerMove = (e: PointerEvent) => {
      const t = clientXToTime(e.clientX);
      const currentTrim = trimRef.current;
      if (dragTarget === 'playhead') {
        onSeek(t);
      } else if (dragTarget === 'start') {
        const clamped = clampTrimRange(t, currentTrim.endSec, duration, 0.05);
        const nextTrim = { ...currentTrim, enabled: true, startSec: clamped.startSec, endSec: clamped.endSec };
        trimRef.current = nextTrim;
        onChangeTrim(nextTrim);
        onSeek(clamped.startSec);
      } else if (dragTarget === 'end') {
        const clamped = clampTrimRange(currentTrim.startSec, t, duration, 0.05);
        const nextTrim = { ...currentTrim, enabled: true, startSec: clamped.startSec, endSec: clamped.endSec };
        trimRef.current = nextTrim;
        onChangeTrim(nextTrim);
        onSeek(clamped.endSec);
      }
    };

    const handlePointerUp = () => setDragTarget(null);

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [dragTarget, duration, onChangeTrim, onSeek, clientXToTime]);

  if (!media) {
    return null;
  }

  const startPct = Math.max(0, Math.min(100, (trim.startSec / duration) * 100));
  const endPct = Math.max(0, Math.min(100, (trim.endSec / duration) * 100));
  const playheadPct = Math.max(0, Math.min(100, (currentTimeSec / duration) * 100));
  const selectedSpan = Math.max(0, trim.endSec - trim.startSec);

  const commitStartInput = () => {
    const parsed = parseTimecode(startInput);
    if (parsed === null) {
      setStartInput(formatTimecode(trim.startSec));
      return;
    }
    const clamped = clampTrimRange(parsed, trim.endSec, duration, 0.05);
    onChangeTrim({ ...trim, enabled: true, startSec: clamped.startSec, endSec: clamped.endSec });
    onSeek(clamped.startSec);
  };

  const commitEndInput = () => {
    const parsed = parseTimecode(endInput);
    if (parsed === null) {
      setEndInput(formatTimecode(trim.endSec));
      return;
    }
    const clamped = clampTrimRange(trim.startSec, parsed, duration, 0.05);
    onChangeTrim({ ...trim, enabled: true, startSec: clamped.startSec, endSec: clamped.endSec });
    onSeek(clamped.endSec);
  };

  const nudgeStart = (deltaFrames: number) => {
    const clamped = clampTrimRange(
      trim.startSec + deltaFrames * frameStep,
      trim.endSec,
      duration,
      0.05
    );
    onChangeTrim({ ...trim, enabled: true, startSec: clamped.startSec, endSec: clamped.endSec });
    onSeek(clamped.startSec);
  };

  const nudgeEnd = (deltaFrames: number) => {
    const clamped = clampTrimRange(
      trim.startSec,
      trim.endSec + deltaFrames * frameStep,
      duration,
      0.05
    );
    onChangeTrim({ ...trim, enabled: true, startSec: clamped.startSec, endSec: clamped.endSec });
    onSeek(clamped.endSec);
  };

  const handleResetTrim = () => {
    onChangeTrim({
      ...trim,
      startSec: 0,
      endSec: media.durationSec,
    });
    onSeek(0);
  };

  const baseTicks = duration < 8 ? Math.max(2, Math.round(duration)) : 8;
  const tickCount = Math.min(48, Math.max(baseTicks, Math.round(baseTicks * zoom)));
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => (duration * i) / tickCount);

  // Repeat filmstrip tiles cleanly when zoomed in so frames fill the expanded strip smoothly
  const repeatCount = Math.max(1, Math.round(zoom));
  const zoomedFrames =
    filmstripFrames.length > 0
      ? Array.from({ length: repeatCount }).flatMap((_, rIdx) =>
          filmstripFrames.map((src, fIdx) => ({
            key: `${rIdx}-${fIdx}`,
            src,
            alt: `إطار معاينة ${fIdx + 1}`,
          }))
        )
      : [];

  return (
    <section
      dir="rtl"
      aria-label="شريط المعاينة والقص الدقيق"
      className="p-4 bg-[#0E131C] flex flex-col gap-3.5"
    >
      {/* Top Timeline Header: Title + Zoom Controls + Precision Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span className="inline-flex items-center gap-2">
            <Scissors className="w-4 h-4 text-amber-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100 text-start">
              شريط معاينة الفيديو والقص الدقيق
            </h2>
          </span>
          <span className="text-xs text-slate-300 tabular-nums">
            مدة المقطع المحدد:{' '}
            <strong className="font-mono-tabular text-amber-400 font-semibold">
              <bdi dir="ltr">{formatTimecode(selectedSpan)}</bdi>
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-between xl:justify-end">
          {/* Timeline Zoom Controls */}
          <div
            dir="ltr"
            aria-label="تكبير وتصغير الشريط الزمني"
            className="inline-flex items-center gap-1 rounded-lg bg-[#141A26] p-1 border border-[#232B3A]"
          >
            <button
              type="button"
              onClick={() => applyZoom(zoom / 2)}
              disabled={zoom <= 1}
              title="تصغير الشريط"
              aria-label="تصغير الشريط الزمني"
              className="p-1 rounded text-slate-300 hover:text-white hover:bg-[#1E2738] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            {ZOOM_STEPS.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => applyZoom(z)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono-tabular transition-colors cursor-pointer ${
                  zoom === z
                    ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#1E2738]'
                }`}
              >
                {z}x
              </button>
            ))}

            <button
              type="button"
              onClick={() => applyZoom(zoom * 2)}
              disabled={zoom >= 16}
              title="تكبير الشريط"
              aria-label="تكبير الشريط الزمني"
              className="p-1 rounded text-slate-300 hover:text-white hover:bg-[#1E2738] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            {zoom > 1 && (
              <button
                type="button"
                onClick={() => centerScrollOnTime(currentTimeSec)}
                title="توسيط مؤشر التشغيل"
                aria-label="توسيط مؤشر التشغيل"
                className="p-1 rounded text-amber-400 hover:text-amber-300 hover:bg-[#1E2738] cursor-pointer border-l border-[#232B3A] ml-0.5 pl-1.5"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Precision Mode Toggle */}
          <div className="grid grid-cols-2 sm:inline-flex gap-1 sm:gap-0 rounded-lg bg-[#141A26] p-0.5 border border-[#232B3A]">
            <button
              type="button"
              onClick={() => onChangeTrim({ ...trim, precision: 'lossless_copy' })}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap text-center ${
                trim.precision === 'lossless_copy'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              قص فوري بدون فقدان
            </button>
            <button
              type="button"
              onClick={() => onChangeTrim({ ...trim, precision: 'frame_accurate' })}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap text-center ${
                trim.precision === 'frame_accurate'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              قص بدقة الإطار
            </button>
          </div>
        </div>
      </div>

      {/* Mandatory LTR Interactive Zoomable Filmstrip Ruler & Track */}
      <div
        ref={scrollWrapRef}
        dir="ltr"
        title="حرّك عجلة الماوس للتكبير والتصغير (أو Shift + العجلة للتمرير الأفقي)"
        className="select-none overflow-x-auto pb-1.5 rounded-lg"
      >
        <div style={{ width: `${zoom * 100}%`, minWidth: '100%' }} className="space-y-1.5">
          {/* Adaptive Ruler Ticks */}
          <div className="relative flex justify-between text-[10px] font-mono-tabular text-slate-400 px-0.5 pt-1">
            {ticks.map((t, idx) => (
              <span
                key={idx}
                className={idx % 2 === 1 && zoom === 1 ? 'hidden sm:inline' : 'whitespace-nowrap'}
              >
                {zoom >= 4 ? formatTimecode(t).slice(3, 10) : formatTimecode(t).slice(0, 8)}
              </span>
            ))}
          </div>

          <div
            ref={trackRef}
            data-testid="timeline-track"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).dataset.handle) return;
              const t = clientXToTime(e.clientX);
              onSeek(t);
              setDragTarget('playhead');
            }}
            onPointerMove={(e) => setHoverTimeSec(clientXToTime(e.clientX))}
            onPointerLeave={() => setHoverTimeSec(null)}
            className="relative h-24 rounded-lg border border-[#232B3A] bg-[#080B10] overflow-visible cursor-crosshair"
          >
            {/* Filmstrip / Waveform Layer */}
            <div className="absolute inset-0 rounded-lg overflow-hidden">
              {zoomedFrames.length > 0 ? (
                <div className="absolute inset-0 flex">
                  {zoomedFrames.map((frame) => (
                    <img
                      key={frame.key}
                      src={frame.src}
                      alt={frame.alt}
                      draggable={false}
                      className="h-full flex-1 min-w-0 object-cover pointer-events-none select-none border-r border-black/40 last:border-r-0"
                    />
                  ))}
                </div>
              ) : (
                <div className="absolute inset-0 flex items-center justify-around px-2 pointer-events-none opacity-60">
                  {Array.from({ length: Math.min(180, 48 * repeatCount) }).map((_, idx) => {
                    const h = 22 + Math.round(Math.abs(Math.sin(idx * 0.65)) * 46);
                    return (
                      <div
                        key={idx}
                        style={{ height: `${h}%` }}
                        className="w-1 rounded-full bg-amber-500/45"
                      />
                    );
                  })}
                </div>
              )}

              {/* Excluded Region Masks */}
              <div
                style={{ width: `${startPct}%` }}
                className="absolute inset-y-0 left-0 bg-black/75 pointer-events-none"
              />
              <div
                style={{ width: `${Math.max(0, 100 - endPct)}%` }}
                className="absolute inset-y-0 right-0 bg-black/75 pointer-events-none"
              />

              {/* Selected Active Window */}
              <div
                style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
                className="absolute inset-y-0 border-y-2 border-amber-400/90 bg-amber-400/5 pointer-events-none"
              />
            </div>

            {/* Start Cut Handle (Emerald) */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="مقبض بداية القص"
              aria-valuemin={0}
              aria-valuemax={trim.endSec}
              aria-valuenow={trim.startSec}
              data-handle="start"
              onPointerDown={(e) => {
                e.stopPropagation();
                setDragTarget('start');
              }}
              style={{ left: `calc(${startPct}% - 7px)` }}
              className="group absolute inset-y-0 w-3.5 bg-emerald-500 hover:bg-emerald-400 border-r border-[#0B0E14] rounded-l cursor-ew-resize flex items-center justify-center z-20 shadow-md"
            >
              <div className="w-0.5 h-7 bg-[#062418] rounded-full pointer-events-none" />
              <span
                className={`absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-emerald-500 text-[#041D13] text-[10px] font-mono-tabular font-bold whitespace-nowrap pointer-events-none transition-opacity ${
                  dragTarget === 'start' ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                IN {formatTimecode(trim.startSec).slice(3, 11)}
              </span>
            </div>

            {/* End Cut Handle (Amber) */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="مقبض نهاية القص"
              aria-valuemin={trim.startSec}
              aria-valuemax={duration}
              aria-valuenow={trim.endSec}
              aria-valuetext={formatTimecode(trim.endSec)}
              data-handle="end"
              onPointerDown={(e) => {
                e.stopPropagation();
                setDragTarget('end');
              }}
              style={{ left: `calc(${endPct}% - 7px)` }}
              className="group absolute inset-y-0 w-3.5 bg-amber-500 hover:bg-amber-400 border-l border-[#0B0E14] rounded-r cursor-ew-resize flex items-center justify-center z-20 shadow-md"
            >
              <div className="w-0.5 h-7 bg-[#0B0E14] rounded-full pointer-events-none" />
              <span
                className={`absolute -top-5 right-0 px-1.5 py-0.5 rounded bg-amber-500 text-[#0B0E14] text-[10px] font-mono-tabular font-bold whitespace-nowrap pointer-events-none transition-opacity ${
                  dragTarget === 'end' ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                OUT {formatTimecode(trim.endSec).slice(3, 11)}
              </span>
            </div>

            {/* Distinct Playhead Needle */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute inset-y-0 w-0.5 bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)] pointer-events-none z-30"
            >
              <div className="w-3 h-3 -ml-[5px] -mt-1.5 rotate-45 bg-rose-500 border border-white/80" />
            </div>

            {/* Hover Time Tooltip */}
            {hoverTimeSec !== null && !dragTarget && (
              <div
                style={{
                  left: `clamp(42px, ${(hoverTimeSec / duration) * 100}%, calc(100% - 42px))`,
                }}
                className="absolute bottom-1.5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/90 border border-[#2D384E] text-[10px] font-mono-tabular text-slate-100 pointer-events-none z-40"
              >
                {formatTimecode(hoverTimeSec)}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Exact Timecode Inputs & Full Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" aria-hidden="true" />
              نقطة البداية:
            </span>
            <input
              type="text"
              dir="ltr"
              aria-label="وقت بداية القص"
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
              onBlur={commitStartInput}
              onKeyDown={(e) => e.key === 'Enter' && commitStartInput()}
              className="w-28 bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-xs bg-amber-500 inline-block" aria-hidden="true" />
              نقطة النهاية:
            </span>
            <input
              type="text"
              dir="ltr"
              aria-label="وقت نهاية القص"
              value={endInput}
              onChange={(e) => setEndInput(e.target.value)}
              onBlur={commitEndInput}
              onKeyDown={(e) => e.key === 'Enter' && commitEndInput()}
              className="w-28 bg-[#121722] border border-[#232B3A] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={handleResetTrim}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-slate-300 hover:text-white bg-[#141A26] hover:bg-[#1C2434] border border-[#232B3A] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>تحديد الفيديو بالكامل</span>
        </button>
      </div>

      {/* Exact Cut-Point Frame Preview Cards (Video Only) */}
      {media.hasVideo && (
        <div className="space-y-2 pt-1 border-t border-[#1A212E]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              معاينة نقطتي القص بدقة الإطار
            </span>
            <span className="text-[11px] text-slate-400">
              {trim.precision === 'lossless_copy'
                ? 'ملاحظة: القص الفوري يبدأ من أقرب إطار مفتاحي — اختر «قص بدقة الإطار» للقطع عند هذا الإطار تماماً'
                : 'مفعّل: سيتم القص عند هذين الإطارين بدقة تامة'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Start Frame Card */}
            <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#121722] border border-[#232B3A]">
              <img
                src={`/api/media/${encodeURIComponent(media.id)}/frame-at?t=${Math.min(debouncedStartSec, duration).toFixed(3)}`}
                alt="إطار بداية القص"
                className="w-28 sm:w-32 aspect-video rounded border border-emerald-500/60 bg-black object-cover shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1.5 text-start">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-400">إطار البداية (بداية المقطع)</span>
                </div>
                <div className="text-xs font-mono-tabular text-slate-200">
                  <bdi dir="ltr">{formatTimecode(trim.startSec)}</bdi>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => nudgeStart(-1)}
                    className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-[#182030] hover:bg-[#222C42] border border-[#2A364F] text-[11px] text-slate-200 cursor-pointer"
                  >
                    <ChevronRight className="w-3 h-3" />
                    <span>إطار سابق</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeStart(1)}
                    className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-[#182030] hover:bg-[#222C42] border border-[#2A364F] text-[11px] text-slate-200 cursor-pointer"
                  >
                    <span>إطار تالٍ</span>
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSeek(trim.startSec)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[11px] text-emerald-300 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>عرض</span>
                  </button>
                </div>
              </div>
            </div>

            {/* End Frame Card */}
            <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#121722] border border-[#232B3A]">
              <img
                src={`/api/media/${encodeURIComponent(media.id)}/frame-at?t=${Math.min(debouncedEndSec, duration).toFixed(3)}`}
                alt="إطار نهاية القص"
                className="w-28 sm:w-32 aspect-video rounded border border-amber-500/60 bg-black object-cover shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1.5 text-start">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-amber-400">إطار النهاية (نهاية المقطع)</span>
                </div>
                <div className="text-xs font-mono-tabular text-slate-200">
                  <bdi dir="ltr">{formatTimecode(trim.endSec)}</bdi>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => nudgeEnd(-1)}
                    className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-[#182030] hover:bg-[#222C42] border border-[#2A364F] text-[11px] text-slate-200 cursor-pointer"
                  >
                    <ChevronRight className="w-3 h-3" />
                    <span>إطار سابق</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeEnd(1)}
                    className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-[#182030] hover:bg-[#222C42] border border-[#2A364F] text-[11px] text-slate-200 cursor-pointer"
                  >
                    <span>إطار تالٍ</span>
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSeek(trim.endSec)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] text-amber-300 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>عرض</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

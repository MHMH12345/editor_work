import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Music,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { MediaItem } from '../../shared/ffmpegTypes';
import { formatBytes, formatTimecode } from '../utils/ffmpegCommand';

interface UniversalPlayerProps {
  media: MediaItem | null;
  mediaRef: React.RefObject<HTMLVideoElement | HTMLAudioElement | null>;
  streamUrl: string | null;
  currentTimeSec: number;
  isPlaying: boolean;
  onTimeUpdate: (timeSec: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onSeek: (timeSec: number) => void;
  onStepFrame: (direction: -1 | 1) => void;
  onTogglePlay: () => void;
  onSetTrimInAtPlayhead: () => void;
  onSetTrimOutAtPlayhead: () => void;
  loopSelection: boolean;
  onToggleLoopSelection: () => void;
}

export const UniversalPlayer: React.FC<UniversalPlayerProps> = ({
  media,
  mediaRef,
  streamUrl,
  currentTimeSec,
  isPlaying,
  onTimeUpdate,
  onPlayStateChange,
  onSeek,
  onStepFrame,
  onTogglePlay,
  onSetTrimInAtPlayhead,
  onSetTrimOutAtPlayhead,
  loopSelection,
  onToggleLoopSelection,
}) => {
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isBuffering, setIsBuffering] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  useEffect(() => {
    setMediaError(null);
    setIsBuffering(Boolean(media));
  }, [media?.id, streamUrl]);

  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = isMuted;
  }, [volume, isMuted, mediaRef, media?.id]);

  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
  }, [playbackRate, mediaRef, media?.id]);

  const handleFullscreen = () => {
    const el = mediaRef.current;
    if (el && 'requestFullscreen' in el) {
      el.requestFullscreen().catch(() => {});
    }
  };

  if (!media || !streamUrl) {
    return (
      <div
        dir="rtl"
        className="flex-1 flex flex-col items-center justify-center bg-[#090C11] border-b border-[#232B3A] p-8 text-center min-h-[260px]"
      >
        <p className="text-base font-medium text-slate-200">
          اختر ملف وسائط من المكتبة أو أسقطه هنا للمعاينة
        </p>
        <p className="mt-1.5 text-xs text-slate-400">
          يدعم التشغيل الفوري لجميع صيغ <bdi dir="ltr">FFmpeg</bdi> مثل{' '}
          <bdi dir="ltr">MP4, MKV, AVI, MOV, WebM, FLAC, MP3</bdi>
        </p>
      </div>
    );
  }

  const containerExt = (
    media.originalName.split('.').pop() || media.formatName.split(',')[0]
  ).toUpperCase();

  return (
    <section aria-label="عارض الوسائط" className="flex flex-col bg-[#090C11] border-b border-[#232B3A]">
      {/* File Technical Spec Strip (RTL layout with isolated technical values) */}
      <div
        dir="rtl"
        className="px-4 py-2 border-b border-[#1A212E] bg-[#0D121A] flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 min-w-0">
          <h1 className="text-xs font-semibold text-slate-100 truncate max-w-full">
            <bdi dir="ltr">{media.originalName}</bdi>
          </h1>
          <span className="text-[11px] text-slate-400 whitespace-nowrap">
            {media.nativePlayable ? (
              'تشغيل مباشر'
            ) : (
              <>
                بث متوافق عبر <bdi dir="ltr">FFmpeg</bdi>
              </>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-slate-400 tabular-nums">
          <bdi dir="ltr" className="font-mono-tabular text-amber-400 font-semibold">
            {containerExt}
          </bdi>
          {media.width && media.height && (
            <bdi dir="ltr" className="font-mono-tabular">
              {media.width}×{media.height}
            </bdi>
          )}
          {media.fps && (
            <span className="whitespace-nowrap">
              <bdi dir="ltr">{media.fps}</bdi> إطار/ث
            </span>
          )}
          {media.videoCodec && (
            <span className="whitespace-nowrap">
              فيديو: <bdi dir="ltr" className="font-mono-tabular text-slate-300">{media.videoCodec.toUpperCase()}</bdi>
            </span>
          )}
          {media.audioCodec && (
            <span className="whitespace-nowrap">
              صوت: <bdi dir="ltr" className="font-mono-tabular text-slate-300">{media.audioCodec.toUpperCase()}</bdi>
            </span>
          )}
          <bdi dir="ltr" className="font-mono-tabular text-slate-300 whitespace-nowrap">
            {formatBytes(media.sizeBytes)}
          </bdi>
        </div>
      </div>

      {/* Viewport */}
      <div className="relative bg-black flex items-center justify-center min-h-[240px] max-h-[370px] aspect-video mx-auto w-full overflow-hidden">
        {media.kind === 'image' || media.kind === 'gif' ? (
          <img
            src={streamUrl}
            alt={media.originalName}
            onLoad={() => setIsBuffering(false)}
            onError={() => {
              setIsBuffering(false);
              setMediaError('تعذر عرض الصورة في المتصفح.');
            }}
            className="w-full h-full object-contain"
          />
        ) : media.kind === 'audio' ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#0B1018] p-6 gap-4">
            <div className="w-16 h-16 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Music className="w-7 h-7" />
            </div>
            <div className="text-center">
              <p className="text-sm font-semibold text-slate-100">
                <bdi dir="ltr">{media.originalName}</bdi>
              </p>
              <p className="mt-1 text-xs text-slate-400 tabular-nums">
                <bdi dir="ltr" className="font-mono-tabular">
                  {media.audioCodec?.toUpperCase()}
                </bdi>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <bdi dir="ltr">
                  {media.streams.find((s) => s.codecType === 'audio')?.sampleRate || 48000}
                </bdi>{' '}
                هرتز
                <span className="mx-1.5" aria-hidden="true">·</span>
                <bdi dir="ltr">
                  {media.streams.find((s) => s.codecType === 'audio')?.channels || 2}
                </bdi>{' '}
                قنوات
              </p>
            </div>
            <audio
              ref={mediaRef as React.RefObject<HTMLAudioElement>}
              src={streamUrl}
              preload="metadata"
              onLoadedData={() => setIsBuffering(false)}
              onCanPlay={() => setIsBuffering(false)}
              onWaiting={() => setIsBuffering(true)}
              onPlaying={() => {
                setIsBuffering(false);
                onPlayStateChange(true);
              }}
              onPause={() => onPlayStateChange(false)}
              onEnded={() => onPlayStateChange(false)}
              onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
              onError={() => {
                setIsBuffering(false);
                setMediaError('تعذر تشغيل هذا الملف الصوتي في المتصفح.');
              }}
              className="w-full max-w-md"
              controls={false}
            />
          </div>
        ) : (
          <video
            ref={mediaRef as React.RefObject<HTMLVideoElement>}
            src={streamUrl}
            preload="metadata"
            playsInline
            onClick={onTogglePlay}
            onLoadedData={() => setIsBuffering(false)}
            onCanPlay={() => setIsBuffering(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => {
              setIsBuffering(false);
              onPlayStateChange(true);
            }}
            onPause={() => onPlayStateChange(false)}
            onEnded={() => onPlayStateChange(false)}
            onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
            onError={() => {
              setIsBuffering(false);
              setMediaError('تعذر تحميل بث الفيديو. جرب تحويله إلى MP4 للمعاينة.');
            }}
            className="w-full h-full object-contain cursor-pointer"
          />
        )}

        {isBuffering && !mediaError && (
          <div dir="rtl" className="absolute inset-0 bg-black/50 flex items-center justify-center pointer-events-none">
            <span className="text-xs font-medium text-slate-200 bg-[#121722] border border-[#232B3A] px-3 py-1.5 rounded-md">
              جاري تجهيز البث عبر <bdi dir="ltr">FFmpeg</bdi>...
            </span>
          </div>
        )}

        {mediaError && (
          <div dir="rtl" className="absolute inset-0 bg-black/75 flex items-center justify-center p-4">
            <p className="text-xs text-rose-300 bg-rose-950/80 border border-rose-800 px-4 py-2 rounded-md">
              <bdi>{mediaError}</bdi>
            </p>
          </div>
        )}
      </div>

      {/* Row 1: Clean Single-Line Mandatory LTR Media Transport Bar */}
      <div
        dir="ltr"
        className="px-4 py-2 bg-[#0E131C] border-t border-[#1A212E] flex flex-wrap items-center justify-between gap-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
            className="w-8 h-8 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
          </button>

          <button
            type="button"
            onClick={() => onSeek(0)}
            aria-label="العودة للبداية"
            title="العودة للبداية"
            className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-[#1A2232] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {media.hasVideo && (
            <div className="flex items-center border border-[#232B3A] rounded-md overflow-hidden">
              <button
                type="button"
                onClick={() => onStepFrame(-1)}
                aria-label="إطار للخلف"
                title="إطار واحد للخلف"
                className="px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-[#1A2232] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                <bdi dir="rtl">إطار سابق</bdi>
              </button>
              <button
                type="button"
                onClick={() => onStepFrame(1)}
                aria-label="إطار للأمام"
                title="إطار واحد للأمام"
                className="px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-[#1A2232] border-l border-[#232B3A] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <bdi dir="rtl">إطار تالٍ</bdi>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          )}

          <div className="px-2.5 py-1 rounded bg-[#121722] border border-[#232B3A] text-xs font-mono-tabular text-slate-200">
            <span className="text-amber-400">{formatTimecode(currentTimeSec)}</span>
            <span className="text-slate-500 mx-1">/</span>
            <span className="text-slate-400">{formatTimecode(media.durationSec)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="سرعة التشغيل"
            value={playbackRate}
            onChange={(e) => setPlaybackRate(Number(e.target.value))}
            className="bg-[#121722] border border-[#232B3A] rounded-md px-2 py-1 text-xs text-slate-200 font-mono-tabular focus:outline-none focus:border-amber-500 cursor-pointer"
          >
            <option value={0.25}>0.25x</option>
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#1A2232] cursor-pointer"
            >
              {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              aria-label="مستوى الصوت"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                setIsMuted(false);
                setVolume(Number(e.target.value));
              }}
              className="studio-range w-16 hidden sm:block"
            />
          </div>

          {media.hasVideo && (
            <button
              type="button"
              onClick={handleFullscreen}
              aria-label="ملء الشاشة"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#1A2232] cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Dedicated RTL Arabic Trim-Action Bar */}
      <div
        dir="rtl"
        className="px-4 py-2 bg-[#0B0F17] border-t border-[#171E2A] flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSetTrimInAtPlayhead}
            className="px-3 py-1.5 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#273145] text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            تحديد بداية القص <bdi dir="ltr">(I)</bdi>
          </button>
          <button
            type="button"
            onClick={onSetTrimOutAtPlayhead}
            className="px-3 py-1.5 rounded-md bg-[#161D2B] hover:bg-[#1E2738] border border-[#273145] text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            تحديد نهاية القص <bdi dir="ltr">(O)</bdi>
          </button>
          <button
            type="button"
            onClick={onToggleLoopSelection}
            aria-pressed={loopSelection}
            title="تشغيل وتكرار المقطع المحدد فقط"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              loopSelection
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                : 'bg-[#161D2B] hover:bg-[#1E2738] border-[#273145] text-slate-300'
            }`}
          >
            <Repeat className="w-3.5 h-3.5 shrink-0" />
            <span>تكرار المقطع المحدد</span>
          </button>
        </div>

        <span className="hidden md:inline text-[11px] text-slate-500">
          اختصارات لوحة المفاتيح: مسافة للتشغيل · الأسهم لتحريك إطار واحد
        </span>
      </div>
    </section>
  );
};

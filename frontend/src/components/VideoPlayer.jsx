import { useRef, useEffect, useState } from 'react';
import ReactPlayer from 'react-player';
import { Play, Pause, Volume2, VolumeX, Maximize, Settings, FileVideo, FastForward, Rewind } from 'lucide-react';

const VideoPlayer = ({ 
    isBroadcaster, 
    videoUrl, 
    onPlay, 
    onPause, 
    onSeek, 
    onTimeUpdate,
    currentTimestamp, 
    playingState,
    remoteStream
}) => {
    const videoRef = useRef(null);
    const playerRef = useRef(null);
    const containerRef = useRef(null);
    const lastSeekTimeRef = useRef(0);

    const isPlaying = playingState === 'playing';
    const [volume, setVolume] = useState(1);
    const [isMuted, setIsMuted] = useState(!isBroadcaster);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isReady, setIsReady] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);

    const isOnlineVideo = Boolean(videoUrl && (
        videoUrl.includes('youtube.com') || 
        videoUrl.includes('youtu.be') || 
        videoUrl.includes('twitch.tv') || 
        videoUrl.includes('vimeo.com') || 
        videoUrl.includes('facebook.com') || 
        videoUrl.includes('dailymotion.com') ||
        videoUrl.includes('soundcloud.com')
    ));

    // Reset ready state on new video URL
    useEffect(() => {
        setIsReady(false);
        setIsBuffering(false);
    }, [videoUrl]);

    // Sync remote timestamp for Online Video (ReactPlayer)
    useEffect(() => {
        if (isBroadcaster || !isOnlineVideo || !playerRef.current || !isReady || isBuffering) return;
        // Avoid seek thrashing: don't seek again if we sought in the last 2.5 seconds
        if (Date.now() - lastSeekTimeRef.current < 2500) return;

        try {
            const player = playerRef.current;
            if (typeof player.getCurrentTime === 'function') {
                const playerTime = player.getCurrentTime();
                if (playerTime !== null && playerTime !== undefined && !isNaN(playerTime)) {
                    const drift = Math.abs(playerTime - currentTimestamp);
                    // Threshold: 1.5 seconds. If drift is within 1.5s, keep playing seamlessly
                    if (drift > 1.5) {
                        lastSeekTimeRef.current = Date.now();
                        player.seekTo(currentTimestamp, 'seconds');
                    }
                }
            }
        } catch (e) {
            console.error("ReactPlayer Sync Error", e);
        }
    }, [currentTimestamp, isOnlineVideo, isBroadcaster, isReady, isBuffering]);

    // Sync remote state for Local File / Direct Video (Native Video)
    useEffect(() => {
        if (!videoRef.current || isOnlineVideo) return;

        if (isPlaying && videoRef.current.paused) {
            videoRef.current.play().catch(e => console.warn('Autoplay prevented', e));
        } else if (!isPlaying && !videoRef.current.paused) {
            videoRef.current.pause();
        }
    }, [isPlaying, isOnlineVideo]);

    // Drift correction for non-stream Native Video
    useEffect(() => {
        // If remoteStream is active (WebRTC live media), do not seek!
        if (!videoRef.current || isBroadcaster || isOnlineVideo || remoteStream) return;
        if (Date.now() - lastSeekTimeRef.current < 2000) return;

        const drift = Math.abs(videoRef.current.currentTime - currentTimestamp);
        if (drift > 1.5) {
            lastSeekTimeRef.current = Date.now();
            videoRef.current.currentTime = currentTimestamp;
        }
    }, [currentTimestamp, isBroadcaster, isOnlineVideo, remoteStream]);

    // WebRTC remote stream binding
    useEffect(() => {
        if (!isBroadcaster && remoteStream && videoRef.current && !isOnlineVideo) {
            if (videoRef.current.srcObject !== remoteStream) {
                console.log('[VideoPlayer] Assigning remoteStream to video element');
                videoRef.current.srcObject = remoteStream;
                videoRef.current.play().catch(e => console.warn('Remote stream autoplay prevented:', e));
            }
        }
    }, [isBroadcaster, remoteStream, isOnlineVideo]);

    const handlePlayPause = () => {
        if (!isBroadcaster) return;
        
        let time = currentTime;
        if (isOnlineVideo && playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
            time = playerRef.current.getCurrentTime() || currentTime;
        } else if (videoRef.current) {
            time = videoRef.current.currentTime || currentTime;
        }
        
        if (isPlaying) {
            onPause(time);
        } else {
            onPlay(time);
        }
    };

    const handleSeek = (e) => {
        if (!isBroadcaster) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const clickPos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const time = clickPos * (duration || 0);
        
        lastSeekTimeRef.current = Date.now();
        if (isOnlineVideo && playerRef.current && typeof playerRef.current.seekTo === 'function') {
            playerRef.current.seekTo(time, 'seconds');
        } else if (videoRef.current) {
            videoRef.current.currentTime = time;
        }
        
        setCurrentTime(time);
        onSeek(time);
    };

    const handleSkip = (amount) => {
        if (!isBroadcaster) return;
        
        let cur = currentTime;
        if (isOnlineVideo && playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
            cur = playerRef.current.getCurrentTime() || currentTime;
        } else if (videoRef.current) {
            cur = videoRef.current.currentTime || currentTime;
        }
        
        const newTime = Math.max(0, Math.min(duration || 999999, cur + amount));
        lastSeekTimeRef.current = Date.now();

        if (isOnlineVideo && playerRef.current && typeof playerRef.current.seekTo === 'function') {
            playerRef.current.seekTo(newTime, 'seconds');
        } else if (videoRef.current) {
            videoRef.current.currentTime = newTime;
        }
        
        setCurrentTime(newTime);
        onSeek(newTime);
    };

    const toggleMute = () => {
        setIsMuted(!isMuted);
    };

    const handleVolumeChange = (e) => {
        const value = parseFloat(e.target.value);
        setVolume(value);
        setIsMuted(value === 0);
    };

    const toggleFullScreen = () => {
        if (!document.fullscreenElement) {
            containerRef.current.requestFullscreen().catch(err => {
                console.error(`Error attempting to enable full-screen mode: ${err.message}`);
            });
        } else {
            document.exitFullscreen();
        }
    };

    const formatTime = (timeInSeconds) => {
        if (isNaN(timeInSeconds)) return "00:00";
        const m = Math.floor(timeInSeconds / 60).toString().padStart(2, '0');
        const s = Math.floor(timeInSeconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    return (
        <div ref={containerRef} className="relative group bg-black border-2 border-stranger-red/50 overflow-hidden shadow-[0_0_30px_rgba(229,9,20,0.2)] ring-1 ring-stranger-red/20 w-full h-full flex items-center justify-center">
            {!videoUrl && !remoteStream && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#050507] z-10">
                    <div className="relative mb-6">
                        <FileVideo size={64} className="text-gray-800" />
                        <div className="absolute inset-0 bg-stranger-red/10 blur-xl rounded-full"></div>
                    </div>
                    <p className="text-gray-500 text-[10px] font-orbitron tracking-[0.4em] animate-pulse uppercase">Searching for Signal...</p>
                    {isBroadcaster && <p className="text-[8px] text-stranger-red/60 mt-4 font-outfit uppercase tracking-widest text-center px-4">Input Media Source below or Upload Local File in Terminal</p>}
                </div>
            )}
            
            {isOnlineVideo ? (
                <div className="w-full h-full pointer-events-none">
                    <ReactPlayer
                        ref={playerRef}
                        url={videoUrl}
                        playing={isPlaying}
                        volume={volume}
                        muted={isMuted}
                        width="100%"
                        height="100%"
                        onReady={() => setIsReady(true)}
                        onBuffer={() => setIsBuffering(true)}
                        onBufferEnd={() => setIsBuffering(false)}
                        onProgress={(state) => {
                            setCurrentTime(state.playedSeconds);
                            if (isBroadcaster && onTimeUpdate) onTimeUpdate(state.playedSeconds);
                        }}
                        onDuration={(d) => setDuration(d)}
                        progressInterval={1000}
                        config={{
                            youtube: { playerVars: { disablekb: 1, modestbranding: 1, rel: 0, autoplay: 1 } }
                        }}
                    />
                </div>
            ) : (
                <video 
                    ref={videoRef}
                    src={videoUrl === 'local_stream' ? undefined : (videoUrl || undefined)}
                    className="w-full h-full object-contain"
                    onTimeUpdate={() => {
                        if (videoRef.current) {
                            const time = videoRef.current.currentTime;
                            setCurrentTime(time);
                            if (isBroadcaster && onTimeUpdate) onTimeUpdate(time);
                        }
                    }}
                    onLoadedMetadata={() => videoRef.current && setDuration(videoRef.current.duration)}
                    autoPlay={!isBroadcaster}
                    muted={isMuted}
                    playsInline
                />
            )}

            {/* Custom Controls UI */}
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent p-6 transition-all duration-500 ease-out z-20">
                {/* Progress Bar */}
                <div 
                    className={`w-full h-1.5 bg-gray-800 mb-6 cursor-pointer relative group/progress transition-all hover:h-2 ${!isBroadcaster && 'pointer-events-none'}`}
                    onClick={handleSeek}
                >
                    <div 
                        className="h-full bg-stranger-red shadow-[0_0_10px_rgba(229,9,20,0.8)]"
                        style={{ width: `${(currentTime / duration) * 100}%` }}
                    />
                    <div 
                        className="absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-white border-4 border-stranger-red rounded-full transition-all scale-0 group-hover/progress:scale-100 shadow-[0_0_15px_rgba(255,255,255,0.5)]"
                        style={{ left: `calc(${(currentTime / duration) * 100}% - 8px)` }}
                    />
                </div>

                <div className="flex justify-between items-center text-white">
                    <div className="flex items-center gap-6">
                        {isBroadcaster ? (
                            <div className="flex items-center gap-4">
                                <button onClick={() => handleSkip(-10)} className="hover:text-stranger-red transition-all duration-300 focus:outline-none transform hover:scale-110">
                                    <Rewind size={20} className="fill-current opacity-80" />
                                </button>
                                <button onClick={handlePlayPause} className="hover:text-stranger-red transition-all duration-300 focus:outline-none transform hover:scale-110">
                                    {isPlaying ? <Pause size={28} className="fill-current" /> : <Play size={28} className="fill-current" />}
                                </button>
                                <button onClick={() => handleSkip(10)} className="hover:text-stranger-red transition-all duration-300 focus:outline-none transform hover:scale-110">
                                    <FastForward size={20} className="fill-current opacity-80" />
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <div className="text-[10px] font-orbitron tracking-[0.2em] text-stranger-red px-3 py-1 border border-stranger-red/30 bg-stranger-red/5">
                                    {playingState === 'playing' ? 'FEED: ACTIVE' : 'FEED: STALLED'}
                                </div>
                                <button 
                                    onClick={() => onSeek && onSeek(currentTimestamp)} 
                                    className="text-[8px] font-orbitron tracking-widest text-gray-500 hover:text-white border border-gray-800 hover:border-white px-2 py-1 transition-all"
                                    title="Protocol: Force Sync"
                                >
                                    RE-SYNC
                                </button>
                            </div>
                        )}
                        
                        <div className="text-xs font-mono flex items-center gap-2 text-gray-400">
                            <span className="text-white">{formatTime(currentTime)}</span>
                            <span className="opacity-30">|</span>
                            <span>{formatTime(duration)}</span>
                        </div>

                        <div className="flex items-center gap-3 group/volume relative ml-2">
                            <button onClick={toggleMute} className="hover:text-stranger-red transition-all duration-300 focus:outline-none">
                                {isMuted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
                            </button>
                            <input 
                                type="range" 
                                min="0" 
                                max="1" 
                                step="0.05"
                                value={isMuted ? 0 : volume}
                                onChange={handleVolumeChange}
                                className="w-0 overflow-hidden transform origin-left group-hover/volume:w-24 transition-all duration-500 accent-stranger-red"
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-6">
                        <button className="hover:text-stranger-red transition-colors focus:outline-none opacity-40 cursor-not-allowed transform hover:scale-110">
                            <Settings size={22} />
                        </button>
                        <button onClick={toggleFullScreen} className="hover:text-stranger-red transition-all duration-300 focus:outline-none transform hover:scale-110">
                            <Maximize size={22} />
                        </button>
                    </div>
                </div>
            </div>

            {/* Retro HUD elements */}
            <div className="absolute top-4 left-4 pointer-events-none opacity-40 flex flex-col gap-1 z-10">
                <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-stranger-red animate-pulse"></div>
                    <span className="text-[8px] font-orbitron tracking-widest text-stranger-red">LIVE SIGNAL</span>
                </div>
                <span className="text-[8px] font-mono text-gray-500">REC: 00:00:00:00</span>
            </div>

            <div className="absolute top-4 right-4 pointer-events-none opacity-40 z-10">
                <span className="text-[8px] font-mono text-gray-500 uppercase tracking-widest">{isBroadcaster ? 'Admin Terminal 01' : 'Receiver Unit 04'}</span>
            </div>

            {/* Retro Scanline Overlay */}
            <div className="absolute inset-0 pointer-events-none opacity-[0.07] z-30">
                <div className="w-full h-full bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_4px,3px_100%]"></div>
            </div>
        </div>
    );
};

export default VideoPlayer;

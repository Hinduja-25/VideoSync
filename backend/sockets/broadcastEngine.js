// In-memory session store (per-room playback/broadcaster state)
const sessions = new Map();

const getSession = async (roomId) => sessions.get(roomId);

const updateSession = async (roomId, data) => {
    const current = sessions.get(roomId) || {};
    // Strip out undefined keys so we do not erase existing fields
    const sanitized = {};
    for (const [key, value] of Object.entries(data)) {
        if (value !== undefined) {
            sanitized[key] = value;
        }
    }
    const updated = { ...current, ...sanitized };
    sessions.set(roomId, updated);
    return updated;
};

const setupBroadcastEngine = async (io, socket) => {
    // --- WebSocket Listeners ---

    socket.on('join_room', async (data) => {
        const roomId = typeof data === 'object' ? data.roomId : data;
        const isBroadcaster = typeof data === 'object' ? data.isBroadcaster : false;
        const userId = typeof data === 'object' ? data.userId : null;

        socket.join(roomId);
        console.log(`[BROADCAST] User ${socket.id} joined room ${roomId} (broadcaster: ${isBroadcaster})`);
        
        // If broadcaster joins, record authority in session first
        if (isBroadcaster && userId) {
            await updateSession(roomId, { 
                broadcasterId: String(userId), 
                broadcasterSocketId: socket.id 
            });
        }

        // Notify other users in the room
        socket.to(roomId).emit('user_joined', { userId: socket.id });
        
        // Return current state to NEW joining client (Initial Sync)
        const state = await getSession(roomId);
        
        if (state && (state.videoUrl || state.timestamp !== undefined)) {
            // Compute real-time elapsed position if stream is currently playing
            let currentTimestamp = state.timestamp || 0;
            if (state.isPlaying && state.lastUpdateServerTime) {
                const elapsedSec = (Date.now() - state.lastUpdateServerTime) / 1000;
                currentTimestamp += elapsedSec;
            }

            socket.emit('sync_state', {
                videoUrl: state.videoUrl,
                timestamp: currentTimestamp,
                isPlaying: state.isPlaying ?? false,
                serverTime: Date.now(),
                viewers: io.sockets.adapter.rooms.get(roomId)?.size || 0
            });
            
            // If a WebRTC broadcast is already active, tell the new joiner
            if (!isBroadcaster && state.broadcasterSocketId) {
                socket.emit('broadcaster_live', { broadcasterId: state.broadcasterSocketId });
            }
        }

        // Broadcast updated viewer count
        io.to(roomId).emit('viewer_count', { 
            count: io.sockets.adapter.rooms.get(roomId)?.size || 0 
        });
    });

    socket.on('play_video', async (data) => {
        const { roomId, timestamp, url } = data;
        const update = { 
            isPlaying: true, 
            timestamp: Number(timestamp) || 0,
            lastUpdateServerTime: Date.now()
        };
        if (url) update.videoUrl = url;

        await updateSession(roomId, update);
        socket.to(roomId).emit('play_video', { 
            timestamp: Number(timestamp) || 0, 
            url,
            serverTime: Date.now()
        });
    });

    socket.on('pause_video', async (data) => {
        const { roomId, timestamp } = data;
        await updateSession(roomId, { 
            isPlaying: false, 
            timestamp: Number(timestamp) || 0,
            lastUpdateServerTime: Date.now()
        });
        socket.to(roomId).emit('pause_video', { 
            timestamp: Number(timestamp) || 0,
            serverTime: Date.now()
        });
    });

    socket.on('seek_video', async (data) => {
        const { roomId, timestamp } = data;
        await updateSession(roomId, { 
            timestamp: Number(timestamp) || 0,
            lastUpdateServerTime: Date.now()
        });
        socket.to(roomId).emit('seek_video', { 
            timestamp: Number(timestamp) || 0,
            serverTime: Date.now()
        });
    });

    // 2-3 SECOND SYNC HEARTBEAT (Pulse)
    socket.on('sync_pulse', async (data) => {
        const { roomId, timestamp, userId } = data;
        const session = await getSession(roomId);
        if (session && (!session.broadcasterId || String(session.broadcasterId) === String(userId))) {
            await updateSession(roomId, { 
                timestamp: Number(timestamp) || 0,
                lastUpdateServerTime: Date.now()
            });
            socket.to(roomId).emit('sync_time', { 
                serverTime: Number(timestamp) || 0,
                broadcastServerTime: Date.now()
            });
        }
    });

    // Handle immediate authoritative sync request
    socket.on('sync_request', async (data) => {
        if (!data || !data.roomId) return;
        const state = await getSession(data.roomId);
        if (state) {
            let currentTimestamp = state.timestamp || 0;
            if (state.isPlaying && state.lastUpdateServerTime) {
                const elapsedSec = (Date.now() - state.lastUpdateServerTime) / 1000;
                currentTimestamp += elapsedSec;
            }
            socket.emit('sync_state', {
                videoUrl: state.videoUrl,
                timestamp: currentTimestamp,
                isPlaying: state.isPlaying ?? false,
                serverTime: Date.now(),
                viewers: io.sockets.adapter.rooms.get(data.roomId)?.size || 0
            });
        }
    });

    socket.on('disconnecting', () => {
        socket.rooms.forEach(roomId => {
            const count = (io.sockets.adapter.rooms.get(roomId)?.size || 0) - 1;
            socket.to(roomId).emit('viewer_count', { count: Math.max(0, count) });
        });
    });
};

module.exports = setupBroadcastEngine;

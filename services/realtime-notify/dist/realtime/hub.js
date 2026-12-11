let ioInstance = null;
export function setSocketServer(io) {
    ioInstance = io;
}
export function emitToUser(userId, event, payload) {
    ioInstance?.to(`user:${userId}`).emit(event, payload);
}
export function emitToConversation(conversationId, event, payload) {
    ioInstance?.to(`conv:${conversationId}`).emit(event, payload);
}
//# sourceMappingURL=hub.js.map
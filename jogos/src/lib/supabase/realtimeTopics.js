// Helper puro (sem código de servidor) para nomes de tópicos Supabase Realtime
export function getPrivateViewTopic({ roomId, channelKey }) {
  return `bt:view:${roomId}:${channelKey}`;
}

export function getRoomPresenceTopic({ roomId }) {
  return `bt:presence:${roomId}`;
}

export function getRoomLobbyTopic({ roomId }) {
  return `bt:lobby:${roomId}`;
}

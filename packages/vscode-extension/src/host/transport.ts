/** Distinguish socket and JSON-RPC write/close failures from analyzer errors. */
export function transportFailed(error: unknown): boolean {
  const visited = new Set<Error>();
  while (error instanceof Error && !visited.has(error)) {
    visited.add(error);
    if ('code' in error) {
      switch (error.code) {
        case 'EPIPE':
        case 'ECONNRESET':
        case 'ERR_STREAM_DESTROYED':
        case 'ERR_SOCKET_CLOSED':
        case -32099: // JSON-RPC MessageWriteError
        case -32097: // JSON-RPC PendingResponseRejected
          return true;
        case 1:
        case 2:
          return error.constructor.name === 'ConnectionError';
      }
    }
    error = error.cause;
  }
  return false;
}

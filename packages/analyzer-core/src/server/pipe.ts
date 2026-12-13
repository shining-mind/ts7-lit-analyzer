import {AsyncLocalStorage} from 'node:async_hooks';
import {channel} from 'node:diagnostics_channel';
import {Socket} from 'node:net';
import {API} from 'typescript/async';

const opening = new AsyncLocalStorage<AbortController>();
const sockets = channel('net.client.socket');

/** The beta client has no close event and can leave an outstanding RPC pending
 * on EOF. Observe only the socket created in this handshake's async context. */
export async function openPipe(pipe: string) {
  const closed = new AbortController();
  const observe = (message: unknown) => {
    if (opening.getStore() !== closed) return;
    if (
      message &&
      typeof message === 'object' &&
      'socket' in message &&
      message.socket instanceof Socket
    ) {
      message.socket.once('close', () => closed.abort());
    }
  };

  sockets.subscribe(observe);
  try {
    const client = await opening.run(closed, () =>
      API.fromLSPConnection({pipe})
    );
    return {client, disconnected: closed.signal};
  } finally {
    sockets.unsubscribe(observe);
  }
}

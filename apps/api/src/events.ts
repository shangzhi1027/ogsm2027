import type { ServerResponse } from 'node:http';
import type { RealtimeEvent } from '@ogsmt/domain';

interface ClientEntry {
  res: ServerResponse;
  userId: string;
}

export class EventBroker {
  private readonly clients = new Set<ClientEntry>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(heartbeatMs = 25000) {
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        try {
          client.res.write(': ping\n\n');
        } catch {
          this.clients.delete(client);
        }
      }
    }, heartbeatMs);
    this.heartbeatTimer.unref?.();
  }

  subscribe(res: ServerResponse, userId: string): () => void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const entry: ClientEntry = { res, userId };
    this.clients.add(entry);

    return () => {
      this.clients.delete(entry);
    };
  }

  broadcast(event: RealtimeEvent): void {
    const payload = `event: ogsmt\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of this.clients) {
      try {
        client.res.write(payload);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.clients) {
      try {
        client.res.end();
      } catch {
        /* ignore */
      }
    }
    this.clients.clear();
  }
}

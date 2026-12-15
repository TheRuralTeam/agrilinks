import { describe, expect, it, vi } from 'vitest';
import {
  createQueuedFreightLocation,
  flushFreightLocationOutbox,
  type FreightLocationOutboxStore,
  type QueuedFreightLocation,
} from './freightLocationOutbox';

function createMemoryStore(): FreightLocationOutboxStore {
  const samples = new Map<string, QueuedFreightLocation>();
  return {
    async enqueue(sample) {
      samples.set(sample.sample_id, sample);
    },
    async list(loadId) {
      return [...samples.values()]
        .filter((sample) => sample.freight_load_id === loadId)
        .sort((left, right) => left.recorded_at.localeCompare(right.recorded_at));
    },
    async remove(sampleId) {
      samples.delete(sampleId);
    },
  };
}

function sample(sampleId: string, recordedAt: string): QueuedFreightLocation {
  return createQueuedFreightLocation({
    freight_load_id: 'load-1',
    latitude: -8.8,
    longitude: 13.2,
    accuracy_m: 8,
    speed_mps: null,
    heading_deg: null,
    recorded_at: recordedAt,
  }, sampleId);
}

describe('freightLocationOutbox', () => {
  it('creates a stable sample ID and preserves the exact payload', () => {
    const location = {
      freight_load_id: 'load-1',
      latitude: -8.8,
      longitude: 13.2,
      accuracy_m: 8,
      speed_mps: null,
      heading_deg: null,
      recorded_at: '2026-12-13T08:00:00.000Z',
    };

    expect(createQueuedFreightLocation(location, 'stable-id')).toEqual({
      ...location,
      sample_id: 'stable-id',
    });
  });

  it('flushes samples in capture order and removes them only after acknowledgement', async () => {
    const store = createMemoryStore();
    await store.enqueue(sample('later', '2026-12-13T08:00:30.000Z'));
    await store.enqueue(sample('earlier', '2026-12-13T08:00:00.000Z'));
    const send = vi.fn(async (_item: QueuedFreightLocation) => undefined);

    const acknowledged = await flushFreightLocationOutbox('load-1', store, send);

    expect(acknowledged).toBe(2);
    expect(send.mock.calls.map(([item]) => item.sample_id)).toEqual(['earlier', 'later']);
    expect(await store.list('load-1')).toEqual([]);
  });

  it('keeps the failed sample and all later samples for retry', async () => {
    const store = createMemoryStore();
    await store.enqueue(sample('one', '2026-12-13T08:00:00.000Z'));
    await store.enqueue(sample('two', '2026-12-13T08:00:15.000Z'));
    const send = vi.fn(async (item: QueuedFreightLocation) => {
      if (item.sample_id === 'two') throw new Error('network timeout');
    });

    await expect(flushFreightLocationOutbox('load-1', store, send)).rejects.toThrow('network timeout');

    expect((await store.list('load-1')).map((item) => item.sample_id)).toEqual(['two']);
  });

  it('does not send or delete samples belonging to another load', async () => {
    const store = createMemoryStore();
    await store.enqueue(sample('load-one', '2026-12-13T08:00:00.000Z'));
    await store.enqueue({
      ...sample('load-two', '2026-12-13T08:00:01.000Z'),
      freight_load_id: 'load-2',
    });
    const send = vi.fn(async () => undefined);

    await flushFreightLocationOutbox('load-1', store, send);

    expect(send).toHaveBeenCalledTimes(1);
    expect((await store.list('load-2')).map((item) => item.sample_id)).toEqual(['load-two']);
  });
});

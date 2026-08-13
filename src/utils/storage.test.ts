import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockChain, mockFrom, mockLogger } = vi.hoisted(() => {
  const mockChain: Record<string, ReturnType<typeof vi.fn>> = {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    eq: vi.fn(),
    neq: vi.fn(),
    not: vi.fn(),
    or: vi.fn(),
    gt: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    single: vi.fn(),
  };
  for (const key of Object.keys(mockChain)) {
    mockChain[key].mockReturnValue(mockChain);
  }
  const mockFrom = vi.fn(() => mockChain);
  const mockLogger = { info: vi.fn(), error: vi.fn() };
  return { mockChain, mockFrom, mockLogger };
});

const mockStorageBucket = {
  upload: vi.fn().mockResolvedValue({ error: null }),
  getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: 'https://storage.test/photo.jpg' } }),
  remove: vi.fn().mockResolvedValue({ error: null }),
  list: vi.fn().mockResolvedValue({ data: [], error: null }),
};

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: mockFrom,
    storage: { from: () => mockStorageBucket },
  },
}));

vi.mock('./logger', () => ({
  logger: mockLogger,
}));

import { storage, generateId } from './storage';

const MOCK_KEYS = ['select', 'insert', 'update', 'delete', 'eq', 'neq', 'not', 'or', 'gt', 'order', 'limit', 'single'];

function resetChain() {
  delete (mockChain as Record<string, unknown>).then;
  for (const key of MOCK_KEYS) {
    mockChain[key].mockReturnValue(mockChain);
  }
}

function resolveChain(data: unknown = null, error: unknown = null) {
  resetChain();
  Object.assign(mockChain, {
    then: (resolve: (v: unknown) => void) => {
      const result = { data, error };
      resolve(result);
      return Promise.resolve(result);
    },
  });
}

// Resolve consecutive awaited queries with different results (last one repeats)
function resolveChainSeq(results: Array<{ data?: unknown; error?: unknown }>) {
  resetChain();
  const queue = [...results];
  Object.assign(mockChain, {
    then: (resolve: (v: unknown) => void) => {
      const next = queue.length > 1 ? queue.shift()! : queue[0];
      const result = { data: next.data ?? null, error: next.error ?? null };
      resolve(result);
      return Promise.resolve(result);
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetChain();
});

describe('generateId', () => {
  it('returns a string', () => {
    expect(typeof generateId()).toBe('string');
  });

  it('returns unique values', () => {
    const ids = new Set(Array.from({ length: 10 }, generateId));
    expect(ids.size).toBe(10);
  });
});

describe('storage.isAuthenticated / setAuthenticated / logout', () => {
  it('defaults to not authenticated', () => {
    expect(storage.isAuthenticated()).toBe(false);
  });

  it('sets authenticated state', () => {
    storage.setAuthenticated(true);
    expect(storage.isAuthenticated()).toBe(true);
  });

  it('logout clears auth', () => {
    storage.setAuthenticated(true);
    storage.logout();
    expect(storage.isAuthenticated()).toBe(false);
  });
});

describe('storage - Timeline CRUD', () => {
  const entry = {
    id: 'entry-1',
    date: '2024-01-01',
    title: 'Test',
    description: 'desc',
    photos: ['data:image/jpeg;base64,abc'],
  };

  it('addTimelineEntry uploads data: photos and inserts URL array', async () => {
    resolveChain(null, null);
    await storage.addTimelineEntry(entry);

    expect(mockFrom).toHaveBeenCalledWith('timeline_entries');
    expect(mockChain.insert).toHaveBeenCalledWith({
      id: 'entry-1',
      date: '2024-01-01',
      title: 'Test',
      description: 'desc',
      photos: ['https://storage.test/photo.jpg'],
    });
    expect(mockLogger.info).toHaveBeenCalledWith('timeline.add', expect.any(String), expect.objectContaining({ id: 'entry-1' }));
  });

  it('addTimelineEntry uploads each photo under the entry prefix', async () => {
    resolveChain(null, null);
    await storage.addTimelineEntry({ ...entry, photos: ['data:image/jpeg;base64,aaa', 'data:image/jpeg;base64,bbb'] });

    expect(mockStorageBucket.upload).toHaveBeenCalledTimes(2);
    for (const call of mockStorageBucket.upload.mock.calls) {
      expect(call[0]).toMatch(/^entry-1\/[\w-]+\.jpg$/);
    }
    const [first, second] = mockStorageBucket.upload.mock.calls;
    expect(first[0]).not.toBe(second[0]);
  });

  it('addTimelineEntry throws on error', async () => {
    resolveChain(null, { message: 'insert failed', code: '23505' });
    await expect(storage.addTimelineEntry(entry)).rejects.toThrow('Failed to add timeline entry');
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it('updateTimelineEntry keeps existing URLs and uploads only new data: photos', async () => {
    resolveChain(null, null);
    await storage.updateTimelineEntry({
      ...entry,
      photos: ['https://existing.test/old.jpg', 'data:image/jpeg;base64,new'],
    });

    expect(mockStorageBucket.upload).toHaveBeenCalledTimes(1);
    expect(mockChain.update).toHaveBeenCalledWith({
      date: '2024-01-01',
      title: 'Test',
      description: 'desc',
      photos: ['https://existing.test/old.jpg', 'https://storage.test/photo.jpg'],
      photo: null,
    });
    expect(mockChain.eq).toHaveBeenCalledWith('id', 'entry-1');
  });

  it('updateTimelineEntry clears the legacy photo column', async () => {
    resolveChain(null, null);
    await storage.updateTimelineEntry({ ...entry, photos: [] });
    expect(mockChain.update).toHaveBeenCalledWith(expect.objectContaining({ photo: null }));
  });

  it('updateTimelineEntry deletes storage files for photos removed in the edit', async () => {
    const keepUrl = 'https://x.test/storage/v1/object/public/photos/entry-1/keep.jpg';
    const oldUrl = 'https://x.test/storage/v1/object/public/photos/entry-1/old.jpg';
    resolveChain({ photos: [oldUrl, keepUrl] }, null);

    await storage.updateTimelineEntry({ ...entry, photos: [keepUrl] });

    expect(mockStorageBucket.remove).toHaveBeenCalledWith(['entry-1/old.jpg']);
  });

  it('updateTimelineEntry throws on error', async () => {
    resolveChain(null, { message: 'update failed', code: '' });
    await expect(storage.updateTimelineEntry(entry)).rejects.toThrow('Failed to update timeline entry');
  });

  it('deleteTimelineEntry calls supabase delete + eq', async () => {
    resolveChain(null, null);
    await storage.deleteTimelineEntry('entry-1');

    expect(mockChain.delete).toHaveBeenCalled();
    expect(mockChain.eq).toHaveBeenCalledWith('id', 'entry-1');
  });

  it('deleteTimelineEntry removes stored photos including legacy path', async () => {
    resolveChain(null, null);
    mockStorageBucket.list.mockResolvedValueOnce({ data: [{ name: 'p1.jpg' }, { name: 'p2.jpg' }], error: null });
    await storage.deleteTimelineEntry('entry-1');

    expect(mockStorageBucket.list).toHaveBeenCalledWith('entry-1');
    expect(mockStorageBucket.remove).toHaveBeenCalledWith(['entry-1/p1.jpg', 'entry-1/p2.jpg', 'entry-1.jpg']);
  });

  it('deleteTimelineEntry throws on error', async () => {
    resolveChain(null, { message: 'delete failed', code: '' });
    await expect(storage.deleteTimelineEntry('entry-1')).rejects.toThrow('Failed to delete timeline entry');
  });

  it('deleteTimelineEntry does not touch Storage when the DB delete fails', async () => {
    resolveChain(null, { message: 'delete failed', code: '' });
    await expect(storage.deleteTimelineEntry('entry-1')).rejects.toThrow();
    expect(mockStorageBucket.list).not.toHaveBeenCalled();
    expect(mockStorageBucket.remove).not.toHaveBeenCalled();
  });

  it('addTimelineEntry stores empty array when no photos', async () => {
    resolveChain(null, null);
    await storage.addTimelineEntry({ ...entry, photos: undefined });
    expect(mockChain.insert).toHaveBeenCalledWith(expect.objectContaining({ photos: [] }));
  });
});

describe('storage - Timeline photos', () => {
  it('getTimelineEntryPhotos returns the photos array', async () => {
    resolveChain({ photos: ['url1', 'url2'], photo: null }, null);
    const photos = await storage.getTimelineEntryPhotos('entry-1');
    expect(photos).toEqual(['url1', 'url2']);
  });

  it('getTimelineEntryPhotos falls back to legacy photo column', async () => {
    resolveChain({ photos: [], photo: 'legacy-url' }, null);
    const photos = await storage.getTimelineEntryPhotos('entry-1');
    expect(photos).toEqual(['legacy-url']);
  });

  it('getTimelineEntryPhotos throws on fetch error so callers can tell "failed" from "no photos"', async () => {
    resolveChain(null, { message: 'network down' });
    await expect(storage.getTimelineEntryPhotos('entry-1')).rejects.toThrow('Failed to fetch photos');
  });

  it('syncTimeline detects photos via photos array or legacy photo column', async () => {
    const entries = [{ id: '1', date: '2024-01-01', title: 'T', description: '' }];
    resolveChain(entries, null);
    const result = await storage.syncTimeline();

    expect(mockChain.or).toHaveBeenCalledWith('photos.neq.[],photo.not.is.null');
    expect(result[0].hasPhoto).toBe(true);
  });

  it('syncTimeline does not persist the cache when the photo probe fails', async () => {
    const entries = [{ id: '1', date: '2024-01-01', title: 'T', description: '' }];
    resolveChainSeq([
      { data: entries },
      { error: { message: 'probe down' } },
    ]);
    const result = await storage.syncTimeline();

    // Entries still returned so the UI isn't empty, but the poisoned
    // hasPhoto:false result must not be cached with a fresh lastSyncTime
    expect(result).toHaveLength(1);
    const cacheWrites = (localStorage.setItem as ReturnType<typeof vi.fn>).mock.calls
      .filter(([key]) => key === 'lejla_cache_timeline');
    expect(cacheWrites).toHaveLength(0);
  });
});

describe('storage - Letters CRUD', () => {
  const letter = {
    id: 'letter-1',
    title: 'Love',
    content: 'I love you',
    isOpened: false,
    createdAt: '2024-01-01T00:00:00Z',
  };

  it('addLetter calls supabase insert', async () => {
    resolveChain(null, null);
    await storage.addLetter(letter);

    expect(mockFrom).toHaveBeenCalledWith('letters');
    expect(mockChain.insert).toHaveBeenCalledWith({
      id: 'letter-1',
      title: 'Love',
      content: 'I love you',
      is_opened: false,
      created_at: '2024-01-01T00:00:00Z',
    });
  });

  it('addLetter throws on error', async () => {
    resolveChain(null, { message: 'fail', code: '' });
    await expect(storage.addLetter(letter)).rejects.toThrow('Failed to add letter');
  });

  it('updateLetter calls supabase update', async () => {
    resolveChain(null, null);
    await storage.updateLetter({ ...letter, isOpened: true });

    expect(mockChain.update).toHaveBeenCalledWith({
      title: 'Love',
      content: 'I love you',
      is_opened: true,
    });
    expect(mockChain.eq).toHaveBeenCalledWith('id', 'letter-1');
  });

  it('deleteLetter calls supabase delete', async () => {
    resolveChain(null, null);
    await storage.deleteLetter('letter-1');
    expect(mockChain.delete).toHaveBeenCalled();
    expect(mockChain.eq).toHaveBeenCalledWith('id', 'letter-1');
  });

  it('deleteLetter throws on error', async () => {
    resolveChain(null, { message: 'fail', code: '' });
    await expect(storage.deleteLetter('letter-1')).rejects.toThrow('Failed to delete letter');
  });
});

describe('storage - Flowers CRUD', () => {
  const flower = {
    id: 'flower-1',
    message: 'You are beautiful',
    isBloomed: false,
    type: 'rose' as const,
  };

  it('addFlower calls supabase insert', async () => {
    resolveChain(null, null);
    await storage.addFlower(flower);

    expect(mockFrom).toHaveBeenCalledWith('flowers');
    expect(mockChain.insert).toHaveBeenCalledWith({
      id: 'flower-1',
      message: 'You are beautiful',
      is_bloomed: false,
      type: 'rose',
    });
  });

  it('addFlower throws on error', async () => {
    resolveChain(null, { message: 'fail', code: '' });
    await expect(storage.addFlower(flower)).rejects.toThrow('Failed to add flower');
  });

  it('updateFlower calls supabase update', async () => {
    resolveChain(null, null);
    await storage.updateFlower({ ...flower, isBloomed: true });

    expect(mockChain.update).toHaveBeenCalledWith({
      message: 'You are beautiful',
      is_bloomed: true,
      type: 'rose',
    });
  });

  it('deleteFlower calls supabase delete', async () => {
    resolveChain(null, null);
    await storage.deleteFlower('flower-1');
    expect(mockChain.delete).toHaveBeenCalled();
  });

  it('deleteFlower throws on error', async () => {
    resolveChain(null, { message: 'fail', code: '' });
    await expect(storage.deleteFlower('flower-1')).rejects.toThrow('Failed to delete flower');
  });
});

describe('storage - Password', () => {
  it('getPassword returns password from supabase', async () => {
    resolveChain({ password_hash: 'secret123' }, null);
    const pw = await storage.getPassword();
    expect(pw).toBe('secret123');
  });

  it('getPassword returns empty string on error', async () => {
    resolveChain(null, { message: 'not found' });
    const pw = await storage.getPassword();
    expect(pw).toBe('');
  });

  it('setPassword deletes old and inserts new', async () => {
    resolveChain(null, null);
    await storage.setPassword('newpass');

    expect(mockFrom).toHaveBeenCalledWith('app_settings');
    expect(mockChain.insert).toHaveBeenCalledWith({ password_hash: 'newpass' });
  });
});

describe('storage - Caching', () => {
  it('getCachedTimeline returns null when empty', () => {
    expect(storage.getCachedTimeline()).toBeNull();
  });

  it('getCachedLetters returns null when empty', () => {
    expect(storage.getCachedLetters()).toBeNull();
  });

  it('getCachedFlowers returns null when empty', () => {
    expect(storage.getCachedFlowers()).toBeNull();
  });

  it('syncTimeline caches results under the v2 key', async () => {
    const entries = [{ id: '1', date: '2024-01-01', title: 'T', description: '' }];
    resolveChain(entries, null);
    await storage.syncTimeline();
    const keys = (localStorage.setItem as ReturnType<typeof vi.fn>).mock.calls.map(([k]) => k);
    expect(keys).toContain('lejla_cache_timeline_v2');
  });

  it('syncTimeline falls back to cache on error', async () => {
    localStorage.setItem('lejla_cache_timeline_v2', JSON.stringify({ data: [{ id: 'cached' }], lastSyncTime: '2024-01-01T00:00:00Z' }));
    resolveChain(null, { message: 'network error', code: '' });
    const result = await storage.syncTimeline();
    expect(result).toEqual([{ id: 'cached' }]);
  });

  it('getCachedTimeline reads old plain-array cache format', () => {
    localStorage.setItem('lejla_cache_timeline_v2', JSON.stringify([{ id: '1' }]));
    expect(storage.getCachedTimeline()).toEqual([{ id: '1' }]);
  });

  it('syncTimeline uses cache when no changes detected', async () => {
    const cached = [{ id: '1', date: '2024-01-01', title: 'T', description: '', hasPhoto: false }];
    const syncTime = '2024-06-01T00:00:00Z';
    localStorage.setItem('lejla_cache_timeline_v2', JSON.stringify({ data: cached, lastSyncTime: syncTime }));

    // Metadata query returns same ID with older updated_at
    resolveChain([{ id: '1', updated_at: '2024-05-01T00:00:00Z' }], null);
    const result = await storage.syncTimeline();
    expect(result).toEqual(cached);
    // Should NOT have called select for the delta (only metadata query)
    expect(mockChain.gt).not.toHaveBeenCalled();
  });

  it('syncTimeline ignores a pre-multi-photo v1 cache and drops it', async () => {
    // A v1 cache may carry hasPhoto flags computed by the old photo-column
    // probe (e.g. hasPhoto:false for a photos-array entry) — it must not
    // short-circuit the sync
    const poisoned = [{ id: '1', date: '2024-01-01', title: 'T', description: '', hasPhoto: false }];
    localStorage.setItem('lejla_cache_timeline', JSON.stringify({ data: poisoned, lastSyncTime: '2024-06-01T00:00:00Z' }));

    const entries = [{ id: '1', date: '2024-01-01', title: 'T', description: '' }];
    resolveChain(entries, null);
    const result = await storage.syncTimeline();

    expect(result[0].hasPhoto).toBe(true); // full fetch with the new probe, not the poisoned cache
    expect(localStorage.removeItem).toHaveBeenCalledWith('lejla_cache_timeline');
  });
});

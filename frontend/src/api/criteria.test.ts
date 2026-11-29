// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCriterion, deleteCriterion, getCriteria, updateCriterion } from './criteria';

describe('api/criteria', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches, creates, updates, and soft-archives review criteria', async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ criteria: [{ id: 1, kind: 'process', name: 'Clean Location' }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: 'ok', criterion: { id: 9, kind: 'exit', name: 'Target Hold' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: 'ok', criterion: { id: 9, kind: 'exit', name: 'Structure Hold' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: 'ok', archived_id: 9 }),
      });

    vi.stubGlobal('fetch', mockFetch);

    const list = await getCriteria('process');
    expect(list.criteria).toHaveLength(1);
    expect(mockFetch).toHaveBeenNthCalledWith(1, '/api/criteria?kind=process', { signal: undefined });

    const created = await createCriterion({ kind: 'exit', name: 'Target Hold', description: 'Hold' });
    expect(created.criterion.id).toBe(9);

    const updated = await updateCriterion(9, { name: 'Structure Hold' });
    expect(updated.criterion.name).toBe('Structure Hold');

    const archived = await deleteCriterion(9);
    expect(archived.archived_id).toBe(9);
  });
});

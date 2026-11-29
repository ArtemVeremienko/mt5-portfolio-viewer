import { fetchJson } from './client';
import type { ReviewCriterion, ReviewCriterionKind } from '../types';

export function getCriteria(
  kind?: ReviewCriterionKind,
  includeInactive = false,
  signal?: AbortSignal
): Promise<{ criteria: ReviewCriterion[] }> {
  const params = new URLSearchParams();
  if (kind) params.set('kind', kind);
  if (includeInactive) params.set('include_inactive', 'true');
  const qs = params.toString() ? `?${params.toString()}` : '';
  return fetchJson<{ criteria: ReviewCriterion[] }>(`/api/criteria${qs}`, { signal });
}

export function createCriterion(payload: {
  kind: ReviewCriterionKind;
  name: string;
  description?: string;
  sort_order?: number;
}): Promise<{ status: string; criterion: ReviewCriterion }> {
  return fetchJson<{ status: string; criterion: ReviewCriterion }>('/api/criteria', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateCriterion(
  criterionId: number,
  payload: { name?: string; description?: string; sort_order?: number }
): Promise<{ status: string; criterion: ReviewCriterion }> {
  return fetchJson<{ status: string; criterion: ReviewCriterion }>(`/api/criteria/${criterionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteCriterion(
  criterionId: number
): Promise<{ status: string; archived_id: number; kind: string; name: string }> {
  return fetchJson<{ status: string; archived_id: number; kind: string; name: string }>(
    `/api/criteria/${criterionId}`,
    { method: 'DELETE' }
  );
}

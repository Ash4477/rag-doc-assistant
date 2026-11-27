import type { ChatResponse, DocumentRecord } from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  async listDocuments(): Promise<DocumentRecord[]> {
    return (await request<{ documents: DocumentRecord[] }>('/api/documents')).documents;
  },

  async uploadDocument(file: File): Promise<DocumentRecord> {
    const form = new FormData();
    form.append('file', file);
    return (await request<{ document: DocumentRecord }>('/api/documents', { method: 'POST', body: form })).document;
  },

  deleteDocument(id: string): Promise<void> {
    return request<void>(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  ask(question: string, documentIds: string[]): Promise<ChatResponse> {
    return request<ChatResponse>('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question, documentIds: documentIds.length ? documentIds : undefined }),
    });
  },
};

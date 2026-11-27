<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api } from './api';
import ChatPanel from './components/ChatPanel.vue';
import DocumentLibrary from './components/DocumentLibrary.vue';
import type { DocumentRecord } from './types';

const documents = ref<DocumentRecord[]>([]);
const selectedIds = ref<string[]>([]);
const uploading = ref<string[]>([]);
const error = ref<string | null>(null);
let pollTimer: ReturnType<typeof setTimeout> | undefined;

const hasReadyDocuments = computed(() => documents.value.some((d) => d.status === 'ready'));

async function refresh() {
  try {
    documents.value = await api.listDocuments();
    const ready = new Set(documents.value.filter((d) => d.status === 'ready').map((d) => d.id));
    selectedIds.value = selectedIds.value.filter((id) => ready.has(id));
  } catch (err) {
    error.value = (err as Error).message;
  }
  // Poll while anything is still being chunked/embedded.
  clearTimeout(pollTimer);
  if (documents.value.some((d) => d.status === 'processing')) pollTimer = setTimeout(refresh, 1500);
}

async function upload(files: File[]) {
  error.value = null;
  for (const file of files) {
    uploading.value.push(file.name);
    try {
      await api.uploadDocument(file);
    } catch (err) {
      error.value = `${file.name}: ${(err as Error).message}`;
    } finally {
      uploading.value = uploading.value.filter((n) => n !== file.name);
    }
    await refresh();
  }
}

async function remove(id: string) {
  try {
    await api.deleteDocument(id);
  } catch (err) {
    error.value = (err as Error).message;
  }
  await refresh();
}

onMounted(refresh);
onBeforeUnmount(() => clearTimeout(pollTimer));
</script>

<template>
  <div class="layout">
    <header class="topbar">
      <h1>Document Q&amp;A Assistant</h1>
      <span class="muted">RAG over your PDFs · pgvector · Redis · n8n</span>
    </header>
    <main class="grid">
      <DocumentLibrary
        v-model:selected-ids="selectedIds"
        :documents="documents"
        :uploading="uploading"
        :error="error"
        @upload="upload"
        @remove="remove"
      />
      <ChatPanel :selected-ids="selectedIds" :has-documents="hasReadyDocuments" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { DocumentRecord } from '../types';

const props = defineProps<{
  documents: DocumentRecord[];
  selectedIds: string[];
  uploading: string[];
  error: string | null;
}>();

const emit = defineEmits<{
  upload: [files: File[]];
  remove: [id: string];
  'update:selectedIds': [ids: string[]];
}>();

const dragging = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

function onDrop(event: DragEvent) {
  dragging.value = false;
  const files = [...(event.dataTransfer?.files ?? [])];
  if (files.length) emit('upload', files);
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  if (files.length) emit('upload', files);
  input.value = '';
}

function toggle(id: string) {
  const ids = props.selectedIds.includes(id)
    ? props.selectedIds.filter((x) => x !== id)
    : [...props.selectedIds, id];
  emit('update:selectedIds', ids);
}

function confirmRemove(doc: DocumentRecord) {
  if (window.confirm(`Delete "${doc.title}" and its ${doc.chunkCount} chunks?`)) emit('remove', doc.id);
}
</script>

<template>
  <section class="library">
    <header class="panel-header">
      <h2>Documents</h2>
      <span class="muted">{{ documents.length }} total</span>
    </header>

    <div
      class="dropzone"
      :class="{ dragging }"
      role="button"
      tabindex="0"
      @click="fileInput?.click()"
      @keydown.enter.prevent="fileInput?.click()"
      @keydown.space.prevent="fileInput?.click()"
      @dragenter.prevent="dragging = true"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <strong>Drop PDFs here</strong>
      <span class="muted">or click to choose files</span>
      <input ref="fileInput" type="file" accept="application/pdf,.pdf,.txt,.md" multiple hidden @change="onPick" />
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-for="name in uploading" :key="name" class="muted uploading">Uploading {{ name }}…</p>

    <p v-if="documents.length" class="muted hint">
      {{ selectedIds.length ? `Chat limited to ${selectedIds.length} selected` : 'Chat searches all ready documents' }}
    </p>

    <ul class="doc-list">
      <li v-for="doc in documents" :key="doc.id" class="doc" :class="doc.status">
        <label class="doc-main">
          <input
            type="checkbox"
            :checked="selectedIds.includes(doc.id)"
            :disabled="doc.status !== 'ready'"
            @change="toggle(doc.id)"
          />
          <span>
            <span class="doc-title">{{ doc.title }}</span>
            <span class="muted doc-meta">
              {{ doc.pageCount }} pages · {{ doc.chunkCount }} chunks · {{ doc.source }}
            </span>
            <span v-if="doc.error" class="error doc-meta">{{ doc.error }}</span>
          </span>
        </label>
        <span class="badge" :class="doc.status">{{ doc.status }}</span>
        <button class="icon" :aria-label="`Delete ${doc.title}`" title="Delete" @click="confirmRemove(doc)">×</button>
      </li>
    </ul>

    <p v-if="!documents.length" class="muted empty">
      No documents yet. Upload <code>samples/acme-remote-work-policy.pdf</code> to try it.
    </p>
  </section>
</template>

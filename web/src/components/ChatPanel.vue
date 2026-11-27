<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { api } from '../api';
import type { ChatMessage } from '../types';
import AnswerMessage from './AnswerMessage.vue';

const props = defineProps<{ selectedIds: string[]; hasDocuments: boolean }>();

const messages = ref<ChatMessage[]>([]);
const question = ref('');
const pending = ref(false);
const scroller = ref<HTMLElement | null>(null);
let nextId = 1;

const suggestions = [
  'How many days per week can employees work remotely?',
  'How much is the home office stipend?',
  'What security rules apply to laptops?',
];

async function scrollToEnd() {
  await nextTick();
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: 'smooth' });
}

async function send(text = question.value) {
  const q = text.trim();
  if (q.length < 3 || pending.value) return;
  messages.value.push({ id: nextId++, role: 'user', text: q });
  question.value = '';
  pending.value = true;
  void scrollToEnd();
  try {
    const response = await api.ask(q, props.selectedIds);
    messages.value.push({ id: nextId++, role: 'assistant', text: response.answer, response });
  } catch (err) {
    messages.value.push({ id: nextId++, role: 'assistant', text: (err as Error).message, error: true });
  } finally {
    pending.value = false;
    void scrollToEnd();
  }
}
</script>

<template>
  <section class="chat">
    <header class="panel-header">
      <h2>Ask your documents</h2>
      <span class="muted">answers cite the page they came from</span>
    </header>

    <div ref="scroller" class="messages" aria-live="polite">
      <div v-if="!messages.length" class="welcome">
        <p class="muted">
          {{ hasDocuments ? 'Try one of these:' : 'Upload a document first, then try:' }}
        </p>
        <button v-for="s in suggestions" :key="s" class="suggestion" :disabled="!hasDocuments" @click="send(s)">
          {{ s }}
        </button>
      </div>

      <div v-for="m in messages" :key="m.id" class="message" :class="[m.role, { error: m.error }]">
        <AnswerMessage v-if="m.response" :response="m.response" />
        <p v-else>{{ m.text }}</p>
      </div>

      <div v-if="pending" class="message assistant pending">Searching documents…</div>
    </div>

    <form class="composer" @submit.prevent="send()">
      <input
        v-model="question"
        type="text"
        placeholder="Ask a question about your documents"
        aria-label="Question"
        maxlength="2000"
        :disabled="pending"
      />
      <button type="submit" :disabled="pending || question.trim().length < 3">Ask</button>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { splitAnswer } from '../citations';
import type { ChatResponse, Citation } from '../types';

const props = defineProps<{ response: ChatResponse }>();

const segments = computed(() => splitAnswer(props.response.answer, props.response.citations));
const active = ref<Citation | null>(null);

function toggle(citation: Citation) {
  active.value = active.value?.chunkId === citation.chunkId ? null : citation;
}

function pages(c: Citation) {
  return c.pageEnd > c.page ? `pages ${c.page}–${c.pageEnd}` : `page ${c.page}`;
}
</script>

<template>
  <div class="answer">
    <p class="answer-text">
      <template v-for="(segment, i) in segments" :key="i">
        <span v-if="segment.kind === 'text'">{{ segment.text }}</span>
        <button
          v-else
          class="chip"
          :class="{ active: active?.chunkId === segment.citation.chunkId }"
          :title="segment.label"
          :aria-expanded="active?.chunkId === segment.citation.chunkId"
          @click="toggle(segment.citation)"
        >
          {{ segment.number }} · p.{{ segment.citation.page }}
        </button>
      </template>
    </p>

    <aside v-if="active" class="source">
      <header>
        <strong>{{ active.title }}</strong>
        <span class="muted">{{ pages(active) }} · similarity {{ active.score.toFixed(3) }}</span>
      </header>
      <blockquote>{{ active.text }}</blockquote>
    </aside>

    <div v-if="response.citations.length" class="sources-row">
      <span class="muted">Sources:</span>
      <button
        v-for="(c, i) in response.citations"
        :key="c.chunkId"
        class="chip subtle"
        :class="{ active: active?.chunkId === c.chunkId }"
        @click="toggle(c)"
      >
        {{ i + 1 }} · {{ c.title }} p.{{ c.page }}
      </button>
    </div>

    <footer class="meta">
      <span v-if="!response.grounded" class="warn">not grounded in sources</span>
      <span :class="['cache', response.cache.answer]">answer cache: {{ response.cache.answer }}</span>
      <span :class="['cache', response.cache.questionEmbedding]">embedding cache: {{ response.cache.questionEmbedding }}</span>
      <span>{{ response.timingMs }} ms</span>
      <span>{{ response.provider.llm }}</span>
    </footer>
  </div>
</template>

-- Documents and their embedded chunks. Requires the pgvector extension (pgvector/pgvector:pg16 image).
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  filename        text NOT NULL,
  source          text NOT NULL DEFAULT 'upload',          -- upload | gdrive | rss | url ...
  mime_type       text NOT NULL,
  content_hash    text NOT NULL,                            -- sha256 of the original bytes
  embedding_model text NOT NULL,                            -- vectors are only comparable within one model
  status          text NOT NULL DEFAULT 'processing'
                  CHECK (status IN ('processing', 'ready', 'failed')),
  error           text,
  page_count      integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  -- Re-ingesting the same file (e.g. an n8n retry) is idempotent.
  UNIQUE (content_hash, embedding_model)
);

CREATE TABLE chunks (
  id             bigserial PRIMARY KEY,
  document_id    uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  chunk_index    integer NOT NULL,
  page_start     integer NOT NULL,
  page_end       integer NOT NULL,
  content        text NOT NULL,
  content_hash   text NOT NULL,
  token_estimate integer NOT NULL,
  -- Dimension must match EMBEDDING_DIM (OpenAI text-embedding-3-* are requested at 1536; the mock uses 1536 too).
  embedding      vector(1536) NOT NULL,
  UNIQUE (document_id, chunk_index),
  CHECK (page_end >= page_start)
);

CREATE INDEX chunks_document_id_idx ON chunks (document_id);

-- Approximate nearest-neighbour index for cosine distance (the `<=>` operator).
CREATE INDEX chunks_embedding_hnsw_idx ON chunks
  USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

CREATE INDEX documents_created_at_idx ON documents (created_at DESC);

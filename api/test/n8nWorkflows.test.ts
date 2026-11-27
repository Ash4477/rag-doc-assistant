import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { INGEST_SECRET_HEADER } from '../src/routes/ingest.js';

interface N8nNode {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
}
interface N8nWorkflow {
  name: string;
  nodes: N8nNode[];
  connections: Record<string, { main: { node: string; type: string; index: number }[][] }>;
  settings: Record<string, unknown>;
}

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../n8n/workflows');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

describe('n8n workflow exports', () => {
  it('ships both workflows', () => {
    expect(files.sort()).toEqual(['gdrive-pdf-ingest.json', 'scheduled-url-ingest.json']);
  });

  for (const file of files) {
    describe(file, () => {
      const workflow = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as N8nWorkflow;
      const names = new Set(workflow.nodes.map((n) => n.name));

      it('has well-formed nodes with unique names and ids', () => {
        expect(workflow.name).toBeTruthy();
        expect(names.size).toBe(workflow.nodes.length);
        expect(new Set(workflow.nodes.map((n) => n.id)).size).toBe(workflow.nodes.length);
        for (const node of workflow.nodes) {
          expect(node.type).toMatch(/^n8n-nodes-base\.[a-zA-Z]+$/);
          expect(typeof node.typeVersion).toBe('number');
          expect(node.position).toHaveLength(2);
          expect(node.parameters).toBeTypeOf('object');
          expect(node).not.toHaveProperty('credentials'); // left blank for the importer to fill in
        }
      });

      it('only connects existing nodes and starts from exactly one trigger', () => {
        const targets = new Set<string>();
        for (const [source, outputs] of Object.entries(workflow.connections)) {
          expect(names.has(source)).toBe(true);
          for (const connection of outputs.main.flat()) {
            expect(names.has(connection.node)).toBe(true);
            targets.add(connection.node);
          }
        }
        const roots = workflow.nodes.filter((n) => !targets.has(n.name));
        expect(roots).toHaveLength(1);
        expect(roots[0]!.type).toMatch(/Trigger$/);
      });

      it('posts to /api/ingest/url with the shared-secret header', () => {
        const http = workflow.nodes.find((n) => n.type === 'n8n-nodes-base.httpRequest')!;
        expect(http.parameters.method).toBe('POST');
        expect(http.parameters.url).toContain('/api/ingest/url');
        const headers = (http.parameters.headerParameters as { parameters: { name: string }[] }).parameters;
        expect(headers.map((h) => h.name)).toContain(INGEST_SECRET_HEADER);
      });
    });
  }
});

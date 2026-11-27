import { describe, expect, it } from 'vitest';
import {
  citationLabel,
  cleanTitle,
  extractCitations,
  stripUnknownMarkers,
  toCitation,
} from '../src/lib/citations.js';
import { buildUserPrompt } from '../src/lib/prompt.js';
import type { Citation } from '../src/types.js';

const policyP1 = toCitation({
  chunkId: '1',
  documentId: 'doc-a',
  title: 'Remote Work Policy.pdf',
  chunkIndex: 0,
  pageStart: 1,
  pageEnd: 1,
  text: 'Employees may work remotely up to three days per week.',
  score: 0.812345,
});
const policyP2to3 = toCitation({
  chunkId: '2',
  documentId: 'doc-a',
  title: 'Remote Work Policy.pdf',
  chunkIndex: 3,
  pageStart: 2,
  pageEnd: 3,
  text: 'Stipend of 750 USD. Laptops must use the VPN.',
  score: 0.7,
});
const handbookP3 = toCitation({
  chunkId: '3',
  documentId: 'doc-b',
  title: 'Handbook [v2]',
  chunkIndex: 1,
  pageStart: 3,
  pageEnd: 3,
  text: 'Vacation is 25 days.',
  score: 0.6,
});
const sources: Citation[] = [policyP1, policyP2to3, handbookP3];

describe('citation formatting', () => {
  it('formats single-page and page-range labels', () => {
    expect(citationLabel('Employee Handbook', 3)).toBe('[Employee Handbook p.3]');
    expect(citationLabel('Employee Handbook', 3, 4)).toBe('[Employee Handbook p.3-4]');
  });

  it('cleans titles so they cannot break the marker syntax', () => {
    expect(cleanTitle('Handbook [v2].pdf')).toBe('Handbook v2');
    expect(cleanTitle('  ')).toBe('Untitled');
  });

  it('builds citation objects with rounded scores', () => {
    expect(policyP1).toMatchObject({ label: '[Remote Work Policy p.1]', page: 1, pageEnd: 1, score: 0.8123 });
    expect(policyP2to3.label).toBe('[Remote Work Policy p.2-3]');
  });
});

describe('extractCitations', () => {
  it('maps markers to sources in order of first appearance, de-duplicated', () => {
    const answer =
      'You get 25 days off [Handbook v2 p.3]. Remote work is allowed 3 days [Remote Work Policy p.1]. ' +
      'Again [Handbook v2 p.3].';
    const { cited, unknownMarkers } = extractCitations(answer, sources);
    expect(cited.map((c) => c.chunkId)).toEqual(['3', '1']);
    expect(unknownMarkers).toEqual([]);
  });

  it('matches any page within a multi-page chunk and the range label itself', () => {
    expect(extractCitations('VPN [Remote Work Policy p.3].', sources).cited[0]?.chunkId).toBe('2');
    expect(extractCitations('VPN [Remote Work Policy p.2-3].', sources).cited[0]?.chunkId).toBe('2');
  });

  it('is case-insensitive on titles', () => {
    expect(extractCitations('x [remote work policy p.1]', sources).cited).toHaveLength(1);
  });

  it('reports invented citations and strips them from the answer', () => {
    const answer = 'Pets are allowed [Remote Work Policy p.9]. Stipend is 750 USD [Remote Work Policy p.2].';
    const { cited, unknownMarkers } = extractCitations(answer, sources);
    expect(cited.map((c) => c.chunkId)).toEqual(['2']);
    expect(unknownMarkers).toEqual(['[Remote Work Policy p.9]']);
    expect(stripUnknownMarkers(answer, unknownMarkers)).toBe(
      'Pets are allowed. Stipend is 750 USD [Remote Work Policy p.2].',
    );
  });
});

describe('buildUserPrompt', () => {
  it('includes every source label and text, then the question', () => {
    const prompt = buildUserPrompt('  How many remote days?  ', sources);
    for (const s of sources) {
      expect(prompt).toContain(s.label);
      expect(prompt).toContain(s.text);
    }
    expect(prompt.trim().endsWith('Answer with inline citation labels:')).toBe(true);
    expect(prompt).toContain('Question: How many remote days?');
  });
});

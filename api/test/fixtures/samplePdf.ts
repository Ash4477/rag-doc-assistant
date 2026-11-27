/**
 * Builds small, valid text PDFs without any dependency, so tests and the demo have a known
 * document with a known fact on each page.
 */

export const SAMPLE_PAGES: string[][] = [
  [
    'Acme Corp Remote Work Policy',
    '',
    '1. Purpose and eligibility',
    'This policy explains how Acme employees can work outside the office.',
    'Employees may work remotely up to three days per week after completing',
    'their 90-day probation period. Managers may approve exceptions in writing.',
    'Core collaboration hours are 10:00 to 15:00 in the local time zone of',
    'the team. Outside core hours employees may organise their time freely.',
  ],
  [
    '2. Equipment and expenses',
    'Each remote employee receives a one-time home office stipend of 750 USD',
    'for a desk, chair and monitor. Requests are submitted in the HR portal.',
    'Internet costs are reimbursed up to 50 USD per month with a receipt.',
    'Company laptops are provided by IT and remain the property of Acme.',
    'Coworking memberships are not reimbursed unless approved by a director.',
  ],
  [
    '3. Security and travel',
    'All company laptops must use full-disk encryption and the corporate VPN',
    'when accessing internal systems from home or public networks.',
    'Security incidents must be reported to the security team within 24 hours.',
    'Working from another country for more than 30 days requires HR approval',
    'because of tax and immigration rules. Short trips do not need approval.',
  ],
];

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildPdf(pages: string[][]): Buffer {
  const objects: string[] = [];
  const pageCount = pages.length;
  // 1: catalog, 2: pages, 3: font, then (page, content) pairs.
  const pageObjectNumber = (i: number) => 4 + i * 2;

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObjectNumber(i)} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  pages.forEach((lines, i) => {
    const stream = [
      'BT',
      '/F1 12 Tf',
      '16 TL',
      '72 740 Td',
      ...lines.map((line) => `(${escapePdfText(line)}) Tj T*`),
      'ET',
    ].join('\n');
    objects[pageObjectNumber(i)] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageObjectNumber(i) + 1} 0 R >>`;
    objects[pageObjectNumber(i) + 1] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  });

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let n = 1; n < objects.length; n++) {
    offsets[n] = Buffer.byteLength(body, 'latin1');
    body += `${n} 0 obj\n${objects[n]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objects.length; n++) body += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

export function buildSamplePdf(): Buffer {
  return buildPdf(SAMPLE_PAGES);
}

import { createHash } from 'node:crypto';
import { normalize } from '../../evals/lib/grade';
import type { LineProvenance, TrainingLine } from './format';

/**
 * Chia train / validation / test THEO NHÓM tình huống (mọi hội thoại cùng nhóm vào cùng một tập),
 * rồi kiểm tra bản gần trùng (Jaccard trên 3-gram từ của lời khách + câu trả lời ≥ 0.8) giữa các tập.
 * Gần trùng khác tập: chuyển về tập train và báo, để test không bị "lộ đề".
 */
export type Split = 'train' | 'validation' | 'test';

const bucket = (group: string, seed: string) => parseInt(createHash('sha256').update(`${seed}:${group}`).digest('hex').slice(0, 8), 16) / 0xffffffff;

function shingles(line: TrainingLine): Set<string> {
  const text = normalize(
    line.messages
      .filter((m) => m.role === 'user' || (m.role === 'assistant' && typeof m.content === 'string'))
      .map((m) => {
        const c = (m as { content: string }).content;
        try {
          return (JSON.parse(c) as { answer?: string }).answer ?? c;
        } catch {
          return c;
        }
      })
      .join(' '),
  );
  const words = text.split(' ');
  const out = new Set<string>();
  for (let i = 0; i + 2 < words.length; i++) out.add(words.slice(i, i + 3).join(' '));
  if (!out.size && text) out.add(text);
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
}

export function splitDataset(lines: TrainingLine[], provenance: LineProvenance[], options: { ratios?: [number, number, number]; seed?: string; nearDuplicate?: number } = {}) {
  const [train, validation] = options.ratios ?? [0.8, 0.1, 0.1];
  const seed = options.seed ?? 'hwin-ft-v1';
  const assignment: Split[] = provenance.map((p) => {
    const r = bucket(p.group, seed);
    return r < train ? 'train' : r < train + validation ? 'validation' : 'test';
  });
  const sh = lines.map(shingles);
  const moved: { id: string; from: Split; similarTo: string; score: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = 0; j < lines.length; j++) {
      if (i === j || assignment[i] === 'train' || assignment[i] === assignment[j]) continue;
      const score = jaccard(sh[i]!, sh[j]!);
      if (score >= (options.nearDuplicate ?? 0.8)) {
        moved.push({ id: provenance[i]!.id, from: assignment[i]!, similarTo: provenance[j]!.id, score: Math.round(score * 100) / 100 });
        assignment[i] = 'train';
        break;
      }
    }
  }
  return { assignment, moved };
}

/** Kiểm tra độc lập: không có cặp gần trùng nào nằm ở hai tập khác nhau mà một bên là test. */
export function leakage(lines: TrainingLine[], assignment: Split[], threshold = 0.8) {
  const sh = lines.map(shingles);
  const leaks: { a: number; b: number; score: number }[] = [];
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      if (assignment[i] === assignment[j] || (assignment[i] !== 'test' && assignment[j] !== 'test')) continue;
      const score = jaccard(sh[i]!, sh[j]!);
      if (score >= threshold) leaks.push({ a: i, b: j, score });
    }
  return leaks;
}

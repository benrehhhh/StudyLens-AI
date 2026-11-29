import { describe, expect, it } from 'vitest';
import {
  isQuestionAnswered,
  shuffleQuestions,
} from '../src/pages/learning/assessment/assessmentUtils';
import type { QuizQuestion } from '../src/types';

const base = {
  id: 'q',
  question: 'Q?',
  explanation: '',
  bloomsLevel: 'Remembering',
  difficulty: 'easy',
  topicTag: 'Topic',
} as const;

const mc = {
  ...base,
  type: 'multiple_choice',
  options: ['A', 'B', 'C', 'D'],
  correctAnswer: 0,
} as QuizQuestion;

const multi = {
  ...base,
  type: 'multiple_choice',
  options: ['A', 'B', 'C', 'D'],
  correctAnswer: [0, 2],
} as QuizQuestion;

const tf = {
  ...base,
  type: 'true_false',
  options: ['True', 'False'],
  correctAnswer: 0,
} as QuizQuestion;

const identification = {
  ...base,
  type: 'identification',
  options: [],
  correctAnswer: 'mitochondria',
} as QuizQuestion;

describe('shuffleQuestions', () => {
  it('returns a permutation without mutating the input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const snapshot = [...input];
    const shuffled = shuffleQuestions(input);

    expect(shuffled).not.toBe(input);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(snapshot);
    expect(input).toEqual(snapshot);
  });

  it('handles empty and single-item arrays', () => {
    expect(shuffleQuestions([])).toEqual([]);
    expect(shuffleQuestions(['only'])).toEqual(['only']);
  });
});

describe('isQuestionAnswered', () => {
  it('requires a selected option for single-choice questions', () => {
    expect(isQuestionAnswered(mc, 2)).toBe(true);
    expect(isQuestionAnswered(mc, 0)).toBe(true);
    expect(isQuestionAnswered(mc, undefined)).toBe(false);
    expect(isQuestionAnswered(mc, '')).toBe(false);
  });

  it('requires at least one selection for multi-select questions', () => {
    expect(isQuestionAnswered(multi, [0])).toBe(true);
    expect(isQuestionAnswered(multi, [0, 2])).toBe(true);
    expect(isQuestionAnswered(multi, [])).toBe(false);
    expect(isQuestionAnswered(multi, undefined)).toBe(false);
  });

  it('treats a zero index true/false answer as answered', () => {
    expect(isQuestionAnswered(tf, 0)).toBe(true);
    expect(isQuestionAnswered(tf, 1)).toBe(true);
    expect(isQuestionAnswered(tf, undefined)).toBe(false);
  });

  it('requires non-empty text for identification questions', () => {
    expect(isQuestionAnswered(identification, 'mitochondria')).toBe(true);
    expect(isQuestionAnswered(identification, '  ')).toBe(false);
    expect(isQuestionAnswered(identification, '')).toBe(false);
    expect(isQuestionAnswered(identification, undefined)).toBe(false);
  });

  it('accepts array answers when the server stripped correctAnswer', () => {
    const stripped = {
      ...multi,
      correctAnswer: undefined,
      multipleCorrect: true,
    } as unknown as QuizQuestion;
    expect(isQuestionAnswered(stripped, [0])).toBe(true);
    expect(isQuestionAnswered(stripped, [0, 2])).toBe(true);
    expect(isQuestionAnswered(stripped, [])).toBe(false);
    expect(isQuestionAnswered(stripped, undefined)).toBe(false);
  });
});

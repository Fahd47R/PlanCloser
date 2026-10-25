import { describe, expect, it } from 'vitest';
import { decide, Option, Response } from './decision-engine';

const options: Option[] = [
  { id: 'a', label: 'A', date: 'Sat', time: '6:00', location: '', cost: 35, sortOrder: 0 },
  { id: 'b', label: 'B', date: 'Sat', time: '7:30', location: '', cost: 50, sortOrder: 1 },
  { id: 'c', label: 'C', date: 'Sun', time: '1:00', location: '', cost: 25, sortOrder: 2 },
];
const response = (availability: Record<string, boolean>, budget: number): Response => ({ availability, budget });

describe('decide', () => {
  it('returns no winner for zero responses', () => expect(decide(options, [])).toEqual({ winner: null, results: [] }));
  it('chooses the option with the highest availability-and-budget fit', () => {
    const result = decide(options, [response({ a: true, b: false, c: true }, 40), response({ a: true, b: true, c: false }, 40)]);
    expect(result.winner?.option.id).toBe('a');
    expect(result.winner?.fit).toBe(2);
  });
  it('lets budget compatibility change the winner', () => {
    const result = decide(options, [response({ a: true, b: true, c: false }, 35), response({ a: true, b: true, c: false }, 35)]);
    expect(result.winner?.option.id).toBe('a');
  });
  it('uses availability, budget, cost, then sort order as deterministic tie breakers', () => {
    const result = decide(options, [response({ a: true, b: true, c: true }, 100)]);
    expect(result.winner?.option.id).toBe('c');
    const exactTie = decide(options.slice(0, 2), [response({ a: true, b: true }, 100)]);
    expect(exactTie.winner?.option.id).toBe('a');
  });
  it('returns no winner when no option has a positive availability-and-budget fit', () => {
    const result = decide(options, [response({ a: true, b: true, c: true }, 10)]);
    expect(result.winner).toBeNull();
    expect(result.results[0].fit).toBe(0);
  });
  it('keeps the best option when even one respondent has a positive fit', () => {
    const result = decide(options, [
      response({ a: true, b: false, c: false }, 35),
      response({ a: false, b: false, c: false }, 100),
      response({ a: false, b: false, c: false }, 100),
      response({ a: false, b: false, c: false }, 100),
      response({ a: false, b: false, c: false }, 100),
    ]);
    expect(result.winner?.option.id).toBe('a');
    expect(result.winner?.fit).toBe(1);
  });
  it('is deterministic across repeated executions', () => {
    const responses = [response({ a: true, b: false, c: true }, 40), response({ a: false, b: true, c: true }, 60)];
    expect(decide(options, responses)).toEqual(decide(options, responses));
  });
  it('lets availability change the winner when budgets are equal', () => {
    const result = decide(options.slice(0, 2), [response({ a: true, b: false }, 100), response({ a: false, b: true }, 100), response({ a: false, b: true }, 100)]);
    expect(result.winner?.option.id).toBe('b');
  });
  it('uses budget coverage as the third tie breaker', () => {
    const budgetTieOptions = [{ ...options[0], id: 'a', cost: 50 }, { ...options[1], id: 'b', cost: 35 }];
    const result = decide(budgetTieOptions, [response({ a: true, b: false }, 0), response({ a: false, b: true }, 35), response({ a: true, b: false }, 50), response({ a: false, b: false }, 50), response({ a: false, b: true }, 0)]);
    expect(result.winner?.option.id).toBe('b');
  });
  it('uses lower cost after fit, availability, and budget ties', () => {
    const sameCostOptions = [{ ...options[0], id: 'x', cost: 35, sortOrder: 0 }, { ...options[1], id: 'y', cost: 40, sortOrder: 1 }];
    const result = decide(sameCostOptions, [response({ x: true, y: true }, 100)]);
    expect(result.winner?.option.id).toBe('x');
  });
  it('uses original sort order as the final tie breaker', () => {
    const tiedOptions = [{ ...options[0], id: 'later', cost: 35, sortOrder: 2 }, { ...options[1], id: 'earlier', cost: 35, sortOrder: 1 }];
    const result = decide(tiedOptions, [response({ later: true, earlier: true }, 100)]);
    expect(result.winner?.option.id).toBe('earlier');
  });
  it('handles one response and all unavailable answers', () => {
    const result = decide(options, [response({ a: false, b: false, c: false }, 100)]);
    expect(result.winner).toBeNull();
    expect(result.results[0].fit).toBe(0);
    expect(result.results[0].available).toBe(0);
    expect(result.results[0].budgetCompatible).toBe(1);
  });
  it('reports all-under-budget compatibility', () => {
    const result = decide(options, [response({ a: true, b: true, c: true }, 100), response({ a: true, b: true, c: true }, 100)]);
    expect(result.winner?.fit).toBe(2);
    expect(result.winner?.budgetCompatible).toBe(2);
  });
  it('returns sorted results in the same deterministic order every time', () => {
    const result = decide(options, [response({ a: true, b: true, c: false }, 35), response({ a: false, b: true, c: true }, 25)]);
    expect(result.results.map(item => item.option.id)).toEqual(['c', 'a', 'b']);
  });
  it('scores Maybe as 0.6 when the private budget covers the option', () => {
    const result = decide(options.slice(0, 1), [
      { availability: { a: 'maybe' }, budget: 100 },
      { availability: { a: 'no' }, budget: 100 },
    ]);
    expect(result.winner?.fit).toBe(0.6);
    expect(result.winner?.maybe).toBe(1);
  });
  it('uses exact integer units for the 18 Yes versus 12 Yes plus 10 Maybe tie', () => {
    const pairedOptions = [{ ...options[0], id: 'yes' }, { ...options[1], id: 'mixed' }];
    const responses = [
      ...Array.from({ length: 18 }, () => ({ availability: { yes: 'yes', mixed: 'no' } as const, budget: 100 })),
      ...Array.from({ length: 12 }, () => ({ availability: { yes: 'no', mixed: 'yes' } as const, budget: 100 })),
      ...Array.from({ length: 10 }, () => ({ availability: { yes: 'no', mixed: 'maybe' } as const, budget: 100 })),
    ];
    const result = decide(pairedOptions, responses);
    expect(result.results.map((item) => item.fit)).toEqual([18, 18]);
    expect(result.winner?.option.id).toBe('yes');
  });
  it('does not let No votes contribute to eligibility or win by budget alone', () => {
    const result = decide(options, [
      { availability: { a: 'no', b: 'no', c: 'no' }, budget: 1000 },
    ]);
    expect(result.winner).toBeNull();
    expect(result.results.every((row) => row.fit === 0)).toBe(true);
  });
  it('adds one 0.6 contribution for each eligible Maybe response', () => {
    const result = decide(options.slice(0, 2), [
      { availability: { a: 'yes', b: 'maybe' }, budget: 100 },
      { availability: { a: 'no', b: 'maybe' }, budget: 100 },
    ]);
    expect(result.winner?.option.id).toBe('b');
    expect(result.winner?.fit).toBe(1.2);
  });
  it('ranks five options without relying on fixed array positions', () => {
    const fiveOptions = [
      ...options,
      { ...options[0], id: 'd', label: 'D', cost: 20, sortOrder: 3 },
      { ...options[0], id: 'e', label: 'E', cost: 15, sortOrder: 4 },
    ];
    const result = decide(fiveOptions, [{ availability: { a: 'no', b: 'maybe', c: 'no', d: 'yes', e: 'maybe' }, budget: 100 }]);
    expect(result.results).toHaveLength(5);
    expect(result.results.map((row) => row.option.id)).toContain('e');
    expect(result.winner?.option.id).toBe('d');
  });
});

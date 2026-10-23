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
});

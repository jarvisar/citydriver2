import { taxiLicense } from './taxi-license.js';
import { demolitionRank, money as damageMoney } from './demolition-run.js';
import { placePay } from './city-exploration.js';

const money = value => `$${Math.round(value ?? 0).toLocaleString('en-US')}`;

// What the places found on the way paid, which is not said during a run
const foundText = found => found.length ? `${found.length} new place${found.length > 1 ? 's' : ''} · +${money(placePay(found))}` : '';

export function taxiResultModel(run, found = []) {
  const license = taxiLicense(run.cash), best = taxiLicense(run.best);
  const improved = run.cash > 0 && license.rank > taxiLicense(run.previousBest).rank;
  return { heading: run.timeLeft > 0 ? 'Shift ended' : "Time's up", cash: money(run.cash), license, name: license.id === 'none' ? license.name : `${license.name} license`,
    next: [improved && 'Best license yet', license.next ? `${money(license.next.min - run.cash)} more for ${license.next.name}` : 'Highest class'].filter(Boolean).join(' · '),
    best: `Best ${money(run.best)}${best.id === license.id ? '' : ` · ${best.name}`}`, found: foundText(found), promotion: run.summary?.text ?? '' };
}

export function demolitionResultModel(run, found = []) {
  const rank = demolitionRank(run.score), improved = run.score > 0 && rank.rank > demolitionRank(run.previousBest).rank;
  return { heading: run.timeLeft > 0 ? 'Run ended' : "Time's up", cash: damageMoney(run.score), rank, name: rank.name,
    next: [run.summary?.best ? 'New high score!' : improved && 'Best rating yet',
      rank.next ? `${damageMoney(rank.next.min - run.score)} more for ${rank.next.name}` : 'Highest rating'].filter(Boolean).join(' · '),
    // (the contractor's cut, paid into the balance as each chain banked)
    paid: run.paid ? `${money(run.paid)} added to balance` : '', found: foundText(found), promotion: run.promotion?.text ?? '' };
}

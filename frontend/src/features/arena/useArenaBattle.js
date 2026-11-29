import { useCallback, useRef, useState } from 'react';
import { appendTurnStream, createBattleStream, triggerAIJudge, voteBattle } from '../../api.js';

/**
 * State machine for one blind battle.
 *
 * battle = {
 *   battleId, category,
 *   turns: [{ prompt, responseA, responseB, startedAt, sides: { A: Side, B: Side } }]
 * }
 * Side = { state: 'waiting' | 'writing' | 'done' | 'error', ms: number | null }
 *   waiting: no text yet (model thinking); writing: text arriving; done: final answer complete.
 */
const freshSides = () => ({ A: { state: 'waiting', ms: null }, B: { state: 'waiting', ms: null } });

export function useArenaBattle() {
  const [battle, setBattle] = useState(null);
  const [streaming, setStreaming] = useState(false);
  const [voting, setVoting] = useState(false);
  const [vote, setVote] = useState(null);
  const [judging, setJudging] = useState(false);
  const [judge, setJudge] = useState(null);
  const [judgeError, setJudgeError] = useState(null);
  const [error, setError] = useState(null);
  const busy = useRef(false);

  /** Applies fn(turn) to the last turn. */
  const updateLastTurn = useCallback((fn) => {
    setBattle((prev) => {
      if (!prev) return prev;
      const turns = [...prev.turns];
      turns[turns.length - 1] = fn(turns[turns.length - 1]);
      return { ...prev, turns };
    });
  }, []);

  const streamHandlers = useCallback(() => {
    const onChunk = (side) => (text) => updateLastTurn((t) => ({
      ...t,
      [side === 'A' ? 'responseA' : 'responseB']: t[side === 'A' ? 'responseA' : 'responseB'] + text,
      sides: { ...t.sides, [side]: t.sides[side].state === 'waiting' ? { ...t.sides[side], state: 'writing' } : t.sides[side] },
    }));
    const onEnd = (side) => (ms) => updateLastTurn((t) => ({
      ...t,
      sides: { ...t.sides, [side]: { state: 'done', ms: ms ?? Date.now() - t.startedAt } },
    }));
    const finishAll = (t) => {
      const sides = { ...t.sides };
      for (const k of ['A', 'B']) if (sides[k].state !== 'done') sides[k] = { state: 'done', ms: Date.now() - t.startedAt };
      return { ...t, sides };
    };
    const failOpen = (t) => {
      const sides = { ...t.sides };
      for (const k of ['A', 'B']) if (sides[k].state !== 'done') sides[k] = { ...sides[k], state: 'error' };
      return { ...t, sides };
    };
    return { onChunk, onEnd, finishAll, failOpen };
  }, [updateLastTurn]);

  const start = useCallback(async (prompt, category) => {
    const text = prompt.trim();
    if (!text || busy.current) return;
    busy.current = true;
    setStreaming(true);
    setError(null);
    setVote(null);
    setJudge(null);
    setJudgeError(null);
    setBattle({
      battleId: null,
      category,
      turns: [{ prompt: text, responseA: '', responseB: '', startedAt: Date.now(), sides: freshSides() }],
    });
    const h = streamHandlers();
    try {
      await createBattleStream(
        text, category, h.onChunk('A'), h.onChunk('B'),
        (data) => {
          setBattle((prev) => (prev ? { ...prev, battleId: data.battleId } : prev));
          updateLastTurn(h.finishAll);
        },
        (err) => { setError(err.message); updateLastTurn(h.failOpen); },
        {},
        { onEndA: h.onEnd('A'), onEndB: h.onEnd('B') },
      );
    } catch (err) {
      setError(err.message || 'The battle could not start.');
      updateLastTurn(h.failOpen);
    } finally {
      busy.current = false;
      setStreaming(false);
    }
  }, [streamHandlers, updateLastTurn]);

  const followUp = useCallback(async (prompt) => {
    const text = prompt.trim();
    if (!text || busy.current || !battle?.battleId) return;
    busy.current = true;
    setStreaming(true);
    setError(null);
    setBattle((prev) => ({
      ...prev,
      turns: [...prev.turns, { prompt: text, responseA: '', responseB: '', startedAt: Date.now(), sides: freshSides() }],
    }));
    const h = streamHandlers();
    try {
      await appendTurnStream(
        battle.battleId, text, h.onChunk('A'), h.onChunk('B'),
        () => updateLastTurn(h.finishAll),
        (err) => { setError(err.message); updateLastTurn(h.failOpen); },
        { onEndA: h.onEnd('A'), onEndB: h.onEnd('B') },
      );
    } catch (err) {
      setError(err.message || 'The follow-up could not be sent.');
      updateLastTurn(h.failOpen);
    } finally {
      busy.current = false;
      setStreaming(false);
    }
  }, [battle?.battleId, streamHandlers, updateLastTurn]);

  const castVote = useCallback(async (winner) => {
    if (!battle?.battleId || voting || vote || streaming) return null;
    setVoting(true);
    setError(null);
    try {
      const result = await voteBattle(battle.battleId, winner);
      setVote(result);
      return result;
    } catch (err) {
      setError(err.message || 'Your vote was not saved. Try again.');
      return null;
    } finally {
      setVoting(false);
    }
  }, [battle?.battleId, voting, vote, streaming]);

  const runJudge = useCallback(async () => {
    if (!battle?.battleId || judging) return;
    setJudging(true);
    setJudgeError(null);
    try {
      setJudge(await triggerAIJudge(battle.battleId));
    } catch (err) {
      setJudgeError(err?.name === 'TimeoutError'
        ? 'The AI judge took too long to answer. Try again in a moment.'
        : err.message || 'The AI judge is unavailable right now.');
    } finally {
      setJudging(false);
    }
  }, [battle?.battleId, judging]);

  const reset = useCallback(() => {
    setBattle(null);
    setVote(null);
    setJudge(null);
    setJudgeError(null);
    setError(null);
  }, []);

  const lastTurn = battle?.turns.at(-1);
  const bothDone = !!lastTurn && lastTurn.sides.A.state === 'done' && lastTurn.sides.B.state === 'done';
  const canVote = !!battle?.battleId && bothDone && !streaming && !vote;

  return {
    battle, streaming, voting, vote, judging, judge, judgeError, error,
    canVote, bothDone,
    start, followUp, castVote, runJudge, reset, dismissError: () => setError(null),
  };
}

'use client';

import { Check, Lock, MapPinned } from 'lucide-react';
import { Button, Segmented, play } from '@/design';
import type { ChapterSummary } from '../types';
import { fixtureState, matchNumber } from './model';
import s from './map.module.css';

/** Browse the whole season from the level list, without scrolling back through the campus. */
export function MatchPicker({
  chapters,
  selectedId,
  currentId,
  onChange,
  onLocate,
}: {
  chapters: ChapterSummary[];
  selectedId: string;
  currentId: string | undefined;
  onChange: (id: string) => void;
  onLocate: () => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-xl font-bold uppercase tracking-[0.02em] text-chalk">
        Match levels
      </h2>
      <Segmented
        className={s.matches}
        label="Choose a match"
        value={selectedId}
        onValueChange={onChange}
        options={chapters.map((chapter, i) => {
          const state = fixtureState(chapter, chapter.id === currentId);
          const status = {
            complete: 'Complete',
            upcoming: 'Locked',
            current: 'Now playing',
            open: 'Open',
          }[state];
          return {
            value: chapter.id,
            label: (
              <span title={chapter.title} className="flex items-center justify-center gap-1.5">
                <span className="sr-only">Match </span>
                <span className="font-display text-lg font-semibold tabular">{matchNumber(i)}</span>
                <span className="sr-only">
                  , {chapter.title}, {status}
                </span>
                {state === 'complete' && <Check size={14} className="text-turf" aria-hidden />}
                {state === 'upcoming' && <Lock size={12} aria-hidden />}
                {state === 'current' && (
                  <span className="size-2 rounded-full bg-flood-400 shadow-glow" aria-hidden />
                )}
              </span>
            ),
          };
        })}
      />
      <Button
        variant="ghost"
        leading={<MapPinned size={16} aria-hidden />}
        onClick={() => {
          play('tick');
          onLocate();
        }}
      >
        Show on map
      </Button>
    </div>
  );
}

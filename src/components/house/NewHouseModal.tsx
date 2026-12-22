import React, { useState } from 'react';
import { Home, X } from 'lucide-react';
import type { SceneryConfig } from '../../../shared/types';
import { SceneryControls } from '../scenery/SceneryControls';

interface NewHouseModalProps {
  defaultName: string;
  onClose: () => void;
  onConfirm: (payload: { name: string; scenery: SceneryConfig }) => void;
}

export const NewHouseModal: React.FC<NewHouseModalProps> = ({
  defaultName,
  onClose,
  onConfirm,
}) => {
  const [name, setName] = useState(defaultName);
  const [scenery, setScenery] = useState<SceneryConfig>({
    ground: 'grass',
    sky: 'daylight',
    props: {
      trees: true,
      hills: true,
      mountains: false,
      city: false,
      clouds: true,
    },
    timeOfDay: 13.5,
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#161619] text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center">
              <Home className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">New House</h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Choose ground, sky & surroundings (editable anytime)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex flex-col gap-4">
          <label className="block">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              House Name
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Modern Hillside Home"
              className="mt-1 w-full px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-sm focus:outline-none focus:border-zinc-400"
            />
          </label>

          <SceneryControls scenery={scenery} onChange={setScenery} compact />
        </div>

        <div className="px-5 py-4 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm({ name: name.trim() || defaultName, scenery })}
            className="px-5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-medium transition"
          >
            Create House
          </button>
        </div>
      </div>
    </div>
  );
};

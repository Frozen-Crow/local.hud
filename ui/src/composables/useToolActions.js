import { useActions } from './useActions.js';
import { useConfirm } from './useConfirm.js';

/**
 * What a person can do to a tool, with the questions that go with it.
 * The card and the detail panel both use this, so the wording and the
 * safeguards are the same wherever the action is started.
 */
export function useToolActions() {
  const actions = useActions();
  const { confirm } = useConfirm();

  return {
    start: (tool) => actions.runTool(tool.id, 'start'),
    stop: (tool) => actions.runTool(tool.id, 'stop'),
    restart: (tool) => actions.runTool(tool.id, 'restart'),

    async remove(tool) {
      const yes = await confirm({
        title: `Remove ${tool.name}?`,
        body: [
          `This stops ${tool.name} and removes its container.`,
          'Its data stays on this machine and is used again the next time you provision it.',
        ],
        confirmLabel: 'Remove',
      });
      return yes ? actions.runTool(tool.id, 'remove') : null;
    },

    async purge(tool) {
      const yes = await confirm({
        title: `Delete ${tool.name} and all of its data?`,
        body: [
          `This removes ${tool.name} and deletes everything stored in it. It cannot be undone.`,
          tool.hasDatabases && tool.databaseSaves
            ? 'Projects that saved their database keep that copy in their own folder and load it again on their next start.'
            : tool.hasDatabases
              ? `Every ${tool.databaseCalled ?? 'database'} on it is deleted with it.`
            : tool.needs.length
              ? `Its database on ${tool.needs.map((need) => need.id).join(' and ')} is deleted too.`
              : 'Nothing else on the plane is affected.',
          ...(tool.usedBy.length
            ? [`${tool.usedBy.join(', ')} ${tool.usedBy.length === 1 ? 'keeps its' : 'keep their'} data here, and lose${tool.usedBy.length === 1 ? 's' : ''} it too.`]
            : []),
        ],
        confirmLabel: 'Delete everything',
        danger: true,
        typeToConfirm: tool.id,
      });
      return yes ? actions.runTool(tool.id, 'purge') : null;
    },
  };
}

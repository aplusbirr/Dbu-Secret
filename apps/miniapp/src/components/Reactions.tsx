import type { ReactionKind } from '../data';
import { reactionArt } from '../reactions/art';

export function ReactionBadge({ kind }: { kind: ReactionKind }) {
  return (
    <span className={`rbadge rbadge-${kind}`} aria-hidden="true">
      <img src={reactionArt[kind].still} alt="" width={26} height={26} decoding="async" draggable={false} />
    </span>
  );
}

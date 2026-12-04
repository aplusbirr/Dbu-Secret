interface SkeletonProps {
  count?: number;
  label?: string;
}

const LINE_PATTERNS = [
  ['100%', '92%', '74%'],
  ['96%', '100%', '88%', '56%'],
  ['100%', '84%', '62%'],
  ['94%', '98%', '82%', '48%'],
];

export function FeedSkeleton({ count = 3, label = 'Loading confessions…' }: SkeletonProps) {
  return (
    <div className="skel-list" role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, idx) => {
        const lines = LINE_PATTERNS[idx % LINE_PATTERNS.length]!;
        return (
          <div className="skel-card" key={idx} aria-hidden="true">
            <div className="skel-top">
              <span className="skel skel-avatar" />
              <span className="skel skel-author" />
              <span className="skel skel-tag" />
              <span className="skel skel-time" />
            </div>

            <div className="skel-lines">
              {lines.map((width, lineIdx) => (
                <span className="skel skel-line" key={lineIdx} style={{ width }} />
              ))}
            </div>

            {idx === 1 && <span className="skel skel-media" />}

            <div className="skel-reacts">
              <span className="skel skel-react" />
              <span className="skel skel-react" />
              <span className="skel skel-react" />
              <span className="skel skel-react skel-react-sm" />
            </div>

            <div className="skel-foot">
              <span className="skel skel-act skel-act-wide" />
              <span className="skel skel-act" />
              <span className="skel skel-act" />
              <span className="skel skel-act skel-act-right" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const EXPLORE_PATTERNS = [
  ['96%', '68%'],
  ['100%', '82%'],
  ['90%', '54%'],
  ['98%', '76%'],
  ['92%', '60%'],
];

export function ExploreSkeleton({ count = 5, label = 'Loading search results…' }: SkeletonProps) {
  return (
    <div className="search-results" role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, idx) => {
        const lines = EXPLORE_PATTERNS[idx % EXPLORE_PATTERNS.length]!;
        return (
          <div className="result-row skel-result" key={idx} aria-hidden="true">
            <div className="result-top">
              <span className="skel skel-avatar" />
              <span className="skel skel-author" />
              <span className="skel skel-tag" />
              <span className="skel skel-time" />
            </div>
            <div className="skel-result-lines">
              {lines.map((width, lineIdx) => (
                <span className="skel skel-line" key={lineIdx} style={{ width }} />
              ))}
            </div>
            <div className="skel-result-foot">
              <span className="skel skel-metric" />
              <span className="skel skel-metric" />
              <span className="skel skel-chev" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

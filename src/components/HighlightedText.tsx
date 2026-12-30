import React, { useMemo } from 'react';
import { findHighlightRanges, splitTextByRanges } from '../utils/searchUtils';

interface HighlightedTextProps {
  text: string;
  terms: string[];
  exactPhrase?: string;
  className?: string;
}

export const HighlightedText = React.memo(function HighlightedText({
  text,
  terms,
  exactPhrase,
  className,
}: HighlightedTextProps) {
  const segments = useMemo(() => {
    const ranges = findHighlightRanges(text, terms, exactPhrase);
    return splitTextByRanges(text, ranges);
  }, [text, terms, exactPhrase]);

  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className={
              seg.exact
                ? 'rounded-[2px] bg-yellow-300/80 px-0.5 text-slate-950 font-medium'
                : 'rounded-[2px] bg-yellow-200/75 px-0.5 text-slate-900'
            }
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </span>
  );
});
